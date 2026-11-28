import { eq, inArray } from "drizzle-orm";
import { normalizeProfileClientPresets } from "@shared/presets";
import {
  TARGET_CLIENTS,
  type ClashProxyNode,
  type CompiledRuleSetPayload,
  type ProfileClientPresets,
  type ProfileTargetMode,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type TargetClient,
} from "@shared/types";
import { getDb } from "../db";
import { profiles, proxySources, ruleSets } from "../db/schema";
import { getEncryptionKey } from "../security/auth";
import { getCompiledRuleSet, syncRuleSet } from "../engine/pipeline";
import { encodeNodesToBase64Subscription, parseStaticProxies } from "../engine/parsers/proxies";
import { aggregateProxyNodes, decryptProxyPayload } from "../engine/subscriptions";
import { compileClashConfig, type DecryptedSubscriptionProvider } from "./clash";
import { compileShadowrocketConfig } from "./shadowrocket";
import { compileSurgeConfig, compileSurgeProxyList } from "./surge";
import { compileLoonConfig } from "./loon";
import { compileQuantumultXConfig, compileQuantumultXServerList } from "./quantumultx";
import { compileSingBoxConfig } from "./singbox";

export type ProfileRow = typeof profiles.$inferSelect;

export interface ParsedProfile {
  id: string;
  name: string;
  description: string;
  token: string;
  targetClient: ProfileTargetMode;
  finalPolicy: string;
  proxySourceIds: string[];
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  clientPresets: ProfileClientPresets;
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
    targetClient: (row.targetClient as ProfileTargetMode) || "universal",
    finalPolicy: row.finalPolicy,
    proxySourceIds: safeJsonParse<string[]>(row.proxySourceIdsJson, []),
    proxyGroups: safeJsonParse<ProxyGroupConfig[]>(row.proxyGroupsJson, []),
    routingRules: safeJsonParse<RoutingRuleItem[]>(row.routingRulesJson, []),
    clientPresets: normalizeProfileClientPresets(
      safeJsonParse<unknown>(row.clientPresetJson, {}),
      row.targetClient
    ),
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

function sanitizeFileBase(name: string): string {
  return (
    name
      .replace(/[^\w\u4e00-\u9fa5-]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 48) || "proxy-router"
  );
}

export async function renderProfileSurgeNodesList(
  env: Env,
  profile: ParsedProfile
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
  const compiled = compileSurgeProxyList(pool.nodes);
  return {
    content: compiled.content,
    contentType: "text/plain; charset=utf-8",
    filename: `${sanitizeFileBase(profile.name)}-surge-nodes.list`,
    nodeCount: compiled.exportedCount,
    skippedCount: compiled.skippedCount,
    userinfoHeader: pool.mergedUserinfoHeader,
  };
}

export async function renderProfileQxNodesList(
  env: Env,
  profile: ParsedProfile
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
  const compiled = compileQuantumultXServerList(pool.nodes);
  return {
    content: compiled.content,
    contentType: "text/plain; charset=utf-8",
    filename: `${sanitizeFileBase(profile.name)}-qx-nodes.txt`,
    nodeCount: compiled.exportedCount,
    skippedCount: compiled.skippedCount,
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
  const fallbackClient: TargetClient = TARGET_CLIENTS.includes(profile.targetClient as TargetClient)
    ? (profile.targetClient as TargetClient)
    : "clash";
  const client: TargetClient = options?.overrideClient ?? fallbackClient;
  const db = getDb(env.DB);
  const encKey = getEncryptionKey(env);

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
    const decrypted = await decryptProxyPayload(src.encryptedPayload, src.id, encKey);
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

  const needsCompiledEntries =
    (client === "clash" && profile.clientPresets.clash.ruleDelivery === "inline") ||
    (client === "openclash" && profile.clientPresets.openclash.ruleDelivery === "inline") ||
    (client === "shadowrocket" && profile.clientPresets.shadowrocket.ruleDelivery === "inline") ||
    (client === "surge" && profile.clientPresets.surge.ruleDelivery === "inline") ||
    (client === "loon" && profile.clientPresets.loon.ruleDelivery === "inline") ||
    (client === "quantumultx" && profile.clientPresets.quantumultx.ruleDelivery === "inline") ||
    (client === "singbox" && profile.clientPresets.singbox.ruleDelivery === "inline");

  const compiledRuleSets = needsCompiledEntries
    ? await loadCompiledRuleSetsForRouting(env, profile.routingRules)
    : {};

  const safeFileBase = sanitizeFileBase(profile.name);
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");

  if (client === "shadowrocket") {
    const content = compileShadowrocketConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      updateUrl: options?.updateUrl,
      nodesSubscriptionUrl: `${normalizedBaseUrl}/sub/${profile.token}/nodes`,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPresets.shadowrocket,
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

  if (client === "surge") {
    const content = compileSurgeConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      updateUrl: options?.updateUrl,
      surgeNodesUrl: `${normalizedBaseUrl}/sub/${profile.token}/surge-nodes.list`,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPresets.surge,
      aggregatedProxies: pool.aggregated,
      staticProxies,
      proxyGroups: profile.proxyGroups,
      routingRules: profile.routingRules,
      compiledRuleSets,
    });
    return {
      content,
      contentType: "text/plain; charset=utf-8",
      filename: `${safeFileBase}-surge.conf`,
      client,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  if (client === "loon") {
    const content = compileLoonConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      nodesSubscriptionUrl: `${normalizedBaseUrl}/sub/${profile.token}/nodes`,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPresets.loon,
      aggregatedProxies: pool.aggregated,
      staticProxies,
      proxyGroups: profile.proxyGroups,
      routingRules: profile.routingRules,
      compiledRuleSets,
    });
    return {
      content,
      contentType: "text/plain; charset=utf-8",
      filename: `${safeFileBase}-loon.conf`,
      client,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  if (client === "quantumultx") {
    const content = compileQuantumultXConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      qxNodesUrl: `${normalizedBaseUrl}/sub/${profile.token}/qx-nodes.txt`,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPresets.quantumultx,
      aggregatedProxies: pool.aggregated,
      staticProxies,
      proxyGroups: profile.proxyGroups,
      routingRules: profile.routingRules,
      compiledRuleSets,
    });
    return {
      content,
      contentType: "text/plain; charset=utf-8",
      filename: `${safeFileBase}-qx.conf`,
      client,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  if (client === "singbox") {
    const content = compileSingBoxConfig({
      profileName: profile.name,
      baseUrl: normalizedBaseUrl,
      finalPolicy: profile.finalPolicy,
      preset: profile.clientPresets.singbox,
      aggregatedProxies: pool.aggregated,
      staticProxies,
      proxyGroups: profile.proxyGroups,
      routingRules: profile.routingRules,
      compiledRuleSets,
    });
    return {
      content,
      contentType: "application/json; charset=utf-8",
      filename: `${safeFileBase}-sing-box.json`,
      client,
      userinfoHeader: pool.mergedUserinfoHeader,
    };
  }

  const clashClientPreset =
    client === "openclash" ? profile.clientPresets.openclash : profile.clientPresets.clash;

  const content = compileClashConfig({
    profileName: profile.name,
    targetClient: client,
    baseUrl: normalizedBaseUrl,
    finalPolicy: profile.finalPolicy,
    preset: clashClientPreset,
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
