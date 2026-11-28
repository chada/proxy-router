import type {
  ClashProxyNode,
  ParserType,
  ProfileClientPresets,
  ProfileTargetMode,
  ProxyGroupConfig,
  ProxySourceKind,
  RoutingRuleItem,
  RuleEntry,
  RuleMatchResult,
  RuleType,
  SubscriptionUserinfo,
  TargetClient,
} from "@shared/types";
import { getActiveLocale, translate } from "@web/i18n";

export interface AuthState {
  authenticated: boolean;
  authConfigured: boolean;
  appName: string;
}

export interface RuleSetListItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  ruleCount: number;
  contentHash: string;
  lastSyncedAt: string | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
  sourceCount: number;
  patchCount: number;
}

export interface RuleSourceItem {
  id: string;
  ruleSetId: string;
  name: string;
  parserType: ParserType;
  url: string | null;
  inlineContent: string;
  groupName: string;
  enabled: boolean;
  sortOrder: number;
}

export interface RulePatchItem {
  id: string;
  ruleSetId: string;
  action: "include" | "exclude";
  ruleType: RuleType;
  value: string;
  noResolve: boolean;
  comment: string;
  createdAt: string;
}

export interface RuleSetEntriesResponse {
  compiled: boolean;
  updatedAt: string | null;
  totalEntries: number;
  matchedEntries: number;
  entries: RuleEntry[];
}

export interface RuleSetDetail {
  ruleSet: RuleSetListItem;
  sources: RuleSourceItem[];
  patches: RulePatchItem[];
  compiledPreview: {
    updatedAt: string;
    contentHash: string;
    totalEntries: number;
    entries: RuleEntry[];
    sourceStats: Array<{
      sourceId: string;
      name: string;
      status: "ok" | "fallback" | "error";
      count: number;
      error?: string;
    }>;
  } | null;
}

export interface ProxySourceListItem {
  id: string;
  name: string;
  kind: ProxySourceKind;
  summary: string;
  parsedNodes: Array<{ name: string; type: string; server: string; port: number }>;
  nodeCount: number;
  providerInterval: number;
  healthCheckUrl: string;
  prefix: string;
  dialerProxy: string;
  excludePattern: string;
  lastSyncedAt: string | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
  userinfo: SubscriptionUserinfo | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AggregatedNodesResponse {
  totalCount: number;
  mergedUserinfo: SubscriptionUserinfo | null;
  sources: Array<{
    id: string;
    name: string;
    kind: ProxySourceKind;
    nodeCount: number;
    lastSyncedAt: string | null;
    lastSyncStatus: string;
  }>;
  nodes: Array<{
    name: string;
    type: string;
    server: string;
    port: number;
    dialerProxy: string;
    sourceId: string;
    sourceName: string;
    sourceKind: ProxySourceKind;
  }>;
}

export interface ProfileItem {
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

export interface SystemOverview {
  stats: {
    ruleSetCount: number;
    syncedRuleSets: number;
    totalRules: number;
    proxySourceCount: number;
    subscriptionCount: number;
    staticNodeSourceCount: number;
    totalNodes?: number;
    profileCount: number;
    totalFetches: number;
  };
  recentLogs: Array<{
    id: string;
    ruleSetId: string | null;
    ruleSetSlug: string | null;
    ruleSetName: string | null;
    trigger: string;
    status: string;
    ruleCount: number;
    durationMs: number;
    message: string;
    createdAt: string;
  }>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(
      data.error || translate(getActiveLocale(), "common.requestFailed", { status: res.status })
    );
  }
  return data;
}

export const api = {
  auth: {
    me: () => request<AuthState>("/api/auth/me"),
    login: (password: string) =>
      request<{ ok: boolean }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      }),
    logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  },
  system: {
    overview: () => request<SystemOverview>("/api/system/overview"),
    seed: () =>
      request<{
        ok: boolean;
        result: { createdRuleSets: number; createdProfiles: number; syncedInlineSets: number };
      }>("/api/system/seed", { method: "POST" }),
    syncAll: () =>
      request<{
        ok: boolean;
        total: number;
        succeeded: number;
        partial: number;
        failed: number;
      }>("/api/system/sync-all", { method: "POST" }),
  },
  rulesets: {
    list: () => request<{ items: RuleSetListItem[] }>("/api/rulesets"),
    get: (id: string) => request<RuleSetDetail>(`/api/rulesets/${id}`),
    create: (payload: { slug: string; name: string; category: string; description: string }) =>
      request<{ ruleSet: RuleSetListItem }>("/api/rulesets", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: Partial<{ name: string; category: string; description: string }>
    ) =>
      request<{ ruleSet: RuleSetListItem }>(`/api/rulesets/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    entries: (id: string, q?: string, limit = 200) => {
      const params = new URLSearchParams();
      if (q && q.trim()) params.set("q", q.trim());
      params.set("limit", String(limit));
      return request<RuleSetEntriesResponse>(`/api/rulesets/${id}/entries?${params.toString()}`);
    },
    delete: (id: string) => request<{ ok: boolean }>(`/api/rulesets/${id}`, { method: "DELETE" }),
    addSource: (
      ruleSetId: string,
      payload: {
        name: string;
        parserType: ParserType;
        url?: string;
        inlineContent?: string;
        groupName?: string;
        enabled?: boolean;
      }
    ) =>
      request<{ source: RuleSourceItem }>(`/api/rulesets/${ruleSetId}/sources`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateSource: (
      ruleSetId: string,
      sourceId: string,
      payload: Partial<{
        name: string;
        parserType: ParserType;
        url: string;
        inlineContent: string;
        groupName: string;
        enabled: boolean;
      }>
    ) =>
      request<{ source: RuleSourceItem; needsSync?: boolean }>(
        `/api/rulesets/${ruleSetId}/sources/${sourceId}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      ),
    deleteSource: (ruleSetId: string, sourceId: string) =>
      request<{ ok: boolean }>(`/api/rulesets/${ruleSetId}/sources/${sourceId}`, {
        method: "DELETE",
      }),
    addPatch: (
      ruleSetId: string,
      payload: {
        action: "include" | "exclude";
        ruleType: RuleType;
        value: string;
        noResolve?: boolean;
        comment?: string;
      }
    ) =>
      request<{ patch: RulePatchItem }>(`/api/rulesets/${ruleSetId}/patches`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    deletePatch: (ruleSetId: string, patchId: string) =>
      request<{ ok: boolean }>(`/api/rulesets/${ruleSetId}/patches/${patchId}`, {
        method: "DELETE",
      }),
    sync: (ruleSetId: string) =>
      request<{ result: { status: string; ruleCount: number; durationMs: number } }>(
        `/api/rulesets/${ruleSetId}/sync`,
        { method: "POST" }
      ),
  },
  proxies: {
    list: () => request<{ items: ProxySourceListItem[] }>("/api/proxies"),
    nodes: (sourceIds?: string[]) =>
      request<AggregatedNodesResponse>(
        `/api/proxies/nodes${sourceIds && sourceIds.length > 0 ? `?sourceIds=${encodeURIComponent(sourceIds.join(","))}` : ""}`
      ),
    create: (payload: {
      name: string;
      kind: ProxySourceKind;
      payload: string;
      providerInterval?: number;
      healthCheckUrl?: string;
      prefix?: string;
      dialerProxy?: string;
      excludePattern?: string;
      enabled?: boolean;
    }) =>
      request<{
        id: string;
        ok: boolean;
        syncResult?: { status: string; nodeCount: number; error?: string } | null;
      }>("/api/proxies", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    getPayload: (id: string) =>
      request<{ payload: string }>(`/api/proxies/${id}/payload`),
    update: (
      id: string,
      payload: Partial<{
        name: string;
        payload: string;
        providerInterval: number;
        healthCheckUrl: string;
        prefix: string;
        dialerProxy: string;
        excludePattern: string;
        enabled: boolean;
      }>
    ) =>
      request<{
        ok: boolean;
        syncResult?: { status: string; nodeCount: number; error?: string } | null;
      }>(`/api/proxies/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/proxies/${id}`, { method: "DELETE" }),
    sync: (id: string) =>
      request<{
        result: { status: string; nodeCount: number; durationMs: number; error?: string };
      }>(`/api/proxies/${id}/sync`, { method: "POST" }),
    syncAll: () =>
      request<{
        ok: boolean;
        total: number;
        succeeded: number;
        fallback: number;
        failed: number;
        totalNodes: number;
      }>("/api/proxies/sync-all", { method: "POST" }),
    parsePreview: (payload: {
      payload: string;
      prefix?: string;
      dialerProxy?: string;
      excludePattern?: string;
    }) =>
      request<{ count: number; nodes: ClashProxyNode[] }>("/api/proxies/parse-preview", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },
  profiles: {
    list: () => request<{ items: ProfileItem[] }>("/api/profiles"),
    create: (payload: Record<string, unknown>) =>
      request<{ profile: ProfileItem }>("/api/profiles", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: Record<string, unknown>) =>
      request<{ profile: ProfileItem }>(`/api/profiles/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/profiles/${id}`, { method: "DELETE" }),
    duplicate: (id: string) =>
      request<{ profile: ProfileItem }>(`/api/profiles/${id}/duplicate`, { method: "POST" }),
    rotateToken: (id: string) =>
      request<{ token: string }>(`/api/profiles/${id}/rotate-token`, { method: "POST" }),
    preview: (
      id: string,
      format?: TargetClient | "shadowrocket-nodes" | "surge-nodes" | "qx-nodes"
    ) =>
      request<{ content: string; contentType: string; filename: string; client: TargetClient }>(
        `/api/profiles/${id}/preview${format ? `?format=${format}` : ""}`
      ),
    autoGroups: (id: string, proxySourceIds?: string[]) =>
      request<{
        totalNodes: number;
        proxyGroups: ProxyGroupConfig[];
        groupMatches: Record<string, string[]>;
      }>(`/api/profiles/${id}/auto-groups`, {
        method: "POST",
        ...(proxySourceIds !== undefined ? { body: JSON.stringify({ proxySourceIds }) } : {}),
      }),
    groupMatches: (id: string) =>
      request<{ totalNodes: number; matches: Record<string, string[]> }>(
        `/api/profiles/${id}/group-matches`
      ),
    testMatch: (id: string, query: string) =>
      request<{ result: RuleMatchResult; unsyncedRuleSets?: string[] }>(
        `/api/profiles/${id}/test-match`,
        {
          method: "POST",
          body: JSON.stringify({ query }),
        }
      ),
  },
};
