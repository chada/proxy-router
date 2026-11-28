import type {
  AggregatedProxyNode,
  ClashProxyNode,
  CompiledRuleSetPayload,
  ProxyGroupConfig,
  RuleEntry,
  RuleType,
} from "@shared/types";
import { resolveMatchedNodesForGroup } from "./clash";

export const INI_IP_NO_RESOLVE_TYPES = new Set<RuleType>([
  "IP-CIDR",
  "IP-CIDR6",
  "IP-ASN",
  "GEOIP",
]);

export function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").trim();
}

export function sanitizeRuleToken(value: string): string {
  return value.replace(/[\r\n\0,]+/g, "").trim();
}

export function sanitizePolicyToken(value: string): string {
  return value.replace(/[\r\n\0,=]+/g, " ").replace(/\s+/g, " ").trim();
}

export function escapeQuotedString(value: string): string {
  return sanitizeSingleLine(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function getSni(node: ClashProxyNode): string | undefined {
  const sni =
    typeof node.sni === "string" && node.sni.trim()
      ? node.sni.trim()
      : typeof node.servername === "string" && node.servername.trim()
        ? node.servername.trim()
        : undefined;
  return sni ? sanitizeRuleToken(sni) : undefined;
}

export function getRealityOpts(
  node: ClashProxyNode
): { publicKey: string; shortId?: string } | null {
  const opts = asRecord(node["reality-opts"]);
  if (!opts) return null;
  const pub = typeof opts["public-key"] === "string" ? opts["public-key"].trim() : "";
  if (!pub) return null;
  const sid = typeof opts["short-id"] === "string" ? opts["short-id"].trim() : "";
  return {
    publicKey: sanitizeRuleToken(pub),
    ...(sid ? { shortId: sanitizeRuleToken(sid) } : {}),
  };
}

export function getWsOpts(node: ClashProxyNode): { path: string; host?: string } | null {
  if (node.network !== "ws" && !node["ws-opts"]) return null;
  const ws = asRecord(node["ws-opts"]);
  const path = typeof ws?.path === "string" && ws.path.trim() ? ws.path.trim() : "/";
  const headers = asRecord(ws?.headers);
  const rawHost =
    (headers && typeof headers.Host === "string" && headers.Host) ||
    (headers && typeof headers.host === "string" && headers.host) ||
    undefined;
  return {
    path: sanitizeRuleToken(path),
    ...(rawHost ? { host: sanitizeRuleToken(rawHost) } : {}),
  };
}

export function getGrpcServiceName(node: ClashProxyNode): string | undefined {
  if (node.network !== "grpc" && !node["grpc-opts"]) return undefined;
  const grpc = asRecord(node["grpc-opts"]);
  const name = typeof grpc?.["grpc-service-name"] === "string" ? grpc["grpc-service-name"] : "";
  return name ? sanitizeRuleToken(name) : undefined;
}

export function getAlpnList(node: ClashProxyNode): string[] {
  if (Array.isArray(node.alpn)) {
    return node.alpn.map((v) => sanitizeRuleToken(String(v))).filter(Boolean);
  }
  if (typeof node.alpn === "string" && node.alpn.trim()) {
    return node.alpn
      .split(",")
      .map((v) => sanitizeRuleToken(v))
      .filter(Boolean);
  }
  return [];
}

export function parseBandwidthMbps(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    return Math.round(val);
  }
  if (typeof val === "string") {
    const match = val.match(/(\d+(?:\.\d+)?)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > 0) return Math.round(n);
    }
  }
  return undefined;
}

/**
 * Maps each original Clash node name to a unique safe INI policy token
 * free of commas, equals signs, and control characters.
 */
export function buildUniqueSafeNodeNames(nodes: ClashProxyNode[]): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();

  for (const node of nodes) {
    const base = sanitizePolicyToken(node.name) || `${node.type}-${node.server}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base} #${suffix++}`;
    }
    used.add(candidate);
    result.set(node.name, candidate);
  }

  return result;
}

export function formatRuleListHeader(
  clientLabel: string,
  payload: CompiledRuleSetPayload,
  lineCount: number
): string {
  return [
    `# Proxy Router ${clientLabel} RuleSet: ${sanitizeSingleLine(payload.name)} (${sanitizeSingleLine(payload.slug)})`,
    payload.description ? `# ${sanitizeSingleLine(payload.description)}` : null,
    `# Rules: ${lineCount} | Updated: ${sanitizeSingleLine(payload.updatedAt)}`,
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function formatIniRuleEntry(
  entry: RuleEntry,
  unsupportedTypes: Set<RuleType>
): string | null {
  if (unsupportedTypes.has(entry.type)) return null;
  const mappedType = entry.type === "DST-PORT" ? "DEST-PORT" : entry.type;
  const safeVal = sanitizeRuleToken(entry.value);
  if (!safeVal) return null;
  const noResolve =
    INI_IP_NO_RESOLVE_TYPES.has(entry.type) && entry.noResolve !== false ? ",no-resolve" : "";
  return `${mappedType},${safeVal}${noResolve}`;
}

export function compileIniRuleSetList(
  clientLabel: string,
  payload: CompiledRuleSetPayload,
  unsupportedTypes: Set<RuleType>
): string {
  const lines: string[] = [];
  for (const entry of payload.entries) {
    const line = formatIniRuleEntry(entry, unsupportedTypes);
    if (line) lines.push(line);
  }
  return `${formatRuleListHeader(clientLabel, payload, lines.length)}${lines.join("\n")}\n`;
}

/**
 * Resolves explicit and dynamically-matched group members against only exported node names
 * plus built-ins / sibling groups, preserving priority order and uniqueness.
 */
export function resolveCompiledGroupMembers(
  group: ProxyGroupConfig,
  pool: AggregatedProxyNode[],
  exportedNodeMap: Map<string, string>,
  validGroupNames: Set<string>,
  options: { directToken: string; includeReject?: boolean }
): string[] {
  const members: string[] = [];
  const seen = new Set<string>();
  const builtins = new Set(["DIRECT", ...(options.includeReject ? ["REJECT"] : [])]);

  const pushUnique = (token: string) => {
    if (!token || seen.has(token)) return;
    seen.add(token);
    members.push(token);
  };

  for (const raw of group.proxies ?? []) {
    const upper = sanitizePolicyToken(raw).toUpperCase();
    if (upper === "DIRECT") {
      pushUnique(options.directToken);
      continue;
    }
    if (upper === "REJECT") {
      if (options.includeReject) pushUnique("REJECT");
      continue;
    }
    if (builtins.has(upper)) {
      pushUnique(upper);
      continue;
    }
    const mappedNode = exportedNodeMap.get(raw);
    if (mappedNode) {
      pushUnique(mappedNode);
      continue;
    }
    const safeGroup = sanitizePolicyToken(raw);
    if (validGroupNames.has(safeGroup)) {
      pushUnique(safeGroup);
    }
  }

  const matchedNames = resolveMatchedNodesForGroup(group, pool);
  for (const nodeName of matchedNames) {
    const mapped = exportedNodeMap.get(nodeName);
    if (mapped) pushUnique(mapped);
  }

  return members.length > 0 ? members : [options.directToken];
}

export function collectExportedNodes<T>(
  nodes: ClashProxyNode[],
  formatter: (node: ClashProxyNode, safeName: string) => T | null
): {
  safeNameMap: Map<string, string>;
  exportedMap: Map<string, string>;
  exportedLines: T[];
  skippedNodes: ClashProxyNode[];
} {
  const safeNameMap = buildUniqueSafeNodeNames(nodes);
  const exportedMap = new Map<string, string>();
  const exportedLines: T[] = [];
  const skippedNodes: ClashProxyNode[] = [];

  for (const node of nodes) {
    const safeName = safeNameMap.get(node.name) ?? sanitizePolicyToken(node.name);
    const formatted = formatter(node, safeName);
    if (formatted !== null) {
      exportedMap.set(node.name, safeName);
      exportedLines.push(formatted);
    } else {
      skippedNodes.push(node);
    }
  }

  return { safeNameMap, exportedMap, exportedLines, skippedNodes };
}
