import { DEFAULT_LOON_PRESET } from "@shared/presets";
import {
  SAFE_SLUG_REGEX,
  type AggregatedProxyNode,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type LoonClientPreset,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type RuleType,
} from "@shared/types";
import {
  asRecord,
  collectExportedNodes,
  compileIniRuleSetList,
  escapeQuotedString,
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

const LOON_UNSUPPORTED_TYPES = new Set<RuleType>(["DOMAIN-REGEX", "PROCESS-NAME", "GEOSITE"]);
const LOON_BUILTIN_POLICIES = new Set(["PROXY", "DIRECT", "REJECT", "REJECT-NO-DROP"]);

export function compileLoonRuleSetList(payload: CompiledRuleSetPayload): string {
  return compileIniRuleSetList("Loon", payload, LOON_UNSUPPORTED_TYPES);
}

/**
 * Converts a normalized ClashProxyNode into a Loon `[Proxy]` configuration line.
 */
export function formatLoonProxyLine(node: ClashProxyNode, safeName: string): string | null {
  const server = sanitizeRuleToken(node.server);
  const port = Number(node.port);
  if (!server || !Number.isFinite(port) || port <= 0) return null;

  const extras: string[] = [];
  const sni = getSni(node);
  const alpn = getAlpnList(node);
  const ws = getWsOpts(node);
  const grpcService = getGrpcServiceName(node);
  const reality = getRealityOpts(node);

  const appendTlsParams = (withOverTls: boolean) => {
    if (withOverTls && (node.tls || reality || sni)) extras.push("over-tls=true");
    if (sni) extras.push(`sni=${sni}`);
    if (node["skip-cert-verify"]) extras.push("skip-cert-verify=true");
    if (alpn.length > 0) extras.push(`alpn="${escapeQuotedString(alpn.join(","))}"`);
  };

  extras.push(node.udp === false ? "udp=false" : "udp=true");
  if (node.tfo) extras.push("fast-open=true");

  const type = node.type.toLowerCase();
  if (type === "ss") {
    const cipher = sanitizeRuleToken(String(node.cipher || "aes-256-gcm"));
    const password = escapeQuotedString(String(node.password || ""));
    if (!password) return null;
    const pluginOpts = asRecord(node["plugin-opts"]);
    if (node.plugin === "obfs" && pluginOpts) {
      if (typeof pluginOpts.mode === "string") {
        extras.push(`obfs-name=${sanitizeRuleToken(pluginOpts.mode)}`);
      }
      if (typeof pluginOpts.host === "string") {
        extras.push(`obfs-host=${sanitizeRuleToken(pluginOpts.host)}`);
      }
    }
    return `${safeName} = Shadowsocks, ${server}, ${port}, ${cipher}, "${password}", ${extras.join(", ")}`;
  }

  if (type === "vmess") {
    const uuid = escapeQuotedString(String(node.uuid || ""));
    const cipher = sanitizeRuleToken(String(node.cipher || "auto"));
    if (!uuid) return null;
    extras.push(`alterId=${Number(node.alterId || 0)}`);
    appendTlsParams(true);
    if (ws) {
      extras.push("transport=ws", `path=${ws.path}`);
      if (ws.host) extras.push(`host=${ws.host}`);
    } else {
      extras.push("transport=tcp");
    }
    return `${safeName} = VMess, ${server}, ${port}, ${cipher}, "${uuid}", ${extras.join(", ")}`;
  }

  if (type === "vless") {
    const uuid = escapeQuotedString(String(node.uuid || ""));
    if (!uuid) return null;
    if (typeof node.flow === "string" && node.flow.trim()) {
      extras.push(`flow=${sanitizeRuleToken(node.flow)}`);
    }
    if (reality) {
      extras.push(`public-key="${escapeQuotedString(reality.publicKey)}"`);
      if (reality.shortId) extras.push(`short-id="${escapeQuotedString(reality.shortId)}"`);
    }
    if (typeof node["client-fingerprint"] === "string" && node["client-fingerprint"].trim()) {
      extras.push(`fingerprint=${sanitizeRuleToken(node["client-fingerprint"])}`);
    }
    appendTlsParams(true);
    if (ws) {
      extras.push("transport=ws", `path=${ws.path}`);
      if (ws.host) extras.push(`host=${ws.host}`);
    } else if (grpcService !== undefined) {
      extras.push("transport=grpc");
      if (grpcService) extras.push(`service-name=${grpcService}`);
    } else {
      extras.push("transport=tcp");
    }
    return `${safeName} = VLESS, ${server}, ${port}, "${uuid}", ${extras.join(", ")}`;
  }

  if (type === "trojan") {
    const password = escapeQuotedString(String(node.password || ""));
    if (!password) return null;
    appendTlsParams(false);
    if (ws) {
      extras.push("transport=ws", `path=${ws.path}`);
      if (ws.host) extras.push(`host=${ws.host}`);
    } else {
      extras.push("transport=tcp");
    }
    return `${safeName} = Trojan, ${server}, ${port}, "${password}", ${extras.join(", ")}`;
  }

  if (type === "hysteria2") {
    const password = escapeQuotedString(String(node.password || ""));
    if (!password) return null;
    appendTlsParams(false);
    const downMbps = parseBandwidthMbps(node.down);
    if (downMbps) extras.push(`download-bandwidth=${downMbps}`);
    if (node.obfs === "salamander" && typeof node["obfs-password"] === "string") {
      extras.push(`salamander-password="${escapeQuotedString(node["obfs-password"])}"`);
    }
    return `${safeName} = Hysteria2, ${server}, ${port}, "${password}", ${extras.join(", ")}`;
  }

  if (type === "tuic") {
    const uuid = escapeQuotedString(String(node.uuid || ""));
    const password = escapeQuotedString(String(node.password || ""));
    if (!uuid) return null;
    appendTlsParams(false);
    if (typeof node["congestion-controller"] === "string") {
      extras.push(`congestion-controller=${sanitizeRuleToken(node["congestion-controller"])}`);
    }
    return `${safeName} = TUIC, ${server}, ${port}, "${uuid}", "${password}", ${extras.join(", ")}`;
  }

  if (type === "socks5") {
    const username = typeof node.username === "string" ? escapeQuotedString(node.username) : "";
    const password = typeof node.password === "string" ? escapeQuotedString(node.password) : "";
    appendTlsParams(true);
    const creds = username ? `, "${username}", "${password}"` : "";
    return `${safeName} = socks5, ${server}, ${port}${creds}, ${extras.join(", ")}`;
  }

  if (type === "http") {
    const scheme = node.tls ? "https" : "http";
    const username = typeof node.username === "string" ? escapeQuotedString(node.username) : "";
    const password = typeof node.password === "string" ? escapeQuotedString(node.password) : "";
    if (node.tls) appendTlsParams(false);
    const creds = username ? `, "${username}", "${password}"` : "";
    return `${safeName} = ${scheme}, ${server}, ${port}${creds}, ${extras.join(", ")}`;
  }

  return null;
}

export interface LoonCompileInput {
  profileName: string;
  baseUrl: string;
  nodesSubscriptionUrl?: string;
  finalPolicy: string;
  preset?: Partial<LoonClientPreset>;
  aggregatedProxies?: AggregatedProxyNode[];
  staticProxies?: ClashProxyNode[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>;
}

function normalizeLoonPolicy(policy: string, validGroups: Set<string>): string {
  const safe = sanitizePolicyToken(policy);
  const upper = safe.toUpperCase();
  if (LOON_BUILTIN_POLICIES.has(upper)) return upper;
  if (validGroups.has(safe)) return safe;
  return "PROXY";
}

export function compileLoonConfig(input: LoonCompileInput): string {
  const rawPreset = input.preset ?? {};
  const preset: LoonClientPreset = {
    ...DEFAULT_LOON_PRESET,
    ...rawPreset,
    ruleDelivery: rawPreset.ruleDelivery === "inline" ? "inline" : "remote-rule",
    proxyDelivery: rawPreset.proxyDelivery === "remote-proxy" ? "remote-proxy" : "inline",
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
    formatLoonProxyLine
  );

  const sections: string[] = [];
  sections.push(
    [
      `# Generated by Proxy Router`,
      `# Profile: ${sanitizeSingleLine(input.profileName)}`,
      `# Target: Loon (${preset.proxyDelivery} / ${preset.ruleDelivery})`,
      `# Generated at: ${new Date().toISOString()}`,
    ].join("\n")
  );

  const generalLines = [
    "[General]",
    `ipv6 = ${Boolean(preset.ipv6)}`,
    `dns-server = ${sanitizeSingleLine(preset.dnsServer)}`,
  ];
  if (preset.dohServer.trim()) {
    generalLines.push(`doh-server = ${sanitizeSingleLine(preset.dohServer)}`);
  }
  generalLines.push(
    `skip-proxy = ${sanitizeSingleLine(preset.skipProxy)}`,
    "proxy-test-url = http://www.gstatic.com/generate_204",
    "test-timeout = 3",
    "allow-wifi-access = false"
  );
  sections.push(generalLines.join("\n"));

  const validGroupNames = new Set(
    input.proxyGroups.map((g) => sanitizePolicyToken(g.name)).filter(Boolean)
  );

  if (preset.proxyDelivery === "inline") {
    const proxySection = ["[Proxy]"];
    if (exportedLines.length > 0) {
      proxySection.push(...exportedLines);
    } else {
      proxySection.push("# No proxy nodes configured yet");
    }
    for (const skipped of skippedNodes) {
      proxySection.push(`# Skipped ${sanitizeSingleLine(skipped.name)} (${skipped.type})`);
    }
    sections.push(proxySection.join("\n"));
  } else if (input.nodesSubscriptionUrl) {
    sections.push(
      [
        "[Remote Proxy]",
        `UnifiedNodes = ${sanitizeSingleLine(input.nodesSubscriptionUrl)}, parser-enable = true, udp = true, enabled = true`,
      ].join("\n")
    );

    const filterLines: string[] = [];
    for (const group of input.proxyGroups) {
      if (group.filter) {
        const safeName = sanitizePolicyToken(group.name);
        filterLines.push(
          `Filter_${safeName} = NameRegex, UnifiedNodes, FilterKey = "${escapeQuotedString(group.filter)}"`
        );
      }
    }
    if (filterLines.length > 0) {
      sections.push(["[Remote Filter]", ...filterLines].join("\n"));
    }
  }

  if (input.proxyGroups.length > 0) {
    const groupLines = ["[Proxy Group]"];
    for (const group of input.proxyGroups) {
      const safeName = sanitizePolicyToken(group.name);
      if (!safeName) continue;

      const params: string[] = [group.type];
      if (preset.proxyDelivery === "remote-proxy" && input.nodesSubscriptionUrl) {
        const explicitNonNodeMembers = (group.proxies ?? [])
          .filter((m) => !exportedMap.has(m))
          .map((m) => sanitizePolicyToken(m))
          .filter(Boolean);
        params.push(...explicitNonNodeMembers);
        if (group.filter) {
          params.push(`Filter_${safeName}`);
        } else if (group.includeAllProxies || group.type !== "select") {
          params.push("UnifiedNodes");
        } else if (explicitNonNodeMembers.length === 0) {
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
        params.push(`url = ${sanitizeRuleToken(group.url || "http://www.gstatic.com/generate_204")}`);
        params.push(`interval = ${Number(group.interval || 300)}`);
        if (group.type === "url-test" && group.tolerance !== undefined) {
          params.push(`tolerance = ${Number(group.tolerance)}`);
        }
        if (group.type === "load-balance") {
          params.push(
            `algorithm = ${group.strategy === "round-robin" ? "round-robin" : "pcc"}`
          );
        }
      }

      groupLines.push(`${safeName} = ${params.join(", ")}`);
    }
    sections.push(groupLines.join("\n"));
  }

  const remoteRuleLines: string[] = [];
  const localRuleLines: string[] = ["[Rule]"];

  for (const item of input.routingRules) {
    if (!item.enabled) continue;
    const policy = normalizeLoonPolicy(item.policy, validGroupNames);

    if (item.kind === "ruleset" && item.ruleSetSlug) {
      if (!SAFE_SLUG_REGEX.test(item.ruleSetSlug)) continue;
      if (preset.ruleDelivery === "inline") {
        if (item.comment) localRuleLines.push(`# ${sanitizeSingleLine(item.comment)}`);
        const compiled = input.compiledRuleSets[item.ruleSetSlug];
        if (compiled) {
          for (const entry of compiled.entries) {
            const formatted = formatIniRuleEntry(entry, LOON_UNSUPPORTED_TYPES);
            if (!formatted) continue;
            const parts = formatted.split(",");
            if (parts.length >= 2) {
              const noResolvePart = parts[2] ? `,${parts[2]}` : "";
              localRuleLines.push(`${parts[0]},${parts[1]},${policy}${noResolvePart}`);
            }
          }
        }
      } else {
        const listUrl = `${normalizedBaseUrl}/rules/loon/${encodeURIComponent(item.ruleSetSlug)}.list`;
        remoteRuleLines.push(
          `${listUrl}, policy = ${policy}, tag = ${sanitizeRuleToken(item.ruleSetSlug)}, enabled = true`
        );
      }
    } else if (item.kind === "inline" && item.ruleType && item.value) {
      if (LOON_UNSUPPORTED_TYPES.has(item.ruleType)) continue;
      if (item.comment) localRuleLines.push(`# ${sanitizeSingleLine(item.comment)}`);
      const mappedType = item.ruleType === "DST-PORT" ? "DEST-PORT" : item.ruleType;
      const safeVal = sanitizeRuleToken(item.value);
      if (!safeVal) continue;
      const noResolve =
        item.noResolve && INI_IP_NO_RESOLVE_TYPES.has(item.ruleType) ? ",no-resolve" : "";
      localRuleLines.push(`${mappedType},${safeVal},${policy}${noResolve}`);
    } else if (item.kind === "geoip" && item.value) {
      if (item.comment) localRuleLines.push(`# ${sanitizeSingleLine(item.comment)}`);
      const safeGeo = sanitizeRuleToken(item.value).toUpperCase();
      if (!safeGeo) continue;
      const noResolve = item.noResolve !== false ? ",no-resolve" : "";
      localRuleLines.push(`GEOIP,${safeGeo},${policy}${noResolve}`);
    } else if (item.kind === "geosite" && item.value) {
      localRuleLines.push(
        `# Skipped GEOSITE,${sanitizeSingleLine(item.value)} (not natively supported by Loon)`
      );
    }
  }

  if (remoteRuleLines.length > 0) {
    sections.push(["[Remote Rule]", ...remoteRuleLines].join("\n"));
  }

  const finalPolicy = normalizeLoonPolicy(input.finalPolicy || "PROXY", validGroupNames);
  localRuleLines.push(`FINAL,${finalPolicy}`);
  sections.push(localRuleLines.join("\n"));

  sections.push(["[Host]", "localhost = 127.0.0.1"].join("\n"));

  if (preset.mitmEnabled) {
    sections.push(["[MITM]", "enable = true", "hostname ="].join("\n"));
  }

  return `${sections.join("\n\n")}\n`;
}
