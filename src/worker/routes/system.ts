import { Hono } from "hono";
import { desc } from "drizzle-orm";
import { getDb } from "../db";
import { profiles, proxySources, ruleSets, syncLogs } from "../db/schema";
import { seedDefaultPresets } from "../db/bootstrap";
import { syncAllRuleSets } from "../engine/pipeline";

export const systemRoutes = new Hono<{ Bindings: Env }>();

systemRoutes.get("/overview", async (c) => {
  const db = getDb(c.env.DB);
  const [allRuleSets, allProxies, allProfiles, recentLogs] = await Promise.all([
    db.select().from(ruleSets),
    db.select({ id: proxySources.id, kind: proxySources.kind, enabled: proxySources.enabled }).from(proxySources),
    db.select().from(profiles),
    db.select().from(syncLogs).orderBy(desc(syncLogs.createdAt)).limit(15),
  ]);

  const totalRules = allRuleSets.reduce((sum, rs) => sum + (rs.ruleCount || 0), 0);
  const syncedRuleSets = allRuleSets.filter((rs) => rs.lastSyncStatus === "ok").length;

  return c.json({
    stats: {
      ruleSetCount: allRuleSets.length,
      syncedRuleSets,
      totalRules,
      proxySourceCount: allProxies.length,
      subscriptionCount: allProxies.filter((p) => p.kind === "subscription").length,
      staticNodeSourceCount: allProxies.filter((p) => p.kind === "static").length,
      profileCount: allProfiles.length,
      totalFetches: allProfiles.reduce((sum, p) => sum + (p.fetchCount || 0), 0),
    },
    recentLogs,
  });
});

systemRoutes.post("/seed", async (c) => {
  const result = await seedDefaultPresets(c.env);
  return c.json({ ok: true, result });
});

systemRoutes.post("/sync-all", async (c) => {
  const ownOrigin = new URL(c.req.url).origin;
  const results = await syncAllRuleSets(c.env, "manual", ownOrigin);
  return c.json({
    ok: true,
    total: results.length,
    succeeded: results.filter((r) => r.status === "ok").length,
    partial: results.filter((r) => r.status === "partial").length,
    failed: results.filter((r) => r.status === "error").length,
    results,
  });
});
