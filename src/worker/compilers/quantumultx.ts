import { DEFAULT_QUANTUMULTX_PRESET } from "@shared/presets";
import {
  SAFE_SLUG_REGEX,
  type AggregatedProxyNode,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type ProxyGroupConfig,
  type QuantumultXClientPreset,
  type RoutingRuleItem,
  type RuleType,
} from "@shared/types";
import {
  asRecord,
  collectExportedNodes,
  formatRuleListHeader,
  getRealityOpts,
  getSni,
  getWsOpts,
  resolveCompiledGroupMembers,
  sanitizePolicyToken,
  sanitizeRuleToken,
  sanitizeSingleLine,
} from "./utils";

const QX_RULE_TYPE_MAP: Partial<Record<RuleType, string>> = {
  DOMAIN: "host",
  "DOMAIN-SUFFIX": "host-suffix",
  "DOMAIN-KEYWORD": "host-keyword",
  "IP-CIDR": "ip-cidr",
  "IP-CIDR6": "ip6-cidr",
  "IP-ASN": "ip-asn",
  GEOIP: "geoip",
};

function mapQxPolicyName(policy: string, validGroups: Set<string>): string {
  const safe = sanitizePolicyToken(policy);
  const upper = safe.toUpperCase();
  if (upper === "DIRECT") return "direct";
  if (upper === "REJECT" || upper === "REJECT-TINYGIF" || upper === "REJECT-NO-DROP") {
    return "reject";
  }
  if (upper === "PROXY") return validGroups.has("PROXY") ? "PROXY" : "proxy";
  if (validGroups.has(safe)) return safe;
  return validGroups.has("PROXY") ? "PROXY" : "proxy";
}

export function compileQuantumultXRuleSetList(payload: CompiledRuleSetPayload): string {
  const lines: string[] = [];
  for (const entry of payload.entries) {
    const qxType = QX_RULE_TYPE_MAP[entry.type];
    if (!qxType) continue;
    const safeVal = sanitizeRuleToken(entry.value);
    if (!safeVal) continue;
    lines.push(`${qxType}, ${safeVal}, proxy`);
  }
  return `${formatRuleListHeader("Quantumult X", payload, lines.length)}${lines.join("\n")}\n`;
}

/**
 * Formats ClashProxyNode for Quantumult X `[server_local]` / `[server_remote]`.
 * Native QX server syntax supports shadowsocks, vmess, trojan, vless, and http;
 * protocols such as hysteria2, tuic, and socks5 return null so callers skip cleanly.
 */
export function formatQuantumultXServerLine(
  node: ClashProxyNode,
  safeTag: string
): string | null {
  const server = sanitizeRuleToken(node.server);
  const port = Number(node.port);
  if (!server || !Number.isFinite(port) || port <= 0) return null;

  const sni = getSni(node);
  const ws = getWsOpts(node);
  const reality = getRealityOpts(node);
  const verify = node["skip-cert-verify"] ? "false" : "true";
  const udp = node.udp === false ? "false" : "true";
  const tfo = node.tfo ? "true" : "false";
  const type = node.type.toLowerCase();

  if (type === "ss") {
    const cipher = sanitizeRuleToken(String(node.cipher || "aes-256-gcm"));
    const password = sanitizeRuleToken(String(node.password || ""));
    if (!password) return null;
    const parts = [
      `shadowsocks=${server}:${port}`,
      `method=${cipher}`,
      `password=${password}`,
    ];
    const pluginOpts = asRecord(node["plugin-opts"]);
    if (node.plugin === "obfs" && pluginOpts && typeof pluginOpts.mode === "string") {
      parts.push(`obfs=${sanitizeRuleToken(pluginOpts.mode)}`);
      if (typeof pluginOpts.host === "string") {
        parts.push(`obfs-host=${sanitizeRuleToken(pluginOpts.host)}`);
      }
    }
    parts.push(`fast-open=${tfo}`, `udp-relay=${udp}`, `tag=${safeTag}`);
    return parts.join(", ");
  }

  if (type === "vmess") {
    const uuid = sanitizeRuleToken(String(node.uuid || ""));
    const method = sanitizeRuleToken(
      String(node.cipher && node.cipher !== "auto" ? node.cipher : "chacha20-poly1305")
    );
    if (!uuid) return null;
    const parts = [`vmess=${server}:${port}`, `method=${method}`, `password=${uuid}`];
    if (ws) {
      parts.push(node.tls ? "obfs=wss" : "obfs=ws");
      if (ws.host || sni) parts.push(`obfs-host=${ws.host || sni}`);
      parts.push(`obfs-uri=${ws.path}`);
      if (node.tls) parts.push(`tls-verification=${verify}`);
    } else if (node.tls || sni) {
      parts.push("obfs=over-tls", `tls-verification=${verify}`);
      if (sni) parts.push(`obfs-host=${sni}`);
    }
    parts.push(`fast-open=${tfo}`, `udp-relay=${udp}`, `tag=${safeTag}`);
    return parts.join(", ");
  }

  if (type === "trojan") {
    const password = sanitizeRuleToken(String(node.password || ""));
    if (!password) return null;
    const parts = [`trojan=${server}:${port}`, `password=${password}`];
    if (ws) {
      parts.push("obfs=wss");
      if (ws.host || sni) parts.push(`obfs-host=${ws.host || sni}`);
      parts.push(`obfs-uri=${ws.path}`);
    } else {
      parts.push("over-tls=true");
      if (sni) parts.push(`tls-host=${sni}`);
    }
    parts.push(`tls-verification=${verify}`, `fast-open=${tfo}`, `udp-relay=${udp}`, `tag=${safeTag}`);
    return parts.join(", ");
  }

  if (type === "vless") {
    const uuid = sanitizeRuleToken(String(node.uuid || ""));
    if (!uuid) return null;
    const parts = [`vless=${server}:${port}`, "method=none", `password=${uuid}`];
    if (ws) {
      parts.push(node.tls ? "obfs=wss" : "obfs=ws");
      if (ws.host || sni) parts.push(`obfs-host=${ws.host || sni}`);
      parts.push(`obfs-uri=${ws.path}`);
      if (node.tls) parts.push(`tls-verification=${verify}`);
    } else if (reality || node.tls || sni) {
      parts.push("obfs=over-tls");
      if (sni) parts.push(`obfs-host=${sni}`);
      if (reality) {
        parts.push(`reality-base64-pubkey=${reality.publicKey}`);
        if (reality.shortId) parts.push(`reality-hex-shortid=${reality.shortId}`);
      }
      parts.push(`tls-verification=${verify}`);
    }
    parts.push(`fast-open=${tfo}`, `udp-relay=${udp}`, `tag=${safeTag}`);
    return parts.join(", ");
  }

  if (type === "http") {
    const parts = [`http=${server}:${port}`];
    if (typeof node.username === "string" && node.username) {
      parts.push(`username=${sanitizeRuleToken(node.username)}`);
    }
    if (typeof node.password === "string" && node.password) {
      parts.push(`password=${sanitizeRuleToken(node.password)}`);
    }
    if (node.tls) {
      parts.push("over-tls=true", `tls-verification=${verify}`);
      if (sni) parts.push(`tls-host=${sni}`);
    }
    parts.push(`fast-open=${tfo}`, `udp-relay=${udp}`, `tag=${safeTag}`);
    return parts.join(", ");
  }

  return null;
}

export function compileQuantumultXServerList(nodes: ClashProxyNode[]): {
  content: string;
  exportedCount: number;
  skippedCount: number;
} {
  const { exportedLines, skippedNodes } = collectExportedNodes(nodes, formatQuantumultXServerLine);
  const header = [
    `; Proxy Router Quantumult X Server List`,
    `; Exported: ${exportedLines.length} | Skipped: ${skippedNodes.length}`,
    "",
  ].join("\n");
  return {
    content: `${header}${exportedLines.join("\n")}\n`,
    exportedCount: exportedLines.length,
    skippedCount: skippedNodes.length,
  };
}

export interface QuantumultXCompileInput {
  profileName: string;
  baseUrl: string;
  qxNodesUrl?: string;
  finalPolicy: string;
  preset?: Partial<QuantumultXClientPreset>;
  aggregatedProxies?: AggregatedProxyNode[];
  staticProxies?: ClashProxyNode[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>;
}

export function compileQuantumultXConfig(input: QuantumultXCompileInput): string {
  const rawPreset = input.preset ?? {};
  const preset: QuantumultXClientPreset = {
    ...DEFAULT_QUANTUMULTX_PRESET,
    ...rawPreset,
    ruleDelivery: rawPreset.ruleDelivery === "inline" ? "inline" : "filter-remote",
    proxyDelivery: rawPreset.proxyDelivery === "server-remote" ? "server-remote" : "inline",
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
    formatQuantumultXServerLine
  );

  const sections: string[] = [];
  sections.push(
    [
      `; Generated by Proxy Router`,
      `; Profile: ${sanitizeSingleLine(input.profileName)}`,
      `; Target: Quantumult X (${preset.proxyDelivery} / ${preset.ruleDelivery})`,
      `; Generated at: ${new Date().toISOString()}`,
    ].join("\n")
  );

  sections.push(
    [
      "[general]",
      "server_check_url=http://www.gstatic.com/generate_204",
      "dns_exclusion_list=*.cmpassport.com, *.jegotrip.com.cn, *.icitymobile.mobi, *.pingan.com.cn, *.cmbchina.com",
      "excluded_routes=192.168.0.0/16, 172.16.0.0/12, 100.64.0.0/10, 10.0.0.0/8",
    ].join("\n")
  );

  const dnsLines = ["[dns]"];
  if (!preset.ipv6) dnsLines.push("no-ipv6");
  for (const s of preset.dnsServer.split(",")) {
    const trimmed = sanitizeSingleLine(s);
    if (trimmed) dnsLines.push(`server=${trimmed}`);
  }
  if (preset.dohServer.trim()) {
    dnsLines.push(`doh-server=${sanitizeSingleLine(preset.dohServer)}`);
  }
  sections.push(dnsLines.join("\n"));

  const validGroupNames = new Set(
    input.proxyGroups.map((g) => sanitizePolicyToken(g.name)).filter(Boolean)
  );

  if (input.proxyGroups.length > 0) {
    const policyLines = ["[policy]"];
    for (const group of input.proxyGroups) {
      const safeName = sanitizePolicyToken(group.name);
      if (!safeName) continue;

      const qxType =
        group.type === "url-test"
          ? "url-latency-benchmark"
          : group.type === "fallback"
            ? "available"
            : group.type === "load-balance"
              ? group.strategy === "round-robin"
                ? "round-robin"
                : "dest-hash"
              : "static";

      if (preset.proxyDelivery === "server-remote" && input.qxNodesUrl) {
        const nonNodeMembers = (group.proxies ?? [])
          .filter((m) => !exportedMap.has(m))
          .map((m) => mapQxPolicyName(m, validGroupNames));
        const attrs = [`${qxType}=${safeName}`, ...nonNodeMembers];
        if (group.filter || group.includeAllProxies || group.type !== "select") {
          attrs.push("resource-tag-regex=^UnifiedNodes$");
          if (group.filter) {
            attrs.push(`server-tag-regex=${sanitizeRuleToken(group.filter)}`);
          }
        }
        if (qxType === "url-latency-benchmark" || qxType === "available") {
          attrs.push(`check-interval=${Number(group.interval || 300)}`);
          if (qxType === "url-latency-benchmark" && group.tolerance !== undefined) {
            attrs.push(`tolerance=${Number(group.tolerance)}`);
          }
        }
        policyLines.push(attrs.join(", "));
      } else {
        const members = resolveCompiledGroupMembers(group, pool, exportedMap, validGroupNames, {
          directToken: "direct",
          includeReject: true,
        }).map((m) => (m === "REJECT" ? "reject" : m));

        const attrs = [`${qxType}=${safeName}`, ...members];
        if (qxType === "url-latency-benchmark" || qxType === "available") {
          attrs.push(`check-interval=${Number(group.interval || 300)}`);
          if (qxType === "url-latency-benchmark" && group.tolerance !== undefined) {
            attrs.push(`tolerance=${Number(group.tolerance)}`);
          }
        }
        policyLines.push(attrs.join(", "));
      }
    }
    sections.push(policyLines.join("\n"));
  }

  if (preset.proxyDelivery === "inline") {
    const serverLines = ["[server_local]"];
    if (exportedLines.length > 0) {
      serverLines.push(...exportedLines);
    } else {
      serverLines.push("; No compatible native nodes configured");
    }
    for (const skipped of skippedNodes) {
      serverLines.push(
        `; Skipped ${sanitizeSingleLine(skipped.name)} (${skipped.type} is not natively supported by Quantumult X)`
      );
    }
    sections.push(serverLines.join("\n"));
  } else if (input.qxNodesUrl) {
    sections.push(
      [
        "[server_remote]",
        `${sanitizeSingleLine(input.qxNodesUrl)}, tag=UnifiedNodes, update-interval=86400, opt-parser=false, enabled=true`,
      ].join("\n")
    );
  }

  const filterRemoteLines: string[] = ["[filter_remote]"];
  const filterLocalLines: string[] = ["[filter_local]"];

  for (const item of input.routingRules) {
    if (!item.enabled) continue;
    const policy = mapQxPolicyName(item.policy, validGroupNames);

    if (item.kind === "ruleset" && item.ruleSetSlug) {
      if (!SAFE_SLUG_REGEX.test(item.ruleSetSlug)) continue;
      if (preset.ruleDelivery === "inline") {
        if (item.comment) filterLocalLines.push(`; ${sanitizeSingleLine(item.comment)}`);
        const compiled = input.compiledRuleSets[item.ruleSetSlug];
        if (compiled) {
          for (const entry of compiled.entries) {
            const qxType = QX_RULE_TYPE_MAP[entry.type];
            if (!qxType) continue;
            const safeVal = sanitizeRuleToken(entry.value);
            if (!safeVal) continue;
            filterLocalLines.push(`${qxType}, ${safeVal}, ${policy}`);
          }
        }
      } else {
        const listUrl = `${normalizedBaseUrl}/rules/qx/${encodeURIComponent(item.ruleSetSlug)}.list`;
        filterRemoteLines.push(
          `${listUrl}, tag=${sanitizeRuleToken(item.ruleSetSlug)}, force-policy=${policy}, update-interval=86400, opt-parser=false, enabled=true`
        );
      }
    } else if (item.kind === "inline" && item.ruleType && item.value) {
      const qxType = QX_RULE_TYPE_MAP[item.ruleType];
      if (!qxType) continue;
      if (item.comment) filterLocalLines.push(`; ${sanitizeSingleLine(item.comment)}`);
      const safeVal = sanitizeRuleToken(item.value);
      if (!safeVal) continue;
      filterLocalLines.push(`${qxType}, ${safeVal}, ${policy}`);
    } else if (item.kind === "geoip" && item.value) {
      if (item.comment) filterLocalLines.push(`; ${sanitizeSingleLine(item.comment)}`);
      const safeGeo = sanitizeRuleToken(item.value).toLowerCase();
      if (!safeGeo) continue;
      filterLocalLines.push(`geoip, ${safeGeo}, ${policy}`);
    } else if (item.kind === "geosite" && item.value) {
      filterLocalLines.push(
        `; Skipped GEOSITE,${sanitizeSingleLine(item.value)} (not natively supported by Quantumult X)`
      );
    }
  }

  if (filterRemoteLines.length > 1) {
    sections.push(filterRemoteLines.join("\n"));
  }

  const finalPolicy = mapQxPolicyName(input.finalPolicy || "PROXY", validGroupNames);
  filterLocalLines.push(`final, ${finalPolicy}`);
  sections.push(filterLocalLines.join("\n"));

  sections.push("[rewrite_remote]", "[rewrite_local]");
  if (preset.mitmEnabled) {
    sections.push(["[mitm]", "; Enable MITM in Quantumult X settings if needed"].join("\n"));
  }

  return `${sections.join("\n\n")}\n`;
}
