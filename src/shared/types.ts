import { z } from "zod";

export const RULE_TYPES = [
  "DOMAIN",
  "DOMAIN-SUFFIX",
  "DOMAIN-KEYWORD",
  "DOMAIN-REGEX",
  "IP-CIDR",
  "IP-CIDR6",
  "IP-ASN",
  "GEOIP",
  "GEOSITE",
  "PROCESS-NAME",
  "DST-PORT",
] as const;

export type RuleType = (typeof RULE_TYPES)[number];

export const PARSER_TYPES = [
  "clash-yaml",
  "list",
  "domain-list-community",
  "inline",
] as const;

export type ParserType = (typeof PARSER_TYPES)[number];

export const TARGET_CLIENTS = ["clash", "openclash", "shadowrocket"] as const;
export type TargetClient = (typeof TARGET_CLIENTS)[number];

export const PROXY_GROUP_TYPES = [
  "select",
  "url-test",
  "fallback",
  "load-balance",
] as const;
export type ProxyGroupType = (typeof PROXY_GROUP_TYPES)[number];

export const PROXY_SOURCE_KINDS = ["subscription", "static"] as const;
export type ProxySourceKind = (typeof PROXY_SOURCE_KINDS)[number];

export interface RuleEntry {
  type: RuleType;
  value: string;
  noResolve?: boolean;
  group?: string;
  source?: string;
}

export interface CompiledRuleSetPayload {
  slug: string;
  name: string;
  description: string;
  updatedAt: string;
  contentHash: string;
  entries: RuleEntry[];
  sourceStats: Array<{
    sourceId: string;
    name: string;
    status: "ok" | "fallback" | "error";
    count: number;
    error?: string;
  }>;
}

export const RuleSetCreateSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-_]*$/, "Slug 仅允许小写字母、数字、连字符和下划线"),
  name: z.string().min(1).max(80),
  category: z.string().min(1).max(40).default("custom"),
  description: z.string().max(300).default(""),
});

export const RuleSourceSchema = z.object({
  name: z.string().min(1).max(80),
  parserType: z.enum(PARSER_TYPES),
  url: z.string().url().optional().or(z.literal("")),
  inlineContent: z.string().optional().default(""),
  groupName: z.string().max(40).default("Core"),
  enabled: z.boolean().default(true),
});

export const RulePatchSchema = z.object({
  action: z.enum(["include", "exclude"]),
  ruleType: z.enum(RULE_TYPES),
  value: z.string().min(1).max(256),
  noResolve: z.boolean().default(false),
  comment: z.string().max(200).default(""),
});

export const LOAD_BALANCE_STRATEGIES = [
  "consistent-hashing",
  "round-robin",
  "sticky-sessions",
] as const;
export type LoadBalanceStrategy = (typeof LOAD_BALANCE_STRATEGIES)[number];

export const ProxyGroupConfigSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "策略组名称不能为空")
    .max(60, "策略组名称最多 60 个字符")
    .refine((v) => !v.includes(","), "策略组名称不能包含英文逗号 (,)"),
  type: z.enum(PROXY_GROUP_TYPES).default("select"),
  proxies: z.array(z.string()).default([]),
  useProviders: z.array(z.string()).default([]),
  sourceIds: z.array(z.string()).optional().default([]),
  includeAllProxies: z.boolean().default(false),
  filter: z.string().optional().default(""),
  excludeFilter: z.string().optional().default(""),
  url: z.string().url().optional().default("https://www.gstatic.com/generate_204"),
  interval: z.number().int().min(30).max(86400).optional().default(300),
  tolerance: z.number().int().min(0).max(2000).optional().default(50),
  strategy: z.enum(LOAD_BALANCE_STRATEGIES).optional(),
  lazy: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

export type ProxyGroupConfig = z.infer<typeof ProxyGroupConfigSchema>;

export const RoutingRuleItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["ruleset", "inline", "geoip", "geosite"]),
  ruleSetSlug: z.string().optional(),
  ruleType: z.enum(RULE_TYPES).optional(),
  value: z.string().optional(),
  noResolve: z.boolean().optional().default(false),
  policy: z.string().min(1).max(60),
  comment: z.string().max(200).optional().default(""),
  enabled: z.boolean().default(true),
});

export type RoutingRuleItem = z.infer<typeof RoutingRuleItemSchema>;

export const ClashClientPresetSchema = z.object({
  mode: z.enum(["desktop", "openclash-fakeip", "openclash-minimal"]).default("desktop"),
  proxyDelivery: z.enum(["merged", "providers"]).default("merged"),
  ruleDelivery: z.enum(["rule-providers", "inline"]).default("rule-providers"),
  stripProcessName: z.boolean().default(false),
  enableSniffer: z.boolean().default(true),
  enableDns: z.boolean().default(true),
  ipv6: z.boolean().default(false),
  mixedPort: z.number().int().min(1024).max(65535).default(7890),
  allowLan: z.boolean().default(true),
  externalController: z.string().default("127.0.0.1:9090"),
  dnsMode: z.enum(["fake-ip", "redir-host"]).default("fake-ip"),
  extraFakeIpFilters: z.array(z.string()).default([]),
});

export type ClashClientPreset = z.infer<typeof ClashClientPresetSchema>;

export const ShadowrocketClientPresetSchema = z.object({
  ruleDelivery: z.enum(["rule-set", "inline"]).default("rule-set"),
  policyMode: z.enum(["simple", "proxy-groups"]).default("simple"),
  bypassSystem: z.boolean().default(true),
  ipv6: z.boolean().default(false),
  dnsServer: z
    .string()
    .default("https://dns.alidns.com/dns-query, 223.5.5.5, 119.29.29.29"),
  fallbackDnsServer: z.string().default("system"),
  skipProxy: z
    .string()
    .default(
      "192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 127.0.0.1, localhost, *.local, captive.apple.com"
    ),
  includeUpdateUrl: z.boolean().default(true),
  mitmEnabled: z.boolean().default(false),
});

export type ShadowrocketClientPreset = z.infer<typeof ShadowrocketClientPresetSchema>;

export const ProxySourceCreateSchema = z.object({
  name: z.string().min(1).max(80),
  kind: z.enum(PROXY_SOURCE_KINDS),
  /** Subscription URL (when kind === 'subscription') or raw proxy URI / Clash YAML (when kind === 'static') */
  payload: z.string().min(1),
  providerInterval: z.number().int().min(300).max(604800).default(3600),
  healthCheckUrl: z.string().url().default("https://www.gstatic.com/generate_204"),
  prefix: z.string().max(30).default(""),
  dialerProxy: z.string().max(60).default(""),
  excludePattern: z.string().max(200).default(""),
  enabled: z.boolean().default(true),
});

export const ProfileCreateSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).default(""),
  targetClient: z.enum(TARGET_CLIENTS),
  finalPolicy: z.string().min(1).max(60).default("PROXY"),
  proxySourceIds: z.array(z.string()).default([]),
  proxyGroups: z.array(ProxyGroupConfigSchema).default([]),
  routingRules: z.array(RoutingRuleItemSchema).default([]),
  clashPreset: ClashClientPresetSchema.optional(),
  shadowrocketPreset: ShadowrocketClientPresetSchema.optional(),
  enabled: z.boolean().default(true),
});

export interface ClashProxyNode {
  name: string;
  type: string;
  server: string;
  port: number;
  [key: string]: unknown;
}

export interface AggregatedProxyNode {
  node: ClashProxyNode;
  sourceId: string;
  sourceName: string;
  sourceKind: ProxySourceKind;
}

export interface SubscriptionUserinfo {
  upload?: number;
  download?: number;
  total?: number;
  expire?: number;
}

export interface RuleMatchResult {
  matched: boolean;
  query: string;
  policy: string;
  ruleIndex: number;
  ruleSetSlug?: string;
  ruleType?: string;
  ruleValue?: string;
  comment?: string;
  reason: string;
}
