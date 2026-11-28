import type { CompiledRuleSetPayload, RoutingRuleItem, RuleEntry, RuleMatchResult } from "@shared/types";
import { compileSafeRegex } from "@shared/proxyGroupValidation";

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function matchIpv4Cidr(ip: string, cidr: string): boolean {
  const [net, prefixStr] = cidr.split("/");
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(net);
  if (ipInt === null || netInt === null) return false;
  const prefix = prefixStr === undefined ? 32 : Number(prefixStr);
  if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;
  const mask = (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

function normalizeQuery(raw: string): { host: string; isIpv4: boolean; isIpv6: boolean } {
  let cleaned = raw.trim().slice(0, 256);
  try {
    if (cleaned.includes("://")) {
      cleaned = new URL(cleaned).hostname;
    } else if (cleaned.includes("/") && !cleaned.match(/^\d+\.\d+\.\d+\.\d+\//)) {
      cleaned = cleaned.split("/")[0];
    }
  } catch {
    // keep cleaned
  }
  cleaned = cleaned.replace(/^\[|\]$/g, "").replace(/:\d+$/, "").toLowerCase();
  const isIpv4 = ipv4ToInt(cleaned) !== null;
  const isIpv6 = !isIpv4 && cleaned.includes(":");
  return { host: cleaned, isIpv4, isIpv6 };
}

export function matchRuleEntry(
  entry: RuleEntry,
  target: { host: string; isIpv4: boolean; isIpv6: boolean }
): boolean {
  const val = entry.value.toLowerCase();
  switch (entry.type) {
    case "DOMAIN":
      return !target.isIpv4 && !target.isIpv6 && target.host === val;
    case "DOMAIN-SUFFIX":
      return (
        !target.isIpv4 &&
        !target.isIpv6 &&
        (target.host === val || target.host.endsWith(`.${val}`))
      );
    case "DOMAIN-KEYWORD":
      return !target.isIpv4 && !target.isIpv6 && target.host.includes(val);
    case "DOMAIN-REGEX": {
      if (target.isIpv4 || target.isIpv6) return false;
      const re = compileSafeRegex(`(?i)${entry.value.replace(/^\(\?i\)/, "")}`);
      return re ? re.test(target.host) : false;
    }
    case "IP-CIDR":
      return target.isIpv4 && matchIpv4Cidr(target.host, entry.value);
    case "IP-CIDR6":
      return target.isIpv6 && target.host.startsWith(val.split("/")[0].replace(/::$/, ""));
    default:
      return false;
  }
}

export function testRuleMatch(
  rawQuery: string,
  routingRules: RoutingRuleItem[],
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>,
  finalPolicy: string
): RuleMatchResult {
  const target = normalizeQuery(rawQuery);
  if (!target.host) {
    return {
      matched: false,
      query: rawQuery,
      policy: finalPolicy,
      ruleIndex: -1,
      reason: "Enter a valid domain, URL, or IP address",
    };
  }

  for (let i = 0; i < routingRules.length; i++) {
    const item = routingRules[i];
    if (!item.enabled) continue;

    if (item.kind === "inline" && item.ruleType && item.value) {
      const matched = matchRuleEntry(
        { type: item.ruleType, value: item.value, noResolve: item.noResolve },
        target
      );
      if (matched) {
        return {
          matched: true,
          query: target.host,
          policy: item.policy,
          ruleIndex: i,
          ruleType: item.ruleType,
          ruleValue: item.value,
          comment: item.comment,
          reason: `Matched inline rule #${i + 1}: ${item.ruleType},${item.value}`,
        };
      }
    } else if (item.kind === "ruleset" && item.ruleSetSlug) {
      const compiled = compiledRuleSets[item.ruleSetSlug];
      if (!compiled) continue;
      for (const entry of compiled.entries) {
        if (matchRuleEntry(entry, target)) {
          return {
            matched: true,
            query: target.host,
            policy: item.policy,
            ruleIndex: i,
            ruleSetSlug: item.ruleSetSlug,
            ruleType: entry.type,
            ruleValue: entry.value,
            comment: item.comment,
            reason: `Matched ${entry.type},${entry.value} in rule set [${item.ruleSetSlug}]`,
          };
        }
      }
    }
  }

  return {
    matched: false,
    query: target.host,
    policy: finalPolicy,
    ruleIndex: routingRules.length,
    reason: `No preceding rule matched (excluding GEOIP rules requiring local GeoIP DB); fell back to ${finalPolicy}`,
  };
}
