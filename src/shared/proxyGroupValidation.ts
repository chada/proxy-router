import type { ProxyGroupConfig } from "./types";

const RESERVED_GROUP_NAMES = new Set([
  "DIRECT",
  "REJECT",
  "REJECT-DROP",
  "REJECT-TINYGIF",
  "REJECT-NO-DROP",
  "PASS",
  "COMPATIBLE",
]);

const MAX_REGEX_LENGTH = 200;

export interface ProxyGroupValidationErrors {
  name?: string;
  filter?: string;
  excludeFilter?: string;
  url?: string;
  interval?: string;
  tolerance?: string;
  members?: string;
  cycle?: string;
}

export interface ProxyGroupValidationMessages {
  regexTooLong: (max: number) => string;
  regexControlChars: string;
  regexBackref: string;
  regexLookaround: string;
  regexNestedQuantifier: string;
  regexAdjacentQuantifier: string;
  regexInvalid: string;
  nameRequired: string;
  nameTooLong: string;
  nameControlChars: string;
  nameComma: string;
  nameReserved: (name: string) => string;
  nameDuplicate: (name: string) => string;
  filterInvalid: (reason: string) => string;
  excludeInvalid: (reason: string) => string;
  urlRequired: string;
  urlScheme: string;
  urlInvalid: string;
  intervalRange: string;
  toleranceRange: string;
  membersRequired: string;
  cycle: (path: string) => string;
}

export const DEFAULT_PROXY_GROUP_VALIDATION_MESSAGES: ProxyGroupValidationMessages = {
  regexTooLong: (max) => `Regex pattern cannot exceed ${max} characters.`,
  regexControlChars: "Regex pattern cannot contain newlines or null bytes.",
  regexBackref: "Regex backreferences (\\1-\\9) are disabled for security.",
  regexLookaround: "Regex lookarounds are disabled for security.",
  regexNestedQuantifier: "Nested quantifiers may cause ReDoS; simplify the pattern.",
  regexAdjacentQuantifier: "Adjacent quantifiers are not allowed; simplify the pattern.",
  regexInvalid: "Invalid regular expression.",
  nameRequired: "Enter a group name (e.g. AI-US, HK, Auto).",
  nameTooLong: "Group name cannot exceed 60 characters.",
  nameControlChars: "Group name cannot contain newlines or control characters.",
  nameComma: "Group name cannot contain commas (,), which break multi-client syntax.",
  nameReserved: (name) => `"${name}" is a reserved client policy name; choose another name.`,
  nameDuplicate: (name) => `A group named "${name}" already exists; use a unique name.`,
  filterInvalid: (reason) => `Invalid include regex: ${reason}`,
  excludeInvalid: (reason) => `Invalid exclude regex: ${reason}`,
  urlRequired: "Test URL is required for url-test / fallback / load-balance groups.",
  urlScheme: "Test URL must start with http:// or https://.",
  urlInvalid: "Enter a valid HTTP(S) test URL (e.g. https://www.gstatic.com/generate_204).",
  intervalRange: "Interval must be an integer between 30 and 86400 seconds.",
  toleranceRange: "Tolerance must be an integer between 0 and 2000 ms.",
  membersRequired:
    'Select at least one node/sub-group, or enable "Auto-include all matching nodes" / source & regex filters.',
  cycle: (path) =>
    `Circular group reference detected: ${path}. Remove the cycle to prevent client errors.`,
};

/**
 * Checks that a regex pattern is bounded and free of common catastrophic backtracking
 * (ReDoS) constructs: nested quantifiers, backreferences, and lookarounds.
 */
export function isSafeRegexPattern(
  pattern: string,
  messages: ProxyGroupValidationMessages = DEFAULT_PROXY_GROUP_VALIDATION_MESSAGES
): { safe: boolean; reason?: string } {
  const trimmed = pattern.trim();
  if (!trimmed) return { safe: true };
  if (trimmed.length > MAX_REGEX_LENGTH) {
    return { safe: false, reason: messages.regexTooLong(MAX_REGEX_LENGTH) };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { safe: false, reason: messages.regexControlChars };
  }

  const body = trimmed.replace(/^\(\?i\)/, "");

  // Reject backreferences (\1 .. \9)
  if (/\\[1-9]/.test(body)) {
    return { safe: false, reason: messages.regexBackref };
  }
  // Reject lookarounds ((?=...), (?!...), (?<=...), (?<!...))
  if (/\(\?[=!<]/.test(body)) {
    return { safe: false, reason: messages.regexLookaround };
  }
  // Reject nested quantifiers such as (a+)+, (.*)*, (\w+){2,}, (a|aa)+
  if (/\([^)]*(?:[+*]|\{\d+,\d*\})[^)]*\)\s*(?:[+*?]|\{\d+,?\d*\})/.test(body)) {
    return { safe: false, reason: messages.regexNestedQuantifier };
  }
  // Reject adjacent quantifiers like ++, **, +*
  if (/[+*]{2,}/.test(body)) {
    return { safe: false, reason: messages.regexAdjacentQuantifier };
  }

  try {
    const flags = trimmed.startsWith("(?i)") ? "i" : "";
    new RegExp(body, flags);
    return { safe: true };
  } catch (err) {
    return { safe: false, reason: err instanceof Error ? err.message : messages.regexInvalid };
  }
}

export function validateRegexPattern(
  pattern: string,
  messages: ProxyGroupValidationMessages = DEFAULT_PROXY_GROUP_VALIDATION_MESSAGES
): string | null {
  const res = isSafeRegexPattern(pattern, messages);
  return res.safe ? null : res.reason || messages.regexInvalid;
}

export function compileSafeRegex(pattern?: string): RegExp | null {
  if (!pattern || !pattern.trim()) return null;
  const check = isSafeRegexPattern(pattern);
  if (!check.safe) return null;
  const trimmed = pattern.trim();
  const body = trimmed.replace(/^\(\?i\)/, "");
  const flags = trimmed.startsWith("(?i)") ? "i" : "";
  return new RegExp(body, flags);
}

export function testNodeMatchesGroupRegex(
  nodeName: string,
  filter?: string,
  excludeFilter?: string
): boolean {
  const safeName = nodeName.slice(0, 200);
  if (filter && filter.trim()) {
    const incRe = compileSafeRegex(filter);
    if (!incRe || !incRe.test(safeName)) return false;
  }
  if (excludeFilter && excludeFilter.trim()) {
    const excRe = compileSafeRegex(excludeFilter);
    if (excRe && excRe.test(safeName)) return false;
  }
  return true;
}

/**
 * Detects circular references in a Clash/ShadowRocket proxy-group dependency graph
 * (e.g. A -> B -> A) and returns the cycle path if found.
 */
export function detectProxyGroupCycle(
  candidate: ProxyGroupConfig,
  allGroups: ProxyGroupConfig[],
  editingIndex: number | null
): string[] | null {
  const name = candidate.name.trim();
  if (!name) return null;

  if (candidate.proxies.includes(name)) {
    return [name, name];
  }

  const graph = new Map<string, string[]>();
  allGroups.forEach((g, idx) => {
    if (idx === editingIndex) return;
    graph.set(g.name, g.proxies ?? []);
  });
  graph.set(name, candidate.proxies ?? []);

  const visited = new Set<string>();
  const stack: string[] = [name];

  function dfs(curr: string): string[] | null {
    const neighbors = graph.get(curr) ?? [];
    for (const next of neighbors) {
      if (next === name) {
        return [...stack, name];
      }
      if (!graph.has(next) || visited.has(next)) continue;
      visited.add(next);
      stack.push(next);
      const found = dfs(next);
      if (found) return found;
      stack.pop();
    }
    return null;
  }

  return dfs(name);
}

/**
 * Protocol-aware validator for Clash/Mihomo & multi-client proxy groups.
 */
export function validateProxyGroup(
  candidate: ProxyGroupConfig,
  allGroups: ProxyGroupConfig[],
  editingIndex: number | null,
  messages: ProxyGroupValidationMessages = DEFAULT_PROXY_GROUP_VALIDATION_MESSAGES
): ProxyGroupValidationErrors {
  const errors: ProxyGroupValidationErrors = {};
  const trimmedName = candidate.name.trim();

  if (!trimmedName) {
    errors.name = messages.nameRequired;
  } else if (trimmedName.length > 60) {
    errors.name = messages.nameTooLong;
  } else if (/[\r\n\0]/.test(trimmedName)) {
    errors.name = messages.nameControlChars;
  } else if (trimmedName.includes(",")) {
    errors.name = messages.nameComma;
  } else if (RESERVED_GROUP_NAMES.has(trimmedName.toUpperCase())) {
    errors.name = messages.nameReserved(trimmedName);
  } else {
    const duplicate = allGroups.some(
      (g, idx) => idx !== editingIndex && g.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      errors.name = messages.nameDuplicate(trimmedName);
    }
  }

  const filterErr = validateRegexPattern(candidate.filter ?? "", messages);
  if (filterErr) {
    errors.filter = messages.filterInvalid(filterErr);
  }
  const excludeErr = validateRegexPattern(candidate.excludeFilter ?? "", messages);
  if (excludeErr) {
    errors.excludeFilter = messages.excludeInvalid(excludeErr);
  }

  const needsHealthCheck = candidate.type !== "select";
  if (needsHealthCheck) {
    const rawUrl = (candidate.url ?? "").trim();
    if (!rawUrl) {
      errors.url = messages.urlRequired;
    } else {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors.url = messages.urlScheme;
        }
      } catch {
        errors.url = messages.urlInvalid;
      }
    }

    const interval = Number(candidate.interval);
    if (!Number.isInteger(interval) || interval < 30 || interval > 86400) {
      errors.interval = messages.intervalRange;
    }

    if (candidate.type === "url-test") {
      const tolerance = Number(candidate.tolerance);
      if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 2000) {
        errors.tolerance = messages.toleranceRange;
      }
    }
  }

  const hasExplicitMembers = (candidate.proxies ?? []).length > 0;
  const hasDynamicSelection =
    Boolean(candidate.includeAllProxies) ||
    Boolean((candidate.filter ?? "").trim()) ||
    (candidate.sourceIds ?? []).length > 0;

  if (!hasExplicitMembers && !hasDynamicSelection) {
    errors.members = messages.membersRequired;
  }

  if (!errors.name) {
    const cycle = detectProxyGroupCycle(candidate, allGroups, editingIndex);
    if (cycle) {
      errors.cycle = messages.cycle(cycle.join(" → "));
    }
  }

  return errors;
}

export function hasValidationErrors(errors: ProxyGroupValidationErrors): boolean {
  return Object.values(errors).some(Boolean);
}
