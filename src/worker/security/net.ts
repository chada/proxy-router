const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function parseIpv4Octets(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isPrivateOrReservedIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && octets[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 Fake-IP / benchmark
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  if (host === "::" || host === "::1") return true;
  if (host.startsWith("fc") || host.startsWith("fd")) return true; // fc00::/7 ULA
  if (/^fe[89ab]/i.test(host)) return true; // fe80::/10 link-local
  if (host.startsWith("ff")) return true; // ff00::/8 multicast
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice("::ffff:".length);
    const octets = parseIpv4Octets(mapped);
    if (octets) return isPrivateOrReservedIpv4(octets);
    return true;
  }
  return false;
}

/**
 * Validates that an outbound URL is safe to fetch from Cloudflare Workers:
 * - Only http: or https: schemes (no credentials in URL)
 * - Blocks loopback, private, link-local, metadata, CGNAT, and Fake-IP literals
 * - Blocks internal hostnames (*.local, *.internal, *.localhost)
 * - Optionally blocks requests back to the Worker's own origin
 */
export function validateOutboundUrl(rawUrl: string, ownOrigin?: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Embedded credentials in URL are not allowed");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) {
    throw new Error("URL is missing a valid hostname");
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    throw new Error("Access to local or internal reserved hostnames is blocked");
  }

  // Block integer / hex / octal single-token IPv4 obfuscation (e.g. http://2130706433)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    throw new Error("Integer or hexadecimal IP addresses are not allowed");
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4 && isPrivateOrReservedIpv4(ipv4)) {
    throw new Error("Access to private, loopback, or cloud metadata IPv4 ranges is blocked");
  }

  if (isPrivateOrReservedIpv6(host)) {
    throw new Error("Access to private, loopback, or reserved IPv6 addresses is blocked");
  }

  if (ownOrigin) {
    let selfUrl: URL | null = null;
    try {
      selfUrl = new URL(ownOrigin);
    } catch {
      // Ignore malformed ownOrigin
    }
    if (selfUrl && parsed.origin.toLowerCase() === selfUrl.origin.toLowerCase()) {
      throw new Error("Recursive requests to this service's own origin are blocked");
    }
  }

  return parsed;
}

export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number
): Promise<string> {
  const contentLengthHeader = response.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      throw new Error(`Upstream response exceeded size limit (${Math.round(maxBytes / 1024)} KB)`);
    }
  }

  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`Upstream response exceeded size limit (${Math.round(maxBytes / 1024)} KB)`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export interface SafeFetchOptions {
  headers?: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  ownOrigin?: string;
  maxRedirects?: number;
}

/**
 * Fetches an external text resource with SSRF validation on every redirect hop,
 * explicit timeout, and strict response byte cap to prevent Worker OOM.
 */
export async function safeFetchText(
  rawUrl: string,
  options: SafeFetchOptions
): Promise<{ text: string; headers: Headers; finalUrl: string }> {
  const maxRedirects = options.maxRedirects ?? 4;
  let currentUrl = validateOutboundUrl(rawUrl, options.ownOrigin);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method: "GET",
      headers: options.headers,
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("Location");
      await response.body?.cancel();
      if (!location) {
        throw new Error(`HTTP ${response.status} redirect missing Location header`);
      }
      if (hop >= maxRedirects) {
        throw new Error("Too many upstream redirects");
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = validateOutboundUrl(nextUrl.toString(), options.ownOrigin);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const text = await readResponseTextWithLimit(response, options.maxBytes);
    return {
      text,
      headers: response.headers,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new Error("Too many upstream redirects");
}

export function redactUrlsFromText(input: string): string {
  return input.replace(/https?:\/\/[^\s"'<>]+/gi, "[REDACTED_URL]").slice(0, 300);
}
