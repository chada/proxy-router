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

export function validateRegexPattern(pattern: string): string | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  try {
    const cleaned = trimmed.replace(/^\(\?i\)/, "");
    const flags = trimmed.startsWith("(?i)") ? "i" : "";
    new RegExp(cleaned, flags);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "正则表达式语法无效";
  }
}

export function testNodeMatchesGroupRegex(
  nodeName: string,
  filter?: string,
  excludeFilter?: string
): boolean {
  if (filter && filter.trim()) {
    try {
      const cleaned = filter.trim().replace(/^\(\?i\)/, "");
      const flags = filter.trim().startsWith("(?i)") ? "i" : "";
      if (!new RegExp(cleaned, flags).test(nodeName)) return false;
    } catch {
      return false;
    }
  }
  if (excludeFilter && excludeFilter.trim()) {
    try {
      const cleaned = excludeFilter.trim().replace(/^\(\?i\)/, "");
      const flags = excludeFilter.trim().startsWith("(?i)") ? "i" : "";
      if (new RegExp(cleaned, flags).test(nodeName)) return false;
    } catch {
      return false;
    }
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

  // 1. Name rules
  if (!trimmedName) {
    errors.name = "请输入策略组名称（例如 AI-US、HK、Auto）。";
  } else if (trimmedName.length > 60) {
    errors.name = "策略组名称长度不能超过 60 个字符。";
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

  // 2. Regex validation
  const filterErr = validateRegexPattern(candidate.filter ?? "");
  if (filterErr) {
    errors.filter = `包含正则语法无效：${filterErr}`;
  }
  const excludeErr = validateRegexPattern(candidate.excludeFilter ?? "");
  if (excludeErr) {
    errors.excludeFilter = `排除正则语法无效：${excludeErr}`;
  }

  // 3. Health-check fields for url-test / fallback / load-balance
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

  // 4. Member completeness check
  const hasExplicitMembers = (candidate.proxies ?? []).length > 0;
  const hasDynamicSelection =
    Boolean(candidate.includeAllProxies) ||
    Boolean((candidate.filter ?? "").trim()) ||
    (candidate.sourceIds ?? []).length > 0;

  if (!hasExplicitMembers && !hasDynamicSelection) {
    errors.members =
      "请至少选择一个节点/下级策略组，或开启「自动引入全部节点」/设置订阅源与正则筛选。";
  }

  // 5. Cycle detection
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
