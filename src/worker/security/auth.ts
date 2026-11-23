import type { Context, Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  base64UrlDecode,
  base64UrlEncode,
  signHmac,
  timingSafeStringEqual,
  verifyHmac,
} from "./crypto";

const SESSION_COOKIE_HTTP = "pr_session";
const SESSION_COOKIE_HTTPS = "__Host-pr_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const REVOKED_BEFORE_KV_KEY = "auth:revoked-before";
const CF_JWKS_KV_KEY = "auth:cf-access-jwks";
const MIN_SECRET_LENGTH = 16;

interface JwtHeader {
  alg?: string;
  typ?: string;
  kid?: string;
}

interface SessionPayload {
  sub: "admin";
  iat: number;
  exp: number;
}

interface CfAccessJwk extends JsonWebKey {
  kid?: string;
}

interface CfAccessPayload {
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  email?: string;
}

function getCookieName(c: Context): string {
  return new URL(c.req.url).protocol === "https:" ? SESSION_COOKIE_HTTPS : SESSION_COOKIE_HTTP;
}

export function getEncryptionKey(env: Env): string {
  const key = env.ENCRYPTION_KEY?.trim();
  if (!key || key.length < MIN_SECRET_LENGTH) {
    throw new Error("ENCRYPTION_KEY secret is not configured (minimum 16 characters required)");
  }
  return key;
}

export function getSessionSecret(env: Env): string {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error("SESSION_SECRET secret is not configured (minimum 16 characters required)");
  }
  return secret;
}

export function isAuthConfigured(env: Env): boolean {
  return Boolean(
    env.ADMIN_PASSWORD &&
      env.ADMIN_PASSWORD.trim().length > 0 &&
      env.SESSION_SECRET &&
      env.SESSION_SECRET.trim().length >= MIN_SECRET_LENGTH &&
      env.ENCRYPTION_KEY &&
      env.ENCRYPTION_KEY.trim().length >= MIN_SECRET_LENGTH
  );
}

export async function verifyAdminPassword(password: string, env: Env): Promise<boolean> {
  const expected = env.ADMIN_PASSWORD;
  if (!expected || expected.length === 0) {
    return false;
  }
  return timingSafeStringEqual(password, expected);
}

export async function createSessionToken(env: Env): Promise<string> {
  const secret = getSessionSecret(env);
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: "admin",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const headerB64 = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  );
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const data = `${headerB64}.${payloadB64}`;
  const sig = await signHmac(data, secret);
  return `${data}.${sig}`;
}

export async function revokeAllSessions(env: Env): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await env.RULE_CACHE.put(REVOKED_BEFORE_KV_KEY, String(now), {
    expirationTtl: SESSION_TTL_SECONDS + 3600,
  });
}

export async function verifySessionToken(token: string, env: Env): Promise<boolean> {
  if (!isAuthConfigured(env)) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, sig] = parts;

  let secret: string;
  try {
    secret = getSessionSecret(env);
  } catch {
    return false;
  }

  let header: JwtHeader;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as JwtHeader;
  } catch {
    return false;
  }

  if (header.alg !== "HS256" || header.typ !== "JWT") {
    return false;
  }

  const validSig = await verifyHmac(`${headerB64}.${payloadB64}`, sig, secret);
  if (!validSig) return false;

  try {
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(payloadB64))
    ) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      payload.sub !== "admin" ||
      typeof payload.exp !== "number" ||
      typeof payload.iat !== "number" ||
      payload.exp <= now ||
      payload.iat > now + 60
    ) {
      return false;
    }

    const revokedBeforeRaw = await env.RULE_CACHE.get(REVOKED_BEFORE_KV_KEY, "text");
    if (revokedBeforeRaw) {
      const revokedBefore = Number(revokedBeforeRaw);
      if (Number.isFinite(revokedBefore) && payload.iat <= revokedBefore) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Cryptographically verifies Cloudflare Access RS256 JWT assertion against the team's JWKS endpoint.
 * Requires explicit CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD configuration (fails closed otherwise).
 */
async function verifyCloudflareAccessJwt(jwt: string, env: Env): Promise<boolean> {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const expectedAud = env.CF_ACCESS_AUD?.trim();
  if (!teamDomain || !expectedAud) return false;

  const parts = jwt.split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: JwtHeader;
  let payload: CfAccessPayload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as JwtHeader;
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64))) as CfAccessPayload;
  } catch {
    return false;
  }

  if (header.alg !== "RS256" || !header.kid) return false;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) return false;
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return false;

  const expectedIss = `https://${teamDomain}`;
  if (payload.iss !== expectedIss) return false;

  const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
  if (!audList.includes(expectedAud)) return false;

  if (env.CF_ACCESS_ALLOWED_EMAILS) {
    const allowed = env.CF_ACCESS_ALLOWED_EMAILS.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length > 0 && (!payload.email || !allowed.includes(payload.email.toLowerCase()))) {
      return false;
    }
  }

  let keys: CfAccessJwk[] = [];
  const cachedJwks = await env.RULE_CACHE.get(CF_JWKS_KV_KEY, "json").catch(() => null);
  if (cachedJwks && Array.isArray((cachedJwks as { keys?: unknown }).keys)) {
    keys = (cachedJwks as { keys: CfAccessJwk[] }).keys;
  }

  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    try {
      const res = await fetch(`${expectedIss}/cdn-cgi/access/certs`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { keys?: CfAccessJwk[] };
      if (!Array.isArray(body.keys)) return false;
      keys = body.keys;
      await env.RULE_CACHE.put(CF_JWKS_KV_KEY, JSON.stringify({ keys }), { expirationTtl: 600 });
      jwk = keys.find((k) => k.kid === header.kid);
    } catch {
      return false;
    }
  }

  if (!jwk) return false;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBytes = new Uint8Array(base64UrlDecode(sigB64));
    const dataBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, dataBytes);
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context, token: string): void {
  const isSecure = new URL(c.req.url).protocol === "https:";
  setCookie(c, getCookieName(c), token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "Strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context): void {
  const isSecure = new URL(c.req.url).protocol === "https:";
  const opts = {
    httpOnly: true,
    secure: isSecure,
    sameSite: "Strict" as const,
    path: "/",
  };
  deleteCookie(c, SESSION_COOKIE_HTTP, opts);
  if (isSecure) {
    deleteCookie(c, SESSION_COOKIE_HTTPS, opts);
  }
}

export async function isRequestAuthenticated(c: Context<{ Bindings: Env }>): Promise<boolean> {
  // 1. Optional cryptographically verified Cloudflare Access Zero Trust JWT
  if (c.env.TRUST_CF_ACCESS === "true") {
    const cfJwt = c.req.header("Cf-Access-Jwt-Assertion");
    if (cfJwt && (await verifyCloudflareAccessJwt(cfJwt, c.env))) {
      return true;
    }
  }

  // 2. Signed HttpOnly session cookie
  const cookieToken = getCookie(c, getCookieName(c));
  if (cookieToken && (await verifySessionToken(cookieToken, c.env))) {
    return true;
  }

  // 3. Dedicated API_TOKEN Bearer auth (never reuses ADMIN_PASSWORD)
  const apiToken = c.env.API_TOKEN?.trim();
  const authHeader = c.req.header("Authorization");
  if (apiToken && apiToken.length >= 24 && authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (await timingSafeStringEqual(bearer, apiToken)) {
      return true;
    }
  }

  return false;
}

/**
 * CSRF guard for cookie-authenticated state-changing requests:
 * enforces strict Origin/Referer match against the Worker's own origin.
 */
export async function enforceSameOriginCsrf(c: Context<{ Bindings: Env }>, next: Next) {
  const method = c.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    await next();
    return;
  }

  // Skip CSRF check only for explicit Bearer API_TOKEN clients without session cookie
  const authHeader = c.req.header("Authorization");
  const hasSessionCookie = Boolean(getCookie(c, getCookieName(c)));
  if (authHeader?.startsWith("Bearer ") && !hasSessionCookie) {
    await next();
    return;
  }

  const expectedOrigin = new URL(c.req.url).origin;
  const originHeader = c.req.header("Origin");
  const refererHeader = c.req.header("Referer");

  let requestOrigin: string | null = null;
  if (originHeader) {
    requestOrigin = originHeader;
  } else if (refererHeader) {
    try {
      requestOrigin = new URL(refererHeader).origin;
    } catch {
      requestOrigin = null;
    }
  }

  if (!requestOrigin || requestOrigin !== expectedOrigin) {
    return c.json({ error: "CSRF validation failed: Origin mismatch" }, 403);
  }

  await next();
}

export async function requireAdminAuth(c: Context<{ Bindings: Env }>, next: Next) {
  const authed = await isRequestAuthenticated(c);
  if (!authed) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
}
