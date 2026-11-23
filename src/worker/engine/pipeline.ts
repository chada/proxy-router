import { asc, desc, eq, notInArray } from "drizzle-orm";
import type { CompiledRuleSetPayload, ParserType, RuleEntry, RuleType } from "@shared/types";
import { getDb } from "../db";
import { rulePatches, ruleSets, ruleSources, syncLogs } from "../db/schema";
import { sha256Hex } from "../security/crypto";
import { redactUrlsFromText, safeFetchText } from "../security/net";
import { mergeAndPatchRules, parseRulesByType } from "./parsers/rules";

const COMPILED_KEY_PREFIX = "compiled-ruleset:";
const RAW_SOURCE_KEY_PREFIX = "raw-source:";
const FETCH_TIMEOUT_MS = 12_000;
const MAX_RULE_SOURCE_BYTES = 5 * 1024 * 1024; // 5 MB cap per upstream rule file

export function compiledRuleSetKey(slug: string): string {
  return `${COMPILED_KEY_PREFIX}${slug}`;
}

export function rawSourceCacheKey(sourceId: string): string {
  return `${RAW_SOURCE_KEY_PREFIX}${sourceId}`;
}

export async function getCompiledRuleSet(
  kv: KVNamespace,
  slug: string
): Promise<CompiledRuleSetPayload | null> {
  const raw = await kv.get(compiledRuleSetKey(slug), "json");
  if (!raw) return null;
  return raw as CompiledRuleSetPayload;
}

export async function deleteCompiledRuleSetCache(kv: KVNamespace, slug: string): Promise<void> {
  await kv.delete(compiledRuleSetKey(slug));
}

export interface SyncRuleSetResult {
  ruleSetId: string;
  slug: string;
  status: "ok" | "partial" | "error";
  ruleCount: number;
  durationMs: number;
  contentHash: string;
  sourceStats: CompiledRuleSetPayload["sourceStats"];
}

export async function syncRuleSet(
  env: Env,
  ruleSetId: string,
  trigger: "cron" | "manual" | "seed",
  ownOrigin?: string
): Promise<SyncRuleSetResult> {
  const startedAt = Date.now();
  const db = getDb(env.DB);

  const [ruleSet] = await db.select().from(ruleSets).where(eq(ruleSets.id, ruleSetId)).limit(1);
  if (!ruleSet) {
    throw new Error(`RuleSet not found: ${ruleSetId}`);
  }

  const sources = await db
    .select()
    .from(ruleSources)
    .where(eq(ruleSources.ruleSetId, ruleSetId))
    .orderBy(asc(ruleSources.sortOrder), asc(ruleSources.createdAt));

  const patches = await db
    .select()
    .from(rulePatches)
    .where(eq(rulePatches.ruleSetId, ruleSetId))
    .orderBy(asc(rulePatches.createdAt));

  const allEntries: RuleEntry[] = [];
  const sourceStats: CompiledRuleSetPayload["sourceStats"] = [];
  let hadError = false;
  let hadFallback = false;

  for (const source of sources) {
    if (!source.enabled) continue;
    const parserType = source.parserType as ParserType;

    if (parserType === "inline" || !source.url) {
      const parsed = parseRulesByType(parserType, source.inlineContent || "", {
        group: source.groupName,
        source: source.name,
      });
      allEntries.push(...parsed);
      sourceStats.push({
        sourceId: source.id,
        name: source.name,
        status: "ok",
        count: parsed.length,
      });
      continue;
    }

    let rawContent: string | null = null;
    let fetchStatus: "ok" | "fallback" | "error" = "ok";
    let fetchError: string | undefined;

    try {
      const res = await safeFetchText(source.url, {
        headers: {
          "User-Agent": env.SYNC_USER_AGENT || "proxy-router/0.1",
          Accept: "text/plain, text/yaml, application/x-yaml, */*",
        },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: MAX_RULE_SOURCE_BYTES,
        ownOrigin: ownOrigin || env.PUBLIC_BASE_URL,
      });
      rawContent = res.text;
      await env.RULE_CACHE.put(rawSourceCacheKey(source.id), rawContent);
    } catch (err) {
      fetchError = redactUrlsFromText(err instanceof Error ? err.message : String(err));
      const cachedRaw = await env.RULE_CACHE.get(rawSourceCacheKey(source.id), "text");
      if (cachedRaw !== null) {
        rawContent = cachedRaw;
        fetchStatus = "fallback";
        hadFallback = true;
      } else {
        fetchStatus = "error";
        hadError = true;
      }
    }

    if (rawContent !== null) {
      const parsed = parseRulesByType(parserType, rawContent, {
        group: source.groupName,
        source: source.name,
      });
      allEntries.push(...parsed);
      sourceStats.push({
        sourceId: source.id,
        name: source.name,
        status: fetchStatus,
        count: parsed.length,
        error: fetchError,
      });
    } else {
      sourceStats.push({
        sourceId: source.id,
        name: source.name,
        status: "error",
        count: 0,
        error: fetchError,
      });
    }
  }

  const merged = mergeAndPatchRules(
    allEntries,
    patches.map((p) => ({
      action: p.action as "include" | "exclude",
      ruleType: p.ruleType as RuleType,
      value: p.value,
      noResolve: p.noResolve,
    }))
  );

  const hashInput = merged.map((e) => `${e.type},${e.value},${e.noResolve ? "1" : "0"}`).join("\n");
  const contentHash = (await sha256Hex(hashInput)).slice(0, 16);
  const nowIso = new Date().toISOString();

  const overallStatus: "ok" | "partial" | "error" =
    hadError && merged.length === 0 ? "error" : hadError || hadFallback ? "partial" : "ok";

  const payload: CompiledRuleSetPayload = {
    slug: ruleSet.slug,
    name: ruleSet.name,
    description: ruleSet.description,
    updatedAt: nowIso,
    contentHash,
    entries: merged,
    sourceStats,
  };

  if (overallStatus !== "error" || merged.length > 0) {
    await env.RULE_CACHE.put(compiledRuleSetKey(ruleSet.slug), JSON.stringify(payload));
  }

  const durationMs = Date.now() - startedAt;
  const errorSummary = redactUrlsFromText(
    sourceStats
      .filter((s) => s.error)
      .map((s) => `${s.name}: ${s.error}`)
      .join("; ")
  );

  await db
    .update(ruleSets)
    .set({
      ruleCount: merged.length,
      contentHash,
      lastSyncedAt: nowIso,
      lastSyncStatus: overallStatus,
      lastSyncError: errorSummary || null,
      updatedAt: nowIso,
    })
    .where(eq(ruleSets.id, ruleSetId));

  await db.insert(syncLogs).values({
    id: crypto.randomUUID(),
    ruleSetId,
    trigger,
    status: overallStatus,
    ruleCount: merged.length,
    durationMs,
    message: errorSummary || `Synced ${merged.length} rules from ${sourceStats.length} source(s)`,
    createdAt: nowIso,
  });

  console.log(
    JSON.stringify({
      message: "ruleset_synced",
      slug: ruleSet.slug,
      trigger,
      status: overallStatus,
      ruleCount: merged.length,
      durationMs,
    })
  );

  return {
    ruleSetId,
    slug: ruleSet.slug,
    status: overallStatus,
    ruleCount: merged.length,
    durationMs,
    contentHash,
    sourceStats,
  };
}

export async function syncAllRuleSets(
  env: Env,
  trigger: "cron" | "manual" | "seed",
  ownOrigin?: string
): Promise<SyncRuleSetResult[]> {
  const db = getDb(env.DB);
  const allSets = await db.select().from(ruleSets).orderBy(asc(ruleSets.slug));
  const results: SyncRuleSetResult[] = [];

  for (const rs of allSets) {
    try {
      const result = await syncRuleSet(env, rs.id, trigger, ownOrigin);
      results.push(result);
    } catch (err) {
      const msg = redactUrlsFromText(err instanceof Error ? err.message : String(err));
      console.error(JSON.stringify({ message: "ruleset_sync_failed", slug: rs.slug, error: msg }));
      results.push({
        ruleSetId: rs.id,
        slug: rs.slug,
        status: "error",
        ruleCount: rs.ruleCount,
        durationMs: 0,
        contentHash: rs.contentHash,
        sourceStats: [],
      });
    }
  }

  return results;
}

export async function pruneSyncLogs(env: Env, keepLatest = 500): Promise<void> {
  const db = getDb(env.DB);
  const latest = await db
    .select({ id: syncLogs.id })
    .from(syncLogs)
    .orderBy(desc(syncLogs.createdAt))
    .limit(keepLatest);

  if (latest.length < keepLatest) return;
  const keepIds = latest.map((row) => row.id);
  await db.delete(syncLogs).where(notInArray(syncLogs.id, keepIds));
}
