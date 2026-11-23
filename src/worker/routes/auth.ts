import { Hono } from "hono";
import { z } from "zod";
import {
  clearSessionCookie,
  createSessionToken,
  isAuthConfigured,
  isRequestAuthenticated,
  setSessionCookie,
  verifyAdminPassword,
  type AuthEnv,
} from "../security/auth";

const LoginSchema = z.object({
  password: z.string().min(1),
});

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get("/me", async (c) => {
  const authenticated = await isRequestAuthenticated(c);
  const env = c.env as unknown as AuthEnv;
  return c.json({
    authenticated,
    authConfigured: isAuthConfigured(env),
    appName: c.env.APP_NAME || "Proxy Router",
  });
});

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "请输入管理员密码" }, 400);
  }

  const env = c.env as unknown as AuthEnv;
  if (!isAuthConfigured(env)) {
    return c.json(
      { error: "服务未配置 ADMIN_PASSWORD Secret，请在 .dev.vars 或 wrangler secret 中设置" },
      500
    );
  }

  const valid = await verifyAdminPassword(parsed.data.password, env);
  if (!valid) {
    return c.json({ error: "密码错误" }, 401);
  }

  const token = await createSessionToken(env);
  setSessionCookie(c, token);
  return c.json({ ok: true });
});

authRoutes.post("/logout", (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});
