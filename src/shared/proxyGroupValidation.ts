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

/**
 * Checks that a regex pattern is bounded and free of common catastrophic backtracking
 * (ReDoS) constructs: nested quantifiers, backreferences, and lookarounds.
 */
export function isSafeRegexPattern(pattern: string): { safe: boolean; reason?: string } {
  const trimmed = pattern.trim();
  if (!trimmed) return { safe: true };
  if (trimmed.length > MAX_REGEX_LENGTH) {
    return { safe: false, reason: `正则表达式长度不能超过 ${MAX_REGEX_LENGTH} 个字符` };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { safe: false, reason: "正则表达式不能包含换行符或空字符" };
  }

  const body = trimmed.replace(/^\(\?i\)/, "");

  // Reject backreferences (\1 .. \9)
  if (/\\[1-9]/.test(body)) {
    return { safe: false, reason: "出于安全考虑不支持正则反向引用 (\\1-\\9)" };
  }
  // Reject lookarounds ((?=...), (?!...), (?<=...), (?<!...))
  if (/\(\?[=!<]/.test(body)) {
    return { safe: false, reason: "出于安全考虑不支持正则零宽断言" };
  }
  // Reject nested quantifiers such as (a+)+, (.*)*, (\w+){2,}, (a|aa)+
  if (/\([^)]*(?:[+*]|\{\d+,\d*\})[^)]*\)\s*(?:[+*?]|\{\d+,?\d*\})/.test(body)) {
    return { safe: false, reason: "检测到可能导致 ReDoS 的嵌套量词，请简化表达式" };
  }
  // Reject adjacent quantifiers like ++, **, +*
  if (/[+*]{2,}/.test(body)) {
    return { safe: false, reason: "检测到连续量词，请简化正则表达式" };
  }

  try {
    const flags = trimmed.startsWith("(?i)") ? "i" : "";
    new RegExp(body, flags);
    return { safe: true };
  } catch (err) {
    return { safe: false, reason: err instanceof Error ? err.message : "正则表达式语法无效" };
  }
}

export function validateRegexPattern(pattern: string): string | null {
  const res = isSafeRegexPattern(pattern);
  return res.safe ? null : res.reason || "正则表达式无效";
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
 * Detects circular references in a Clash/Shadowrocket proxy-group dependency graph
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
 * Protocol-aware validator for Clash/Mihomo & Shadowrocket proxy groups.
 */
export function validateProxyGroup(
  candidate: ProxyGroupConfig,
  allGroups: ProxyGroupConfig[],
  editingIndex: number | null
): ProxyGroupValidationErrors {
  const errors: ProxyGroupValidationErrors = {};
  const trimmedName = candidate.name.trim();

  if (!trimmedName) {
    errors.name = "请输入策略组名称（例如 AI-US、HK、Auto）。";
  } else if (trimmedName.length > 60) {
    errors.name = "策略组名称长度不能超过 60 个字符。";
  } else if (/[\r\n\0]/.test(trimmedName)) {
    errors.name = "策略组名称不能包含换行符或控制字符。";
  } else if (trimmedName.includes(",")) {
    errors.name = "策略组名称不能包含英文逗号 (,)，否则会破坏 Clash/Shadowrocket 规则语法。";
  } else if (RESERVED_GROUP_NAMES.has(trimmedName.toUpperCase())) {
    errors.name = `"${trimmedName}" 是客户端内置保留策略名，请更换其他名称。`;
  } else {
    const duplicate = allGroups.some(
      (g, idx) => idx !== editingIndex && g.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      errors.name = `已存在同名策略组 "${trimmedName}"，请使用唯一名称。`;
    }
  }

  const filterErr = validateRegexPattern(candidate.filter ?? "");
  if (filterErr) {
    errors.filter = `包含正则无效：${filterErr}`;
  }
  const excludeErr = validateRegexPattern(candidate.excludeFilter ?? "");
  if (excludeErr) {
    errors.excludeFilter = `排除正则无效：${excludeErr}`;
  }

  const needsHealthCheck = candidate.type !== "select";
  if (needsHealthCheck) {
    const rawUrl = (candidate.url ?? "").trim();
    if (!rawUrl) {
      errors.url = "自动测速/故障转移/负载均衡模式必须填写测速 URL。";
    } else {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors.url = "测速 URL 必须以 http:// 或 https:// 开头。";
        }
      } catch {
        errors.url = "请输入有效的 HTTP(S) 测速地址（例如 https://www.gstatic.com/generate_204）。";
      }
    }

    const interval = Number(candidate.interval);
    if (!Number.isInteger(interval) || interval < 30 || interval > 86400) {
      errors.interval = "测速间隔必须为 30 至 86400 秒之间的整数。";
    }

    if (candidate.type === "url-test") {
      const tolerance = Number(candidate.tolerance);
      if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 2000) {
        errors.tolerance = "切换容差必须为 0 至 2000 毫秒之间的整数。";
      }
    }
  }

  const hasExplicitMembers = (candidate.proxies ?? []).length > 0;
  const hasDynamicSelection =
    Boolean(candidate.includeAllProxies) ||
    Boolean((candidate.filter ?? "").trim()) ||
    (candidate.sourceIds ?? []).length > 0;

  if (!hasExplicitMembers && !hasDynamicSelection) {
    errors.members =
      "请至少选择一个节点/下级策略组，或开启「自动引入全部节点」/设置订阅源与正则筛选。";
  }

  if (!errors.name) {
    const cycle = detectProxyGroupCycle(candidate, allGroups, editingIndex);
    if (cycle) {
      errors.cycle = `检测到策略组循环引用：${cycle.join(" → ")}，会导致 Clash/OpenClash 启动报错，请移除循环依赖。`;
    }
  }

  return errors;
}

export function hasValidationErrors(errors: ProxyGroupValidationErrors): boolean {
  return Object.values(errors).some(Boolean);
}
