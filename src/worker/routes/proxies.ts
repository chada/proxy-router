import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ProxySourceCreateSchema } from "@shared/types";
import { getDb } from "../db";
import { proxySources } from "../db/schema";
import { encryptSecret } from "../security/crypto";
import { getEncryptionKey } from "../security/auth";
import { validateOutboundUrl } from "../security/net";
import {
  parseStaticProxies,
  parseSubscriptionUserinfo,
} from "../engine/parsers/proxies";
import {
  aggregateProxyNodes,
  decryptProxyPayload,
  deleteCachedProxySource,
  getCachedProxySource,
  proxySourceAad,
  syncAllProxySources,
  syncProxySource,
} from "../engine/subscriptions";

export const proxyRoutes = new Hono<{ Bindings: Env }>();

function maskUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.protocol}//${parsed.host}/***`;
  } catch {
    return "***";
  }
}

proxyRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const encKey = getEncryptionKey(c.env);
  const rows = await db.select().from(proxySources).orderBy(asc(proxySources.createdAt));

  const items = await Promise.all(
    rows.map(async (row) => {
      let summary = "";
      let parsedNodes: Array<{ name: string; type: string; server: string; port: number }> = [];

      try {
        const plain = await decryptProxyPayload(row.encryptedPayload, row.id, encKey);
        if (row.kind === "subscription") {
          summary = maskUrl(plain);
          const cached = await getCachedProxySource(c.env, row.id);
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
          summary = `${nodes.length} static nodes`;
        }
      } catch {
        summary = "(Decryption failed — check ENCRYPTION_KEY)";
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
      payload: z.string().max(256 * 1024),
      prefix: z.string().max(30).optional(),
      dialerProxy: z.string().max(60).optional(),
      excludePattern: z.string().max(200).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "Invalid parameters" }, 400);
  }

  const nodes = parseStaticProxies(parsed.data.payload, {
    prefix: parsed.data.prefix,
    dialerProxy: parsed.data.dialerProxy,
    excludePattern: parsed.data.excludePattern,
  });

  return c.json({ count: nodes.length, nodes });
});

proxyRoutes.post("/sync-all", async (c) => {
  const ownOrigin = new URL(c.req.url).origin;
  const results = await syncAllProxySources(c.env, ownOrigin);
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
    return c.json({ error: parsed.error.issues[0]?.message || "Validation failed" }, 400);
  }

  const ownOrigin = new URL(c.req.url).origin;
  if (parsed.data.kind === "subscription") {
    try {
      validateOutboundUrl(parsed.data.payload.trim(), ownOrigin);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid subscription URL" }, 400);
    }
  } else {
    const testNodes = parseStaticProxies(parsed.data.payload, {
      excludePattern: parsed.data.excludePattern || undefined,
    });
    if (testNodes.length === 0) {
      return c.json(
        { error: "No valid nodes could be parsed. Supports vless/vmess/trojan/ss/hysteria2/tuic URIs or Clash YAML." },
        400
      );
    }
  }

  const encKey = getEncryptionKey(c.env);
  const id = crypto.randomUUID();
  const encryptedPayload = await encryptSecret(
    parsed.data.payload.trim(),
    encKey,
    proxySourceAad(id)
  );

  const db = getDb(c.env.DB);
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

  let syncResult = null;
  try {
    syncResult = await syncProxySource(c.env, id, ownOrigin);
  } catch {
    // Non-fatal on creation; user can retry sync manually
  }

  return c.json({ id, ok: true, syncResult }, 201);
});

proxyRoutes.post("/:id/sync", async (c) => {
  const id = c.req.param("id");
  const ownOrigin = new URL(c.req.url).origin;
  try {
    const result = await syncProxySource(c.env, id, ownOrigin);
    return c.json({ result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Sync failed";
    return c.json({ error: msg }, 500);
  }
});

const ProxySourcePatchSchema = ProxySourceCreateSchema.partial().extend({
  payload: z.string().max(256 * 1024).optional(),
});

proxyRoutes.get("/:id/payload", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(proxySources).where(eq(proxySources.id, id)).limit(1);
  if (!existing) return c.json({ error: "ProxySource not found" }, 404);

  try {
    const plain = await decryptProxyPayload(existing.encryptedPayload, existing.id, getEncryptionKey(c.env));
    return c.json({ payload: plain }, 200, { "Cache-Control": "no-store" });
  } catch {
    return c.json({ error: "Failed to decrypt proxy source payload — check ENCRYPTION_KEY" }, 500);
  }
});

proxyRoutes.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = ProxySourcePatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Invalid parameters" }, 400);
  }

  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(proxySources).where(eq(proxySources.id, id)).limit(1);
  if (!existing) return c.json({ error: "ProxySource not found" }, 404);

  const ownOrigin = new URL(c.req.url).origin;
  const nextKind = parsed.data.kind ?? existing.kind;
  const encKey = getEncryptionKey(c.env);
  let encryptedPayload: string | undefined;

  if (parsed.data.payload && parsed.data.payload.trim().length > 0) {
    const trimmedPayload = parsed.data.payload.trim();
    if (nextKind === "subscription") {
      try {
        validateOutboundUrl(trimmedPayload, ownOrigin);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid subscription URL" }, 400);
      }
    } else {
      const testNodes = parseStaticProxies(trimmedPayload, {
        excludePattern: parsed.data.excludePattern ?? existing.excludePattern,
      });
      if (testNodes.length === 0) {
        return c.json({ error: "No valid static nodes could be parsed" }, 400);
      }
    }
    encryptedPayload = await encryptSecret(trimmedPayload, encKey, proxySourceAad(id));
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

  // Invalidate stale KV cache whenever payload or filtering fields change
  const cacheAffected =
    encryptedPayload !== undefined ||
    parsed.data.kind !== undefined ||
    parsed.data.prefix !== undefined ||
    parsed.data.dialerProxy !== undefined ||
    parsed.data.excludePattern !== undefined ||
    parsed.data.enabled === false;

  if (cacheAffected) {
    await deleteCachedProxySource(c.env.RULE_CACHE, id);
  }

  const nextEnabled = parsed.data.enabled ?? existing.enabled;
  let syncResult = null;
  if (cacheAffected && nextEnabled) {
    try {
      syncResult = await syncProxySource(c.env, id, ownOrigin);
    } catch {
      // Non-fatal on patch; user can retry sync manually
    }
  }

  return c.json({ ok: true, syncResult });
});

proxyRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  await db.delete(proxySources).where(eq(proxySources.id, id));
  await deleteCachedProxySource(c.env.RULE_CACHE, id);
  return c.json({ ok: true });
});
