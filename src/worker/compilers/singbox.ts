import { DEFAULT_SINGBOX_PRESET } from "@shared/presets";
import {
  SAFE_SLUG_REGEX,
  type AggregatedProxyNode,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type RuleEntry,
  type SingBoxClientPreset,
} from "@shared/types";
import {
  asRecord,
  buildUniqueSafeNodeNames,
  getAlpnList,
  getGrpcServiceName,
  getRealityOpts,
  getSni,
  getWsOpts,
  parseBandwidthMbps,
  resolveCompiledGroupMembers,
  sanitizeSingleLine,
} from "./utils";

function appendEntryToHeadlessRule(
  ruleObj: {
    domain: string[];
    domain_suffix: string[];
    domain_keyword: string[];
    domain_regex: string[];
    ip_cidr: string[];
    port: number[];
    process_name: string[];
  },
  entry: RuleEntry
) {
  const val = sanitizeSingleLine(entry.value);
  if (!val) return;
  switch (entry.type) {
    case "DOMAIN":
      ruleObj.domain.push(val);
      break;
    case "DOMAIN-SUFFIX":
      ruleObj.domain_suffix.push(val);
      break;
    case "DOMAIN-KEYWORD":
      ruleObj.domain_keyword.push(val);
      break;
    case "DOMAIN-REGEX":
      ruleObj.domain_regex.push(val);
      break;
    case "IP-CIDR":
    case "IP-CIDR6":
      ruleObj.ip_cidr.push(val);
      break;
    case "DST-PORT": {
      const p = Number(val);
      if (Number.isInteger(p) && p > 0 && p <= 65535) ruleObj.port.push(p);
      break;
    }
    case "PROCESS-NAME":
      ruleObj.process_name.push(val);
      break;
    default:
      break;
  }
}

export function compileSingBoxRuleSetJson(payload: CompiledRuleSetPayload): string {
  const bucket = {
    domain: [] as string[],
    domain_suffix: [] as string[],
    domain_keyword: [] as string[],
    domain_regex: [] as string[],
    ip_cidr: [] as string[],
    port: [] as number[],
    process_name: [] as string[],
  };

  for (const entry of payload.entries) {
    appendEntryToHeadlessRule(bucket, entry);
  }

  const headless: Record<string, unknown> = {};
  if (bucket.domain.length > 0) headless.domain = bucket.domain;
  if (bucket.domain_suffix.length > 0) headless.domain_suffix = bucket.domain_suffix;
  if (bucket.domain_keyword.length > 0) headless.domain_keyword = bucket.domain_keyword;
  if (bucket.domain_regex.length > 0) headless.domain_regex = bucket.domain_regex;
  if (bucket.ip_cidr.length > 0) headless.ip_cidr = bucket.ip_cidr;
  if (bucket.port.length > 0) headless.port = bucket.port;
  if (bucket.process_name.length > 0) headless.process_name = bucket.process_name;

  return `${JSON.stringify(
    {
      version: 2,
      rules: Object.keys(headless).length > 0 ? [headless] : [],
    },
    null,
    2
  )}\n`;
}

function buildSingBoxTransport(node: ClashProxyNode): Record<string, unknown> | undefined {
  const ws = getWsOpts(node);
  if (ws) {
    return {
      type: "ws",
      path: ws.path,
      ...(ws.host ? { headers: { Host: ws.host } } : {}),
    };
  }
  const grpcService = getGrpcServiceName(node);
  if (grpcService !== undefined) {
    return {
      type: "grpc",
      ...(grpcService ? { service_name: grpcService } : {}),
    };
  }
  return undefined;
}

function buildSingBoxTls(node: ClashProxyNode, forceTls = false): Record<string, unknown> | undefined {
  const reality = getRealityOpts(node);
  const sni = getSni(node);
  const alpn = getAlpnList(node);
  const fp =
    typeof node["client-fingerprint"] === "string" && node["client-fingerprint"].trim()
      ? node["client-fingerprint"].trim()
      : typeof node.fingerprint === "string" && node.fingerprint.trim()
        ? node.fingerprint.trim()
        : undefined;

  if (!forceTls && !node.tls && !reality && !sni) return undefined;

  const tls: Record<string, unknown> = {
    enabled: true,
    ...(sni ? { server_name: sni } : {}),
    ...(node["skip-cert-verify"] ? { insecure: true } : {}),
    ...(alpn.length > 0 ? { alpn } : {}),
  };

  if (fp || reality) {
    tls.utls = {
      enabled: true,
      fingerprint: fp || "chrome",
    };
  }
  if (reality) {
    tls.reality = {
      enabled: true,
      public_key: reality.publicKey,
      ...(reality.shortId ? { short_id: reality.shortId } : {}),
    };
  }
  return tls;
}

/**
 * Converts a normalized ClashProxyNode into a sing-box outbound object.
 */
export function convertClashNodeToSingBoxOutbound(
  node: ClashProxyNode,
  overrideTag?: string
): Record<string, unknown> | null {
  const server = node.server?.trim();
  const port = Number(node.port);
  const tag = overrideTag ?? node.name;
  if (!server || !Number.isFinite(port) || port <= 0) return null;

  const detour =
    typeof node["dialer-proxy"] === "string" && node["dialer-proxy"].trim()
      ? node["dialer-proxy"].trim()
      : undefined;

  const attachDetour = (obj: Record<string, unknown>) => {
    if (detour) obj.detour = detour;
    return obj;
  };

  const type = node.type.toLowerCase();
  if (type === "vless") {
    const uuid = String(node.uuid || "");
    if (!uuid) return null;
    const tls = buildSingBoxTls(node, false);
    const transport = buildSingBoxTransport(node);
    const out: Record<string, unknown> = {
      type: "vless",
      tag,
      server,
      server_port: port,
      uuid,
      ...(typeof node.flow === "string" && node.flow ? { flow: node.flow } : {}),
      ...(tls ? { tls } : {}),
      ...(transport ? { transport } : {}),
    };
    return attachDetour(out);
  }

  if (type === "vmess") {
    const uuid = String(node.uuid || "");
    if (!uuid) return null;
    const tls = buildSingBoxTls(node, false);
    const transport = buildSingBoxTransport(node);
    const out: Record<string, unknown> = {
      type: "vmess",
      tag,
      server,
      server_port: port,
      uuid,
      security: String(node.cipher || "auto"),
      alter_id: Number(node.alterId || 0),
      ...(tls ? { tls } : {}),
      ...(transport ? { transport } : {}),
    };
    return attachDetour(out);
  }

  if (type === "trojan") {
    const password = String(node.password || "");
    if (!password) return null;
    const tls = buildSingBoxTls(node, true);
    const transport = buildSingBoxTransport(node);
    const out: Record<string, unknown> = {
      type: "trojan",
      tag,
      server,
      server_port: port,
      password,
      ...(tls ? { tls } : {}),
      ...(transport ? { transport } : {}),
    };
    return attachDetour(out);
  }

  if (type === "ss") {
    const password = String(node.password || "");
    if (!password) return null;
    const pluginOpts = asRecord(node["plugin-opts"]);
    let pluginOptsStr: string | undefined;
    if (node.plugin === "obfs" && pluginOpts) {
      const pairs: string[] = [];
      if (typeof pluginOpts.mode === "string") pairs.push(`obfs=${pluginOpts.mode}`);
      if (typeof pluginOpts.host === "string") pairs.push(`obfs-host=${pluginOpts.host}`);
      if (pairs.length > 0) pluginOptsStr = pairs.join(";");
    }
    return attachDetour({
      type: "shadowsocks",
      tag,
      server,
      server_port: port,
      method: String(node.cipher || "aes-256-gcm"),
      password,
      ...(typeof node.plugin === "string" && node.plugin
        ? {
            plugin: node.plugin === "obfs" ? "obfs-local" : node.plugin,
            ...(pluginOptsStr ? { plugin_opts: pluginOptsStr } : {}),
          }
        : {}),
    });
  }

  if (type === "hysteria2") {
    const password = String(node.password || "");
    if (!password) return null;
    const tls = buildSingBoxTls(node, true);
    const upMbps = parseBandwidthMbps(node.up);
    const downMbps = parseBandwidthMbps(node.down);
    const out: Record<string, unknown> = {
      type: "hysteria2",
      tag,
      server,
      server_port: port,
      password,
      ...(upMbps ? { up_mbps: upMbps } : {}),
      ...(downMbps ? { down_mbps: downMbps } : {}),
      ...(node.obfs === "salamander" && typeof node["obfs-password"] === "string"
        ? { obfs: { type: "salamander", password: node["obfs-password"] } }
        : {}),
      ...(tls ? { tls } : {}),
    };
    return attachDetour(out);
  }

  if (type === "tuic") {
    const uuid = String(node.uuid || "");
    if (!uuid) return null;
    const tls = buildSingBoxTls(node, true);
    return attachDetour({
      type: "tuic",
      tag,
      server,
      server_port: port,
      uuid,
      password: String(node.password || ""),
      congestion_control: String(node["congestion-controller"] || "bbr"),
      udp_relay_mode: String(node["udp-relay-mode"] || "native"),
      ...(tls ? { tls } : {}),
    });
  }

  if (type === "socks5") {
    return attachDetour({
      type: "socks",
      tag,
      server,
      server_port: port,
      version: "5",
      ...(typeof node.username === "string" && node.username ? { username: node.username } : {}),
      ...(typeof node.password === "string" && node.password ? { password: node.password } : {}),
    });
  }

  if (type === "http") {
    const tls = buildSingBoxTls(node, false);
    return attachDetour({
      type: "http",
      tag,
      server,
      server_port: port,
      ...(typeof node.username === "string" && node.username ? { username: node.username } : {}),
      ...(typeof node.password === "string" && node.password ? { password: node.password } : {}),
      ...(tls ? { tls } : {}),
    });
  }

  return null;
}

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

function parseDnsServer112(
  rawAddr: string,
  tag: string,
  detour: string,
  fallbackResolverTag?: string
): Record<string, unknown> {
  const trimmed = rawAddr.trim() || "223.5.5.5";
  const detourField = detour && detour !== "direct" ? { detour } : {};
  if (trimmed.startsWith("https://")) {
    try {
      const u = new URL(trimmed);
      return {
        tag,
        type: "https",
        server: u.hostname,
        server_port: u.port ? Number(u.port) : 443,
        path: `${u.pathname}${u.search}` || "/dns-query",
        ...detourField,
        ...(!isIpLiteral(u.hostname) && fallbackResolverTag
          ? { domain_resolver: fallbackResolverTag }
          : {}),
      };
    } catch {
      // Fall through to UDP server
    }
  }
  if (trimmed.startsWith("tls://")) {
    const hostPort = trimmed.slice(6).replace(/\/.*$/, "");
    const [host, portStr] = hostPort.split(":");
    return {
      tag,
      type: "tls",
      server: host,
      server_port: portStr ? Number(portStr) : 853,
      ...detourField,
      ...(!isIpLiteral(host) && fallbackResolverTag
        ? { domain_resolver: fallbackResolverTag }
        : {}),
    };
  }
  const cleanHost = trimmed.replace(/^udp:\/\//, "").split("/")[0];
  const [host, portStr] = cleanHost.split(":");
  return {
    tag,
    type: "udp",
    server: host || "223.5.5.5",
    ...(portStr ? { server_port: Number(portStr) } : {}),
    ...detourField,
  };
}

export interface SingBoxCompileInput {
  profileName: string;
  baseUrl: string;
  finalPolicy: string;
  preset?: Partial<SingBoxClientPreset>;
  aggregatedProxies?: AggregatedProxyNode[];
  staticProxies?: ClashProxyNode[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  compiledRuleSets: Record<string, CompiledRuleSetPayload | null>;
}

export function compileSingBoxConfig(input: SingBoxCompileInput): string {
  const rawPreset = input.preset ?? {};
  const preset: SingBoxClientPreset = {
    ...DEFAULT_SINGBOX_PRESET,
    ...rawPreset,
    schemaVersion: rawPreset.schemaVersion === "1.11" ? "1.11" : "1.12",
    ruleDelivery: rawPreset.ruleDelivery === "inline" ? "inline" : "rule-set",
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

  const safeNameMap = buildUniqueSafeNodeNames(pool.map((item) => item.node));
  const exportedMap = new Map<string, string>();
  const nodeOutbounds: Array<Record<string, unknown>> = [];

  for (const item of pool) {
    const tag = safeNameMap.get(item.node.name) ?? item.node.name;
    const outbound = convertClashNodeToSingBoxOutbound(item.node, tag);
    if (outbound) {
      exportedMap.set(item.node.name, tag);
      nodeOutbounds.push(outbound);
    }
  }

  const validGroupNames = new Set(input.proxyGroups.map((g) => g.name.trim()).filter(Boolean));
  const normalizeOutboundRef = (policy: string): string => {
    const trimmed = policy.trim();
    const upper = trimmed.toUpperCase();
    if (upper === "DIRECT") return "direct";
    if (validGroupNames.has(trimmed)) return trimmed;
    if (validGroupNames.has("PROXY")) return "PROXY";
    return nodeOutbounds[0] ? String(nodeOutbounds[0].tag) : "direct";
  };

  const groupOutbounds: Array<Record<string, unknown>> = [];
  for (const group of input.proxyGroups) {
    const tag = group.name.trim();
    if (!tag) continue;
    const members = resolveCompiledGroupMembers(group, pool, exportedMap, validGroupNames, {
      directToken: "direct",
      includeReject: false,
    });

    if (group.type === "url-test") {
      groupOutbounds.push({
        type: "urltest",
        tag,
        outbounds: members,
        url: group.url || "https://www.gstatic.com/generate_204",
        interval: `${Math.round(Number(group.interval || 300))}s`,
        tolerance: Number(group.tolerance ?? 50),
      });
    } else {
      groupOutbounds.push({
        type: "selector",
        tag,
        outbounds: members,
        interrupt_exist_connections: false,
      });
    }
  }

  const defaultProxyOutbound = validGroupNames.has("PROXY")
    ? "PROXY"
    : groupOutbounds[0]
      ? String(groupOutbounds[0].tag)
      : "direct";

  const outbounds: Array<Record<string, unknown>> = [
    ...groupOutbounds,
    ...nodeOutbounds,
    { type: "direct", tag: "direct" },
  ];

  // Build inbounds
  const inbounds: Array<Record<string, unknown>> = [];
  if (preset.inboundMode === "tun" || preset.inboundMode === "tun-and-mixed") {
    inbounds.push({
      type: "tun",
      tag: "tun-in",
      address: preset.ipv6 ? ["172.19.0.1/30", "fdfe:dcba:9876::1/126"] : ["172.19.0.1/30"],
      auto_route: true,
      strict_route: true,
    });
  }
  if (preset.inboundMode === "mixed" || preset.inboundMode === "tun-and-mixed") {
    inbounds.push({
      type: "mixed",
      tag: "mixed-in",
      listen: preset.allowLan ? "::" : "127.0.0.1",
      listen_port: Number(preset.mixedPort || 7890),
    });
  }

  // Build route rules & remote rule-sets
  const remoteRuleSets: Array<Record<string, unknown>> = [];
  const seenRuleSetTags = new Set<string>();
  const ensureRemoteRuleSet = (spec: Record<string, unknown>) => {
    const tag = String(spec.tag);
    if (seenRuleSetTags.has(tag)) return;
    seenRuleSetTags.add(tag);
    remoteRuleSets.push(spec);
  };

  const routeRules: Array<Record<string, unknown>> = [];
  if (preset.enableSniff) {
    routeRules.push({ action: "sniff" });
  }
  routeRules.push({ protocol: "dns", action: "hijack-dns" });
  routeRules.push({ ip_is_private: true, action: "route", outbound: "direct" });

  let hasCnRuleSet = false;
  for (const item of input.routingRules) {
    if (!item.enabled) continue;
    const isReject = item.policy.trim().toUpperCase().startsWith("REJECT");
    const targetAction = isReject
      ? { action: "reject" }
      : { action: "route", outbound: normalizeOutboundRef(item.policy) };

    if (item.kind === "ruleset" && item.ruleSetSlug) {
      if (!SAFE_SLUG_REGEX.test(item.ruleSetSlug)) continue;
      if (item.ruleSetSlug === "cn-direct") hasCnRuleSet = true;
      if (preset.ruleDelivery === "inline") {
        const compiled = input.compiledRuleSets[item.ruleSetSlug];
        if (compiled && compiled.entries.length > 0) {
          const bucket = {
            domain: [] as string[],
            domain_suffix: [] as string[],
            domain_keyword: [] as string[],
            domain_regex: [] as string[],
            ip_cidr: [] as string[],
            port: [] as number[],
            process_name: [] as string[],
          };
          for (const entry of compiled.entries) {
            appendEntryToHeadlessRule(bucket, entry);
          }
          const ruleEntry: Record<string, unknown> = {};
          if (bucket.domain.length > 0) ruleEntry.domain = bucket.domain;
          if (bucket.domain_suffix.length > 0) ruleEntry.domain_suffix = bucket.domain_suffix;
          if (bucket.domain_keyword.length > 0) ruleEntry.domain_keyword = bucket.domain_keyword;
          if (bucket.domain_regex.length > 0) ruleEntry.domain_regex = bucket.domain_regex;
          if (bucket.ip_cidr.length > 0) ruleEntry.ip_cidr = bucket.ip_cidr;
          if (bucket.port.length > 0) ruleEntry.port = bucket.port;
          if (bucket.process_name.length > 0) ruleEntry.process_name = bucket.process_name;
          if (Object.keys(ruleEntry).length > 0) {
            routeRules.push({ ...ruleEntry, ...targetAction });
          }
        }
      } else {
        ensureRemoteRuleSet({
          tag: item.ruleSetSlug,
          type: "remote",
          format: "source",
          url: `${normalizedBaseUrl}/rules/sing-box/${encodeURIComponent(item.ruleSetSlug)}.json`,
          update_interval: "1d",
        });
        routeRules.push({ rule_set: [item.ruleSetSlug], ...targetAction });
      }
    } else if (item.kind === "inline" && item.ruleType && item.value) {
      const bucket = {
        domain: [] as string[],
        domain_suffix: [] as string[],
        domain_keyword: [] as string[],
        domain_regex: [] as string[],
        ip_cidr: [] as string[],
        port: [] as number[],
        process_name: [] as string[],
      };
      appendEntryToHeadlessRule(bucket, { type: item.ruleType, value: item.value });
      const ruleEntry: Record<string, unknown> = {};
      if (bucket.domain.length > 0) ruleEntry.domain = bucket.domain;
      if (bucket.domain_suffix.length > 0) ruleEntry.domain_suffix = bucket.domain_suffix;
      if (bucket.domain_keyword.length > 0) ruleEntry.domain_keyword = bucket.domain_keyword;
      if (bucket.domain_regex.length > 0) ruleEntry.domain_regex = bucket.domain_regex;
      if (bucket.ip_cidr.length > 0) ruleEntry.ip_cidr = bucket.ip_cidr;
      if (bucket.port.length > 0) ruleEntry.port = bucket.port;
      if (bucket.process_name.length > 0) ruleEntry.process_name = bucket.process_name;
      if (Object.keys(ruleEntry).length > 0) {
        routeRules.push({ ...ruleEntry, ...targetAction });
      }
    } else if (item.kind === "geoip" && item.value) {
      const cc = item.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
      if (!cc) continue;
      const tag = `geoip-${cc}`;
      ensureRemoteRuleSet({
        tag,
        type: "remote",
        format: "binary",
        url: `https://cdn.jsdelivr.net/gh/SagerNet/sing-geoip@rule-set/geoip-${cc}.srs`,
        ...(defaultProxyOutbound !== "direct" ? { download_detour: defaultProxyOutbound } : {}),
        update_interval: "7d",
      });
      routeRules.push({ rule_set: [tag], ...targetAction });
    } else if (item.kind === "geosite" && item.value) {
      const gs = item.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
      if (!gs) continue;
      const tag = `geosite-${gs}`;
      ensureRemoteRuleSet({
        tag,
        type: "remote",
        format: "binary",
        url: `https://cdn.jsdelivr.net/gh/SagerNet/sing-geosite@rule-set/geosite-${gs}.srs`,
        ...(defaultProxyOutbound !== "direct" ? { download_detour: defaultProxyOutbound } : {}),
        update_interval: "7d",
      });
      routeRules.push({ rule_set: [tag], ...targetAction });
    }
  }

  // DNS block
  const dnsRules: Array<Record<string, unknown>> = [];
  if (hasCnRuleSet && preset.ruleDelivery === "rule-set") {
    dnsRules.push({ rule_set: ["cn-direct"], server: "dns-direct" });
  }
  const dnsConfig =
    preset.schemaVersion === "1.12"
      ? {
          servers: [
            parseDnsServer112(preset.dnsDirect, "dns-direct", "direct"),
            parseDnsServer112(preset.dnsRemote, "dns-remote", defaultProxyOutbound, "dns-direct"),
          ],
          ...(dnsRules.length > 0 ? { rules: dnsRules } : {}),
          final: "dns-remote",
          strategy: preset.ipv6 ? "prefer_ipv4" : "ipv4_only",
        }
      : {
          servers: [
            {
              tag: "dns-direct",
              address: preset.dnsDirect || "223.5.5.5",
              detour: "direct",
            },
            {
              tag: "dns-remote",
              address: preset.dnsRemote || "https://1.1.1.1/dns-query",
              address_resolver: "dns-direct",
              detour: defaultProxyOutbound,
            },
          ],
          rules: [{ outbound: "any", server: "dns-direct" }, ...dnsRules],
          final: "dns-remote",
          strategy: preset.ipv6 ? "prefer_ipv4" : "ipv4_only",
        };

  const doc: Record<string, unknown> = {
    log: {
      level: "info",
      timestamp: true,
    },
    dns: dnsConfig,
    inbounds,
    outbounds,
    route: {
      ...(remoteRuleSets.length > 0 ? { rule_set: remoteRuleSets } : {}),
      rules: routeRules,
      final: normalizeOutboundRef(input.finalPolicy || "PROXY"),
      auto_detect_interface: true,
      ...(preset.schemaVersion === "1.12" ? { default_domain_resolver: "dns-direct" } : {}),
    },
    experimental: {
      cache_file: {
        enabled: true,
      },
      ...(preset.enableClashApi && preset.externalController.trim()
        ? {
            clash_api: {
              external_controller: preset.externalController.trim(),
              ...(preset.controllerSecret?.trim()
                ? { secret: preset.controllerSecret.trim() }
                : {}),
            },
          }
        : {}),
    },
  };

  return `${JSON.stringify(doc, null, 2)}\n`;
}
