import { asc, eq, inArray } from "drizzle-orm";
import type {
  AggregatedProxyNode,
  ClashProxyNode,
  ProxyGroupConfig,
  ProxySourceKind,
} from "@shared/types";
import { getDb } from "../db";
import { proxySources } from "../db/schema";
import { decryptSecret } from "../security/crypto";
import { getEncryptionKey, type AuthEnv } from "../security/auth";
import {
  compileRegexSafe,
  mergeSubscriptionUserinfoHeaders,
  parseSubscriptionPayload,
} from "./parsers/proxies";

const SYNCED_PROXY_KEY_PREFIX = "synced-proxy-source:";
const FETCH_TIMEOUT_MS = 15_000;

export interface CachedProxySourceData {
  sourceId: string;
  updatedAt: string;
  userinfoHeader: string | null;
  nodes: ClashProxyNode[];
}

export function syncedProxySourceKey(sourceId: string): string {
  return `${SYNCED_PROXY_KEY_PREFIX}${sourceId}`;
}

export async function getCachedProxySource(
  kv: KVNamespace,
  sourceId: string
): Promise<CachedProxySourceData | null> {
  const raw = await kv.get(syncedProxySourceKey(sourceId), "json");
  if (!raw) return null;
  return raw as CachedProxySourceData;
}

export async function deleteCachedProxySource(kv: KVNamespace, sourceId: string): Promise<void> {
  await kv.delete(syncedProxySourceKey(sourceId));
}

export interface SyncProxySourceResult {
  sourceId: string;
  name: string;
  status: "ok" | "fallback" | "error";
  nodeCount: number;
  durationMs: number;
  userinfoHeader: string | null;
  error?: string;
}

export async function syncProxySource(env: Env, sourceId: string): Promise<SyncProxySourceResult> {
  const startedAt = Date.now();
  const db = getDb(env.DB);
  const [src] = await db.select().from(proxySources).where(eq(proxySources.id, sourceId)).limit(1);
  if (!src) {
    throw new Error(`ProxySource not found: ${sourceId}`);
  }

  const encKey = getEncryptionKey(env as unknown as AuthEnv);
  const decrypted = await decryptSecret(src.encryptedPayload, encKey);
  const nowIso = new Date().toISOString();

  let nodes: ClashProxyNode[] = [];
  let userinfoHeader: string | null = src.userinfoHeader ?? null;
  let status: "ok" | "fallback" | "error" = "ok";
  let errorMsg: string | undefined;

  if (src.kind === "static") {
    nodes = parseSubscriptionPayload(decrypted, {
      prefix: src.prefix || undefined,
      dialerProxy: src.dialerProxy || undefined,
      excludePattern: src.excludePattern || undefined,
    });
  } else {
    try {
      const response = await fetch(decrypted.trim(), {
        headers: {
          // Request Clash/Mihomo format by default so airports return full protocol details
          "User-Agent": "clash.meta/v1.19.0",
          Accept: "text/yaml, text/plain, */*",
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      const text = await response.text();
      const parsed = parseSubscriptionPayload(text, {
        prefix: src.prefix || undefined,
        dialerProxy: src.dialerProxy || undefined,
        excludePattern: src.excludePattern || undefined,
      });
      if (parsed.length === 0) {
        throw new Error("订阅响应中未解析出任何有效节点（请检查订阅链接格式）");
      }
      nodes = parsed;
      userinfoHeader = response.headers.get("subscription-userinfo") || userinfoHeader;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      const cached = await getCachedProxySource(env.RULE_CACHE, sourceId);
      if (cached && cached.nodes.length > 0) {
        nodes = cached.nodes;
        userinfoHeader = cached.userinfoHeader;
        status = "fallback";
      } else {
        status = "error";
      }
    }
  }

  if (status !== "error") {
    const cacheData: CachedProxySourceData = {
      sourceId,
      updatedAt: nowIso,
      userinfoHeader,
      nodes,
    };
    await env.RULE_CACHE.put(syncedProxySourceKey(sourceId), JSON.stringify(cacheData));
  }

  await db
    .update(proxySources)
    .set({
      nodeCount: nodes.length,
      lastSyncedAt: nowIso,
      lastSyncStatus: status,
      lastSyncError: errorMsg ?? null,
      userinfoHeader,
      updatedAt: nowIso,
    })
    .where(eq(proxySources.id, sourceId));

  const durationMs = Date.now() - startedAt;
  console.log(
    JSON.stringify({
      message: "proxy_source_synced",
      sourceId,
      name: src.name,
      status,
      nodeCount: nodes.length,
      durationMs,
    })
  );

  return {
    sourceId,
    name: src.name,
    status,
    nodeCount: nodes.length,
    durationMs,
    userinfoHeader,
    error: errorMsg,
  };
}

export async function syncAllProxySources(env: Env): Promise<SyncProxySourceResult[]> {
  const db = getDb(env.DB);
  const rows = await db
    .select()
    .from(proxySources)
    .where(eq(proxySources.enabled, true))
    .orderBy(asc(proxySources.createdAt));

  const results: SyncProxySourceResult[] = [];
  for (const row of rows) {
    try {
      results.push(await syncProxySource(env, row.id));
    } catch (err) {
      results.push({
        sourceId: row.id,
        name: row.name,
        status: "error",
        nodeCount: row.nodeCount,
        durationMs: 0,
        userinfoHeader: row.userinfoHeader,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return results;
}

export interface AggregatedProxyPool {
  aggregated: AggregatedProxyNode[];
  nodes: ClashProxyNode[];
  mergedUserinfoHeader: string | null;
  sources: Array<{
    id: string;
    name: string;
    kind: ProxySourceKind;
    nodeCount: number;
    lastSyncedAt: string | null;
    lastSyncStatus: string;
  }>;
}

/**
 * Aggregates nodes from selected (or all enabled) proxy sources, deduplicating node names
 * cleanly so Clash/Mihomo never rejects colliding proxy names across multiple airports.
 */
export async function aggregateProxyNodes(
  env: Env,
  sourceIds?: string[]
): Promise<AggregatedProxyPool> {
  const db = getDb(env.DB);
  const encKey = getEncryptionKey(env as unknown as AuthEnv);

  const rows =
    sourceIds && sourceIds.length > 0
      ? await db
          .select()
          .from(proxySources)
          .where(inArray(proxySources.id, sourceIds))
          .orderBy(asc(proxySources.createdAt))
      : await db
          .select()
          .from(proxySources)
          .where(eq(proxySources.enabled, true))
          .orderBy(asc(proxySources.createdAt));

  const enabledRows = rows.filter((r) => r.enabled);
  const usedNames = new Map<string, number>();
  const aggregated: AggregatedProxyNode[] = [];
  const userinfos: Array<string | null | undefined> = [];
  const sourcesSummary: AggregatedProxyPool["sources"] = [];

  for (const row of enabledRows) {
    let sourceNodes: ClashProxyNode[] = [];
    const cached = await getCachedProxySource(env.RULE_CACHE, row.id);
    if (cached && cached.nodes.length > 0) {
      sourceNodes = cached.nodes;
      userinfos.push(cached.userinfoHeader ?? row.userinfoHeader);
    } else if (row.kind === "static") {
      try {
        const plain = await decryptSecret(row.encryptedPayload, encKey);
        sourceNodes = parseSubscriptionPayload(plain, {
          prefix: row.prefix || undefined,
          dialerProxy: row.dialerProxy || undefined,
          excludePattern: row.excludePattern || undefined,
        });
      } catch {
        sourceNodes = [];
      }
    } else {
      userinfos.push(row.userinfoHeader);
    }

    // Re-apply excludePattern in case user edited excludePattern after last sync
    const excludeRe = compileRegexSafe(row.excludePattern);
    let keptCount = 0;

    for (const rawNode of sourceNodes) {
      if (excludeRe && excludeRe.test(rawNode.name)) continue;
      let finalName = rawNode.name;
      if (row.prefix && !finalName.startsWith(row.prefix)) {
        finalName = `${row.prefix}${finalName}`;
      }

      // Deduplicate names across multiple subscriptions
      const count = usedNames.get(finalName) ?? 0;
      usedNames.set(finalName, count + 1);
      if (count > 0) {
        finalName = `${finalName} (${count + 1})`;
      }

      const cloned: ClashProxyNode = {
        ...rawNode,
        name: finalName,
        ...(row.dialerProxy ? { "dialer-proxy": row.dialerProxy } : {}),
      };

      aggregated.push({
        node: cloned,
        sourceId: row.id,
        sourceName: row.name,
        sourceKind: row.kind as ProxySourceKind,
      });
      keptCount++;
    }

    sourcesSummary.push({
      id: row.id,
      name: row.name,
      kind: row.kind as ProxySourceKind,
      nodeCount: keptCount,
      lastSyncedAt: row.lastSyncedAt,
      lastSyncStatus: row.lastSyncStatus,
    });
  }

  return {
    aggregated,
    nodes: aggregated.map((a) => a.node),
    mergedUserinfoHeader: mergeSubscriptionUserinfoHeaders(userinfos),
    sources: sourcesSummary,
  };
}

const REGION_PRESETS: Array<{ name: string; filter: string }> = [
  { name: "HK", filter: "(?i)港|HK|Hong\\s?Kong" },
  { name: "TW", filter: "(?i)台|TW|Taiwan|Taipei" },
  { name: "JP", filter: "(?i)日|JP|Japan|Tokyo|Osaka" },
  { name: "SG", filter: "(?i)新|SG|Singapore" },
  { name: "US", filter: "(?i)美|US|United\\s?States|America|Los\\s?Angeles|San\\s?Jose|Seattle|Silicon" },
  { name: "EU", filter: "(?i)欧|英|德|法|荷|UK|DE|FR|NL|Germany|London|Frankfurt|Europe" },
];

const JUNK_EXCLUDE_REGEX = "(?i)过期|剩余|官网|流量|重置|套餐|到期|通知|群组|频道";

/**
 * Generates clean, non-empty ProxyGroupConfig[] tailored to the user's actual merged node pool:
 * - Main PROXY / Auto / AI-US / AI-Global groups
 * - Region groups (only for regions that actually have matching nodes)
 * - Per-source groups when 2+ proxy sources are attached
 */
export function generateRecommendedProxyGroups(
  aggregated: AggregatedProxyNode[],
  sources: Array<{ id: string; name: string; nodeCount: number }>
): ProxyGroupConfig[] {
  const activeRegionGroups: ProxyGroupConfig[] = [];

  for (const region of REGION_PRESETS) {
    const re = compileRegexSafe(region.filter);
    const hasMatch = aggregated.some((item) => re?.test(item.node.name));
    if (hasMatch) {
      activeRegionGroups.push({
        name: region.name,
        type: "url-test",
        proxies: [],
        useProviders: [],
        sourceIds: [],
        includeAllProxies: false,
        filter: region.filter,
        excludeFilter: JUNK_EXCLUDE_REGEX,
        url: "https://www.gstatic.com/generate_204",
        interval: 300,
        tolerance: 50,
      });
    }
  }

  const activeSourceGroups: ProxyGroupConfig[] = [];
  const populatedSources = sources.filter((s) => s.nodeCount > 0);
  if (populatedSources.length >= 2) {
    for (const src of populatedSources) {
      activeSourceGroups.push({
        name: `订阅-${src.name}`,
        type: "select",
        proxies: [],
        useProviders: [],
        sourceIds: [src.id],
        includeAllProxies: true,
        filter: "",
        excludeFilter: JUNK_EXCLUDE_REGEX,
        url: "https://www.gstatic.com/generate_204",
        interval: 300,
        tolerance: 50,
      });
    }
  }

  const regionNames = activeRegionGroups.map((g) => g.name);
  const sourceGroupNames = activeSourceGroups.map((g) => g.name);

  const aiPreferred = ["US", "SG", "JP", "TW"].filter((r) => regionNames.includes(r));

  return [
    {
      name: "PROXY",
      type: "select",
      proxies: ["Auto", "AI-US", ...regionNames, ...sourceGroupNames, "DIRECT"],
      useProviders: [],
      sourceIds: [],
      includeAllProxies: true,
      filter: "",
      excludeFilter: JUNK_EXCLUDE_REGEX,
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
    },
    {
      name: "AI-US",
      type: "select",
      proxies: [...aiPreferred, ...sourceGroupNames, "PROXY"],
      useProviders: [],
      sourceIds: [],
      includeAllProxies: true,
      filter: "(?i)美|US|United\\s?States|America|AI|住宅|Clean",
      excludeFilter: JUNK_EXCLUDE_REGEX,
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
    },
    {
      name: "AI-Global",
      type: "select",
      proxies: ["AI-US", ...aiPreferred, "PROXY"],
      useProviders: [],
      sourceIds: [],
      includeAllProxies: false,
      filter: "",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
    },
    {
      name: "Auto",
      type: "url-test",
      proxies: [],
      useProviders: [],
      sourceIds: [],
      includeAllProxies: true,
      filter: "",
      excludeFilter: JUNK_EXCLUDE_REGEX,
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
    },
    ...activeRegionGroups,
    ...activeSourceGroups,
  ];
}
