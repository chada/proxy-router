import { DEFAULT_SURGE_PRESET } from "@shared/presets";
import {
  SAFE_SLUG_REGEX,
  type AggregatedProxyNode,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type RuleType,
  type SurgeClientPreset,
} from "@shared/types";
import {
  asRecord,
  collectExportedNodes,
  compileIniRuleSetList,
  formatIniRuleEntry,
  getAlpnList,
  getGrpcServiceName,
  getRealityOpts,
  getSni,
  getWsOpts,
  INI_IP_NO_RESOLVE_TYPES,
  parseBandwidthMbps,
  resolveCompiledGroupMembers,
  sanitizePolicyToken,
  sanitizeRuleToken,
  sanitizeSingleLine,
} from "./utils";

const SURGE_UNSUPPORTED_TYPES = new Set<RuleType>(["DOMAIN-REGEX", "GEOSITE"]);
const SURGE_BUILTIN_POLICIES = new Set(["PROXY", "DIRECT", "REJECT", "REJECT-TINYGIF", "REJECT-NO-DROP"]);

export function compileSurgeRuleSetList(payload: CompiledRuleSetPayload): string {
  return compileIniRuleSetList("Surge", payload, SURGE_UNSUPPORTED_TYPES);
}

/**
 * Formats a ClashProxyNode into a Surge `[Proxy]` line or standalone node-list entry.
 */
export function formatSurgeProxyLine(node: ClashProxyNode, safeName: string): string | null {
  const server = sanitizeRuleToken(node.server);
  const port = Number(node.port);
  if (!server || !Number.isFinite(port) || port <= 0) return null;

  const extras: string[] = [];
  const sni = getSni(node);
  const alpn = getAlpnList(node);
  const ws = getWsOpts(node);
  const grpcService = getGrpcServiceName(node);
  const reality = getRealityOpts(node);

  const appendCommonTls = (withTlsFlag: boolean) => {
    if (withTlsFlag && (node.tls || reality || sni)) extras.push("tls=true");
    if (sni) extras.push(`sni=${sni}`);
    if (node["skip-cert-verify"]) extras.push("skip-cert-verify=true");
    if (alpn.length > 0) extras.push(`alpn=${alpn.join(",")}`);
    if (typeof node["client-fingerprint"] === "string" && node["client-fingerprint"].trim()) {
      extras.push(`client-fingerprint=${sanitizeRuleToken(node["client-fingerprint"])}`);
    }
  };

  const appendDialerAndTfo = () => {
    if (node.tfo) extras.push("tfo=true");
    if (typeof node["dialer-proxy"] === "string" && node["dialer-proxy"].trim()) {
      extras.push(`underlying-proxy=${sanitizePolicyToken(node["dialer-proxy"])}`);
    }
  };

  const type = node.type.toLowerCase();
  if (type === "ss") {
    const cipher = sanitizeRuleToken(String(node.cipher || "aes-256-gcm"));
    const password = sanitizeRuleToken(String(node.password || ""));
    if (!password) return null;
    extras.push(`encrypt-method=${cipher}`, `password=${password}`, "udp-relay=true");
    const pluginOpts = asRecord(node["plugin-opts"]);
    if (node.plugin === "obfs" && pluginOpts) {
      if (typeof pluginOpts.mode === "string") {
        extras.push(`obfs=${sanitizeRuleToken(pluginOpts.mode)}`);
      }
      if (typeof pluginOpts.host === "string") {
        extras.push(`obfs-host=${sanitizeRuleToken(pluginOpts.host)}`);
      }
    }
    appendDialerAndTfo();
    return `${safeName} = ss, ${server}, ${port}, ${extras.join(", ")}`;
  }

  if (type === "vmess") {
    const uuid = sanitizeRuleToken(String(node.uuid || ""));
    if (!uuid) return null;
    extras.push(`username=${uuid}`, "vmess-aead=true");
    appendCommonTls(true);
    if (ws) {
      extras.push("ws=true", `ws-path=${ws.path}`);
      if (ws.host) extras.push(`ws-headers=Host:${ws.host}`);
    }
    appendDialerAndTfo();
    return `${safeName} = vmess, ${server}, ${port}, ${extras.join(", ")}`;
  }

  if (type === "vless") {
    const uuid = sanitizeRuleToken(String(node.uuid || ""));
    if (!uuid) return null;
    extras.push(`username=${uuid}`);
    if (typeof node.flow === "string" && node.flow.trim()) {
      extras.push(`flow=${sanitizeRuleToken(node.flow)}`);
    }
    appendCommonTls(Boolean(!reality));
    if (reality) {
      extras.push(`reality-public-key=${reality.publicKey}`);
      if (reality.shortId) extras.push(`reality-short-id=${reality.shortId}`);
    }
    if (ws) {
      extras.push("ws=true", `ws-path=${ws.path}`);
      if (ws.host) extras.push(`ws-headers=Host:${ws.host}`);
    } else if (grpcService !== undefined) {
      extras.push("grpc=true");
      if (grpcService) extras.push(`grpc-service-name=${grpcService}`);
    }
    appendDialerAndTfo();
    return `${safeName} = vless, ${server}, ${port}, ${extras.join(", ")}`;
  }

  if (type === "trojan") {
    const password = sanitizeRuleToken(String(node.password || ""));
    if (!password) return null;
    extras.push(`password=${password}`);
    appendCommonTls(false);
    if (ws) {
      extras.push("ws=true", `ws-path=${ws.path}`);
      if (ws.host) extras.push(`ws-headers=Host:${ws.host}`);
    }
    appendDialerAndTfo();
    return `${safeName} = trojan, ${server}, ${port}, ${extras.join(", ")}`;
  }

  if (type === "hysteria2") {
    const password = sanitizeRuleToken(String(node.password || ""));
    if (!password) return null;
    extras.push(`password=${password}`);
    appendCommonTls(false);
    const downMbps = parseBandwidthMbps(node.down);
    if (downMbps) extras.push(`download-bandwidth=${downMbps}`);
    if (node.obfs === "salamander" && typeof node["obfs-password"] === "string") {
      extras.push(`salamander-password=${sanitizeRuleToken(node["obfs-password"])}`);
    }
    appendDialerAndTfo();
    return `${safeName} = hysteria2, ${server}, ${port}, ${extras.join(", ")}`;
  }

  if (type === "tuic") {
    const uuid = typeof node.uuid === "string" ? sanitizeRuleToken(node.uuid) : "";
    const password = typeof node.password === "string" ? sanitizeRuleToken(node.password) : "";
    if (uuid) {
      extras.push(`uuid=${uuid}`);
      if (password) extras.push(`password=${password}`);
      appendCommonTls(false);
      appendDialerAndTfo();
      return `${safeName} = tuic-v5, ${server}, ${port}, ${extras.join(", ")}`;
    }
    if (password) {
      extras.push(`token=${password}`);
      appendCommonTls(false);
      appendDialerAndTfo();
      return `${safeName} = tuic, ${server}, ${port}, ${extras.join(", ")}`;
    }
    return null;
  }

  if (type === "socks5" || type === "http") {
    const scheme =
      type === "socks5" ? (node.tls ? "socks5-tls" : "socks5") : node.tls ? "https" : "http";
    const username = typeof node.username === "string" ? sanitizeRuleToken(node.username) : "";
    const password = typeof node.password === "string" ? sanitizeRuleToken(node.password) : "";
    const head = [safeName, `${scheme}`, server, String(port)];
    if (username) head.push(username, password || "");
    if (node.tls) appendCommonTls(false);
    appendDialerAndTfo();
    return `${safeName} = ${head.slice(1).join(", ")}${extras.length > 0 ? `, ${extras.join(", ")}` : ""}`;
  }

  return null;
}

export function compileSurgeProxyList(nodes: ClashProxyNode[]): {
  content: string;
  exportedCount: number;
  skippedCount: number;
} {
  const { exportedLines, skippedNodes } = collectExportedNodes(nodes, formatSurgeProxyLine);
  const header = [
    `# Proxy Router Surge Node List`,
    `# Exported: ${exportedLines.length} | Skipped: ${skippedNodes.length}`,
    "",
  ].join("\n");
  return {
    content: `${header}${exportedLines.join("\n")}\n`,
    exportedCount: exportedLines.length,
    skippedCount: skippedNodes.length,
  };
}

export interface SurgeCompileInput {
  profileName: string;
  baseUrl: string;
  updateUrl?: string;
  surgeNodesUrl?: string;
  finalPolicy: string;
  preset?: Partial<SurgeClientPreset>;
  aggregatedProxies?: AggregatedProxyNode[];
  staticProxies?: ClashProxyNode[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>;
}

function normalizeSurgePolicy(policy: string, validGroups: Set<string>): string {
  const safe = sanitizePolicyToken(policy);
  const upper = safe.toUpperCase();
  if (SURGE_BUILTIN_POLICIES.has(upper)) return upper;
  if (validGroups.has(safe)) return safe;
  return "PROXY";
}

export function compileSurgeConfig(input: SurgeCompileInput): string {
  const rawPreset = input.preset ?? {};
  const preset: SurgeClientPreset = {
    ...DEFAULT_SURGE_PRESET,
    ...rawPreset,
    ruleDelivery: rawPreset.ruleDelivery === "inline" ? "inline" : "rule-set",
    proxyDelivery: rawPreset.proxyDelivery === "policy-path" ? "policy-path" : "inline",
  };
  const normalizedBaseUrl = sanitizeSingleLine(input.baseUrl).replace(/\/+$/, "");

  const pool: AggregatedProxyNode[] =
    input.aggregatedProxies ??
    (input.staticProxies ?? []).map((node) => ({
      node,
      sourceId: "static",
      sourceName: "static",
      sourceKind: "static",
    }));

  const { exportedMap, exportedLines, skippedNodes } = collectExportedNodes(
    pool.map((item) => item.node),
    formatSurgeProxyLine
  );

  const sections: string[] = [];
  const preamble: string[] = [];
  if (preset.includeManagedConfig && input.updateUrl) {
    preamble.push(
      `#!MANAGED-CONFIG ${sanitizeSingleLine(input.updateUrl)} interval=${Number(preset.managedInterval || 86400)} strict=false`
    );
  }
  preamble.push(
    `# Generated by Proxy Router`,
    `# Profile: ${sanitizeSingleLine(input.profileName)}`,
    `# Target: Surge (${preset.proxyDelivery} / ${preset.ruleDelivery})`,
    `# Generated at: ${new Date().toISOString()}`
  );
  sections.push(preamble.join("\n"));

  const generalLines = [
    "[General]",
    "loglevel = notify",
    `ipv6 = ${Boolean(preset.ipv6)}`,
    `dns-server = ${sanitizeSingleLine(preset.dnsServer)}`,
  ];
  if (preset.dohServer.trim()) {
    generalLines.push(`encrypted-dns-server = ${sanitizeSingleLine(preset.dohServer)}`);
  }
  generalLines.push(
    `skip-proxy = ${sanitizeSingleLine(preset.skipProxy)}`,
    "proxy-test-url = http://www.gstatic.com/generate_204",
    "internet-test-url = http://connectivitycheck.platform.hicloud.com/generate_204",
    "test-timeout = 5",
    "exclude-simple-hostnames = true",
    "show-error-page-for-reject = true"
  );
  sections.push(generalLines.join("\n"));

  if (preset.proxyDelivery === "inline") {
    const proxySection = ["[Proxy]"];
    if (exportedLines.length > 0) {
      proxySection.push(...exportedLines);
    } else {
      proxySection.push("# No proxy nodes configured yet");
    }
    for (const skipped of skippedNodes) {
      proxySection.push(
        `# Skipped ${sanitizeSingleLine(skipped.name)} (${skipped.type})`
      );
    }
    sections.push(proxySection.join("\n"));
  }

  const validGroupNames = new Set(
    input.proxyGroups.map((g) => sanitizePolicyToken(g.name)).filter(Boolean)
  );

  if (input.proxyGroups.length > 0) {
    const groupLines = ["[Proxy Group]"];
    for (const group of input.proxyGroups) {
      const safeName = sanitizePolicyToken(group.name);
      if (!safeName) continue;

      const params: string[] = [group.type];
      if (preset.proxyDelivery === "policy-path" && input.surgeNodesUrl) {
        const explicitNonNodeMembers = (group.proxies ?? [])
          .filter((m) => !exportedMap.has(m))
          .map((m) => sanitizePolicyToken(m))
          .filter(Boolean);
        params.push(...explicitNonNodeMembers);
        if (group.filter || group.includeAllProxies || group.type !== "select") {
          params.push(`policy-path=${sanitizeRuleToken(input.surgeNodesUrl)}`);
        }
        if (group.filter) {
          params.push(`policy-regex-filter=${sanitizeRuleToken(group.filter)}`);
        }
        if (explicitNonNodeMembers.length === 0 && !group.filter && !group.includeAllProxies && group.type === "select") {
          params.push("DIRECT");
        }
      } else {
        const members = resolveCompiledGroupMembers(group, pool, exportedMap, validGroupNames, {
          directToken: "DIRECT",
          includeReject: true,
        });
        params.push(...members);
      }

      if (group.type === "url-test" || group.type === "fallback" || group.type === "load-balance") {
        params.push(`url=${sanitizeRuleToken(group.url || "http://www.gstatic.com/generate_204")}`);
        params.push(`interval=${Number(group.interval || 300)}`);
        if (group.type === "url-test" && group.tolerance !== undefined) {
          params.push(`tolerance=${Number(group.tolerance)}`);
        }
        if (group.type === "load-balance" && group.strategy !== "round-robin") {
          params.push("persistent=true");
        }
      }
      if (group.hidden) {
        params.push("hidden=true");
      }

      groupLines.push(`${safeName} = ${params.join(", ")}`);
    }
    sections.push(groupLines.join("\n"));
  }

  const ruleLines = ["[Rule]"];
  for (const item of input.routingRules) {
    if (!item.enabled) continue;
    const policy = normalizeSurgePolicy(item.policy, validGroupNames);
    if (item.comment) {
      ruleLines.push(`# ${sanitizeSingleLine(item.comment)}`);
    }

    if (item.kind === "ruleset" && item.ruleSetSlug) {
      if (!SAFE_SLUG_REGEX.test(item.ruleSetSlug)) continue;
      if (preset.ruleDelivery === "inline") {
        const compiled = input.compiledRuleSets[item.ruleSetSlug];
        if (compiled) {
          for (const entry of compiled.entries) {
            const formatted = formatIniRuleEntry(entry, SURGE_UNSUPPORTED_TYPES);
            if (!formatted) continue;
            const parts = formatted.split(",");
            if (parts.length >= 2) {
              const noResolvePart = parts[2] ? `,${parts[2]}` : "";
              ruleLines.push(`${parts[0]},${parts[1]},${policy}${noResolvePart}`);
            }
          }
        }
      } else {
        const listUrl = `${normalizedBaseUrl}/rules/surge/${encodeURIComponent(item.ruleSetSlug)}.list`;
        ruleLines.push(`RULE-SET,${listUrl},${policy}`);
      }
    } else if (item.kind === "inline" && item.ruleType && item.value) {
      if (SURGE_UNSUPPORTED_TYPES.has(item.ruleType)) continue;
      const mappedType = item.ruleType === "DST-PORT" ? "DEST-PORT" : item.ruleType;
      const safeVal = sanitizeRuleToken(item.value);
      if (!safeVal) continue;
      const noResolve =
        item.noResolve && INI_IP_NO_RESOLVE_TYPES.has(item.ruleType) ? ",no-resolve" : "";
      ruleLines.push(`${mappedType},${safeVal},${policy}${noResolve}`);
    } else if (item.kind === "geoip" && item.value) {
      const safeGeo = sanitizeRuleToken(item.value).toUpperCase();
      if (!safeGeo) continue;
      const noResolve = item.noResolve !== false ? ",no-resolve" : "";
      ruleLines.push(`GEOIP,${safeGeo},${policy}${noResolve}`);
    } else if (item.kind === "geosite" && item.value) {
      ruleLines.push(
        `# Skipped GEOSITE,${sanitizeSingleLine(item.value)} (not natively supported by Surge)`
      );
    }
  }

  const finalPolicy = normalizeSurgePolicy(input.finalPolicy || "PROXY", validGroupNames);
  ruleLines.push(`FINAL,${finalPolicy},dns-failed`);
  sections.push(ruleLines.join("\n"));

  sections.push(["[Host]", "*.localhost = 127.0.0.1"].join("\n"));

  if (preset.mitmEnabled) {
    sections.push(["[MITM]", "skip-server-cert-verify = true", "hostname ="].join("\n"));
  }

  return `${sections.join("\n\n")}\n`;
}
