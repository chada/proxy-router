import { Hono } from "hono";
import { requireAdminAuth } from "./security/auth";
import { authRoutes } from "./routes/auth";
import { rulesetRoutes } from "./routes/rulesets";
import { proxyRoutes } from "./routes/proxies";
import { profileRoutes } from "./routes/profiles";
import { systemRoutes } from "./routes/system";
import { publicRoutes } from "./routes/public";

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      JSON.stringify({
        message: "unhandled_worker_error",
        path: c.req.path,
        method: c.req.method,
        error: message,
      })
    );
    return c.json({ error: "Internal server error", detail: message }, 500);
  });

  app.get("/api/health", (c) => {
    return c.json({ ok: true, service: c.env.APP_NAME || "Proxy Router", timestamp: new Date().toISOString() });
  });

  // Public subscription & rule-set endpoints (token or slug based)
  app.route("/", publicRoutes);

  // Admin authentication endpoints
  app.route("/api/auth", authRoutes);

  // Protected admin management APIs
  app.use("/api/rulesets/*", requireAdminAuth);
  app.use("/api/rulesets", requireAdminAuth);
  app.use("/api/proxies/*", requireAdminAuth);
  app.use("/api/proxies", requireAdminAuth);
  app.use("/api/profiles/*", requireAdminAuth);
  app.use("/api/profiles", requireAdminAuth);
  app.use("/api/system/*", requireAdminAuth);
  app.use("/api/system", requireAdminAuth);

  app.route("/api/rulesets", rulesetRoutes);
  app.route("/api/proxies", proxyRoutes);
  app.route("/api/profiles", profileRoutes);
  app.route("/api/system", systemRoutes);

  return app;
}
