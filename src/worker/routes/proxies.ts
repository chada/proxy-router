import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ProxySourceCreateSchema } from "@shared/types";
import { getDb } from "../db";
import { proxySources } from "../db/schema";
import { decryptSecret, encryptSecret } from "../security/crypto";
import { getEncryptionKey, type AuthEnv } from "../security/auth";
import {
  parseStaticProxies,
  parseSubscriptionUserinfo,
} from "../engine/parsers/proxies";
import {
  aggregateProxyNodes,
  deleteCachedProxySource,
  getCachedProxySource,
  syncAllProxySources,
  syncProxySource,
} from "../engine/subscriptions";

export const proxyRoutes = new Hono<{ Bindings: Env }>();

function maskUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.slice(0, 14)}***`;
  } catch {
    return "***";
  }
}

proxyRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const encKey = getEncryptionKey(c.env as unknown as AuthEnv);
  const rows = await db.select().from(proxySources).orderBy(asc(proxySources.createdAt));

  const items = await Promise.all(
    rows.map(async (row) => {
      let summary = "";
      let parsedNodes: Array<{ name: string; type: string; server: string; port: number }> = [];

      try {
        const plain = await decryptSecret(row.encryptedPayload, encKey);
        if (row.kind === "subscription") {
          summary = maskUrl(plain);
          const cached = await getCachedProxySource(c.env.RULE_CACHE, row.id);
          if (cached?.nodes) {
            parsedNodes = cached.nodes.map((n) => ({
              name: n.name,
              type: n.type,
              server: n.server,
              port: n.port,
            }));
          }
        } else {
          const nodes = parseStaticProxies(plain, {
            prefix: row.prefix || undefined,
            dialerProxy: row.dialerProxy || undefined,
            excludePattern: row.excludePattern || undefined,
          });
          parsedNodes = nodes.map((n) => ({
            name: n.name,
            type: n.type,
            server: n.server,
            port: n.port,
          }));
          summary = `${nodes.length} 个静态节点`;
        }
      } catch {
        summary = "(无法解密，请检查 ENCRYPTION_KEY)";
      }

      return {
        id: row.id,
        name: row.name,
        kind: row.kind,
        summary,
        parsedNodes,
        nodeCount: parsedNodes.length || row.nodeCount,
        providerInterval: row.providerInterval,
        healthCheckUrl: row.healthCheckUrl,
        prefix: row.prefix,
        dialerProxy: row.dialerProxy,
        excludePattern: row.excludePattern,
        lastSyncedAt: row.lastSyncedAt,
        lastSyncStatus: row.lastSyncStatus,
        lastSyncError: row.lastSyncError,
        userinfo: parseSubscriptionUserinfo(row.userinfoHeader),
        enabled: row.enabled,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    })
  );

  return c.json({ items });
});

proxyRoutes.get("/nodes", async (c) => {
  const sourceIdsParam = c.req.query("sourceIds");
  const sourceIds = sourceIdsParam
    ? sourceIdsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const pool = await aggregateProxyNodes(c.env, sourceIds);
  return c.json({
    totalCount: pool.aggregated.length,
    mergedUserinfo: parseSubscriptionUserinfo(pool.mergedUserinfoHeader),
    sources: pool.sources,
    nodes: pool.aggregated.map((item) => ({
      name: item.node.name,
      type: item.node.type,
      server: item.node.server,
      port: item.node.port,
      dialerProxy: typeof item.node["dialer-proxy"] === "string" ? item.node["dialer-proxy"] : "",
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      sourceKind: item.sourceKind,
    })),
  });
});

proxyRoutes.post("/parse-preview", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      payload: z.string(),
      prefix: z.string().optional(),
      dialerProxy: z.string().optional(),
      excludePattern: z.string().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "参数无效" }, 400);
  }

  const nodes = parseStaticProxies(parsed.data.payload, {
    prefix: parsed.data.prefix,
    dialerProxy: parsed.data.dialerProxy,
    excludePattern: parsed.data.excludePattern,
  });

  return c.json({ count: nodes.length, nodes });
});

proxyRoutes.post("/sync-all", async (c) => {
  const results = await syncAllProxySources(c.env);
  return c.json({
    ok: true,
    total: results.length,
    succeeded: results.filter((r) => r.status === "ok").length,
    fallback: results.filter((r) => r.status === "fallback").length,
    failed: results.filter((r) => r.status === "error").length,
    totalNodes: results.reduce((sum, r) => sum + r.nodeCount, 0),
    results,
  });
});

proxyRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ProxySourceCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "参数校验失败" }, 400);
  }

  if (parsed.data.kind === "subscription") {
    try {
      new URL(parsed.data.payload.trim());
    } catch {
      return c.json({ error: "机场订阅必须是合法的 HTTP(S) URL" }, 400);
    }
  } else {
    const testNodes = parseStaticProxies(parsed.data.payload, {
      excludePattern: parsed.data.excludePattern || undefined,
    });
    if (testNodes.length === 0) {
      return c.json(
        { error: "未能解析出任何有效节点，支持 vless/vmess/trojan/ss/hysteria2/tuic 链接或 Clash YAML" },
        400
      );
    }
  }

  const encKey = getEncryptionKey(c.env as unknown as AuthEnv);
  const encryptedPayload = await encryptSecret(parsed.data.payload.trim(), encKey);

  const db = getDb(c.env.DB);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.insert(proxySources).values({
    id,
    name: parsed.data.name,
    kind: parsed.data.kind,
    encryptedPayload,
    providerInterval: parsed.data.providerInterval,
    healthCheckUrl: parsed.data.healthCheckUrl,
    prefix: parsed.data.prefix,
    dialerProxy: parsed.data.dialerProxy,
    excludePattern: parsed.data.excludePattern,
    nodeCount: 0,
    lastSyncStatus: "pending",
    enabled: parsed.data.enabled,
    createdAt: now,
    updatedAt: now,
  });

  // Immediately pull & cache nodes so they appear in the unified pool right away
  let syncResult = null;
  try {
    syncResult = await syncProxySource(c.env, id);
  } catch {
    // Non-fatal on creation; user can retry sync manually
  }

  return c.json({ id, ok: true, syncResult }, 201);
});

proxyRoutes.post("/:id/sync", async (c) => {
  const id = c.req.param("id");
  try {
    const result = await syncProxySource(c.env, id);
    return c.json({ result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 500);
  }
});

proxyRoutes.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = ProxySourceCreateSchema.partial().safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "参数无效" }, 400);
  }

  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(proxySources).where(eq(proxySources.id, id)).limit(1);
  if (!existing) return c.json({ error: "ProxySource not found" }, 404);

  const encKey = getEncryptionKey(c.env as unknown as AuthEnv);
  let encryptedPayload: string | undefined;
  if (parsed.data.payload && parsed.data.payload.trim().length > 0) {
    encryptedPayload = await encryptSecret(parsed.data.payload.trim(), encKey);
  }

  await db
    .update(proxySources)
    .set({
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
      ...(encryptedPayload !== undefined ? { encryptedPayload } : {}),
      ...(parsed.data.providerInterval !== undefined
        ? { providerInterval: parsed.data.providerInterval }
        : {}),
      ...(parsed.data.healthCheckUrl !== undefined
        ? { healthCheckUrl: parsed.data.healthCheckUrl }
        : {}),
      ...(parsed.data.prefix !== undefined ? { prefix: parsed.data.prefix } : {}),
      ...(parsed.data.dialerProxy !== undefined ? { dialerProxy: parsed.data.dialerProxy } : {}),
      ...(parsed.data.excludePattern !== undefined
        ? { excludePattern: parsed.data.excludePattern }
        : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(proxySources.id, id));

  return c.json({ ok: true });
});

proxyRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  await db.delete(proxySources).where(eq(proxySources.id, id));
  await deleteCachedProxySource(c.env.RULE_CACHE, id);
  return c.json({ ok: true });
});
