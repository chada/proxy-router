import {
  ClashClientPresetSchema,
  LoonClientPresetSchema,
  QuantumultXClientPresetSchema,
  ShadowrocketClientPresetSchema,
  SingBoxClientPresetSchema,
  SurgeClientPresetSchema,
  type ClashClientPreset,
  type LoonClientPreset,
  type ParserType,
  type ProfileClientPresets,
  type ProfileTargetMode,
  type ProxyGroupConfig,
  type QuantumultXClientPreset,
  type RoutingRuleItem,
  type ShadowrocketClientPreset,
  type SingBoxClientPreset,
  type SurgeClientPreset,
} from "./types";

export interface PresetRuleSetSeed {
  slug: string;
  name: string;
  category: string;
  description: string;
  sources: Array<{
    name: string;
    parserType: ParserType;
    url?: string;
    inlineContent?: string;
    groupName: string;
  }>;
}

export const DEFAULT_CLASH_PRESET: ClashClientPreset = {
  mode: "desktop",
  proxyDelivery: "merged",
  ruleDelivery: "rule-providers",
  stripProcessName: false,
  enableSniffer: true,
  enableDns: true,
  ipv6: false,
  mixedPort: 7890,
  allowLan: false,
  externalController: "",
  controllerSecret: "",
  dnsMode: "fake-ip",
  extraFakeIpFilters: [],
};

export const DEFAULT_OPENCLASH_PRESET: ClashClientPreset = {
  mode: "openclash-fakeip",
  proxyDelivery: "merged",
  ruleDelivery: "rule-providers",
  stripProcessName: true,
  enableSniffer: true,
  enableDns: true,
  ipv6: false,
  mixedPort: 7893,
  allowLan: true,
  externalController: "",
  controllerSecret: "",
  dnsMode: "fake-ip",
  extraFakeIpFilters: [
    "+.lan",
    "+.local",
    "time.*.com",
    "ntp.*.com",
    "+.pool.ntp.org",
    "dns.msftncsi.com",
    "+.msftconnecttest.com",
  ],
};

export const DEFAULT_SHADOWROCKET_PRESET: ShadowrocketClientPreset = {
  ruleDelivery: "rule-set",
  policyMode: "simple",
  bypassSystem: true,
  ipv6: false,
  dnsServer: "https://dns.alidns.com/dns-query, 223.5.5.5, 119.29.29.29",
  fallbackDnsServer: "system",
  skipProxy:
    "192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 127.0.0.1, localhost, *.local, captive.apple.com",
  includeUpdateUrl: true,
  mitmEnabled: false,
};

export const DEFAULT_SURGE_PRESET: SurgeClientPreset = {
  ruleDelivery: "rule-set",
  proxyDelivery: "inline",
  includeManagedConfig: true,
  managedInterval: 86400,
  ipv6: false,
  dnsServer: "223.5.5.5, 119.29.29.29, system",
  dohServer: "https://dns.alidns.com/dns-query",
  skipProxy:
    "127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local",
  mitmEnabled: false,
};

export const DEFAULT_LOON_PRESET: LoonClientPreset = {
  ruleDelivery: "remote-rule",
  proxyDelivery: "inline",
  ipv6: false,
  dnsServer: "system, 223.5.5.5, 119.29.29.29",
  dohServer: "https://dns.alidns.com/dns-query",
  skipProxy:
    "192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local, e.crashlytics.com",
  mitmEnabled: false,
};

export const DEFAULT_QUANTUMULTX_PRESET: QuantumultXClientPreset = {
  ruleDelivery: "filter-remote",
  proxyDelivery: "inline",
  ipv6: false,
  dnsServer: "223.5.5.5, 119.29.29.29",
  dohServer: "https://dns.alidns.com/dns-query",
  mitmEnabled: false,
};

export const DEFAULT_SINGBOX_PRESET: SingBoxClientPreset = {
  schemaVersion: "1.12",
  ruleDelivery: "rule-set",
  inboundMode: "tun-and-mixed",
  mixedPort: 7890,
  allowLan: false,
  ipv6: false,
  enableSniff: true,
  enableClashApi: true,
  externalController: "127.0.0.1:9090",
  controllerSecret: "",
  dnsRemote: "https://1.1.1.1/dns-query",
  dnsDirect: "223.5.5.5",
};

export const PRESET_RULE_SETS: PresetRuleSetSeed[] = [
  {
    slug: "ai-openai",
    name: "OpenAI / ChatGPT",
    category: "ai",
    description: "Curated OpenAI, ChatGPT & Codex rules from VPSDance/ai-proxy-rules",
    sources: [
      {
        name: "VPSDance OpenAI",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/openai.yaml",
        groupName: "AI-OpenAI",
      },
    ],
  },
  {
    slug: "ai-anthropic",
    name: "Anthropic / Claude",
    category: "ai",
    description: "Curated Claude & Claude Code rules from VPSDance/ai-proxy-rules",
    sources: [
      {
        name: "VPSDance Anthropic",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/anthropic.yaml",
        groupName: "AI-Anthropic",
      },
    ],
  },
  {
    slug: "ai-google",
    name: "Google AI / Gemini",
    category: "ai",
    description: "Gemini, AI Studio, NotebookLM & Antigravity routing rules",
    sources: [
      {
        name: "VPSDance Google AI",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/google-ai.yaml",
        groupName: "AI-Google",
      },
    ],
  },
  {
    slug: "ai-global",
    name: "Global AI Services",
    category: "ai",
    description: "All international AI services including OpenAI, Claude, Gemini, Cursor, Copilot & Perplexity",
    sources: [
      {
        name: "VPSDance AI Global",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/global.yaml",
        groupName: "AI-Global",
      },
    ],
  },
  {
    slug: "ai-cn",
    name: "China AI Services (CN)",
    category: "ai",
    description: "Direct routing rules for DeepSeek, Kimi, Zhipu GLM, Qwen, Doubao & MiniMax",
    sources: [
      {
        name: "VPSDance AI CN",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/cn.yaml",
        groupName: "AI-CN",
      },
    ],
  },
  {
    slug: "lan-private",
    name: "LAN & Private Addresses",
    category: "direct",
    description: "Loopback, private CIDR ranges & local suffixes (inline, zero external dependency)",
    sources: [
      {
        name: "Built-in Private LAN",
        parserType: "inline",
        groupName: "LAN",
        inlineContent: [
          "DOMAIN-SUFFIX,local",
          "DOMAIN-SUFFIX,lan",
          "DOMAIN-SUFFIX,home.arpa",
          "DOMAIN-SUFFIX,localhost",
          "IP-CIDR,127.0.0.0/8,no-resolve",
          "IP-CIDR,10.0.0.0/8,no-resolve",
          "IP-CIDR,172.16.0.0/12,no-resolve",
          "IP-CIDR,192.168.0.0/16,no-resolve",
          "IP-CIDR,100.64.0.0/10,no-resolve",
          "IP-CIDR,169.254.0.0/16,no-resolve",
          "IP-CIDR,224.0.0.0/4,no-resolve",
          "IP-CIDR6,::1/128,no-resolve",
          "IP-CIDR6,fc00::/7,no-resolve",
          "IP-CIDR6,fe80::/10,no-resolve",
        ].join("\n"),
      },
    ],
  },
  {
    slug: "custom-direct",
    name: "Custom Direct",
    category: "custom",
    description: "High-priority custom domains and IPs forced to DIRECT",
    sources: [
      {
        name: "Custom Direct Rules",
        parserType: "inline",
        groupName: "Custom",
        inlineContent: "# Add domains or IPs to force DIRECT here\n# DOMAIN-SUFFIX,example.cn",
      },
    ],
  },
  {
    slug: "custom-proxy",
    name: "Custom Proxy",
    category: "custom",
    description: "High-priority custom domains and IPs forced to PROXY",
    sources: [
      {
        name: "Custom Proxy Rules",
        parserType: "inline",
        groupName: "Custom",
        inlineContent: "# Add domains or IPs to force PROXY here\n# DOMAIN-SUFFIX,example.com",
      },
    ],
  },
  {
    slug: "ad-reject",
    name: "Ad Blocking Lite",
    category: "reject",
    description: "blackmatrix7 AdvertisingLite rule set",
    sources: [
      {
        name: "blackmatrix7 AdvertisingLite",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/AdvertisingLite/AdvertisingLite_Classical.yaml",
        groupName: "Reject",
      },
    ],
  },
  {
    slug: "cn-direct",
    name: "China Direct",
    category: "direct",
    description: "blackmatrix7 common Mainland China direct domains & IPs",
    sources: [
      {
        name: "blackmatrix7 China",
        parserType: "clash-yaml",
        url: "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/China/China_Classical.yaml",
        groupName: "China",
      },
    ],
  },
];

export interface PresetProfileSeed {
  name: string;
  description: string;
  targetClient: ProfileTargetMode;
  finalPolicy: string;
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  clientPresets: ProfileClientPresets;
}

const DEFAULT_CLASH_GROUPS: ProxyGroupConfig[] = [
  {
    name: "PROXY",
    type: "select",
    proxies: ["Auto", "HK", "JP", "SG", "US", "DIRECT"],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: true,
    filter: "",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "AI-US",
    type: "select",
    proxies: ["US", "SG", "JP", "PROXY"],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: true,
    filter:
      "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|AI|住宅|Clean",
    excludeFilter: "(?i)过期|剩余|官网|流量",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "AI-Global",
    type: "select",
    proxies: ["AI-US", "SG", "JP", "US", "PROXY"],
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
    excludeFilter: "(?i)过期|剩余|官网|流量|倍率",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "HK",
    type: "url-test",
    proxies: [],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter: "(?i)🇭🇰|港|HK|Hong\\s?Kong",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "JP",
    type: "url-test",
    proxies: [],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter: "(?i)🇯🇵|日本|日区|JP|Japan|Tokyo|Osaka|大阪",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "SG",
    type: "url-test",
    proxies: [],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter: "(?i)🇸🇬|新|SG|Singapore|狮城",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
  {
    name: "US",
    type: "url-test",
    proxies: [],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter:
      "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|达拉斯|芝加哥|Los\\s?Angeles|San\\s?Jose|Seattle|New\\s?York|Phoenix|Silicon",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
];

const DEFAULT_CLASH_ROUTING: RoutingRuleItem[] = [
  { id: "r-lan", kind: "ruleset", ruleSetSlug: "lan-private", policy: "DIRECT", comment: "LAN direct", enabled: true, noResolve: false },
  { id: "r-cdir", kind: "ruleset", ruleSetSlug: "custom-direct", policy: "DIRECT", comment: "Custom direct", enabled: true, noResolve: false },
  { id: "r-cprx", kind: "ruleset", ruleSetSlug: "custom-proxy", policy: "PROXY", comment: "Custom proxy", enabled: true, noResolve: false },
  { id: "r-ad", kind: "ruleset", ruleSetSlug: "ad-reject", policy: "REJECT", comment: "Ad blocking", enabled: true, noResolve: false },
  { id: "r-openai", kind: "ruleset", ruleSetSlug: "ai-openai", policy: "AI-US", comment: "OpenAI dedicated group", enabled: true, noResolve: false },
  { id: "r-claude", kind: "ruleset", ruleSetSlug: "ai-anthropic", policy: "AI-US", comment: "Anthropic / Claude dedicated group", enabled: true, noResolve: false },
  { id: "r-gemini", kind: "ruleset", ruleSetSlug: "ai-google", policy: "AI-US", comment: "Google AI / Gemini dedicated group", enabled: true, noResolve: false },
  { id: "r-aiglob", kind: "ruleset", ruleSetSlug: "ai-global", policy: "AI-Global", comment: "Other global AI services", enabled: true, noResolve: false },
  { id: "r-aicn", kind: "ruleset", ruleSetSlug: "ai-cn", policy: "DIRECT", comment: "China AI services direct", enabled: true, noResolve: false },
  { id: "r-cn", kind: "ruleset", ruleSetSlug: "cn-direct", policy: "DIRECT", comment: "China direct domains", enabled: true, noResolve: false },
  { id: "r-geoip-cn", kind: "geoip", value: "CN", policy: "DIRECT", comment: "China IP direct", enabled: true, noResolve: true },
];

export const DEFAULT_PROXY_GROUPS: ProxyGroupConfig[] = DEFAULT_CLASH_GROUPS;
export const DEFAULT_ROUTING_RULES: RoutingRuleItem[] = DEFAULT_CLASH_ROUTING;

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function sanitizeClashPreset(input: unknown, defaults: ClashClientPreset): ClashClientPreset {
  if (!isPlainRecord(input)) return { ...defaults, extraFakeIpFilters: [...defaults.extraFakeIpFilters] };

  const picked: Record<string, unknown> = {};
  if (input.mode === "desktop" || input.mode === "openclash-fakeip" || input.mode === "openclash-minimal") {
    picked.mode = input.mode;
  }
  if (input.proxyDelivery === "merged" || input.proxyDelivery === "providers") {
    picked.proxyDelivery = input.proxyDelivery;
  }
  if (input.ruleDelivery === "rule-providers" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (typeof input.stripProcessName === "boolean") picked.stripProcessName = input.stripProcessName;
  if (typeof input.enableSniffer === "boolean") picked.enableSniffer = input.enableSniffer;
  if (typeof input.enableDns === "boolean") picked.enableDns = input.enableDns;
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.mixedPort === "number" && Number.isInteger(input.mixedPort) && input.mixedPort >= 1024 && input.mixedPort <= 65535) {
    picked.mixedPort = input.mixedPort;
  }
  if (typeof input.allowLan === "boolean") picked.allowLan = input.allowLan;
  if (typeof input.externalController === "string") picked.externalController = input.externalController;
  if (typeof input.controllerSecret === "string") picked.controllerSecret = input.controllerSecret;
  if (input.dnsMode === "fake-ip" || input.dnsMode === "redir-host") picked.dnsMode = input.dnsMode;
  if (Array.isArray(input.extraFakeIpFilters)) {
    picked.extraFakeIpFilters = input.extraFakeIpFilters.filter((v): v is string => typeof v === "string");
  }

  const parsed = ClashClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults, extraFakeIpFilters: [...defaults.extraFakeIpFilters] };
}

function sanitizeShadowrocketPreset(
  input: unknown,
  defaults: ShadowrocketClientPreset
): ShadowrocketClientPreset {
  if (!isPlainRecord(input)) return { ...defaults };

  const picked: Record<string, unknown> = {};
  if (input.ruleDelivery === "rule-set" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (input.policyMode === "simple" || input.policyMode === "proxy-groups") {
    picked.policyMode = input.policyMode;
  }
  if (typeof input.bypassSystem === "boolean") picked.bypassSystem = input.bypassSystem;
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.dnsServer === "string") picked.dnsServer = input.dnsServer;
  if (typeof input.fallbackDnsServer === "string") picked.fallbackDnsServer = input.fallbackDnsServer;
  if (typeof input.skipProxy === "string") picked.skipProxy = input.skipProxy;
  if (typeof input.includeUpdateUrl === "boolean") picked.includeUpdateUrl = input.includeUpdateUrl;
  if (typeof input.mitmEnabled === "boolean") picked.mitmEnabled = input.mitmEnabled;

  const parsed = ShadowrocketClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults };
}

function sanitizeSurgePreset(
  input: unknown,
  defaults: SurgeClientPreset
): SurgeClientPreset {
  if (!isPlainRecord(input)) return { ...defaults };

  const picked: Record<string, unknown> = {};
  if (input.ruleDelivery === "rule-set" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (input.proxyDelivery === "inline" || input.proxyDelivery === "policy-path") {
    picked.proxyDelivery = input.proxyDelivery;
  }
  if (typeof input.includeManagedConfig === "boolean") {
    picked.includeManagedConfig = input.includeManagedConfig;
  }
  if (
    typeof input.managedInterval === "number" &&
    Number.isInteger(input.managedInterval) &&
    input.managedInterval >= 300 &&
    input.managedInterval <= 604800
  ) {
    picked.managedInterval = input.managedInterval;
  }
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.dnsServer === "string") picked.dnsServer = input.dnsServer;
  if (typeof input.dohServer === "string") picked.dohServer = input.dohServer;
  if (typeof input.skipProxy === "string") picked.skipProxy = input.skipProxy;
  if (typeof input.mitmEnabled === "boolean") picked.mitmEnabled = input.mitmEnabled;

  const parsed = SurgeClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults };
}

function sanitizeLoonPreset(input: unknown, defaults: LoonClientPreset): LoonClientPreset {
  if (!isPlainRecord(input)) return { ...defaults };

  const picked: Record<string, unknown> = {};
  if (input.ruleDelivery === "remote-rule" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (input.proxyDelivery === "inline" || input.proxyDelivery === "remote-proxy") {
    picked.proxyDelivery = input.proxyDelivery;
  }
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.dnsServer === "string") picked.dnsServer = input.dnsServer;
  if (typeof input.dohServer === "string") picked.dohServer = input.dohServer;
  if (typeof input.skipProxy === "string") picked.skipProxy = input.skipProxy;
  if (typeof input.mitmEnabled === "boolean") picked.mitmEnabled = input.mitmEnabled;

  const parsed = LoonClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults };
}

function sanitizeQuantumultXPreset(
  input: unknown,
  defaults: QuantumultXClientPreset
): QuantumultXClientPreset {
  if (!isPlainRecord(input)) return { ...defaults };

  const picked: Record<string, unknown> = {};
  if (input.ruleDelivery === "filter-remote" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (input.proxyDelivery === "inline" || input.proxyDelivery === "server-remote") {
    picked.proxyDelivery = input.proxyDelivery;
  }
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.dnsServer === "string") picked.dnsServer = input.dnsServer;
  if (typeof input.dohServer === "string") picked.dohServer = input.dohServer;
  if (typeof input.mitmEnabled === "boolean") picked.mitmEnabled = input.mitmEnabled;

  const parsed = QuantumultXClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults };
}

function sanitizeSingBoxPreset(
  input: unknown,
  defaults: SingBoxClientPreset
): SingBoxClientPreset {
  if (!isPlainRecord(input)) return { ...defaults };

  const picked: Record<string, unknown> = {};
  if (input.schemaVersion === "1.12" || input.schemaVersion === "1.11") {
    picked.schemaVersion = input.schemaVersion;
  }
  if (input.ruleDelivery === "rule-set" || input.ruleDelivery === "inline") {
    picked.ruleDelivery = input.ruleDelivery;
  }
  if (
    input.inboundMode === "tun-and-mixed" ||
    input.inboundMode === "tun" ||
    input.inboundMode === "mixed"
  ) {
    picked.inboundMode = input.inboundMode;
  }
  if (
    typeof input.mixedPort === "number" &&
    Number.isInteger(input.mixedPort) &&
    input.mixedPort >= 1024 &&
    input.mixedPort <= 65535
  ) {
    picked.mixedPort = input.mixedPort;
  }
  if (typeof input.allowLan === "boolean") picked.allowLan = input.allowLan;
  if (typeof input.ipv6 === "boolean") picked.ipv6 = input.ipv6;
  if (typeof input.enableSniff === "boolean") picked.enableSniff = input.enableSniff;
  if (typeof input.enableClashApi === "boolean") picked.enableClashApi = input.enableClashApi;
  if (typeof input.externalController === "string") picked.externalController = input.externalController;
  if (typeof input.controllerSecret === "string") picked.controllerSecret = input.controllerSecret;
  if (typeof input.dnsRemote === "string") picked.dnsRemote = input.dnsRemote;
  if (typeof input.dnsDirect === "string") picked.dnsDirect = input.dnsDirect;

  const parsed = SingBoxClientPresetSchema.safeParse({ ...defaults, ...picked });
  return parsed.success ? parsed.data : { ...defaults };
}

export function serializeProfileClientPresets(presets: ProfileClientPresets): {
  version: 2;
  clash: ClashClientPreset;
  openclash: ClashClientPreset;
  shadowrocket: ShadowrocketClientPreset;
  surge: SurgeClientPreset;
  loon: LoonClientPreset;
  quantumultx: QuantumultXClientPreset;
  singbox: SingBoxClientPreset;
} {
  return {
    version: 2,
    clash: sanitizeClashPreset(presets.clash, DEFAULT_CLASH_PRESET),
    openclash: sanitizeClashPreset(presets.openclash, DEFAULT_OPENCLASH_PRESET),
    shadowrocket: sanitizeShadowrocketPreset(presets.shadowrocket, DEFAULT_SHADOWROCKET_PRESET),
    surge: sanitizeSurgePreset(presets.surge, DEFAULT_SURGE_PRESET),
    loon: sanitizeLoonPreset(presets.loon, DEFAULT_LOON_PRESET),
    quantumultx: sanitizeQuantumultXPreset(presets.quantumultx, DEFAULT_QUANTUMULTX_PRESET),
    singbox: sanitizeSingBoxPreset(presets.singbox, DEFAULT_SINGBOX_PRESET),
  };
}

function defaultPresetsEnvelope(): ProfileClientPresets {
  return {
    clash: {
      ...DEFAULT_CLASH_PRESET,
      extraFakeIpFilters: [...DEFAULT_CLASH_PRESET.extraFakeIpFilters],
    },
    openclash: {
      ...DEFAULT_OPENCLASH_PRESET,
      extraFakeIpFilters: [...DEFAULT_OPENCLASH_PRESET.extraFakeIpFilters],
    },
    shadowrocket: { ...DEFAULT_SHADOWROCKET_PRESET },
    surge: { ...DEFAULT_SURGE_PRESET },
    loon: { ...DEFAULT_LOON_PRESET },
    quantumultx: { ...DEFAULT_QUANTUMULTX_PRESET },
    singbox: { ...DEFAULT_SINGBOX_PRESET },
  };
}

export function normalizeProfileClientPresets(
  raw: unknown,
  legacyTargetClient?: string
): ProfileClientPresets {
  const defaults = defaultPresetsEnvelope();
  if (!isPlainRecord(raw)) return defaults;

  const hasV2Envelope =
    isPlainRecord(raw.clash) ||
    isPlainRecord(raw.openclash) ||
    isPlainRecord(raw.shadowrocket) ||
    isPlainRecord(raw.surge) ||
    isPlainRecord(raw.loon) ||
    isPlainRecord(raw.quantumultx) ||
    isPlainRecord(raw.singbox);

  if (hasV2Envelope) {
    return {
      clash: sanitizeClashPreset(raw.clash, DEFAULT_CLASH_PRESET),
      openclash: sanitizeClashPreset(raw.openclash, DEFAULT_OPENCLASH_PRESET),
      shadowrocket: sanitizeShadowrocketPreset(raw.shadowrocket, DEFAULT_SHADOWROCKET_PRESET),
      surge: sanitizeSurgePreset(raw.surge, DEFAULT_SURGE_PRESET),
      loon: sanitizeLoonPreset(raw.loon, DEFAULT_LOON_PRESET),
      quantumultx: sanitizeQuantumultXPreset(raw.quantumultx, DEFAULT_QUANTUMULTX_PRESET),
      singbox: sanitizeSingBoxPreset(raw.singbox, DEFAULT_SINGBOX_PRESET),
    };
  }

  if (legacyTargetClient === "shadowrocket") {
    return {
      ...defaults,
      shadowrocket: sanitizeShadowrocketPreset(raw, DEFAULT_SHADOWROCKET_PRESET),
    };
  }
  if (legacyTargetClient === "openclash") {
    return {
      ...defaults,
      openclash: sanitizeClashPreset(raw, DEFAULT_OPENCLASH_PRESET),
    };
  }
  if (legacyTargetClient === "surge") {
    return { ...defaults, surge: sanitizeSurgePreset(raw, DEFAULT_SURGE_PRESET) };
  }
  if (legacyTargetClient === "loon") {
    return { ...defaults, loon: sanitizeLoonPreset(raw, DEFAULT_LOON_PRESET) };
  }
  if (legacyTargetClient === "quantumultx") {
    return {
      ...defaults,
      quantumultx: sanitizeQuantumultXPreset(raw, DEFAULT_QUANTUMULTX_PRESET),
    };
  }
  if (legacyTargetClient === "singbox") {
    return { ...defaults, singbox: sanitizeSingBoxPreset(raw, DEFAULT_SINGBOX_PRESET) };
  }

  return {
    ...defaults,
    clash: sanitizeClashPreset(raw, DEFAULT_CLASH_PRESET),
  };
}

export function mergeProfileClientPresets(
  base: ProfileClientPresets,
  patch?: {
    clash?: Partial<ClashClientPreset>;
    openclash?: Partial<ClashClientPreset>;
    shadowrocket?: Partial<ShadowrocketClientPreset>;
    surge?: Partial<SurgeClientPreset>;
    loon?: Partial<LoonClientPreset>;
    quantumultx?: Partial<QuantumultXClientPreset>;
    singbox?: Partial<SingBoxClientPreset>;
  }
): ProfileClientPresets {
  return {
    clash: sanitizeClashPreset(
      patch?.clash ? { ...base.clash, ...patch.clash } : base.clash,
      DEFAULT_CLASH_PRESET
    ),
    openclash: sanitizeClashPreset(
      patch?.openclash ? { ...base.openclash, ...patch.openclash } : base.openclash,
      DEFAULT_OPENCLASH_PRESET
    ),
    shadowrocket: sanitizeShadowrocketPreset(
      patch?.shadowrocket ? { ...base.shadowrocket, ...patch.shadowrocket } : base.shadowrocket,
      DEFAULT_SHADOWROCKET_PRESET
    ),
    surge: sanitizeSurgePreset(
      patch?.surge ? { ...base.surge, ...patch.surge } : base.surge,
      DEFAULT_SURGE_PRESET
    ),
    loon: sanitizeLoonPreset(
      patch?.loon ? { ...base.loon, ...patch.loon } : base.loon,
      DEFAULT_LOON_PRESET
    ),
    quantumultx: sanitizeQuantumultXPreset(
      patch?.quantumultx ? { ...base.quantumultx, ...patch.quantumultx } : base.quantumultx,
      DEFAULT_QUANTUMULTX_PRESET
    ),
    singbox: sanitizeSingBoxPreset(
      patch?.singbox ? { ...base.singbox, ...patch.singbox } : base.singbox,
      DEFAULT_SINGBOX_PRESET
    ),
  };
}

export const PRESET_PROFILES: PresetProfileSeed[] = [
  {
    name: "Universal Starter (AI Routing)",
    description:
      "Single profile exported across Clash / Mihomo, OpenClash, ShadowRocket, Surge, Loon, Quantumult X & sing-box with dedicated OpenAI / Claude / Gemini routing and leak-free DNS",
    targetClient: "universal",
    finalPolicy: "PROXY",
    proxyGroups: DEFAULT_CLASH_GROUPS,
    routingRules: DEFAULT_CLASH_ROUTING,
    clientPresets: defaultPresetsEnvelope(),
  },
];
