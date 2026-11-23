import { eq, inArray } from "drizzle-orm";
import type {
  ClashClientPreset,
  ClashProxyNode,
  CompiledRuleSetPayload,
  ProxyGroupConfig,
  RoutingRuleItem,
  ShadowrocketClientPreset,
  TargetClient,
} from "@shared/types";
import { getDb } from "../db";
import { profiles, proxySources, ruleSets } from "../db/schema";
import { decryptSecret } from "../security/crypto";
import { getEncryptionKey, type AuthEnv } from "../security/auth";
import { getCompiledRuleSet, syncRuleSet } from "../engine/pipeline";
import { encodeNodesToBase64Subscription, parseStaticProxies } from "../engine/parsers/proxies";
import { aggregateProxyNodes } from "../engine/subscriptions";
import { compileClashConfig, type DecryptedSubscriptionProvider } from "./clash";
import { compileShadowrocketConfig } from "./shadowrocket";

export type ProfileRow = typeof profiles.$inferSelect;

export interface ParsedProfile {
  id: string;
  name: string;
  description: string;
  token: string;
  targetClient: TargetClient;
  finalPolicy: string;
  proxySourceIds: string[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  clientPreset: Record<string, unknown>;
  enabled: boolean;
  fetchCount: number;
  lastFetchedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function parseProfileRow(row: ProfileRow): ParsedProfile {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    token: row.token,
    targetClient: row.targetClient as TargetClient,
    finalPolicy: row.finalPolicy,
    proxySourceIds: safeJsonParse<string[]>(row.proxySourceIdsJson, []),
    proxyGroups: safeJsonParse<ProxyGroupConfig[]>(row.proxyGroupsJson, []),
    routingRules: safeJsonParse<RoutingRuleItem[]>(row.routingRulesJson, []),
    clientPreset: safeJsonParse<Record<string, unknown>>(row.clientPresetJson, {}),
    enabled: row.enabled,
    fetchCount: row.fetchCount,
    lastFetchedAt: row.lastFetchedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadCompiledRuleSetsForRouting(
  env: Env,
  routingRules: RoutingRuleItem[]
): Promise<Record<string, CompiledRuleSetPayload | null>> {
  const slugs = Array.from(
    new Set(
      routingRules
        .filter((r) => r.enabled && r.kind === "ruleset" && r.ruleSetSlug)
        .map((r) => r.ruleSetSlug!)
    )
  );

  const result: Record<string, CompiledRuleSetPayload | null> = {};
  const missingSlugs: string[] = [];

  await Promise.all(
    slugs.map(async (slug) => {
      const cached = await getCompiledRuleSet(env.RULE_CACHE, slug);
      result[slug] = cached;
      if (!cached) missingSlugs.push(slug);
    })
  );

  if (missingSlugs.length > 0) {
    const db = getDb(env.DB);
    const rows = await db
      .select({ id: ruleSets.id, slug: ruleSets.slug })
      .from(ruleSets)
      .where(inArray(ruleSets.slug, missingSlugs));

    for (const row of rows) {
      const compiled = await getCompiledRuleSet(env.RULE_CACHE, row.slug);
      if (!compiled) {
        try {
          await syncRuleSet(env, row.id, "manual");
          result[row.slug] = await getCompiledRuleSet(env.RULE_CACHE, row.slug);
        } catch {
          // Ignore sync failure during render
        }
      }
    }
  }

  return result;
}

export async function renderProfileNodesSubscription(
  env: Env,
  profile: ParsedProfile,
  options?: { plain?: boolean }
): Promise<{
  content: string;
  contentType: string;
  filename: string;
  nodeCount: number;
  skippedCount: number;
  userinfoHeader: string | null;
}> {
  const pool = await aggregateProxyNodes(
    env,
    profile.proxySourceIds.length > 0 ? profile.proxySourceIds : undefined
  );
  const { base64, uris, skippedCount } = encodeNodesToBase64Subscription(pool.nodes);
  const safeFileBase =
    profile.name
      .replace(/[^\w\u4e00-\u9fa5-]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 48) || "proxy-router";

  if (options?.plain) {
    const header = [
      `# Proxy Router Unified Nodes (${profile.name})`,
      `# Total nodes: ${pool.nodes.length} | Exported URIs: ${uris.length} | Skipped: ${skippedCount}`,
      "",
    ].join("\n");
    return {
      content: header + uris.join("\n") + "\n",
      contentType: "text/plain; charset=utf-8",
      filename: `${safeFileBase}-nodes.txt`,
      nodeCount: uris.length,
      skippedCount,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  return {
    content: base64,
    contentType: "text/plain; charset=utf-8",
    filename: `${safeFileBase}-nodes.txt`,
    nodeCount: uris.length,
    skippedCount,
    userinfoHeader: pool.mergedUserinfoHeader,
  };
}

export async function renderProfileConfig(
  env: Env,
  profile: ParsedProfile,
  baseUrl: string,
  options?: {
    overrideClient?: TargetClient;
    updateUrl?: string;
  }
): Promise<{
  content: string;
  contentType: string;
  filename: string;
  client: TargetClient;
  userinfoHeader: string | null;
}> {
  const client = options?.overrideClient ?? profile.targetClient;
  const db = getDb(env.DB);
  const encKey = getEncryptionKey(env as unknown as AuthEnv);

  const attachedSources =
    profile.proxySourceIds.length > 0
      ? await db
          .select()
          .from(proxySources)
          .where(inArray(proxySources.id, profile.proxySourceIds))
      : await db.select().from(proxySources).where(eq(proxySources.enabled, true));

  const subscriptionProviders: DecryptedSubscriptionProvider[] = [];
  const staticProxies: ClashProxyNode[] = [];

  for (const src of attachedSources) {
    if (!src.enabled) continue;
    const decrypted = await decryptSecret(src.encryptedPayload, encKey);
    if (src.kind === "subscription") {
      subscriptionProviders.push({
        id: src.id,
        name: src.name,
        url: decrypted.trim(),
        interval: src.providerInterval,
        healthCheckUrl: src.healthCheckUrl,
        prefix: src.prefix,
      });
    } else if (src.kind === "static") {
      const parsed = parseStaticProxies(decrypted, {
        prefix: src.prefix || undefined,
        dialerProxy: src.dialerProxy || undefined,
        excludePattern: src.excludePattern || undefined,
      });
      staticProxies.push(...parsed);
    }
  }

  // Load unified aggregated node pool from KV + static sources
  const pool = await aggregateProxyNodes(
    env,
    profile.proxySourceIds.length > 0 ? profile.proxySourceIds : undefined
  );

  // Only load compiled KV rule-set blobs when inline delivery is requested
  const needsCompiledEntries =
    (client === "shadowrocket" &&
      (profile.clientPreset as Partial<ShadowrocketClientPreset>).ruleDelivery === "inline") ||
    (client !== "shadowrocket" &&
      (profile.clientPreset as Partial<ClashClientPreset>).ruleDelivery === "inline");

  const compiledRuleSets = needsCompiledEntries
    ? await loadCompiledRuleSetsForRouting(env, profile.routingRules)
    : {};

  const safeFileBase =
    profile.name
      .replace(/[^\w\u4e00-\u9fa5-]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 48) || "proxy-router";

  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");

  if (client === "shadowrocket") {
    const content = compileShadowrocketConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      updateUrl: options?.updateUrl,
      nodesSubscriptionUrl: `${normalizedBaseUrl}/sub/${profile.token}/nodes`,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPreset as Partial<ShadowrocketClientPreset>,
      proxyGroups: profile.proxyGroups,
      routingRules: profile.routingRules,
      compiledRuleSets,
    });
    return {
      content,
      contentType: "text/plain; charset=utf-8",
      filename: `${safeFileBase}.conf`,
      client,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  const content = compileClashConfig({
    profileName: profile.name,
    targetClient: client,
    baseUrl: normalizedBaseUrl,
    finalPolicy: profile.finalPolicy,
    preset: profile.clientPreset as Partial<ClashClientPreset>,
    subscriptionProviders,
    staticProxies,
    aggregatedProxies: pool.aggregated,
    proxyGroups: profile.proxyGroups,
    routingRules: profile.routingRules,
    compiledRuleSets,
  });

  return {
    content,
    contentType: "text/yaml; charset=utf-8",
    filename: `${safeFileBase}.yaml`,
    client,
    userinfoHeader: pool.mergedUserinfoHeader,
  };
}
