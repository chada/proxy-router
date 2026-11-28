import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ProfileCreateSchema, TARGET_CLIENTS, type ProxyGroupConfig, type TargetClient } from "@shared/types";
import { hasValidationErrors, validateProxyGroup } from "@shared/proxyGroupValidation";
import {
  mergeProfileClientPresets,
  normalizeProfileClientPresets,
  serializeProfileClientPresets,
} from "@shared/presets";
import { getDb } from "../db";
import { profiles } from "../db/schema";
import { generateSecureToken } from "../security/crypto";
import {
  loadCompiledRuleSetsForRouting,
  parseProfileRow,
  renderProfileConfig,
  renderProfileNodesSubscription,
  renderProfileQxNodesList,
  renderProfileSurgeNodesList,
} from "../compilers/renderProfile";
import { getCanonicalClientExtension } from "./public";
import { resolveMatchedNodesForGroup } from "../compilers/clash";
import { aggregateProxyNodes, generateRecommendedProxyGroups } from "../engine/subscriptions";
import { testRuleMatch } from "../engine/matcher";

export const profileRoutes = new Hono<{ Bindings: Env }>();

function validateAllProxyGroups(groups: ProxyGroupConfig[]): string | null {
  for (let i = 0; i < groups.length; i++) {
    const errs = validateProxyGroup(groups[i], groups, i);
    if (hasValidationErrors(errs)) {
      const firstErr = Object.values(errs).find(Boolean);
      return `Proxy group "${groups[i].name || `#${i + 1}`}" validation failed: ${firstErr}`;
    }
  }
  return null;
}

profileRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const rows = await db.select().from(profiles).orderBy(asc(profiles.createdAt));
  return c.json({ items: rows.map(parseProfileRow) });
});

profileRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!row) return c.json({ error: "Profile not found" }, 404);
  return c.json({ profile: parseProfileRow(row) });
});

profileRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ProfileCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Validation failed" }, 400);
  }

  const data = parsed.data;
  const groupErr = validateAllProxyGroups(data.proxyGroups);
  if (groupErr) {
    return c.json({ error: groupErr }, 400);
  }

  const basePresets = normalizeProfileClientPresets({}, data.targetClient);
  const legacyPatch = {
    ...(data.clashPreset ? { clash: data.clashPreset } : {}),
    ...(data.openclashPreset ? { openclash: data.openclashPreset } : {}),
    ...(data.shadowrocketPreset ? { shadowrocket: data.shadowrocketPreset } : {}),
  };
  const mergedPresets = mergeProfileClientPresets(
    mergeProfileClientPresets(basePresets, legacyPatch),
    data.clientPresets
  );

  const db = getDb(c.env.DB);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.insert(profiles).values({
    id,
    name: data.name,
    description: data.description,
    token: generateSecureToken(24),
    targetClient: data.targetClient,
    finalPolicy: data.finalPolicy,
    proxySourceIdsJson: JSON.stringify(data.proxySourceIds),
    proxyGroupsJson: JSON.stringify(data.proxyGroups),
    routingRulesJson: JSON.stringify(data.routingRules),
    clientPresetJson: JSON.stringify(serializeProfileClientPresets(mergedPresets)),
    enabled: data.enabled,
    fetchCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  const [created] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  return c.json({ profile: parseProfileRow(created) }, 201);
});

profileRoutes.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = ProfileCreateSchema.partial().safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "Validation failed" }, 400);
  }

  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!existing) return c.json({ error: "Profile not found" }, 404);

  const data = parsed.data;
  if (data.proxyGroups !== undefined) {
    const groupErr = validateAllProxyGroups(data.proxyGroups);
    if (groupErr) {
      return c.json({ error: groupErr }, 400);
    }
  }

  const existingParsed = parseProfileRow(existing);
  const hasPresetUpdate = Boolean(
    data.clientPresets || data.clashPreset || data.openclashPreset || data.shadowrocketPreset
  );

  let nextClientPresetJson: string | undefined;
  if (hasPresetUpdate) {
    const legacyPatch = {
      ...(data.clashPreset
        ? existingParsed.targetClient === "openclash" && !data.openclashPreset && !data.clientPresets?.openclash
          ? { openclash: data.clashPreset }
          : { clash: data.clashPreset }
        : {}),
      ...(data.openclashPreset ? { openclash: data.openclashPreset } : {}),
      ...(data.shadowrocketPreset ? { shadowrocket: data.shadowrocketPreset } : {}),
    };
    const mergedPresets = mergeProfileClientPresets(
      mergeProfileClientPresets(existingParsed.clientPresets, legacyPatch),
      data.clientPresets
    );
    nextClientPresetJson = JSON.stringify(serializeProfileClientPresets(mergedPresets));
  }

  await db
    .update(profiles)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.targetClient !== undefined ? { targetClient: data.targetClient } : {}),
      ...(data.finalPolicy !== undefined ? { finalPolicy: data.finalPolicy } : {}),
      ...(data.proxySourceIds !== undefined
        ? { proxySourceIdsJson: JSON.stringify(data.proxySourceIds) }
        : {}),
      ...(data.proxyGroups !== undefined
        ? { proxyGroupsJson: JSON.stringify(data.proxyGroups) }
        : {}),
      ...(data.routingRules !== undefined
        ? { routingRulesJson: JSON.stringify(data.routingRules) }
        : {}),
      ...(nextClientPresetJson !== undefined ? { clientPresetJson: nextClientPresetJson } : {}),
      ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(profiles.id, id));

  const [updated] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  return c.json({ profile: parseProfileRow(updated) });
});

profileRoutes.post("/:id/duplicate", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!existing) return c.json({ error: "Profile not found" }, 404);

  const existingParsed = parseProfileRow(existing);
  const copySuffix = " (Copy)";
  const copyName = `${existingParsed.name.slice(0, 80 - copySuffix.length)}${copySuffix}`;
  const newId = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.insert(profiles).values({
    id: newId,
    name: copyName,
    description: existingParsed.description,
    token: generateSecureToken(24),
    targetClient: "universal",
    finalPolicy: existingParsed.finalPolicy,
    proxySourceIdsJson: JSON.stringify(existingParsed.proxySourceIds),
    proxyGroupsJson: JSON.stringify(existingParsed.proxyGroups),
    routingRulesJson: JSON.stringify(existingParsed.routingRules),
    clientPresetJson: JSON.stringify(serializeProfileClientPresets(existingParsed.clientPresets)),
    enabled: true,
    fetchCount: 0,
    lastFetchedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  const [created] = await db.select().from(profiles).where(eq(profiles.id, newId)).limit(1);
  return c.json({ profile: parseProfileRow(created) }, 201);
});

profileRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  await db.delete(profiles).where(eq(profiles.id, id));
  return c.json({ ok: true });
});

profileRoutes.post("/:id/rotate-token", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [existing] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!existing) return c.json({ error: "Profile not found" }, 404);

  const newToken = generateSecureToken(24);
  await db
    .update(profiles)
    .set({ token: newToken, updatedAt: new Date().toISOString() })
    .where(eq(profiles.id, id));

  return c.json({ token: newToken });
});

profileRoutes.get("/:id/preview", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!row) return c.json({ error: "Profile not found" }, 404);

  const profile = parseProfileRow(row);
  const origin = new URL(c.req.url).origin;
  const formatParam = c.req.query("format");

  if (formatParam === "shadowrocket-nodes") {
    const renderedNodes = await renderProfileNodesSubscription(c.env, profile, { plain: true });
    return c.json({
      content: renderedNodes.content,
      contentType: renderedNodes.contentType,
      filename: renderedNodes.filename,
      client: "shadowrocket" as TargetClient,
    });
  }
  if (formatParam === "surge-nodes") {
    const renderedNodes = await renderProfileSurgeNodesList(c.env, profile);
    return c.json({
      content: renderedNodes.content,
      contentType: renderedNodes.contentType,
      filename: renderedNodes.filename,
      client: "surge" as TargetClient,
    });
  }
  if (formatParam === "qx-nodes") {
    const renderedNodes = await renderProfileQxNodesList(c.env, profile);
    return c.json({
      content: renderedNodes.content,
      contentType: renderedNodes.contentType,
      filename: renderedNodes.filename,
      client: "quantumultx" as TargetClient,
    });
  }

  const overrideClient = TARGET_CLIENTS.includes(formatParam as TargetClient)
    ? (formatParam as TargetClient)
    : undefined;

  const fallbackClient: TargetClient = TARGET_CLIENTS.includes(profile.targetClient as TargetClient)
    ? (profile.targetClient as TargetClient)
    : "clash";
  const effectiveClient = overrideClient ?? fallbackClient;
  const ext = getCanonicalClientExtension(effectiveClient);
  const rendered = await renderProfileConfig(c.env, profile, origin, {
    overrideClient,
    updateUrl: `${origin}/sub/${profile.token}/${ext}`,
  });

  return c.json(rendered);
});

profileRoutes.post("/:id/auto-groups", async (c) => {
  const id = c.req.param("id");
  const rawBody = await c.req.json().catch(() => null);
  const bodyParsed = z
    .object({ proxySourceIds: z.array(z.string().max(64)).max(50).optional() })
    .safeParse(rawBody ?? {});

  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!row) return c.json({ error: "Profile not found" }, 404);

  const profile = parseProfileRow(row);
  const effectiveSourceIds = bodyParsed.success
    ? (bodyParsed.data.proxySourceIds ?? profile.proxySourceIds)
    : profile.proxySourceIds;
  const pool = await aggregateProxyNodes(
    c.env,
    effectiveSourceIds.length > 0 ? effectiveSourceIds : undefined
  );
  const groups = generateRecommendedProxyGroups(pool.aggregated, pool.sources);
  const groupMatches = Object.fromEntries(
    groups.map((g) => [g.name, resolveMatchedNodesForGroup(g, pool.aggregated)])
  );

  return c.json({
    totalNodes: pool.nodes.length,
    proxyGroups: groups,
    groupMatches,
  });
});

profileRoutes.get("/:id/group-matches", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!row) return c.json({ error: "Profile not found" }, 404);

  const profile = parseProfileRow(row);
  const pool = await aggregateProxyNodes(
    c.env,
    profile.proxySourceIds.length > 0 ? profile.proxySourceIds : undefined
  );

  const matches = Object.fromEntries(
    profile.proxyGroups.map((g) => [g.name, resolveMatchedNodesForGroup(g, pool.aggregated)])
  );

  return c.json({
    totalNodes: pool.nodes.length,
    matches,
  });
});

profileRoutes.post("/:id/test-match", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ query: z.string().min(1) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Enter a domain, URL, or IP to test" }, 400);
  }

  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!row) return c.json({ error: "Profile not found" }, 404);

  const profile = parseProfileRow(row);
  const compiledMap = await loadCompiledRuleSetsForRouting(c.env, profile.routingRules);
  const unsyncedRuleSets = Array.from(
    new Set(
      profile.routingRules
        .filter((r) => r.enabled && r.kind === "ruleset" && r.ruleSetSlug && !compiledMap[r.ruleSetSlug])
        .map((r) => r.ruleSetSlug!)
    )
  );
  const result = testRuleMatch(parsed.data.query, profile.routingRules, compiledMap, profile.finalPolicy);
  return c.json({ result, unsyncedRuleSets });
});
