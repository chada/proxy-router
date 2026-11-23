import YAML from "yaml";
import type { ParserType, RuleEntry, RuleType } from "@shared/types";
import { isSafeRegexPattern } from "@shared/proxyGroupValidation";

const KNOWN_RULE_TYPES = new Set<RuleType>([
  "DOMAIN",
  "DOMAIN-SUFFIX",
  "DOMAIN-KEYWORD",
  "DOMAIN-REGEX",
  "IP-CIDR",
  "IP-CIDR6",
  "IP-ASN",
  "GEOIP",
  "GEOSITE",
  "PROCESS-NAME",
  "DST-PORT",
]);

const IP_LIKE_TYPES = new Set<RuleType>(["IP-CIDR", "IP-CIDR6", "IP-ASN", "GEOIP"]);

const IPV4_CIDR_RE = /^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/;
const IPV6_CIDR_RE = /^[0-9a-fA-F:]+(?:\/\d{1,3})?$/;
const MAX_RULE_VALUE_LEN = 256;

function stripInlineComment(line: string): string {
  const hashIdx = line.indexOf(" #");
  if (hashIdx !== -1) return line.slice(0, hashIdx).trim();
  const slashIdx = line.indexOf(" //");
  if (slashIdx !== -1) return line.slice(0, slashIdx).trim();
  return line.trim();
}

function isSafeRuleValue(type: RuleType, value: string): boolean {
  if (!value || value.length > MAX_RULE_VALUE_LEN) return false;
  // Block CRLF / null bytes that could inject INI sections or YAML directives
  if (/[\r\n\0]/.test(value)) return false;
  // Non-regex values must never contain commas (CSV delimiter in Clash/Shadowrocket)
  if (type !== "DOMAIN-REGEX" && value.includes(",")) return false;

  switch (type) {
    case "IP-ASN":
      return /^\d{1,10}$/.test(value);
    case "DST-PORT":
      return /^\d{1,5}(?:-\d{1,5})?$/.test(value);
    case "IP-CIDR":
      return IPV4_CIDR_RE.test(value);
    case "IP-CIDR6":
      return value.includes(":") && IPV6_CIDR_RE.test(value);
    case "GEOIP":
      return /^[A-Z0-9_-]{2,16}$/i.test(value);
    case "GEOSITE":
      return /^[a-z0-9@!._-]{1,64}$/i.test(value);
    case "DOMAIN-REGEX":
      return isSafeRegexPattern(value).safe;
    default:
      return true;
  }
}

export function normalizeRuleEntry(entry: RuleEntry): RuleEntry {
  let value = entry.value.replace(/[\r\n\0]+/g, "").trim();
  if (
    entry.type === "DOMAIN" ||
    entry.type === "DOMAIN-SUFFIX" ||
    entry.type === "DOMAIN-KEYWORD"
  ) {
    value = value.toLowerCase().replace(/^\.+/, "");
  } else if (entry.type === "GEOIP" || entry.type === "GEOSITE") {
    value = value.toUpperCase();
  } else if (entry.type === "IP-CIDR" && !value.includes("/")) {
    value = `${value}/32`;
  } else if (entry.type === "IP-CIDR6" && !value.includes("/")) {
    value = `${value}/128`;
  }

  return {
    type: entry.type,
    value,
    noResolve: IP_LIKE_TYPES.has(entry.type) ? (entry.noResolve ?? true) : false,
    group: entry.group?.replace(/[\r\n\0]+/g, " "),
    source: entry.source?.replace(/[\r\n\0]+/g, " "),
  };
}

export function ruleEntryKey(type: RuleType, value: string): string {
  const normalizedValue =
    type === "DOMAIN" || type === "DOMAIN-SUFFIX" || type === "DOMAIN-KEYWORD"
      ? value.trim().toLowerCase().replace(/^\.+/, "")
      : type === "GEOIP" || type === "GEOSITE"
        ? value.trim().toUpperCase()
        : value.trim();
  return `${type}|${normalizedValue}`;
}

export function parseClassicalLine(
  rawLine: string,
  meta?: { group?: string; source?: string }
): RuleEntry | null {
  // Reject multiline strings outright to prevent YAML/INI section injection
  if (/[\r\n\0]/.test(rawLine)) return null;

  const cleaned = stripInlineComment(rawLine).replace(/^-\s*/, "").replace(/^['"]|['"]$/g, "").trim();
  if (!cleaned || cleaned.startsWith("#") || cleaned.startsWith("//") || cleaned.startsWith(";")) {
    return null;
  }

  if (cleaned.includes(",")) {
    const parts = cleaned.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return null;

    let rawType = parts[0].toUpperCase();
    if (rawType === "DEST-PORT") rawType = "DST-PORT";
    if (rawType === "HOST") rawType = "DOMAIN";
    if (rawType === "HOST-SUFFIX") rawType = "DOMAIN-SUFFIX";
    if (rawType === "HOST-KEYWORD") rawType = "DOMAIN-KEYWORD";

    if (!KNOWN_RULE_TYPES.has(rawType as RuleType)) {
      return null;
    }
    const type = rawType as RuleType;
    const value = parts[1];
    if (!isSafeRuleValue(type, value)) return null;

    const rest = parts.slice(2).map((p) => p.toLowerCase());
    const hasNoResolve = rest.includes("no-resolve");

    return normalizeRuleEntry({
      type,
      value,
      noResolve: IP_LIKE_TYPES.has(type) ? true : hasNoResolve,
      group: meta?.group,
      source: meta?.source,
    });
  }

  if (cleaned.startsWith("+.") || cleaned.startsWith(".")) {
    const domain = cleaned.replace(/^\+?\./, "");
    if (!isSafeRuleValue("DOMAIN-SUFFIX", domain)) return null;
    return normalizeRuleEntry({
      type: "DOMAIN-SUFFIX",
      value: domain,
      group: meta?.group,
      source: meta?.source,
    });
  }

  if (IPV4_CIDR_RE.test(cleaned)) {
    return normalizeRuleEntry({
      type: "IP-CIDR",
      value: cleaned,
      noResolve: true,
      group: meta?.group,
      source: meta?.source,
    });
  }

  if (cleaned.includes(":") && IPV6_CIDR_RE.test(cleaned)) {
    return normalizeRuleEntry({
      type: "IP-CIDR6",
      value: cleaned,
      noResolve: true,
      group: meta?.group,
      source: meta?.source,
    });
  }

  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleaned)) {
    return normalizeRuleEntry({
      type: "DOMAIN",
      value: cleaned,
      group: meta?.group,
      source: meta?.source,
    });
  }

  return null;
}

export function parseClashYaml(
  content: string,
  meta?: { group?: string; source?: string }
): RuleEntry[] {
  const entries: RuleEntry[] = [];
  try {
    const parsed = YAML.parse(content, { maxAliasCount: 25 }) as unknown;
    if (parsed && typeof parsed === "object" && "payload" in parsed) {
      const payload = (parsed as { payload?: unknown }).payload;
      if (Array.isArray(payload)) {
        for (const item of payload) {
          if (typeof item === "string") {
            const entry = parseClassicalLine(item, meta);
            if (entry) entries.push(entry);
          }
        }
        return entries;
      }
    }
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === "string") {
          const entry = parseClassicalLine(item, meta);
          if (entry) entries.push(entry);
        }
      }
      return entries;
    }
  } catch {
    // Fallback to line-by-line parser
  }

  return parseListText(content, meta);
}

export function parseListText(
  content: string,
  meta?: { group?: string; source?: string }
): RuleEntry[] {
  const entries: RuleEntry[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed === "payload:" || trimmed.startsWith("#")) continue;
    const entry = parseClassicalLine(trimmed, meta);
    if (entry) entries.push(entry);
  }
  return entries;
}

export function parseDomainListCommunity(
  content: string,
  meta?: { group?: string; source?: string }
): RuleEntry[] {
  const entries: RuleEntry[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const noComment = rawLine.split("#")[0]?.trim() ?? "";
    if (!noComment) continue;

    const token = noComment.split(/\s+/)[0];
    if (!token || token.startsWith("include:")) continue;

    if (token.startsWith("full:")) {
      const val = token.slice(5).trim();
      if (isSafeRuleValue("DOMAIN", val)) {
        entries.push(normalizeRuleEntry({ type: "DOMAIN", value: val, ...meta }));
      }
    } else if (token.startsWith("domain:")) {
      const val = token.slice(7).trim();
      if (isSafeRuleValue("DOMAIN-SUFFIX", val)) {
        entries.push(normalizeRuleEntry({ type: "DOMAIN-SUFFIX", value: val, ...meta }));
      }
    } else if (token.startsWith("keyword:")) {
      const val = token.slice(8).trim();
      if (isSafeRuleValue("DOMAIN-KEYWORD", val)) {
        entries.push(normalizeRuleEntry({ type: "DOMAIN-KEYWORD", value: val, ...meta }));
      }
    } else if (token.startsWith("regexp:")) {
      const val = token.slice(7).trim();
      if (isSafeRuleValue("DOMAIN-REGEX", val)) {
        entries.push(normalizeRuleEntry({ type: "DOMAIN-REGEX", value: val, ...meta }));
      }
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(token)) {
      entries.push(normalizeRuleEntry({ type: "DOMAIN-SUFFIX", value: token, ...meta }));
    }
  }
  return entries;
}

export function parseRulesByType(
  parserType: ParserType,
  content: string,
  meta?: { group?: string; source?: string }
): RuleEntry[] {
  switch (parserType) {
    case "clash-yaml":
      return parseClashYaml(content, meta);
    case "domain-list-community":
      return parseDomainListCommunity(content, meta);
    case "list":
    case "inline":
    default:
      return parseListText(content, meta);
  }
}

export interface PatchItem {
  action: "include" | "exclude";
  ruleType: RuleType;
  value: string;
  noResolve?: boolean;
}

const RULE_TYPE_SORT_ORDER: Record<RuleType, number> = {
  DOMAIN: 1,
  "DOMAIN-SUFFIX": 2,
  "DOMAIN-KEYWORD": 3,
  "DOMAIN-REGEX": 4,
  "PROCESS-NAME": 5,
  "DST-PORT": 6,
  "IP-CIDR": 7,
  "IP-CIDR6": 8,
  "IP-ASN": 9,
  GEOSITE: 10,
  GEOIP: 11,
};

export function mergeAndPatchRules(entries: RuleEntry[], patches: PatchItem[]): RuleEntry[] {
  const excludedKeys = new Set<string>();
  const includedEntries: RuleEntry[] = [];

  for (const patch of patches) {
    if (patch.action === "exclude") {
      excludedKeys.add(ruleEntryKey(patch.ruleType, patch.value));
    } else if (patch.action === "include" && isSafeRuleValue(patch.ruleType, patch.value)) {
      includedEntries.push(
        normalizeRuleEntry({
          type: patch.ruleType,
          value: patch.value,
          noResolve: patch.noResolve,
          group: "Patch",
          source: "patch",
        })
      );
    }
  }

  const deduped = new Map<string, RuleEntry>();
  for (const entry of [...entries, ...includedEntries]) {
    if (!isSafeRuleValue(entry.type, entry.value)) continue;
    const normalized = normalizeRuleEntry(entry);
    const key = ruleEntryKey(normalized.type, normalized.value);
    if (excludedKeys.has(key)) continue;
    if (!deduped.has(key)) {
      deduped.set(key, normalized);
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    const orderDiff = (RULE_TYPE_SORT_ORDER[a.type] ?? 99) - (RULE_TYPE_SORT_ORDER[b.type] ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return a.value.localeCompare(b.value);
  });
}
