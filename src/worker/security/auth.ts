import type { Context, Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { base64UrlDecode, base64UrlEncode, signHmac, timingSafeStringEqual, verifyHmac } from "./crypto";

export const SESSION_COOKIE_NAME = "pr_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface SessionPayload {
  sub: "admin";
  iat: number;
  exp: number;
}

export interface AuthEnv {
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  ENCRYPTION_KEY?: string;
  TRUST_CF_ACCESS?: string;
}

export function getEncryptionKey(env: AuthEnv): string {
  return env.ENCRYPTION_KEY || env.SESSION_SECRET || env.ADMIN_PASSWORD || "proxy-router-dev-key";
}

function getSessionSecret(env: AuthEnv): string {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || "proxy-router-dev-session-secret";
}

export function isAuthConfigured(env: AuthEnv): boolean {
  return Boolean(env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length > 0);
}

export async function verifyAdminPassword(password: string, env: AuthEnv): Promise<boolean> {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) {
    return false;
  }
  return timingSafeStringEqual(password, expected);
}

export async function createSessionToken(env: AuthEnv): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: "admin",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const headerB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const data = `${headerB64}.${payloadB64}`;
  const sig = await signHmac(data, getSessionSecret(env));
  return `${data}.${sig}`;
}

export async function verifySessionToken(token: string, env: AuthEnv): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, sig] = parts;
  const valid = await verifyHmac(`${headerB64}.${payloadB64}`, sig, getSessionSecret(env));
  if (!valid) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64))) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    return payload.sub === "admin" && typeof payload.exp === "number" && payload.exp > now;
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context, token: string): void {
  const isSecure = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
}

export async function isRequestAuthenticated(c: Context<{ Bindings: Env }>): Promise<boolean> {
  const env = c.env as unknown as AuthEnv;

  // Optional Cloudflare Access Zero Trust support
  if (env.TRUST_CF_ACCESS === "true") {
    const cfEmail = c.req.header("Cf-Access-Authenticated-User-Email");
    const cfJwt = c.req.header("Cf-Access-Jwt-Assertion");
    if (cfEmail && cfJwt) return true;
  }

  // Cookie session
  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken && (await verifySessionToken(cookieToken, env))) {
    return true;
  }

  // Optional Bearer token (for automation/scripts using ADMIN_PASSWORD)
  const authHeader = c.req.header("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (await verifyAdminPassword(bearer, env)) {
      return true;
    }
  }

  return false;
}

export async function requireAdminAuth(c: Context<{ Bindings: Env }>, next: Next) {
  const authed = await isRequestAuthenticated(c);
  if (!authed) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
}
