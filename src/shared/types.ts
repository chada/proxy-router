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

export const TARGET_CLIENTS = [
  "clash",
  "openclash",
  "shadowrocket",
  "surge",
  "loon",
  "quantumultx",
  "singbox",
] as const;
export type TargetClient = (typeof TARGET_CLIENTS)[number];

export const PROFILE_TARGET_MODES = ["universal", ...TARGET_CLIENTS] as const;
export type ProfileTargetMode = (typeof PROFILE_TARGET_MODES)[number];

export const PROXY_GROUP_TYPES = [
  "select",
  "url-test",
  "fallback",
  "load-balance",
] as const;
export type ProxyGroupType = (typeof PROXY_GROUP_TYPES)[number];

export const PROXY_SOURCE_KINDS = ["subscription", "static"] as const;
export type ProxySourceKind = (typeof PROXY_SOURCE_KINDS)[number];

export const SAFE_SLUG_REGEX = /^[a-z0-9][a-z0-9-_]{1,63}$/;

const singleLineString = (maxLen: number) =>
  z
    .string()
    .max(maxLen)
    .refine((v) => !/[\r\n\0]/.test(v), "Cannot contain newlines or control characters");

const httpUrlSchema = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "Must be a valid http:// or https:// URL");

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
    .regex(SAFE_SLUG_REGEX, "Slug may only contain lowercase letters, numbers, hyphens, and underscores"),
  name: singleLineString(80).pipe(z.string().min(1)),
  category: singleLineString(40).pipe(z.string().min(1)).default("custom"),
  description: singleLineString(300).default(""),
});

export const RuleSourceSchema = z.object({
  name: singleLineString(80).pipe(z.string().min(1)),
  parserType: z.enum(PARSER_TYPES),
  url: httpUrlSchema.optional().or(z.literal("")),
  inlineContent: z.string().max(512 * 1024).optional().default(""),
  groupName: singleLineString(40).default("Core"),
  enabled: z.boolean().default(true),
});

export const RulePatchSchema = z.object({
  action: z.enum(["include", "exclude"]),
  ruleType: z.enum(RULE_TYPES),
  value: singleLineString(256).pipe(z.string().min(1)),
  noResolve: z.boolean().default(false),
  comment: singleLineString(200).default(""),
});

export const LOAD_BALANCE_STRATEGIES = [
  "consistent-hashing",
  "round-robin",
  "sticky-sessions",
] as const;
export type LoadBalanceStrategy = (typeof LOAD_BALANCE_STRATEGIES)[number];

export const ProxyGroupConfigSchema = z.object({
  name: singleLineString(60)
    .pipe(z.string().trim().min(1, "Proxy group name cannot be empty"))
    .refine((v) => !v.includes(","), "Proxy group name cannot contain commas (,)"),
  type: z.enum(PROXY_GROUP_TYPES).default("select"),
  proxies: z.array(singleLineString(200)).max(500).default([]),
  useProviders: z.array(singleLineString(80)).max(50).default([]),
  sourceIds: z.array(singleLineString(64)).max(50).optional().default([]),
  includeAllProxies: z.boolean().default(false),
  filter: singleLineString(200).optional().default(""),
  excludeFilter: singleLineString(200).optional().default(""),
  url: httpUrlSchema.optional().default("https://www.gstatic.com/generate_204"),
  interval: z.number().int().min(30).max(86400).optional().default(300),
  tolerance: z.number().int().min(0).max(2000).optional().default(50),
  strategy: z.enum(LOAD_BALANCE_STRATEGIES).optional(),
  lazy: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

export type ProxyGroupConfig = z.infer<typeof ProxyGroupConfigSchema>;

export const RoutingRuleItemSchema = z.object({
  id: singleLineString(64).pipe(z.string().min(1)),
  kind: z.enum(["ruleset", "inline", "geoip", "geosite"]),
  ruleSetSlug: z.string().regex(SAFE_SLUG_REGEX, "Invalid rule set slug format").optional(),
  ruleType: z.enum(RULE_TYPES).optional(),
  value: singleLineString(256).optional(),
  noResolve: z.boolean().optional().default(false),
  policy: singleLineString(60)
    .pipe(z.string().min(1))
    .refine((v) => !v.includes(","), "Policy name cannot contain commas"),
  comment: singleLineString(200).optional().default(""),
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
  allowLan: z.boolean().default(false),
  externalController: singleLineString(120).default(""),
  controllerSecret: singleLineString(128).optional().default(""),
  dnsMode: z.enum(["fake-ip", "redir-host"]).default("fake-ip"),
  extraFakeIpFilters: z.array(singleLineString(128)).max(200).default([]),
});

export type ClashClientPreset = z.infer<typeof ClashClientPresetSchema>;

export const ShadowrocketClientPresetSchema = z.object({
  ruleDelivery: z.enum(["rule-set", "inline"]).default("rule-set"),
  policyMode: z.enum(["simple", "proxy-groups"]).default("simple"),
  bypassSystem: z.boolean().default(true),
  ipv6: z.boolean().default(false),
  dnsServer: singleLineString(300).default(
    "https://dns.alidns.com/dns-query, 223.5.5.5, 119.29.29.29"
  ),
  fallbackDnsServer: singleLineString(200).default("system"),
  skipProxy: singleLineString(500).default(
    "192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 127.0.0.1, localhost, *.local, captive.apple.com"
  ),
  includeUpdateUrl: z.boolean().default(true),
  mitmEnabled: z.boolean().default(false),
});

export type ShadowrocketClientPreset = z.infer<typeof ShadowrocketClientPresetSchema>;

export const SurgeClientPresetSchema = z.object({
  ruleDelivery: z.enum(["rule-set", "inline"]).default("rule-set"),
  proxyDelivery: z.enum(["inline", "policy-path"]).default("inline"),
  includeManagedConfig: z.boolean().default(true),
  managedInterval: z.number().int().min(300).max(604800).default(86400),
  ipv6: z.boolean().default(false),
  dnsServer: singleLineString(300).default("223.5.5.5, 119.29.29.29, system"),
  dohServer: singleLineString(300).default("https://dns.alidns.com/dns-query"),
  skipProxy: singleLineString(500).default(
    "127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local"
  ),
  mitmEnabled: z.boolean().default(false),
});

export type SurgeClientPreset = z.infer<typeof SurgeClientPresetSchema>;

export const LoonClientPresetSchema = z.object({
  ruleDelivery: z.enum(["remote-rule", "inline"]).default("remote-rule"),
  proxyDelivery: z.enum(["inline", "remote-proxy"]).default("inline"),
  ipv6: z.boolean().default(false),
  dnsServer: singleLineString(300).default("system, 223.5.5.5, 119.29.29.29"),
  dohServer: singleLineString(300).default("https://dns.alidns.com/dns-query"),
  skipProxy: singleLineString(500).default(
    "192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local, e.crashlytics.com"
  ),
  mitmEnabled: z.boolean().default(false),
});

export type LoonClientPreset = z.infer<typeof LoonClientPresetSchema>;

export const QuantumultXClientPresetSchema = z.object({
  ruleDelivery: z.enum(["filter-remote", "inline"]).default("filter-remote"),
  proxyDelivery: z.enum(["inline", "server-remote"]).default("inline"),
  ipv6: z.boolean().default(false),
  dnsServer: singleLineString(300).default("223.5.5.5, 119.29.29.29"),
  dohServer: singleLineString(300).default("https://dns.alidns.com/dns-query"),
  mitmEnabled: z.boolean().default(false),
});

export type QuantumultXClientPreset = z.infer<typeof QuantumultXClientPresetSchema>;

export const SingBoxClientPresetSchema = z.object({
  schemaVersion: z.enum(["1.12", "1.11"]).default("1.12"),
  ruleDelivery: z.enum(["rule-set", "inline"]).default("rule-set"),
  inboundMode: z.enum(["tun-and-mixed", "tun", "mixed"]).default("tun-and-mixed"),
  mixedPort: z.number().int().min(1024).max(65535).default(7890),
  allowLan: z.boolean().default(false),
  ipv6: z.boolean().default(false),
  enableSniff: z.boolean().default(true),
  enableClashApi: z.boolean().default(true),
  externalController: singleLineString(120).default("127.0.0.1:9090"),
  controllerSecret: singleLineString(128).optional().default(""),
  dnsRemote: singleLineString(200).default("https://1.1.1.1/dns-query"),
  dnsDirect: singleLineString(200).default("223.5.5.5"),
});

export type SingBoxClientPreset = z.infer<typeof SingBoxClientPresetSchema>;

export interface ProfileClientPresets {
  clash: ClashClientPreset;
  openclash: ClashClientPreset;
  shadowrocket: ShadowrocketClientPreset;
  surge: SurgeClientPreset;
  loon: LoonClientPreset;
  quantumultx: QuantumultXClientPreset;
  singbox: SingBoxClientPreset;
}

export const ProfileClientPresetsPatchSchema = z.object({
  clash: ClashClientPresetSchema.partial().optional(),
  openclash: ClashClientPresetSchema.partial().optional(),
  shadowrocket: ShadowrocketClientPresetSchema.partial().optional(),
  surge: SurgeClientPresetSchema.partial().optional(),
  loon: LoonClientPresetSchema.partial().optional(),
  quantumultx: QuantumultXClientPresetSchema.partial().optional(),
  singbox: SingBoxClientPresetSchema.partial().optional(),
});

export const ProxySourceCreateSchema = z.object({
  name: singleLineString(80).pipe(z.string().min(1)),
  kind: z.enum(PROXY_SOURCE_KINDS),
  /** Subscription URL (when kind === 'subscription') or raw proxy URI / Clash YAML (when kind === 'static') */
  payload: z.string().min(1).max(256 * 1024),
  providerInterval: z.number().int().min(300).max(604800).default(3600),
  healthCheckUrl: httpUrlSchema.default("https://www.gstatic.com/generate_204"),
  prefix: singleLineString(30).default(""),
  dialerProxy: singleLineString(60).default(""),
  excludePattern: singleLineString(200).default(""),
  enabled: z.boolean().default(true),
});

export const ProfileCreateSchema = z.object({
  name: singleLineString(80).pipe(z.string().min(1)),
  description: singleLineString(300).default(""),
  targetClient: z.enum(PROFILE_TARGET_MODES).default("universal"),
  finalPolicy: singleLineString(60)
    .pipe(z.string().min(1))
    .refine((v) => !v.includes(","), "Fallback policy cannot contain commas")
    .default("PROXY"),
  proxySourceIds: z.array(singleLineString(64)).max(50).default([]),
  proxyGroups: z.array(ProxyGroupConfigSchema).max(100).default([]),
  routingRules: z.array(RoutingRuleItemSchema).max(500).default([]),
  clientPresets: ProfileClientPresetsPatchSchema.optional(),
  clashPreset: ClashClientPresetSchema.partial().optional(),
  openclashPreset: ClashClientPresetSchema.partial().optional(),
  shadowrocketPreset: ShadowrocketClientPresetSchema.partial().optional(),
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
