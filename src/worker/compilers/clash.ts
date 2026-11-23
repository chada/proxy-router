import YAML from "yaml";
import { DEFAULT_CLASH_PRESET, DEFAULT_OPENCLASH_PRESET } from "@shared/presets";
import {
  SAFE_SLUG_REGEX,
  type AggregatedProxyNode,
  type ClashClientPreset,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type RuleEntry,
  type RuleType,
} from "@shared/types";
import { compileRegexSafe } from "../engine/parsers/proxies";

const IP_NO_RESOLVE_TYPES = new Set<RuleType>(["IP-CIDR", "IP-CIDR6", "IP-ASN", "GEOIP"]);

function sanitizeCommentLine(input: string): string {
  return input.replace(/[\r\n\0]+/g, " ").trim();
}

export interface ClashRuleSetCompileOptions {
  behavior?: "classical" | "domain" | "ipcidr";
  stripProcessName?: boolean;
}

export function formatClashClassicalEntry(entry: RuleEntry): string {
  const suffix = IP_NO_RESOLVE_TYPES.has(entry.type) && entry.noResolve !== false ? ",no-resolve" : "";
  return `${entry.type},${entry.value.replace(/[\r\n\0]+/g, "")}${suffix}`;
}

export function compileClashRuleSetYaml(
  payload: CompiledRuleSetPayload,
  options: ClashRuleSetCompileOptions = {}
): string {
  const behavior = options.behavior ?? "classical";
  const stripProcess = options.stripProcessName ?? false;

  const lines: string[] = [];
  for (const entry of payload.entries) {
    if (stripProcess && entry.type === "PROCESS-NAME") continue;

    if (behavior === "domain") {
      if (entry.type === "DOMAIN") {
        lines.push(entry.value.replace(/[\r\n\0]+/g, ""));
      } else if (entry.type === "DOMAIN-SUFFIX") {
        lines.push(`+.${entry.value.replace(/[\r\n\0]+/g, "")}`);
      }
    } else if (behavior === "ipcidr") {
      if (entry.type === "IP-CIDR" || entry.type === "IP-CIDR6") {
        lines.push(entry.value.replace(/[\r\n\0]+/g, ""));
      }
    } else {
      lines.push(formatClashClassicalEntry(entry));
    }
  }

  const header = [
    `# Proxy Router RuleSet: ${sanitizeCommentLine(payload.name)} (${sanitizeCommentLine(payload.slug)})`,
    payload.description ? `# ${sanitizeCommentLine(payload.description)}` : null,
    `# Behavior: ${behavior} | Rules: ${lines.length} | Updated: ${sanitizeCommentLine(payload.updatedAt)}`,
  ]
    .filter(Boolean)
    .join("\n");

  return `${header}\n${YAML.stringify({ payload: lines }, { lineWidth: 0 })}`;
}

export interface DecryptedSubscriptionProvider {
  id: string;
  name: string;
  url: string;
  interval: number;
  healthCheckUrl: string;
  prefix: string;
}

export interface ClashCompileInput {
  profileName: string;
  targetClient: "clash" | "openclash";
  baseUrl: string;
  finalPolicy: string;
  preset?: Partial<ClashClientPreset>;
  subscriptionProviders: DecryptedSubscriptionProvider[];
  staticProxies: ClashProxyNode[];
  /** Unified aggregated nodes across all attached subscription & static sources */
  aggregatedProxies?: AggregatedProxyNode[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>;
}

const DEFAULT_FAKE_IP_FILTER = [
  "*.lan",
  "*.local",
  "*.localdomain",
  "localhost.ptlogin2.qq.com",
  "dns.msftncsi.com",
  "www.msftncsi.com",
  "www.msftconnecttest.com",
  "+.stun.*.*",
  "+.stun.*.*.*",
  "time.*.com",
  "time.*.gov",
  "time.*.apple.com",
  "ntp.*.com",
  "+.pool.ntp.org",
  "mesu.apple.com",
  "swscan.apple.com",
  "swquery.apple.com",
  "swdownload.apple.com",
  "swcdn.apple.com",
  "swdist.apple.com",
  "lens.l.google.com",
];

function sanitizeProviderKey(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^\w\u4e00-\u9fa5-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "provider";
}

function matchesCompiledRegexes(
  name: string,
  incRe: RegExp | null,
  excRe: RegExp | null
): boolean {
  const safeName = name.slice(0, 200);
  if (incRe && !incRe.test(safeName)) return false;
  if (excRe && excRe.test(safeName)) return false;
  return true;
}

export function resolveMatchedNodesForGroup(
  group: ProxyGroupConfig,
  pool: AggregatedProxyNode[]
): string[] {
  const hasSourceScope = Boolean(group.sourceIds && group.sourceIds.length > 0);
  const shouldIncludePool =
    group.includeAllProxies ||
    Boolean(group.filter) ||
    hasSourceScope ||
    group.type !== "select";

  if (!shouldIncludePool) return [];

  // Hoist regex compilation outside the node loop to avoid O(N*M) recompilation
  const incRe = compileRegexSafe(group.filter);
  const excRe = compileRegexSafe(group.excludeFilter);

  const matched: string[] = [];
  for (const item of pool) {
    if (hasSourceScope && !group.sourceIds!.includes(item.sourceId)) continue;
    if (matchesCompiledRegexes(item.node.name, incRe, excRe)) {
      matched.push(item.node.name);
    }
  }
  return matched;
}

export function compileClashConfig(input: ClashCompileInput): string {
  const baseDefaults =
    input.targetClient === "openclash" ? DEFAULT_OPENCLASH_PRESET : DEFAULT_CLASH_PRESET;
  const preset: ClashClientPreset = { ...baseDefaults, ...(input.preset ?? {}) };
  const isMinimalOpenClash = preset.mode === "openclash-minimal";
  const isOpenClash = input.targetClient === "openclash" || preset.mode.startsWith("openclash");

  const aggregatedPool: AggregatedProxyNode[] =
    input.aggregatedProxies ??
    input.staticProxies.map((node) => ({
      node,
      sourceId: "static",
      sourceName: "static",
      sourceKind: "static",
    }));

  // Use merged inline proxies when requested AND we have synced/static nodes (otherwise gracefully fallback to providers)
  const useMergedMode =
    preset.proxyDelivery !== "providers" &&
    (aggregatedPool.length > 0 || input.subscriptionProviders.length === 0);

  const doc: Record<string, unknown> = {};

  if (!isMinimalOpenClash) {
    doc["mixed-port"] = preset.mixedPort;
    doc["allow-lan"] = preset.allowLan;
    doc["bind-address"] = preset.allowLan ? "*" : "127.0.0.1";
    doc["mode"] = "rule";
    doc["log-level"] = "info";
    doc["ipv6"] = preset.ipv6;
    doc["unified-delay"] = true;
    doc["tcp-concurrent"] = true;
    doc["find-process-mode"] = isOpenClash ? "off" : "strict";
    if (preset.externalController) {
      doc["external-controller"] = preset.externalController;
      if (preset.controllerSecret) {
        doc["secret"] = preset.controllerSecret;
      }
    }
  } else {
    doc["mode"] = "rule";
    doc["ipv6"] = preset.ipv6;
    doc["unified-delay"] = true;
    doc["tcp-concurrent"] = true;
    doc["find-process-mode"] = "off";
  }

  if (preset.enableSniffer) {
    doc["sniffer"] = {
      enable: true,
      "parse-pure-ip": true,
      "override-destination": false,
      sniff: {
        HTTP: { ports: [80, "8080-8880"], "override-destination": true },
        TLS: { ports: [443, 8443] },
        QUIC: { ports: [443, 8443] },
      },
      "skip-domain": ["Mijia Cloud", "+.push.apple.com"],
    };
  }

  if (preset.enableDns && !isMinimalOpenClash) {
    const fakeIpFilters = Array.from(
      new Set([...DEFAULT_FAKE_IP_FILTER, ...(preset.extraFakeIpFilters ?? [])])
    );
    doc["dns"] = {
      enable: true,
      ipv6: preset.ipv6,
      "enhanced-mode": preset.dnsMode,
      "fake-ip-range": "198.18.0.1/16",
      "fake-ip-filter": fakeIpFilters,
      "default-nameserver": ["223.5.5.5", "119.29.29.29"],
      "proxy-server-nameserver": [
        "https://doh.pub/dns-query",
        "https://dns.alidns.com/dns-query",
      ],
      nameserver: ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
      "nameserver-policy": {
        "geosite:cn,private": ["223.5.5.5", "119.29.29.29"],
      },
    };
  }

  const providerKeyMap = new Map<string, string>();
  if (useMergedMode) {
    if (aggregatedPool.length > 0) {
      doc["proxies"] = aggregatedPool.map((item) => item.node);
    }
  } else {
    if (input.staticProxies.length > 0) {
      doc["proxies"] = input.staticProxies;
    }

    if (input.subscriptionProviders.length > 0) {
      const providersObj: Record<string, unknown> = {};
      for (const sub of input.subscriptionProviders) {
        let key = sanitizeProviderKey(sub.name);
        let suffix = 2;
        while (providersObj[key]) {
          key = `${sanitizeProviderKey(sub.name)}-${suffix++}`;
        }
        providerKeyMap.set(sub.id, key);
        providerKeyMap.set(sub.name, key);

        const entry: Record<string, unknown> = {
          type: "http",
          url: sub.url,
          interval: sub.interval || 3600,
          path: `./proxy_providers/${key}.yaml`,
          "health-check": {
            enable: true,
            url: sub.healthCheckUrl || "https://www.gstatic.com/generate_204",
            interval: 600,
          },
        };
        if (sub.prefix) {
          entry["override"] = { "additional-prefix": sub.prefix };
        }
        providersObj[key] = entry;
      }
      doc["proxy-providers"] = providersObj;
    }
  }

  const allProviderKeys = Array.from(new Set(providerKeyMap.values()));

  // Proxy groups
  const compiledGroups: Record<string, unknown>[] = [];
  for (const group of input.proxyGroups) {
    const gObj: Record<string, unknown> = {
      name: group.name,
      type: group.type,
    };

    const proxiesList = [...(group.proxies ?? [])];

    if (useMergedMode) {
      const matchedNames = resolveMatchedNodesForGroup(group, aggregatedPool);
      for (const nodeName of matchedNames) {
        if (!proxiesList.includes(nodeName)) {
          proxiesList.push(nodeName);
        }
      }

      gObj["proxies"] = proxiesList.length > 0 ? proxiesList : ["DIRECT"];
    } else {
      // Providers pass-through mode
      if (group.includeAllProxies || group.filter) {
        const incRe = compileRegexSafe(group.filter);
        const excRe = compileRegexSafe(group.excludeFilter);
        for (const staticNode of input.staticProxies) {
          if (
            matchesCompiledRegexes(staticNode.name, incRe, excRe) &&
            !proxiesList.includes(staticNode.name)
          ) {
            proxiesList.push(staticNode.name);
          }
        }
      }

      let useList: string[] = [];
      if (group.sourceIds && group.sourceIds.length > 0) {
        useList = group.sourceIds
          .map((id) => providerKeyMap.get(id))
          .filter((k): k is string => Boolean(k));
      } else if (group.useProviders && group.useProviders.length > 0) {
        useList = group.useProviders
          .map((p) => providerKeyMap.get(p) ?? p)
          .filter((p) => allProviderKeys.includes(p));
      } else if (
        allProviderKeys.length > 0 &&
        (group.includeAllProxies || Boolean(group.filter) || group.type !== "select")
      ) {
        useList = [...allProviderKeys];
      }

      if (proxiesList.length > 0) {
        gObj["proxies"] = proxiesList;
      }
      if (useList.length > 0) {
        gObj["use"] = useList;
      }
      if (proxiesList.length === 0 && useList.length === 0) {
        gObj["proxies"] = ["DIRECT"];
      }
      if (group.filter) {
        gObj["filter"] = group.filter;
      }
      if (group.excludeFilter) {
        gObj["exclude-filter"] = group.excludeFilter;
      }
    }

    if (group.type === "url-test" || group.type === "fallback" || group.type === "load-balance") {
      gObj["url"] = group.url || "https://www.gstatic.com/generate_204";
      gObj["interval"] = group.interval || 300;
      if (group.lazy !== undefined) {
        gObj["lazy"] = group.lazy;
      }
      if (group.type === "url-test") {
        gObj["tolerance"] = group.tolerance ?? 50;
      }
      if (group.type === "load-balance") {
        gObj["strategy"] = group.strategy || "consistent-hashing";
      }
    }
    if (group.hidden) {
      gObj["hidden"] = true;
    }

    compiledGroups.push(gObj);
  }
  doc["proxy-groups"] = compiledGroups;

  // Rule providers & rules
  const ruleProvidersObj: Record<string, unknown> = {};
  const rulesList: string[] = [];
  const normalizedBaseUrl = input.baseUrl.replace(/\/+$/, "");

  for (const item of input.routingRules) {
    if (!item.enabled) continue;

    if (item.kind === "ruleset" && item.ruleSetSlug) {
      const slug = item.ruleSetSlug;
      if (!SAFE_SLUG_REGEX.test(slug)) continue;
      if (preset.ruleDelivery === "rule-providers") {
        if (!ruleProvidersObj[slug]) {
          const query = preset.stripProcessName ? "?stripProcess=1" : "";
          ruleProvidersObj[slug] = {
            type: "http",
            behavior: "classical",
            format: "yaml",
            url: `${normalizedBaseUrl}/rules/clash/${encodeURIComponent(slug)}.yaml${query}`,
            path: `./ruleset/${slug}.yaml`,
            interval: 86400,
          };
        }
        rulesList.push(`RULE-SET,${slug},${item.policy}`);
      } else {
        const compiled = input.compiledRuleSets[item.ruleSetSlug];
        if (compiled) {
          for (const entry of compiled.entries) {
            if (preset.stripProcessName && entry.type === "PROCESS-NAME") continue;
            const noResolveSuffix =
              IP_NO_RESOLVE_TYPES.has(entry.type) && entry.noResolve !== false
                ? ",no-resolve"
                : "";
            rulesList.push(`${entry.type},${entry.value},${item.policy}${noResolveSuffix}`);
          }
        }
      }
    } else if (item.kind === "inline" && item.ruleType && item.value) {
      if (preset.stripProcessName && item.ruleType === "PROCESS-NAME") continue;
      const noResolveSuffix =
        item.noResolve && IP_NO_RESOLVE_TYPES.has(item.ruleType) ? ",no-resolve" : "";
      rulesList.push(`${item.ruleType},${item.value},${item.policy}${noResolveSuffix}`);
    } else if (item.kind === "geoip" && item.value) {
      const noResolveSuffix = item.noResolve !== false ? ",no-resolve" : "";
      rulesList.push(`GEOIP,${item.value.toUpperCase()},${item.policy}${noResolveSuffix}`);
    } else if (item.kind === "geosite" && item.value) {
      rulesList.push(`GEOSITE,${item.value},${item.policy}`);
    }
  }

  rulesList.push(`MATCH,${input.finalPolicy || "PROXY"}`);

  if (Object.keys(ruleProvidersObj).length > 0) {
    doc["rule-providers"] = ruleProvidersObj;
  }
  doc["rules"] = rulesList;

  const header = [
    `# Generated by Proxy Router`,
    `# Profile: ${sanitizeCommentLine(input.profileName)}`,
    `# Target: ${input.targetClient} (${preset.mode} / proxies: ${useMergedMode ? `merged ${aggregatedPool.length}` : "providers"})`,
    `# Generated at: ${new Date().toISOString()}`,
    "",
  ].join("\n");

  return header + YAML.stringify(doc, { lineWidth: 0 });
}
