import { Hono } from "hono";
import { z } from "zod";
import {
  clearSessionCookie,
  createSessionToken,
  isAuthConfigured,
  isRequestAuthenticated,
  revokeAllSessions,
  setSessionCookie,
  verifyAdminPassword,
} from "../security/auth";
import { sha256Hex } from "../security/crypto";

const LoginSchema = z.object({
  password: z.string().min(1).max(256),
});

const MAX_FAILED_ATTEMPTS = 8;
const RATE_LIMIT_WINDOW_SECONDS = 900; // 15 minutes

async function getLoginRateLimitKey(c: import("hono").Context<{ Bindings: Env }>): Promise<string> {
  const ip =
    c.req.header("CF-Connecting-IP") ||
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown";
  const hash = (await sha256Hex(ip)).slice(0, 24);
  return `auth:login-fail:${hash}`;
}

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get("/me", async (c) => {
  const authenticated = await isRequestAuthenticated(c);
  return c.json({
    authenticated,
    authConfigured: isAuthConfigured(c.env),
    appName: c.env.APP_NAME || "Proxy Router",
  });
});

authRoutes.post("/login", async (c) => {
  const rateKey = await getLoginRateLimitKey(c);
  const attemptsRaw = await c.env.RULE_CACHE.get(rateKey, "text");
  const attempts = attemptsRaw ? Number(attemptsRaw) : 0;

  if (Number.isFinite(attempts) && attempts >= MAX_FAILED_ATTEMPTS) {
    return c.json(
      { error: "Too many failed login attempts. Try again in 15 minutes." },
      429,
      { "Retry-After": String(RATE_LIMIT_WINDOW_SECONDS) }
    );
  }

  const body = await c.req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Please enter the admin password" }, 400);
  }

  if (!isAuthConfigured(c.env)) {
    return c.json(
      {
        error:
          "Security secrets are incomplete (requires ADMIN_PASSWORD, SESSION_SECRET >= 16 chars, ENCRYPTION_KEY >= 16 chars)",
      },
      500
    );
  }

  const valid = await verifyAdminPassword(parsed.data.password, c.env);
  if (!valid) {
    const nextAttempts = (Number.isFinite(attempts) ? attempts : 0) + 1;
    await c.env.RULE_CACHE.put(rateKey, String(nextAttempts), {
      expirationTtl: RATE_LIMIT_WINDOW_SECONDS,
    });
    return c.json({ error: "Incorrect password" }, 401);
  }

  await c.env.RULE_CACHE.delete(rateKey);
  const token = await createSessionToken(c.env);
  setSessionCookie(c, token);
  return c.json({ ok: true });
});

authRoutes.post("/logout", async (c) => {
  if (await isRequestAuthenticated(c)) {
    await revokeAllSessions(c.env);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});
