import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { RulePatchSchema, RuleSetCreateSchema, RuleSourceSchema } from "@shared/types";
import { getDb } from "../db";
import { rulePatches, ruleSets, ruleSources } from "../db/schema";
import { validateOutboundUrl } from "../security/net";
import {
  deleteCompiledRuleSetCache,
  getCompiledRuleSet,
  rawSourceCacheKey,
  syncRuleSet,
} from "../engine/pipeline";

export const rulesetRoutes = new Hono<{ Bindings: Env }>();

rulesetRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const sets = await db.select().from(ruleSets).orderBy(asc(ruleSets.category), asc(ruleSets.slug));
  const sources = await db.select().from(ruleSources);
  const patches = await db.select().from(rulePatches);

  const sourceCountBySet = new Map<string, number>();
  for (const s of sources) {
    sourceCountBySet.set(s.ruleSetId, (sourceCountBySet.get(s.ruleSetId) ?? 0) + 1);
  }
  const patchCountBySet = new Map<string, number>();
  for (const p of patches) {
    patchCountBySet.set(p.ruleSetId, (patchCountBySet.get(p.ruleSetId) ?? 0) + 1);
  }

  return c.json({
    items: sets.map((rs) => ({
      ...rs,
      sourceCount: sourceCountBySet.get(rs.id) ?? 0,
      patchCount: patchCountBySet.get(rs.id) ?? 0,
    })),
  });
});

rulesetRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  if (!rs) return c.json({ error: "RuleSet not found" }, 404);

  const sources = await db
    .select()
    .from(ruleSources)
    .where(eq(ruleSources.ruleSetId, id))
    .orderBy(asc(ruleSources.sortOrder), asc(ruleSources.createdAt));

  const patches = await db
    .select()
    .from(rulePatches)
    .where(eq(rulePatches.ruleSetId, id))
    .orderBy(asc(rulePatches.createdAt));

  const compiled = await getCompiledRuleSet(c.env.RULE_CACHE, rs.slug);

  return c.json({
    ruleSet: rs,
    sources,
    patches,
    compiledPreview: compiled
      ? {
          updatedAt: compiled.updatedAt,
          contentHash: compiled.contentHash,
          totalEntries: compiled.entries.length,
          entries: compiled.entries.slice(0, 200),
          sourceStats: compiled.sourceStats,
        }
      : null,
  });
});

rulesetRoutes.get("/:id/entries", async (c) => {
  const id = c.req.param("id");
  const q = (c.req.query("q") || "").trim().toLowerCase();
  const rawLimit = Number(c.req.query("limit") || "200");
  const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 200;

  const db = getDb(c.env.DB);
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  if (!rs) return c.json({ error: "RuleSet not found" }, 404);

  const compiled = await getCompiledRuleSet(c.env.RULE_CACHE, rs.slug);
  if (!compiled) {
    return c.json({
      compiled: false,
      updatedAt: null,
      totalEntries: 0,
      matchedEntries: 0,
      entries: [],
    });
  }

  const filtered = q
    ? compiled.entries.filter(
        (e) =>
          e.value.toLowerCase().includes(q) ||
          e.type.toLowerCase().includes(q) ||
          (e.source ?? "").toLowerCase().includes(q)
      )
    : compiled.entries;

  return c.json({
    compiled: true,
    updatedAt: compiled.updatedAt,
    totalEntries: compiled.entries.length,
    matchedEntries: filtered.length,
    entries: filtered.slice(0, limit),
  });
});

rulesetRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = RuleSetCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Validation failed" }, 400);
  }

  const db = getDb(c.env.DB);
  const existing = await db
    .select({ id: ruleSets.id })
    .from(ruleSets)
    .where(eq(ruleSets.slug, parsed.data.slug))
    .limit(1);

  if (existing.length > 0) {
    return c.json({ error: `Slug "${parsed.data.slug}" already exists` }, 409);
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await db.insert(ruleSets).values({
    id,
    slug: parsed.data.slug,
    name: parsed.data.name,
    category: parsed.data.category,
    description: parsed.data.description,
    ruleCount: 0,
    contentHash: "",
    lastSyncStatus: "pending",
    createdAt: now,
    updatedAt: now,
  });

  const [created] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  return c.json({ ruleSet: created }, 201);
});

rulesetRoutes.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = RuleSetCreateSchema.partial().omit({ slug: true }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Validation failed" }, 400);
  }

  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  if (!existing) return c.json({ error: "RuleSet not found" }, 404);

  const now = new Date().toISOString();
  await db
    .update(ruleSets)
    .set({
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      updatedAt: now,
    })
    .where(eq(ruleSets.id, id));

  const [updated] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  return c.json({ ruleSet: updated });
});

rulesetRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(ruleSets).where(eq(ruleSets.id, id)).limit(1);
  if (!existing) return c.json({ error: "RuleSet not found" }, 404);

  await db.delete(ruleSets).where(eq(ruleSets.id, id));
  await deleteCompiledRuleSetCache(c.env.RULE_CACHE, existing.slug);
  return c.json({ ok: true });
});

// Rule Sources CRUD
rulesetRoutes.post("/:id/sources", async (c) => {
  const ruleSetId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = RuleSourceSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Invalid rule source parameters" }, 400);
  }

  const ownOrigin = new URL(c.req.url).origin;
  if (parsed.data.parserType !== "inline" && parsed.data.url) {
    try {
      validateOutboundUrl(parsed.data.url, ownOrigin);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid rule source URL" }, 400);
    }
  }

  const db = getDb(c.env.DB);
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, ruleSetId)).limit(1);
  if (!rs) return c.json({ error: "RuleSet not found" }, 404);

  const now = new Date().toISOString();
  const sourceId = crypto.randomUUID();
  await db.insert(ruleSources).values({
    id: sourceId,
    ruleSetId,
    name: parsed.data.name,
    parserType: parsed.data.parserType,
    url: parsed.data.url || null,
    inlineContent: parsed.data.inlineContent || "",
    groupName: parsed.data.groupName,
    enabled: parsed.data.enabled,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  });

  if (parsed.data.parserType === "inline") {
    await syncRuleSet(c.env, ruleSetId, "manual");
  }

  const [source] = await db.select().from(ruleSources).where(eq(ruleSources.id, sourceId)).limit(1);
  return c.json({ source }, 201);
});

rulesetRoutes.patch("/:id/sources/:sourceId", async (c) => {
  const ruleSetId = c.req.param("id");
  const sourceId = c.req.param("sourceId");
  const body = await c.req.json().catch(() => null);
  const parsed = RuleSourceSchema.partial().safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Invalid parameters" }, 400);
  }

  const ownOrigin = new URL(c.req.url).origin;
  if (parsed.data.url) {
    try {
      validateOutboundUrl(parsed.data.url, ownOrigin);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid rule source URL" }, 400);
    }
  }

  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(ruleSources).where(eq(ruleSources.id, sourceId)).limit(1);
  if (!existing || existing.ruleSetId !== ruleSetId) {
    return c.json({ error: "Source not found" }, 404);
  }

  const now = new Date().toISOString();
  await db
    .update(ruleSources)
    .set({
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.parserType !== undefined ? { parserType: parsed.data.parserType } : {}),
      ...(parsed.data.url !== undefined ? { url: parsed.data.url || null } : {}),
      ...(parsed.data.inlineContent !== undefined
        ? { inlineContent: parsed.data.inlineContent }
        : {}),
      ...(parsed.data.groupName !== undefined ? { groupName: parsed.data.groupName } : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      updatedAt: now,
    })
    .where(eq(ruleSources.id, sourceId));

  const isInline = (parsed.data.parserType ?? existing.parserType) === "inline";
  if (isInline) {
    await syncRuleSet(c.env, ruleSetId, "manual");
  }

  const [updated] = await db.select().from(ruleSources).where(eq(ruleSources.id, sourceId)).limit(1);
  return c.json({ source: updated, needsSync: !isInline });
});

rulesetRoutes.delete("/:id/sources/:sourceId", async (c) => {
  const ruleSetId = c.req.param("id");
  const sourceId = c.req.param("sourceId");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(ruleSources).where(eq(ruleSources.id, sourceId)).limit(1);
  if (!existing || existing.ruleSetId !== ruleSetId) {
    return c.json({ error: "Source not found" }, 404);
  }

  await db.delete(ruleSources).where(eq(ruleSources.id, sourceId));
  await c.env.RULE_CACHE.delete(rawSourceCacheKey(sourceId));
  if (existing.parserType === "inline") {
    await syncRuleSet(c.env, ruleSetId, "manual");
  }
  return c.json({ ok: true });
});

// Rule Patches CRUD
rulesetRoutes.post("/:id/patches", async (c) => {
  const ruleSetId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = RulePatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Invalid patch parameters" }, 400);
  }

  const db = getDb(c.env.DB);
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, ruleSetId)).limit(1);
  if (!rs) return c.json({ error: "RuleSet not found" }, 404);

  const patchId = crypto.randomUUID();
  await db.insert(rulePatches).values({
    id: patchId,
    ruleSetId,
    action: parsed.data.action,
    ruleType: parsed.data.ruleType,
    value: parsed.data.value.trim(),
    noResolve: parsed.data.noResolve,
    comment: parsed.data.comment,
    createdAt: new Date().toISOString(),
  });

  // Immediately re-compile using cached/remote sources
  const syncResult = await syncRuleSet(c.env, ruleSetId, "manual");
  const [patch] = await db.select().from(rulePatches).where(eq(rulePatches.id, patchId)).limit(1);
  return c.json({ patch, syncResult }, 201);
});

rulesetRoutes.delete("/:id/patches/:patchId", async (c) => {
  const ruleSetId = c.req.param("id");
  const patchId = c.req.param("patchId");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(rulePatches).where(eq(rulePatches.id, patchId)).limit(1);
  if (!existing || existing.ruleSetId !== ruleSetId) {
    return c.json({ error: "Patch not found" }, 404);
  }

  await db.delete(rulePatches).where(eq(rulePatches.id, patchId));
  const syncResult = await syncRuleSet(c.env, ruleSetId, "manual");
  return c.json({ ok: true, syncResult });
});

rulesetRoutes.post("/:id/sync", async (c) => {
  const ruleSetId = c.req.param("id");
  const ownOrigin = new URL(c.req.url).origin;
  try {
    const result = await syncRuleSet(c.env, ruleSetId, "manual", ownOrigin);
    return c.json({ result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Sync failed";
    return c.json({ error: msg }, 500);
  }
});
