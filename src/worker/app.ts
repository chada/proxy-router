import { Hono } from "hono";
import { enforceSameOriginCsrf, requireAdminAuth } from "./security/auth";
import { redactUrlsFromText } from "./security/net";
import { authRoutes } from "./routes/auth";
import { rulesetRoutes } from "./routes/rulesets";
import { proxyRoutes } from "./routes/proxies";
import { profileRoutes } from "./routes/profiles";
import { systemRoutes } from "./routes/system";
import { publicRoutes } from "./routes/public";

const PUBLIC_API_PREFIXES = ["/api/health", "/api/auth/"];

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  // Global HTTP security headers
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

    const path = c.req.path;
    if (path.startsWith("/api/")) {
      c.header("Cache-Control", "no-store");
    } else if (path.startsWith("/sub/") || path.startsWith("/rules/")) {
      c.header("X-Robots-Tag", "noindex, nofollow");
    }
  });

  app.onError((err, c) => {
    const requestId = crypto.randomUUID().slice(0, 12);
    const message = redactUrlsFromText(err instanceof Error ? err.message : "Unknown error");
    const safePath = c.req.path.startsWith("/sub/") ? "/sub/[REDACTED]" : c.req.path;
    console.error(
      JSON.stringify({
        message: "unhandled_worker_error",
        requestId,
        path: safePath,
        method: c.req.method,
        error: message,
      })
    );
    return c.json({ error: "Internal server error", requestId }, 500);
  });

  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      service: c.env.APP_NAME || "Proxy Router",
      timestamp: new Date().toISOString(),
    });
  });

  // Public subscription & rule-set endpoints (token or slug based)
  app.route("/", publicRoutes);

  // Enforce same-origin CSRF check on all state-changing /api/* requests
  app.use("/api/*", enforceSameOriginCsrf);

  // Deny-by-default authentication guard for all /api/* except /api/health and /api/auth/*
  app.use("/api/*", async (c, next) => {
    const path = c.req.path;
    if (
      path === "/api/health" ||
      PUBLIC_API_PREFIXES.some((prefix) => path.startsWith(prefix))
    ) {
      await next();
      return;
    }
    return requireAdminAuth(c, next);
  });

  // Admin authentication & protected management APIs
  app.route("/api/auth", authRoutes);
  app.route("/api/rulesets", rulesetRoutes);
  app.route("/api/proxies", proxyRoutes);
  app.route("/api/profiles", profileRoutes);
  app.route("/api/system", systemRoutes);

  return app;
}
