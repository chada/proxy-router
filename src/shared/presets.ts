import type {
  ClashClientPreset,
  ParserType,
  ProxyGroupConfig,
  RoutingRuleItem,
  ShadowrocketClientPreset,
  TargetClient,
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

export const PRESET_RULE_SETS: PresetRuleSetSeed[] = [
  {
    slug: "ai-openai",
    name: "OpenAI / ChatGPT",
    category: "ai",
    description: "来自 VPSDance/ai-proxy-rules 的 OpenAI、ChatGPT 与 Codex 精修规则",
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
    description: "来自 VPSDance/ai-proxy-rules 的 Claude 与 Claude Code 精修规则",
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
    description: "Gemini、AI Studio、NotebookLM 与 Antigravity 分流规则",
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
    name: "海外 AI 全集 (Global)",
    category: "ai",
    description: "包含 OpenAI、Claude、Gemini、Cursor、Copilot、Perplexity 等全部海外 AI 服务",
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
    name: "中国 AI 服务 (CN)",
    category: "ai",
    description: "DeepSeek、Kimi、智谱 GLM、通义千问、豆包、MiniMax 等国内 AI 直连规则",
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
    name: "局域网与私有地址",
    category: "direct",
    description: "本地回环、私有网段与常见内网后缀直连（纯内联，零外网依赖）",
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
    name: "自定义直连",
    category: "custom",
    description: "个人手动维护的高优先级直连域名与 IP",
    sources: [
      {
        name: "Custom Direct Rules",
        parserType: "inline",
        groupName: "Custom",
        inlineContent: "# 在此处添加强制直连的域名或 IP\n# DOMAIN-SUFFIX,example.cn",
      },
    ],
  },
  {
    slug: "custom-proxy",
    name: "自定义代理",
    category: "custom",
    description: "个人手动维护的高优先级代理域名与 IP",
    sources: [
      {
        name: "Custom Proxy Rules",
        parserType: "inline",
        groupName: "Custom",
        inlineContent: "# 在此处添加强制走代理的域名或 IP\n# DOMAIN-SUFFIX,example.com",
      },
    ],
  },
  {
    slug: "ad-reject",
    name: "广告拦截精简",
    category: "reject",
    description: "blackmatrix7 精简广告规则集",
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
    name: "国内常用直连",
    category: "direct",
    description: "blackmatrix7 中国大陆常用域名与 IP 直连规则",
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
  targetClient: TargetClient;
  finalPolicy: string;
  proxyGroups: ProxyGroupConfig[];
  routingRules: RoutingRuleItem[];
  clashPreset?: ClashClientPreset;
  shadowrocketPreset?: ShadowrocketClientPreset;
}

const DEFAULT_CLASH_GROUPS: ProxyGroupConfig[] = [
  {
    name: "PROXY",
    type: "select",
    proxies: ["Auto", "AI-US", "HK", "JP", "SG", "US", "DIRECT"],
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
    filter: "(?i)美|US|United States|America|AI|住宅",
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
    filter: "(?i)港|HK|Hong Kong",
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
    filter: "(?i)日|JP|Japan|Tokyo|Osaka",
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
    filter: "(?i)新|SG|Singapore",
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
    filter: "(?i)美|US|United States|America",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
  },
];

const DEFAULT_CLASH_ROUTING: RoutingRuleItem[] = [
  { id: "r-lan", kind: "ruleset", ruleSetSlug: "lan-private", policy: "DIRECT", comment: "局域网直连", enabled: true, noResolve: false },
  { id: "r-cdir", kind: "ruleset", ruleSetSlug: "custom-direct", policy: "DIRECT", comment: "自定义直连", enabled: true, noResolve: false },
  { id: "r-cprx", kind: "ruleset", ruleSetSlug: "custom-proxy", policy: "PROXY", comment: "自定义代理", enabled: true, noResolve: false },
  { id: "r-ad", kind: "ruleset", ruleSetSlug: "ad-reject", policy: "REJECT", comment: "广告拦截", enabled: true, noResolve: false },
  { id: "r-openai", kind: "ruleset", ruleSetSlug: "ai-openai", policy: "AI-US", comment: "OpenAI 专用节点", enabled: true, noResolve: false },
  { id: "r-claude", kind: "ruleset", ruleSetSlug: "ai-anthropic", policy: "AI-US", comment: "Anthropic / Claude 专用节点", enabled: true, noResolve: false },
  { id: "r-gemini", kind: "ruleset", ruleSetSlug: "ai-google", policy: "AI-US", comment: "Google AI / Gemini 专用节点", enabled: true, noResolve: false },
  { id: "r-aiglob", kind: "ruleset", ruleSetSlug: "ai-global", policy: "AI-Global", comment: "其余海外 AI 服务", enabled: true, noResolve: false },
  { id: "r-aicn", kind: "ruleset", ruleSetSlug: "ai-cn", policy: "DIRECT", comment: "中国 AI 服务直连", enabled: true, noResolve: false },
  { id: "r-cn", kind: "ruleset", ruleSetSlug: "cn-direct", policy: "DIRECT", comment: "国内常用域名直连", enabled: true, noResolve: false },
  { id: "r-geoip-cn", kind: "geoip", value: "CN", policy: "DIRECT", comment: "中国 IP 直连", enabled: true, noResolve: true },
];

const DEFAULT_SR_ROUTING: RoutingRuleItem[] = [
  { id: "sr-lan", kind: "ruleset", ruleSetSlug: "lan-private", policy: "DIRECT", comment: "局域网直连", enabled: true, noResolve: false },
  { id: "sr-cdir", kind: "ruleset", ruleSetSlug: "custom-direct", policy: "DIRECT", comment: "自定义直连", enabled: true, noResolve: false },
  { id: "sr-cprx", kind: "ruleset", ruleSetSlug: "custom-proxy", policy: "PROXY", comment: "自定义代理", enabled: true, noResolve: false },
  { id: "sr-ad", kind: "ruleset", ruleSetSlug: "ad-reject", policy: "REJECT", comment: "广告拦截", enabled: true, noResolve: false },
  { id: "sr-aiglob", kind: "ruleset", ruleSetSlug: "ai-global", policy: "PROXY", comment: "海外 AI 服务走代理", enabled: true, noResolve: false },
  { id: "sr-aicn", kind: "ruleset", ruleSetSlug: "ai-cn", policy: "DIRECT", comment: "中国 AI 服务直连", enabled: true, noResolve: false },
  { id: "sr-cn", kind: "ruleset", ruleSetSlug: "cn-direct", policy: "DIRECT", comment: "国内常用域名直连", enabled: true, noResolve: false },
  { id: "sr-geoip-cn", kind: "geoip", value: "CN", policy: "DIRECT", comment: "中国 IP 直连", enabled: true, noResolve: true },
];

export const PRESET_PROFILES: PresetProfileSeed[] = [
  {
    name: "Clash / Mihomo 桌面端 (AI 细分流)",
    description: "适用于 Clash Verge Rev / FlClash / Mihomo，内置 OpenAI / Claude / Gemini 独立策略组与 DNS 防泄漏",
    targetClient: "clash",
    finalPolicy: "PROXY",
    proxyGroups: DEFAULT_CLASH_GROUPS,
    routingRules: DEFAULT_CLASH_ROUTING,
    clashPreset: DEFAULT_CLASH_PRESET,
  },
  {
    name: "OpenClash 路由器 (Fake-IP 优化)",
    description: "针对 OpenWrt OpenClash Meta 内核优化：自动剔除无效 PROCESS-NAME，内置 Fake-IP 过滤与嗅探",
    targetClient: "openclash",
    finalPolicy: "PROXY",
    proxyGroups: DEFAULT_CLASH_GROUPS,
    routingRules: DEFAULT_CLASH_ROUTING,
    clashPreset: DEFAULT_OPENCLASH_PRESET,
  },
  {
    name: "Shadowrocket 小火箭 (日常分流)",
    description: "适用于 iOS Shadowrocket，支持 update-url 一键更新与远程 RULE-SET / 内联切换",
    targetClient: "shadowrocket",
    finalPolicy: "PROXY",
    proxyGroups: [],
    routingRules: DEFAULT_SR_ROUTING,
    shadowrocketPreset: DEFAULT_SHADOWROCKET_PRESET,
  },
];
