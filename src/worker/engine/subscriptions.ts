import { asc, eq, inArray } from "drizzle-orm";
import type {
  AggregatedProxyNode,
  ClashProxyNode,
  ProxyGroupConfig,
  ProxySourceKind,
} from "@shared/types";
import { getDb } from "../db";
import { proxySources } from "../db/schema";
import { decryptSecret, encryptSecret } from "../security/crypto";
import { getEncryptionKey } from "../security/auth";
import { redactUrlsFromText, safeFetchText } from "../security/net";
import {
  compileRegexSafe,
  mergeSubscriptionUserinfoHeaders,
  parseSubscriptionPayload,
} from "./parsers/proxies";

const SYNCED_PROXY_KEY_PREFIX = "synced-proxy-source:";
const FETCH_TIMEOUT_MS = 15_000;
const MAX_SUBSCRIPTION_BYTES = 2 * 1024 * 1024; // 2 MB cap per subscription
const KV_CACHE_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface CachedProxySourceData {
  sourceId: string;
  updatedAt: string;
  userinfoHeader: string | null;
  nodes: ClashProxyNode[];
}

export function syncedProxySourceKey(sourceId: string): string {
  return `${SYNCED_PROXY_KEY_PREFIX}${sourceId}`;
}

export function proxySourceAad(sourceId: string): string {
  return `proxy-source:${sourceId}`;
}

function kvCacheAad(sourceId: string): string {
  return `kv-proxy-cache:${sourceId}`;
}

export async function decryptProxyPayload(
  encryptedPayload: string,
  sourceId: string,
  encKey: string
): Promise<string> {
  return decryptSecret(encryptedPayload, encKey, proxySourceAad(sourceId));
}

export async function getCachedProxySource(
  env: Env,
  sourceId: string
): Promise<CachedProxySourceData | null> {
  const raw = await env.RULE_CACHE.get(syncedProxySourceKey(sourceId), "text");
  if (!raw) return null;

  // Encrypted KV payload (v2 / v1)
  if (raw.startsWith("v2:") || raw.startsWith("v1:")) {
    try {
      const encKey = getEncryptionKey(env);
      const plain = await decryptSecret(raw, encKey, kvCacheAad(sourceId));
      return JSON.parse(plain) as CachedProxySourceData;
    } catch {
      return null;
    }
  }

  // Legacy plaintext JSON fallback from pre-hardening local dev — transparently upgrade on next sync
  try {
    return JSON.parse(raw) as CachedProxySourceData;
  } catch {
    return null;
  }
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

export async function syncProxySource(
  env: Env,
  sourceId: string,
  ownOrigin?: string
): Promise<SyncProxySourceResult> {
  const startedAt = Date.now();
  const db = getDb(env.DB);
  const [src] = await db.select().from(proxySources).where(eq(proxySources.id, sourceId)).limit(1);
  if (!src) {
    throw new Error(`ProxySource not found: ${sourceId}`);
  }

  const encKey = getEncryptionKey(env);
  const decrypted = await decryptProxyPayload(src.encryptedPayload, src.id, encKey);
  const nowIso = new Date().toISOString();

  let nodes: ClashProxyNode[] = [];
  let userinfoHeader: string | null = src.userinfoHeader
    ? mergeSubscriptionUserinfoHeaders([src.userinfoHeader])
    : null;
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
      const response = await safeFetchText(decrypted.trim(), {
        headers: {
          "User-Agent": "clash.meta/v1.19.0",
          Accept: "text/yaml, text/plain, */*",
        },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: MAX_SUBSCRIPTION_BYTES,
        ownOrigin: ownOrigin || env.PUBLIC_BASE_URL,
      });

      const parsed = parseSubscriptionPayload(response.text, {
        prefix: src.prefix || undefined,
        dialerProxy: src.dialerProxy || undefined,
        excludePattern: src.excludePattern || undefined,
      });
      if (parsed.length === 0) {
        throw new Error("No valid proxy nodes were parsed from subscription response (check subscription URL format)");
      }
      nodes = parsed;
      const normalizedHeader = mergeSubscriptionUserinfoHeaders([
        response.headers.get("subscription-userinfo"),
      ]);
      userinfoHeader = normalizedHeader || userinfoHeader;
    } catch (err) {
      errorMsg = redactUrlsFromText(err instanceof Error ? err.message : String(err));
      const cached = await getCachedProxySource(env, sourceId);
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
    const encryptedCache = await encryptSecret(
      JSON.stringify(cacheData),
      encKey,
      kvCacheAad(sourceId)
    );
    await env.RULE_CACHE.put(syncedProxySourceKey(sourceId), encryptedCache, {
      expirationTtl: KV_CACHE_TTL_SECONDS,
    });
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

export async function syncAllProxySources(
  env: Env,
  ownOrigin?: string
): Promise<SyncProxySourceResult[]> {
  const db = getDb(env.DB);
  const rows = await db
    .select()
    .from(proxySources)
    .where(eq(proxySources.enabled, true))
    .orderBy(asc(proxySources.createdAt));

  const results: SyncProxySourceResult[] = [];
  for (const row of rows) {
    try {
      results.push(await syncProxySource(env, row.id, ownOrigin));
    } catch (err) {
      results.push({
        sourceId: row.id,
        name: row.name,
        status: "error",
        nodeCount: row.nodeCount,
        durationMs: 0,
        userinfoHeader: row.userinfoHeader,
        error: redactUrlsFromText(err instanceof Error ? err.message : String(err)),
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

export async function aggregateProxyNodes(
  env: Env,
  sourceIds?: string[]
): Promise<AggregatedProxyPool> {
  const db = getDb(env.DB);
  const encKey = getEncryptionKey(env);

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
    const cached = await getCachedProxySource(env, row.id);
    if (cached && cached.nodes.length > 0) {
      sourceNodes = cached.nodes;
      userinfos.push(cached.userinfoHeader ?? row.userinfoHeader);
    } else if (row.kind === "static") {
      try {
        const plain = await decryptProxyPayload(row.encryptedPayload, row.id, encKey);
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

    const excludeRe = compileRegexSafe(row.excludePattern);
    let keptCount = 0;

    for (const rawNode of sourceNodes) {
      if (excludeRe && excludeRe.test(rawNode.name)) continue;
      let finalName = rawNode.name.slice(0, 200);
      if (row.prefix && !finalName.startsWith(row.prefix)) {
        finalName = `${row.prefix}${finalName}`.slice(0, 200);
      }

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
  { name: "HK", filter: "(?i)🇭🇰|港|HK|Hong\\s?Kong" },
  { name: "TW", filter: "(?i)🇹🇼|台|TW|Taiwan|Taipei|台北|高雄" },
  { name: "JP", filter: "(?i)🇯🇵|日本|日区|JP|Japan|Tokyo|Osaka|大阪" },
  { name: "SG", filter: "(?i)🇸🇬|新|SG|Singapore|狮城" },
  {
    name: "US",
    filter:
      "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|达拉斯|芝加哥|Los\\s?Angeles|San\\s?Jose|Seattle|New\\s?York|Phoenix|Silicon",
  },
  {
    name: "EU",
    filter:
      "(?i)🇬🇧|🇩🇪|🇫🇷|🇳🇱|🇪🇺|欧|英|德|法|荷|UK|DE|FR|NL|Germany|London|Frankfurt|Europe|伦敦|法兰克福|阿姆斯特丹|巴黎",
  },
];

const JUNK_EXCLUDE_REGEX = "(?i)过期|剩余|官网|流量|重置|套餐|到期|通知|群组|频道";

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
        lazy: true,
      });
    }
  }

  const activeSourceGroups: ProxyGroupConfig[] = [];
  const populatedSources = sources.filter((s) => s.nodeCount > 0);
  if (populatedSources.length >= 2) {
    for (const src of populatedSources) {
      const safeName = `Sub-${src.name.replace(/,/g, " ").trim()}`.slice(0, 60);
      activeSourceGroups.push({
        name: safeName,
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
      proxies: ["Auto", ...regionNames, ...sourceGroupNames, "DIRECT"],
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
      filter:
        "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|AI|住宅|Clean",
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
      lazy: true,
    },
    ...activeRegionGroups,
    ...activeSourceGroups,
  ];
}
