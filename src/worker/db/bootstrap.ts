import { eq } from "drizzle-orm";
import { PRESET_PROFILES, PRESET_RULE_SETS } from "@shared/presets";
import { getDb } from "./index";
import { profiles, ruleSets, ruleSources } from "./schema";
import { generateSecureToken } from "../security/crypto";
import { syncRuleSet } from "../engine/pipeline";

export interface SeedResult {
  createdRuleSets: number;
  createdProfiles: number;
  syncedInlineSets: number;
}

/**
 * Idempotently seeds built-in VPSDance/ai-proxy-rules & essential rule sets + starter profiles.
 * Immediately compiles inline rule sets into KV so they work even offline.
 */
export async function seedDefaultPresets(env: Env): Promise<SeedResult> {
  const db = getDb(env.DB);
  const nowIso = new Date().toISOString();

  let createdRuleSets = 0;
  let createdProfiles = 0;
  let syncedInlineSets = 0;
  const inlineRuleSetIds: string[] = [];

  for (const preset of PRESET_RULE_SETS) {
    const existing = await db
      .select({ id: ruleSets.id })
      .from(ruleSets)
      .where(eq(ruleSets.slug, preset.slug))
      .limit(1);

    if (existing.length > 0) continue;

    const rsId = crypto.randomUUID();
    await db.insert(ruleSets).values({
      id: rsId,
      slug: preset.slug,
      name: preset.name,
      category: preset.category,
      description: preset.description,
      ruleCount: 0,
      contentHash: "",
      lastSyncStatus: "pending",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    let hasOnlyInline = true;
    for (let i = 0; i < preset.sources.length; i++) {
      const src = preset.sources[i];
      if (src.parserType !== "inline") hasOnlyInline = false;
      await db.insert(ruleSources).values({
        id: crypto.randomUUID(),
        ruleSetId: rsId,
        name: src.name,
        parserType: src.parserType,
        url: src.url || null,
        inlineContent: src.inlineContent || "",
        groupName: src.groupName,
        enabled: true,
        sortOrder: i,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (hasOnlyInline) {
      inlineRuleSetIds.push(rsId);
    }
    createdRuleSets++;
  }

  for (const rsId of inlineRuleSetIds) {
    await syncRuleSet(env, rsId, "seed");
    syncedInlineSets++;
  }

  const existingProfiles = await db.select({ id: profiles.id }).from(profiles).limit(1);
  if (existingProfiles.length === 0) {
    for (const preset of PRESET_PROFILES) {
      const clientPreset =
        preset.targetClient === "shadowrocket"
          ? preset.shadowrocketPreset || {}
          : preset.clashPreset || {};

      await db.insert(profiles).values({
        id: crypto.randomUUID(),
        name: preset.name,
        description: preset.description,
        token: generateSecureToken(24),
        targetClient: preset.targetClient,
        finalPolicy: preset.finalPolicy,
        proxySourceIdsJson: "[]",
        proxyGroupsJson: JSON.stringify(preset.proxyGroups),
        routingRulesJson: JSON.stringify(preset.routingRules),
        clientPresetJson: JSON.stringify(clientPreset),
        enabled: true,
        fetchCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      createdProfiles++;
    }
  }

  return { createdRuleSets, createdProfiles, syncedInlineSets };
}
