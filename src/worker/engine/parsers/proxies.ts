import YAML from "yaml";
import type { ClashProxyNode, SubscriptionUserinfo } from "@shared/types";
import { compileSafeRegex } from "@shared/proxyGroupValidation";

function decodeBase64Safe(input: string): string {
  const normalized = input.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function safeDecodeURIComponent(str: string): string {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function formatHostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

export function compileRegexSafe(pattern?: string): RegExp | null {
  return compileSafeRegex(pattern);
}

function parseVlessUri(uri: string): ClashProxyNode | null {
  try {
    const u = new URL(uri);
    const name = safeDecodeURIComponent(u.hash.slice(1)) || `VLESS-${u.hostname}`;
    const port = Number(u.port || 443);
    const params = u.searchParams;
    const security = params.get("security") || "none";
    const network = params.get("type") || "tcp";

    const node: ClashProxyNode = {
      name,
      type: "vless",
      server: u.hostname,
      port,
      uuid: u.username,
      udp: true,
      network,
    };

    if (params.get("flow")) {
      node.flow = params.get("flow");
    }

    if (security === "tls" || security === "reality") {
      node.tls = true;
      const sni = params.get("sni") || params.get("servername");
      if (sni) node.servername = sni;
      const fp = params.get("fp");
      if (fp) node["client-fingerprint"] = fp;
      if (params.get("allowInsecure") === "1") node["skip-cert-verify"] = true;
      if (security === "reality") {
        const realityOpts: Record<string, string> = {};
        if (params.get("pbk")) realityOpts["public-key"] = params.get("pbk")!;
        if (params.get("sid")) realityOpts["short-id"] = params.get("sid")!;
        node["reality-opts"] = realityOpts;
      }
    }

    if (network === "ws") {
      const wsOpts: Record<string, unknown> = {
        path: params.get("path") || "/",
      };
      if (params.get("host")) {
        wsOpts.headers = { Host: params.get("host") };
      }
      node["ws-opts"] = wsOpts;
    } else if (network === "grpc") {
      node["grpc-opts"] = {
        "grpc-service-name": params.get("serviceName") || "",
      };
    }

    return node;
  } catch {
    return null;
  }
}

function parseVmessUri(uri: string): ClashProxyNode | null {
  try {
    const raw = uri.slice("vmess://".length).trim();
    const json = JSON.parse(decodeBase64Safe(raw)) as Record<string, unknown>;
    const server = String(json.add || "");
    const port = Number(json.port || 443);
    if (!server || !port) return null;

    const network = String(json.net || "tcp");
    const node: ClashProxyNode = {
      name: String(json.ps || `VMess-${server}`),
      type: "vmess",
      server,
      port,
      uuid: String(json.id || ""),
      alterId: Number(json.aid || 0),
      cipher: String(json.scy || "auto"),
      udp: true,
      network,
    };

    if (json.tls === "tls" || json.tls === true) {
      node.tls = true;
      if (json.sni) node.servername = String(json.sni);
    }

    if (network === "ws") {
      const wsOpts: Record<string, unknown> = { path: String(json.path || "/") };
      if (json.host) wsOpts.headers = { Host: String(json.host) };
      node["ws-opts"] = wsOpts;
    } else if (network === "grpc") {
      node["grpc-opts"] = { "grpc-service-name": String(json.path || "") };
    }

    return node;
  } catch {
    return null;
  }
}

function parseTrojanUri(uri: string): ClashProxyNode | null {
  try {
    const u = new URL(uri);
    const params = u.searchParams;
    const node: ClashProxyNode = {
      name: safeDecodeURIComponent(u.hash.slice(1)) || `Trojan-${u.hostname}`,
      type: "trojan",
      server: u.hostname,
      port: Number(u.port || 443),
      password: safeDecodeURIComponent(u.username),
      udp: true,
    };
    const sni = params.get("sni") || params.get("peer");
    if (sni) node.sni = sni;
    if (params.get("allowInsecure") === "1") node["skip-cert-verify"] = true;
    const network = params.get("type");
    if (network === "ws") {
      node.network = "ws";
      node["ws-opts"] = {
        path: params.get("path") || "/",
        ...(params.get("host") ? { headers: { Host: params.get("host") } } : {}),
      };
    } else if (network === "grpc") {
      node.network = "grpc";
      node["grpc-opts"] = { "grpc-service-name": params.get("serviceName") || "" };
    }
    return node;
  } catch {
    return null;
  }
}

function parseSsUri(uri: string): ClashProxyNode | null {
  try {
    const withoutScheme = uri.slice("ss://".length);
    const [mainPart, hashPart] = withoutScheme.split("#");
    const name = hashPart ? safeDecodeURIComponent(hashPart) : "";
    let cipher = "";
    let password = "";
    let server = "";
    let port = 0;

    if (mainPart.includes("@")) {
      const [userInfo, hostPortRaw] = mainPart.split("@");
      const hostPort = hostPortRaw.split("?")[0];
      const decodedUser = userInfo.includes(":")
        ? safeDecodeURIComponent(userInfo)
        : decodeBase64Safe(userInfo);
      const colonIdx = decodedUser.indexOf(":");
      cipher = decodedUser.slice(0, colonIdx);
      password = decodedUser.slice(colonIdx + 1);
      const lastColon = hostPort.lastIndexOf(":");
      server = hostPort.slice(0, lastColon).replace(/^\[|\]$/g, "");
      port = Number(hostPort.slice(lastColon + 1));
    } else {
      const decoded = decodeBase64Safe(mainPart.split("?")[0]);
      const atIdx = decoded.lastIndexOf("@");
      const creds = decoded.slice(0, atIdx);
      const hostPort = decoded.slice(atIdx + 1);
      const colonIdx = creds.indexOf(":");
      cipher = creds.slice(0, colonIdx);
      password = creds.slice(colonIdx + 1);
      const lastColon = hostPort.lastIndexOf(":");
      server = hostPort.slice(0, lastColon).replace(/^\[|\]$/g, "");
      port = Number(hostPort.slice(lastColon + 1));
    }

    if (!cipher || !server || !port) return null;
    return {
      name: name || `SS-${server}`,
      type: "ss",
      server,
      port,
      cipher,
      password,
      udp: true,
    };
  } catch {
    return null;
  }
}

function parseHysteria2Uri(uri: string): ClashProxyNode | null {
  try {
    const normalized = uri.startsWith("hy2://") ? `hysteria2://${uri.slice(6)}` : uri;
    const u = new URL(normalized);
    const params = u.searchParams;
    const node: ClashProxyNode = {
      name: safeDecodeURIComponent(u.hash.slice(1)) || `Hy2-${u.hostname}`,
      type: "hysteria2",
      server: u.hostname,
      port: Number(u.port || 443),
      password: safeDecodeURIComponent(u.username),
    };
    if (params.get("sni")) node.sni = params.get("sni");
    if (params.get("insecure") === "1") node["skip-cert-verify"] = true;
    if (params.get("obfs")) {
      node.obfs = params.get("obfs");
      if (params.get("obfs-password")) node["obfs-password"] = params.get("obfs-password");
    }
    return node;
  } catch {
    return null;
  }
}

function parseTuicUri(uri: string): ClashProxyNode | null {
  try {
    const u = new URL(uri);
    const params = u.searchParams;
    const node: ClashProxyNode = {
      name: safeDecodeURIComponent(u.hash.slice(1)) || `TUIC-${u.hostname}`,
      type: "tuic",
      server: u.hostname,
      port: Number(u.port || 443),
      uuid: safeDecodeURIComponent(u.username),
      password: safeDecodeURIComponent(u.password),
      "congestion-controller": params.get("congestion_control") || "bbr",
      "udp-relay-mode": params.get("udp_relay_mode") || "native",
    };
    if (params.get("sni")) node.sni = params.get("sni");
    if (params.get("alpn")) node.alpn = params.get("alpn")!.split(",");
    if (params.get("allow_insecure") === "1") node["skip-cert-verify"] = true;
    return node;
  } catch {
    return null;
  }
}

export function parseProxyUri(line: string): ClashProxyNode | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("vless://")) return parseVlessUri(trimmed);
  if (trimmed.startsWith("vmess://")) return parseVmessUri(trimmed);
  if (trimmed.startsWith("trojan://")) return parseTrojanUri(trimmed);
  if (trimmed.startsWith("ss://")) return parseSsUri(trimmed);
  if (trimmed.startsWith("hysteria2://") || trimmed.startsWith("hy2://")) {
    return parseHysteria2Uri(trimmed);
  }
  if (trimmed.startsWith("tuic://")) return parseTuicUri(trimmed);
  return null;
}

const URI_SCHEME_RE = /^(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//i;

function isClashProxyNode(value: unknown): value is ClashProxyNode {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  const port = typeof obj.port === "string" ? Number(obj.port) : obj.port;
  return (
    typeof obj.name === "string" &&
    typeof obj.type === "string" &&
    typeof obj.server === "string" &&
    typeof port === "number" &&
    Number.isFinite(port) &&
    port > 0
  );
}

const ALLOWED_CLASH_PROXY_KEYS = new Set([
  "name",
  "type",
  "server",
  "port",
  "uuid",
  "password",
  "username",
  "cipher",
  "alterId",
  "udp",
  "tls",
  "sni",
  "servername",
  "network",
  "flow",
  "alpn",
  "client-fingerprint",
  "fingerprint",
  "ws-opts",
  "grpc-opts",
  "h2-opts",
  "http-opts",
  "reality-opts",
  "plugin",
  "plugin-opts",
  "obfs",
  "obfs-password",
  "ports",
  "up",
  "down",
  "congestion-controller",
  "udp-relay-mode",
  "disable-sni",
  "reduce-rtt",
  "dialer-proxy",
  "tfo",
  "mptcp",
  "ip-version",
  "skip-cert-verify",
]);

function normalizeClashNode(raw: ClashProxyNode, allowInsecure = false): ClashProxyNode {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!ALLOWED_CLASH_PROXY_KEYS.has(k)) continue;
    if (k === "skip-cert-verify" && !allowInsecure) continue;
    sanitized[k] = v;
  }
  return {
    ...sanitized,
    name: String(raw.name).replace(/[\r\n\0]+/g, " ").trim().slice(0, 200),
    type: String(raw.type).replace(/[\r\n\0]+/g, "").trim().toLowerCase(),
    server: String(raw.server).replace(/[\r\n\0]+/g, "").trim(),
    port: Number(raw.port),
  };
}

export interface ProxyParseOptions {
  prefix?: string;
  dialerProxy?: string;
  excludePattern?: string;
  allowInsecure?: boolean;
}

function applyNodeOptions(nodes: ClashProxyNode[], options?: ProxyParseOptions): ClashProxyNode[] {
  const excludeRe = compileRegexSafe(options?.excludePattern);
  const result: ClashProxyNode[] = [];

  for (const node of nodes) {
    const next = normalizeClashNode(node, Boolean(options?.allowInsecure));
    if (excludeRe && excludeRe.test(next.name)) continue;
    if (options?.prefix && !next.name.startsWith(options.prefix)) {
      next.name = `${options.prefix}${next.name}`.slice(0, 200);
    }
    if (options?.dialerProxy) {
      next["dialer-proxy"] = options.dialerProxy;
    }
    result.push(next);
  }

  return result;
}

/**
 * Parses static proxy definitions or remote subscription payloads in any of:
 * 1) Plain-text share URIs (one per line)
 * 2) Base64-encoded share URIs (standard V2Ray / Shadowrocket airport subscription)
 * 3) Clash / Mihomo YAML (`proxies:` map, array of proxy objects, or single proxy object)
 */
export function parseSubscriptionPayload(
  payload: string,
  options?: ProxyParseOptions
): ClashProxyNode[] {
  const trimmed = payload.trim();
  if (!trimmed) return [];

  const nodes: ClashProxyNode[] = [];
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1) Plain URI list
  if (lines.some((l) => URI_SCHEME_RE.test(l))) {
    for (const line of lines) {
      const node = parseProxyUri(line);
      if (node) nodes.push(node);
    }
    return applyNodeOptions(nodes, options);
  }

  // 2) Try Base64-encoded URI list (common airport subscription format)
  if (lines.length <= 3 && /^[A-Za-z0-9+/=_\-\s]+$/.test(trimmed) && !trimmed.includes(":")) {
    try {
      const decoded = decodeBase64Safe(trimmed);
      const decodedLines = decoded
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (decodedLines.some((l) => URI_SCHEME_RE.test(l))) {
        for (const line of decodedLines) {
          const node = parseProxyUri(line);
          if (node) nodes.push(node);
        }
        return applyNodeOptions(nodes, options);
      }
    } catch {
      // Fall through to YAML parser
    }
  }

  // 3) Clash / Mihomo YAML
  try {
    const parsed = YAML.parse(trimmed, { maxAliasCount: 25 }) as unknown;
    if (parsed && typeof parsed === "object") {
      if ("proxies" in parsed && Array.isArray((parsed as { proxies: unknown }).proxies)) {
        for (const item of (parsed as { proxies: unknown[] }).proxies) {
          if (isClashProxyNode(item)) nodes.push({ ...item });
        }
      } else if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (isClashProxyNode(item)) nodes.push({ ...item });
        }
      } else if (isClashProxyNode(parsed)) {
        nodes.push({ ...parsed });
      }
    }
  } catch {
    // Ignore malformed YAML
  }

  return applyNodeOptions(nodes, options);
}

export function parseStaticProxies(
  payload: string,
  options?: ProxyParseOptions
): ClashProxyNode[] {
  return parseSubscriptionPayload(payload, options);
}

/**
 * Serializes a ClashProxyNode back into a standard share URI compatible with Shadowrocket
 * (vless://, vmess://, trojan://, ss://, hysteria2://, tuic://, socks5://, http://).
 */
export function serializeProxyToUri(node: ClashProxyNode): string | null {
  const type = String(node.type || "").toLowerCase();
  const host = formatHostForUrl(String(node.server || ""));
  const port = Number(node.port || 0);
  const name = encodeURIComponent(String(node.name || `${type}-${host}`));
  if (!host || !port) return null;

  if (type === "ss") {
    const cipher = String(node.cipher || "");
    const password = String(node.password || "");
    if (!cipher) return null;
    const creds = encodeBase64Utf8(`${cipher}:${password}`);
    return `ss://${creds}@${host}:${port}#${name}`;
  }

  if (type === "trojan") {
    const password = encodeURIComponent(String(node.password || ""));
    const params = new URLSearchParams();
    const sni = node.sni || node.servername;
    if (sni) params.set("sni", String(sni));
    if (node["skip-cert-verify"]) params.set("allowInsecure", "1");
    if (node.network && node.network !== "tcp") {
      params.set("type", String(node.network));
      if (node.network === "ws" && node["ws-opts"] && typeof node["ws-opts"] === "object") {
        const ws = node["ws-opts"] as { path?: string; headers?: Record<string, string> };
        if (ws.path) params.set("path", ws.path);
        const h = ws.headers?.Host || ws.headers?.host;
        if (h) params.set("host", h);
      } else if (
        node.network === "grpc" &&
        node["grpc-opts"] &&
        typeof node["grpc-opts"] === "object"
      ) {
        const grpc = node["grpc-opts"] as { "grpc-service-name"?: string };
        if (grpc["grpc-service-name"]) params.set("serviceName", grpc["grpc-service-name"]);
      }
    }
    const qs = params.toString();
    return `trojan://${password}@${host}:${port}${qs ? `?${qs}` : ""}#${name}`;
  }

  if (type === "vless") {
    const uuid = encodeURIComponent(String(node.uuid || ""));
    if (!uuid) return null;
    const params = new URLSearchParams();
    params.set("encryption", "none");
    const network = String(node.network || "tcp");
    params.set("type", network);
    if (node.flow) params.set("flow", String(node.flow));

    const realityOpts = node["reality-opts"] as
      | { "public-key"?: string; "short-id"?: string }
      | undefined;
    if (realityOpts && typeof realityOpts === "object" && realityOpts["public-key"]) {
      params.set("security", "reality");
      params.set("pbk", realityOpts["public-key"]);
      if (realityOpts["short-id"]) params.set("sid", realityOpts["short-id"]);
    } else if (node.tls) {
      params.set("security", "tls");
    } else {
      params.set("security", "none");
    }

    const sni = node.servername || node.sni;
    if (sni) params.set("sni", String(sni));
    if (node["client-fingerprint"]) params.set("fp", String(node["client-fingerprint"]));
    if (node["skip-cert-verify"]) params.set("allowInsecure", "1");

    if (network === "ws" && node["ws-opts"] && typeof node["ws-opts"] === "object") {
      const ws = node["ws-opts"] as { path?: string; headers?: Record<string, string> };
      if (ws.path) params.set("path", ws.path);
      const h = ws.headers?.Host || ws.headers?.host;
      if (h) params.set("host", h);
    } else if (network === "grpc" && node["grpc-opts"] && typeof node["grpc-opts"] === "object") {
      const grpc = node["grpc-opts"] as { "grpc-service-name"?: string };
      if (grpc["grpc-service-name"]) params.set("serviceName", grpc["grpc-service-name"]);
    }

    return `vless://${uuid}@${host}:${port}?${params.toString()}#${name}`;
  }

  if (type === "vmess") {
    const network = String(node.network || "tcp");
    const ws = (node["ws-opts"] || {}) as { path?: string; headers?: Record<string, string> };
    const grpc = (node["grpc-opts"] || {}) as { "grpc-service-name"?: string };
    const payload = {
      v: "2",
      ps: String(node.name || `VMess-${host}`),
      add: String(node.server),
      port: String(port),
      id: String(node.uuid || ""),
      aid: String(node.alterId ?? 0),
      scy: String(node.cipher || "auto"),
      net: network,
      type: "none",
      host: ws.headers?.Host || ws.headers?.host || "",
      path: network === "grpc" ? grpc["grpc-service-name"] || "" : ws.path || "",
      tls: node.tls ? "tls" : "",
      sni: String(node.servername || node.sni || ""),
    };
    return `vmess://${encodeBase64Utf8(JSON.stringify(payload))}`;
  }

  if (type === "hysteria2") {
    const password = encodeURIComponent(String(node.password || ""));
    const params = new URLSearchParams();
    if (node.sni) params.set("sni", String(node.sni));
    if (node["skip-cert-verify"]) params.set("insecure", "1");
    if (node.obfs) {
      params.set("obfs", String(node.obfs));
      if (node["obfs-password"]) params.set("obfs-password", String(node["obfs-password"]));
    }
    const qs = params.toString();
    return `hysteria2://${password}@${host}:${port}${qs ? `?${qs}` : ""}#${name}`;
  }

  if (type === "tuic") {
    const uuid = encodeURIComponent(String(node.uuid || ""));
    const password = encodeURIComponent(String(node.password || ""));
    const params = new URLSearchParams();
    if (node.sni) params.set("sni", String(node.sni));
    if (node["congestion-controller"]) {
      params.set("congestion_control", String(node["congestion-controller"]));
    }
    if (node["udp-relay-mode"]) params.set("udp_relay_mode", String(node["udp-relay-mode"]));
    if (Array.isArray(node.alpn) && node.alpn.length > 0) {
      params.set("alpn", node.alpn.map(String).join(","));
    }
    if (node["skip-cert-verify"]) params.set("allow_insecure", "1");
    const qs = params.toString();
    return `tuic://${uuid}:${password}@${host}:${port}${qs ? `?${qs}` : ""}#${name}`;
  }

  if (type === "socks5" || type === "http") {
    const auth =
      node.username && node.password
        ? `${encodeURIComponent(String(node.username))}:${encodeURIComponent(String(node.password))}@`
        : "";
    return `${type}://${auth}${host}:${port}#${name}`;
  }

  return null;
}

export function encodeNodesToBase64Subscription(nodes: ClashProxyNode[]): {
  base64: string;
  uris: string[];
  skippedCount: number;
} {
  const uris: string[] = [];
  let skippedCount = 0;
  for (const node of nodes) {
    const uri = serializeProxyToUri(node);
    if (uri) {
      uris.push(uri);
    } else {
      skippedCount++;
    }
  }
  const plain = uris.join("\n");
  return {
    base64: plain ? encodeBase64Utf8(plain) : "",
    uris,
    skippedCount,
  };
}

const MAX_USERINFO_VALUE = 1e15; // 1 PB upper bound to prevent Infinity overflow

export function parseSubscriptionUserinfo(header: string | null | undefined): SubscriptionUserinfo | null {
  if (!header || header.length > 512) return null;
  const info: SubscriptionUserinfo = {};
  let found = false;
  for (const part of header.split(";")) {
    const [k, v] = part.split("=").map((s) => s.trim());
    if (!k || !v || !/^\d{1,16}$/.test(v)) continue;
    const num = Number(v);
    if (!Number.isSafeInteger(num) || num < 0 || num > MAX_USERINFO_VALUE) continue;
    const key = k.toLowerCase();
    if (key === "upload" || key === "download" || key === "total" || key === "expire") {
      info[key] = num;
      found = true;
    }
  }
  return found ? info : null;
}

export function mergeSubscriptionUserinfoHeaders(headers: Array<string | null | undefined>): string | null {
  const parsed = headers.map(parseSubscriptionUserinfo).filter((x): x is SubscriptionUserinfo => x !== null);
  if (parsed.length === 0) return null;

  let upload = 0;
  let download = 0;
  let total = 0;
  let expire: number | undefined;

  for (const item of parsed) {
    upload = Math.min(Number.MAX_SAFE_INTEGER, upload + (item.upload ?? 0));
    download = Math.min(Number.MAX_SAFE_INTEGER, download + (item.download ?? 0));
    total = Math.min(Number.MAX_SAFE_INTEGER, total + (item.total ?? 0));
    if (item.expire && item.expire > 0) {
      expire = expire === undefined ? item.expire : Math.min(expire, item.expire);
    }
  }

  const parts = [`upload=${upload}`, `download=${download}`, `total=${total}`];
  if (expire !== undefined) parts.push(`expire=${expire}`);
  return parts.join("; ");
}
