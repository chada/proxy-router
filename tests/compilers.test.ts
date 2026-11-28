import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  DEFAULT_CLASH_PRESET,
  DEFAULT_LOON_PRESET,
  DEFAULT_OPENCLASH_PRESET,
  DEFAULT_PROXY_GROUPS,
  DEFAULT_QUANTUMULTX_PRESET,
  DEFAULT_SHADOWROCKET_PRESET,
  DEFAULT_SINGBOX_PRESET,
  DEFAULT_SURGE_PRESET,
  normalizeProfileClientPresets,
  serializeProfileClientPresets,
} from "../src/shared/presets";
import { hasValidationErrors, validateProxyGroup } from "../src/shared/proxyGroupValidation";
import type {
  AggregatedProxyNode,
  CompiledRuleSetPayload,
  ProxyGroupConfig,
  RoutingRuleItem,
} from "../src/shared/types";
import {
  compileClashConfig,
  compileClashRuleSetYaml,
  resolveMatchedNodesForGroup,
} from "../src/worker/compilers/clash";
import { generateRecommendedProxyGroups } from "../src/worker/engine/subscriptions";
import {
  compileShadowrocketConfig,
  compileShadowrocketRuleSetList,
} from "../src/worker/compilers/shadowrocket";
import {
  compileSurgeConfig,
  compileSurgeProxyList,
  compileSurgeRuleSetList,
} from "../src/worker/compilers/surge";
import {
  compileLoonConfig,
  compileLoonRuleSetList,
} from "../src/worker/compilers/loon";
import {
  compileQuantumultXConfig,
  compileQuantumultXRuleSetList,
} from "../src/worker/compilers/quantumultx";
import {
  compileSingBoxConfig,
  compileSingBoxRuleSetJson,
} from "../src/worker/compilers/singbox";

const sampleCompiled: CompiledRuleSetPayload = {
  slug: "ai-openai",
  name: "OpenAI",
  description: "OpenAI & ChatGPT",
  updatedAt: "2026-11-23T00:00:00.000Z",
  contentHash: "abc123",
  sourceStats: [],
  entries: [
    { type: "DOMAIN", value: "api.openai.com" },
    { type: "DOMAIN-SUFFIX", value: "openai.com" },
    { type: "DOMAIN-REGEX", value: "^chatgpt-.*\\.azure\\.com$" },
    { type: "PROCESS-NAME", value: "ChatGPT" },
    { type: "IP-CIDR", value: "199.47.142.0/23", noResolve: true },
    { type: "IP-ASN", value: "401518", noResolve: true },
  ],
};

describe("Clash / OpenClash Compiler", () => {
  it("strips PROCESS-NAME when stripProcessName is true for OpenClash", () => {
    const yamlText = compileClashRuleSetYaml(sampleCompiled, {
      behavior: "classical",
      stripProcessName: true,
    });
    const parsed = YAML.parse(yamlText) as { payload: string[] };
    expect(parsed.payload).toContain("DOMAIN-SUFFIX,openai.com");
    expect(parsed.payload).toContain("IP-CIDR,199.47.142.0/23,no-resolve");
    expect(parsed.payload.some((line) => line.startsWith("PROCESS-NAME"))).toBe(false);
  });

  it("compiles valid OpenClash YAML with rule-providers, proxy-providers, and fallback DIRECT on empty groups", () => {
    const output = compileClashConfig({
      profileName: "Home OpenClash",
      targetClient: "openclash",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: {
        mode: "openclash-fakeip",
        proxyDelivery: "providers",
        ruleDelivery: "rule-providers",
        stripProcessName: true,
      },
      subscriptionProviders: [
        {
          id: "sub-1",
          name: "MainAirport",
          url: "https://sub.airport.example/sub",
          interval: 3600,
          healthCheckUrl: "https://www.gstatic.com/generate_204",
          prefix: "[A] ",
        },
      ],
      staticProxies: [
        {
          name: "US-Clean-AI",
          type: "vless",
          server: "1.2.3.4",
          port: 443,
          uuid: "test-uuid",
        },
      ],
      proxyGroups: [
        {
          name: "AI-US",
          type: "select",
          proxies: [],
          useProviders: [],
          sourceIds: [],
          includeAllProxies: true,
          filter: "(?i)US|AI",
          excludeFilter: "",
          url: "https://www.gstatic.com/generate_204",
          interval: 300,
          tolerance: 50,
        },
      ],
      routingRules: [
        {
          id: "1",
          kind: "ruleset",
          ruleSetSlug: "ai-openai",
          policy: "AI-US",
          enabled: true,
          noResolve: false,
          comment: "",
        },
        {
          id: "2",
          kind: "geoip",
          value: "CN",
          policy: "DIRECT",
          enabled: true,
          noResolve: true,
          comment: "",
        },
      ],
      compiledRuleSets: { "ai-openai": sampleCompiled },
    });

    const parsed = YAML.parse(output) as Record<string, unknown>;
    expect(parsed["find-process-mode"]).toBe("off");
    expect(parsed["proxy-providers"]).toHaveProperty("MainAirport");
    expect(parsed["rule-providers"]).toHaveProperty("ai-openai");
    const rules = parsed["rules"] as string[];
    expect(rules).toEqual([
      "RULE-SET,ai-openai,AI-US",
      "GEOIP,CN,DIRECT,no-resolve",
      "MATCH,PROXY",
    ]);
  });

  it("compiles merged mode with unified proxies list and auto-generated per-source + region proxy-groups", () => {
    const aggregated = [
      {
        sourceId: "src-a",
        sourceName: "AirportA",
        sourceKind: "subscription" as const,
        node: { name: "[A] Hong Kong 01", type: "trojan", server: "hk.a.com", port: 443 },
      },
      {
        sourceId: "src-a",
        sourceName: "AirportA",
        sourceKind: "subscription" as const,
        node: { name: "[A] US Los Angeles", type: "vless", server: "us.a.com", port: 443 },
      },
      {
        sourceId: "src-b",
        sourceName: "SelfHost",
        sourceKind: "static" as const,
        node: { name: "[Self] US-AI-Clean", type: "hysteria2", server: "us.b.com", port: 443 },
      },
    ];

    const groups = generateRecommendedProxyGroups(aggregated, [
      { id: "src-a", name: "AirportA", nodeCount: 2 },
      { id: "src-b", name: "SelfHost", nodeCount: 1 },
    ]);

    const output = compileClashConfig({
      profileName: "Unified Clash",
      targetClient: "clash",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: {
        mode: "desktop",
        proxyDelivery: "merged",
        ruleDelivery: "rule-providers",
      },
      subscriptionProviders: [],
      staticProxies: [],
      aggregatedProxies: aggregated,
      proxyGroups: groups,
      routingRules: [],
      compiledRuleSets: {},
    });

    const parsed = YAML.parse(output) as {
      proxies: Array<{ name: string }>;
      "proxy-groups": Array<{ name: string; proxies: string[] }>;
      "proxy-providers"?: unknown;
    };

    expect(parsed["proxy-providers"]).toBeUndefined();
    expect(parsed.proxies.map((p) => p.name)).toEqual([
      "[A] Hong Kong 01",
      "[A] US Los Angeles",
      "[Self] US-AI-Clean",
    ]);

    const hkGroup = parsed["proxy-groups"].find((g) => g.name === "HK");
    const usGroup = parsed["proxy-groups"].find((g) => g.name === "US");
    const srcBGroup = parsed["proxy-groups"].find((g) => g.name === "Sub-SelfHost");
    expect(hkGroup?.proxies).toEqual(["[A] Hong Kong 01"]);
    expect(usGroup?.proxies).toEqual(["[A] US Los Angeles", "[Self] US-AI-Clean"]);
    expect(srcBGroup?.proxies).toEqual(["[Self] US-AI-Clean"]);
  });
});

describe("Shadowrocket Compiler", () => {
  it("omits DOMAIN-REGEX and PROCESS-NAME from Shadowrocket .list output", () => {
    const listText = compileShadowrocketRuleSetList(sampleCompiled);
    expect(listText).toContain("DOMAIN,api.openai.com");
    expect(listText).toContain("DOMAIN-SUFFIX,openai.com");
    expect(listText).toContain("IP-CIDR,199.47.142.0/23,no-resolve");
    expect(listText).not.toContain("DOMAIN-REGEX");
    expect(listText).not.toContain("PROCESS-NAME");
  });

  it("compiles Shadowrocket .conf with update-url, RULE-SET, simple policy mapping, and FINAL", () => {
    const conf = compileShadowrocketConfig({
      profileName: "iPhone Daily",
      baseUrl: "https://router.example.com",
      updateUrl: "https://router.example.com/sub/tok123/shadowrocket.conf",
      finalPolicy: "PROXY",
      preset: {
        ruleDelivery: "rule-set",
        policyMode: "simple",
        includeUpdateUrl: true,
      },
      proxyGroups: [],
      routingRules: [
        {
          id: "1",
          kind: "ruleset",
          ruleSetSlug: "ai-openai",
          policy: "AI-US", // should normalize to PROXY in simple mode
          enabled: true,
          noResolve: false,
          comment: "OpenAI",
        },
        {
          id: "2",
          kind: "geoip",
          value: "CN",
          policy: "DIRECT",
          enabled: true,
          noResolve: true,
          comment: "",
        },
      ],
      compiledRuleSets: { "ai-openai": sampleCompiled },
    });

    expect(conf).toContain("update-url = https://router.example.com/sub/tok123/shadowrocket.conf");
    expect(conf).toContain(
      "RULE-SET,https://router.example.com/rules/shadowrocket/ai-openai.list,PROXY"
    );
    expect(conf).toContain("GEOIP,CN,DIRECT,no-resolve");
    expect(conf).toContain("FINAL,PROXY");
    expect(conf).not.toContain("MATCH,");
  });

  it("never drops RULE-SET lines when a foreign Clash ruleDelivery value is passed", () => {
    const conf = compileShadowrocketConfig({
      profileName: "Cross Client Safety",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: {
        // Simulates legacy cross-client payload containing Clash's "rule-providers"
        ruleDelivery: "rule-providers" as unknown as "rule-set",
        policyMode: "simple",
      },
      proxyGroups: [],
      routingRules: [
        {
          id: "1",
          kind: "ruleset",
          ruleSetSlug: "ai-openai",
          policy: "AI-US",
          enabled: true,
          noResolve: false,
          comment: "",
        },
      ],
      compiledRuleSets: { "ai-openai": sampleCompiled },
    });

    expect(conf).toContain(
      "RULE-SET,https://router.example.com/rules/shadowrocket/ai-openai.list,PROXY"
    );
  });
});

describe("Unified Multi-Client Profile Presets & Compilation", () => {
  it("normalizes legacy v1 rows without cross-client preset pollution and round-trips v2", () => {
    const fromClash = normalizeProfileClientPresets(
      { mode: "desktop", ruleDelivery: "rule-providers", ipv6: true },
      "clash"
    );
    expect(fromClash.clash.ipv6).toBe(true);
    expect(fromClash.clash.ruleDelivery).toBe("rule-providers");
    expect(fromClash.openclash).toEqual(DEFAULT_OPENCLASH_PRESET);
    expect(fromClash.shadowrocket).toEqual(DEFAULT_SHADOWROCKET_PRESET);
    expect(fromClash.shadowrocket.ruleDelivery).toBe("rule-set");

    const fromOpenClash = normalizeProfileClientPresets(
      { mode: "openclash-minimal", stripProcessName: true, dnsMode: "redir-host" },
      "openclash"
    );
    expect(fromOpenClash.openclash.mode).toBe("openclash-minimal");
    expect(fromOpenClash.openclash.dnsMode).toBe("redir-host");
    expect(fromOpenClash.clash).toEqual(DEFAULT_CLASH_PRESET);
    expect(fromOpenClash.shadowrocket).toEqual(DEFAULT_SHADOWROCKET_PRESET);

    const fromShadowrocket = normalizeProfileClientPresets(
      { ruleDelivery: "inline", policyMode: "proxy-groups", ipv6: true },
      "shadowrocket"
    );
    expect(fromShadowrocket.shadowrocket.ruleDelivery).toBe("inline");
    expect(fromShadowrocket.shadowrocket.policyMode).toBe("proxy-groups");
    expect(fromShadowrocket.shadowrocket.ipv6).toBe(true);
    expect(fromShadowrocket.clash).toEqual(DEFAULT_CLASH_PRESET);

    const serialized = serializeProfileClientPresets(fromShadowrocket);
    expect(serialized.version).toBe(2);
    expect(normalizeProfileClientPresets(serialized, "universal")).toEqual(fromShadowrocket);
  });

  it("compiles the same shared groups and routing rules cleanly across clash, openclash, and shadowrocket", () => {
    const sharedGroups: ProxyGroupConfig[] = [
      {
        name: "PROXY",
        type: "select",
        proxies: ["DIRECT"],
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
        proxies: ["PROXY"],
        useProviders: [],
        sourceIds: [],
        includeAllProxies: true,
        filter: "(?i)US",
        excludeFilter: "",
        url: "https://www.gstatic.com/generate_204",
        interval: 300,
        tolerance: 50,
      },
    ];
    const sharedRules: RoutingRuleItem[] = [
      {
        id: "r1",
        kind: "ruleset",
        ruleSetSlug: "ai-openai",
        policy: "AI-US",
        enabled: true,
        noResolve: false,
        comment: "OpenAI",
      },
      {
        id: "r2",
        kind: "geoip",
        value: "CN",
        policy: "DIRECT",
        enabled: true,
        noResolve: true,
        comment: "",
      },
    ];

    const presets = normalizeProfileClientPresets({}, "universal");
    const clashDoc = YAML.parse(
      compileClashConfig({
        profileName: "Unified",
        targetClient: "clash",
        baseUrl: "https://router.example.com",
        finalPolicy: "PROXY",
        preset: presets.clash,
        subscriptionProviders: [],
        staticProxies: [{ name: "US-01", type: "vless", server: "1.1.1.1", port: 443, uuid: "u" }],
        proxyGroups: sharedGroups,
        routingRules: sharedRules,
        compiledRuleSets: { "ai-openai": sampleCompiled },
      })
    ) as Record<string, unknown>;

    const openclashDoc = YAML.parse(
      compileClashConfig({
        profileName: "Unified",
        targetClient: "openclash",
        baseUrl: "https://router.example.com",
        finalPolicy: "PROXY",
        preset: presets.openclash,
        subscriptionProviders: [],
        staticProxies: [{ name: "US-01", type: "vless", server: "1.1.1.1", port: 443, uuid: "u" }],
        proxyGroups: sharedGroups,
        routingRules: sharedRules,
        compiledRuleSets: { "ai-openai": sampleCompiled },
      })
    ) as Record<string, unknown>;

    const srSimple = compileShadowrocketConfig({
      profileName: "Unified",
      baseUrl: "https://router.example.com",
      nodesSubscriptionUrl: "https://router.example.com/sub/tok/nodes",
      finalPolicy: "PROXY",
      preset: { ...presets.shadowrocket, policyMode: "simple" },
      proxyGroups: sharedGroups,
      routingRules: sharedRules,
      compiledRuleSets: { "ai-openai": sampleCompiled },
    });

    const srGroups = compileShadowrocketConfig({
      profileName: "Unified",
      baseUrl: "https://router.example.com",
      nodesSubscriptionUrl: "https://router.example.com/sub/tok/nodes",
      finalPolicy: "PROXY",
      preset: { ...presets.shadowrocket, policyMode: "proxy-groups" },
      proxyGroups: sharedGroups,
      routingRules: sharedRules,
      compiledRuleSets: { "ai-openai": sampleCompiled },
    });

    expect(clashDoc["find-process-mode"]).toBe("strict");
    expect(openclashDoc["find-process-mode"]).toBe("off");
    expect((openclashDoc["rule-providers"] as Record<string, { url: string }>)["ai-openai"].url).toContain(
      "stripProcess=1"
    );
    expect(srSimple).toContain(
      "RULE-SET,https://router.example.com/rules/shadowrocket/ai-openai.list,PROXY"
    );
    expect(srSimple).not.toContain("[Proxy Group]");
    expect(srGroups).toContain("[Proxy Group]");
    expect(srGroups).toContain("AI-US = select, PROXY, policy-path=https://router.example.com/sub/tok/nodes");
    expect(srGroups).toContain(
      "RULE-SET,https://router.example.com/rules/shadowrocket/ai-openai.list,AI-US"
    );
  });

  it("ensures DEFAULT_PROXY_GROUPS and generateRecommendedProxyGroups are free of circular references and validation errors", () => {
    DEFAULT_PROXY_GROUPS.forEach((group, idx) => {
      const errs = validateProxyGroup(group, DEFAULT_PROXY_GROUPS, idx);
      expect(hasValidationErrors(errs)).toBe(false);
    });

    const emptyGroups = generateRecommendedProxyGroups([], []);
    emptyGroups.forEach((group, idx) => {
      const errs = validateProxyGroup(group, emptyGroups, idx);
      expect(hasValidationErrors(errs)).toBe(false);
    });

    const populatedGroups = generateRecommendedProxyGroups(
      [
        {
          sourceId: "s1",
          sourceName: "AirportA",
          sourceKind: "subscription",
          node: { name: "US-01", type: "vless", server: "us.example.com", port: 443 },
        },
        {
          sourceId: "s2",
          sourceName: "AirportB",
          sourceKind: "static",
          node: { name: "HK-01", type: "trojan", server: "hk.example.com", port: 443 },
        },
      ],
      [
        { id: "s1", name: "AirportA", nodeCount: 1 },
        { id: "s2", name: "AirportB", nodeCount: 1 },
      ]
    );
    populatedGroups.forEach((group, idx) => {
      const errs = validateProxyGroup(group, populatedGroups, idx);
      expect(hasValidationErrors(errs)).toBe(false);
    });
  });

  it("matches real-world Chinese city names & flag emojis accurately without mixing relay regions into JP", () => {
    const realWorldNodes: AggregatedProxyNode[] = [
      {
        sourceId: "tp",
        sourceName: "TopologyProxy",
        sourceKind: "subscription",
        node: {
          name: "🇺🇸 纽约 01｜东京中继",
          type: "vless",
          server: "1.1.1.1",
          port: 443,
          uuid: "11111111-1111-1111-1111-111111111111",
          tls: true,
          "reality-opts": { "public-key": "pub123", "short-id": "ab12" },
        },
      },
      {
        sourceId: "tp",
        sourceName: "TopologyProxy",
        sourceKind: "subscription",
        node: {
          name: "🇺🇸 凤凰城｜马尼拉中继",
          type: "hysteria2",
          server: "2.2.2.2",
          port: 443,
          password: "hy2-pass",
          sni: "hy2.example.com",
        },
      },
      {
        sourceId: "tp",
        sourceName: "TopologyProxy",
        sourceKind: "subscription",
        node: {
          name: "🇯🇵 东京｜直连",
          type: "vless",
          server: "3.3.3.3",
          port: 443,
          uuid: "22222222-2222-2222-2222-222222222222",
        },
      },
    ];

    const jpGroup = DEFAULT_PROXY_GROUPS.find((g) => g.name === "JP")!;
    const usGroup = DEFAULT_PROXY_GROUPS.find((g) => g.name === "US")!;
    const aiUsGroup = DEFAULT_PROXY_GROUPS.find((g) => g.name === "AI-US")!;

    expect(resolveMatchedNodesForGroup(jpGroup, realWorldNodes)).toEqual(["🇯🇵 东京｜直连"]);
    expect(resolveMatchedNodesForGroup(usGroup, realWorldNodes)).toEqual([
      "🇺🇸 纽约 01｜东京中继",
      "🇺🇸 凤凰城｜马尼拉中继",
    ]);
    expect(resolveMatchedNodesForGroup(aiUsGroup, realWorldNodes)).toEqual([
      "🇺🇸 纽约 01｜东京中继",
      "🇺🇸 凤凰城｜马尼拉中继",
    ]);

    const recommended = generateRecommendedProxyGroups(realWorldNodes, [
      { id: "tp", name: "TopologyProxy", nodeCount: 3 },
    ]);
    expect(recommended.map((g) => g.name)).toContain("JP");
    expect(recommended.map((g) => g.name)).toContain("US");
    expect(recommended.map((g) => g.name)).not.toContain("HK");
  });

  it("hydrates legacy 3-client v2 rows cleanly with defaults for Surge, Loon, QuanX, and sing-box", () => {
    const legacyThreeClientV2 = {
      version: 2,
      clash: { ...DEFAULT_CLASH_PRESET, ipv6: true },
      openclash: { ...DEFAULT_OPENCLASH_PRESET },
      shadowrocket: { ...DEFAULT_SHADOWROCKET_PRESET, policyMode: "proxy-groups" as const },
    };

    const hydrated = normalizeProfileClientPresets(legacyThreeClientV2, "universal");
    expect(hydrated.clash.ipv6).toBe(true);
    expect(hydrated.shadowrocket.policyMode).toBe("proxy-groups");
    expect(hydrated.surge).toEqual(DEFAULT_SURGE_PRESET);
    expect(hydrated.loon).toEqual(DEFAULT_LOON_PRESET);
    expect(hydrated.quantumultx).toEqual(DEFAULT_QUANTUMULTX_PRESET);
    expect(hydrated.singbox).toEqual(DEFAULT_SINGBOX_PRESET);

    const serialized = serializeProfileClientPresets(hydrated);
    expect(serialized.version).toBe(2);
    expect(serialized).toHaveProperty("surge");
    expect(serialized).toHaveProperty("loon");
    expect(serialized).toHaveProperty("quantumultx");
    expect(serialized).toHaveProperty("singbox");
  });
});

describe("Surge, Loon, Quantumult X & sing-box Compilers", () => {
  const samplePool: AggregatedProxyNode[] = [
    {
      sourceId: "src-1",
      sourceName: "TestSub",
      sourceKind: "subscription",
      node: {
        name: "🇺🇸 US-Vision, Test",
        type: "vless",
        server: "us.example.com",
        port: 443,
        uuid: "11111111-1111-1111-1111-111111111111",
        flow: "xtls-rprx-vision",
        tls: true,
        servername: "sni.example.com",
        "client-fingerprint": "chrome",
        "reality-opts": { "public-key": "pubkey-abc", "short-id": "1234abcd" },
      },
    },
    {
      sourceId: "src-1",
      sourceName: "TestSub",
      sourceKind: "subscription",
      node: {
        name: "🇯🇵 JP-Hy2",
        type: "hysteria2",
        server: "jp.example.com",
        port: 8443,
        password: "hy2-password",
        sni: "jp.example.com",
        down: "200 Mbps",
      },
    },
    {
      sourceId: "src-1",
      sourceName: "TestSub",
      sourceKind: "subscription",
      node: {
        name: "🇸🇬 SG-TUIC",
        type: "tuic",
        server: "sg.example.com",
        port: 443,
        uuid: "22222222-2222-2222-2222-222222222222",
        password: "tuic-password",
        "congestion-controller": "bbr",
        alpn: ["h3"],
      },
    },
    {
      sourceId: "src-2",
      sourceName: "Home",
      sourceKind: "static",
      node: {
        name: "🏠 Home-SOCKS5",
        type: "socks5",
        server: "192.168.124.123",
        port: 1080,
      },
    },
  ];

  const sampleGroups: ProxyGroupConfig[] = [
    {
      name: "PROXY",
      type: "select",
      proxies: ["US", "DIRECT"],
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
      name: "US",
      type: "url-test",
      proxies: [],
      useProviders: [],
      sourceIds: [],
      includeAllProxies: false,
      filter: "🇺🇸",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
    },
  ];

  const sampleRules: RoutingRuleItem[] = [
    {
      id: "r1",
      kind: "ruleset",
      ruleSetSlug: "ai-openai",
      policy: "US",
      comment: "OpenAI",
      enabled: true,
      noResolve: false,
    },
    {
      id: "r2",
      kind: "ruleset",
      ruleSetSlug: "ad-reject",
      policy: "REJECT",
      comment: "Ads",
      enabled: true,
      noResolve: false,
    },
    {
      id: "r3",
      kind: "geoip",
      value: "CN",
      policy: "DIRECT",
      comment: "CN IP",
      enabled: true,
      noResolve: true,
    },
  ];

  it("compiles Surge rulesets, proxy list, inline config, and policy-path config", () => {
    const ruleList = compileSurgeRuleSetList(sampleCompiled);
    expect(ruleList).toContain("DOMAIN,api.openai.com");
    expect(ruleList).toContain("PROCESS-NAME,ChatGPT");
    expect(ruleList).not.toContain("DOMAIN-REGEX");

    const proxyList = compileSurgeProxyList(samplePool.map((p) => p.node));
    expect(proxyList.exportedCount).toBe(4);
    expect(proxyList.content).toContain("= vless, us.example.com, 443, username=");
    expect(proxyList.content).toContain("reality-public-key=pubkey-abc");
    expect(proxyList.content).toContain("= hysteria2, jp.example.com, 8443");
    expect(proxyList.content).toContain("= tuic-v5, sg.example.com, 443");

    const inlineConf = compileSurgeConfig({
      profileName: "Surge Main",
      baseUrl: "https://router.example.com",
      updateUrl: "https://router.example.com/sub/tok/surge.conf",
      finalPolicy: "PROXY",
      preset: { proxyDelivery: "inline", ruleDelivery: "rule-set", includeManagedConfig: true },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    expect(inlineConf.startsWith("#!MANAGED-CONFIG https://router.example.com/sub/tok/surge.conf")).toBe(true);
    expect(inlineConf).toContain("[Proxy]");
    expect(inlineConf).toContain("🇺🇸 US-Vision Test = vless,");
    expect(inlineConf).toContain("US = url-test, 🇺🇸 US-Vision Test");
    expect(inlineConf).toContain("RULE-SET,https://router.example.com/rules/surge/ai-openai.list,US");
    expect(inlineConf).toContain("FINAL,PROXY,dns-failed");

    const pathConf = compileSurgeConfig({
      profileName: "Surge Path",
      baseUrl: "https://router.example.com",
      surgeNodesUrl: "https://router.example.com/sub/tok/surge-nodes.list",
      finalPolicy: "PROXY",
      preset: { proxyDelivery: "policy-path", ruleDelivery: "rule-set" },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    expect(pathConf).not.toContain("[Proxy]\n");
    expect(pathConf).toContain(
      "policy-path=https://router.example.com/sub/tok/surge-nodes.list, policy-regex-filter=🇺🇸"
    );
  });

  it("compiles Loon rulesets, inline config, and remote-proxy + remote-filter config", () => {
    const ruleList = compileLoonRuleSetList(sampleCompiled);
    expect(ruleList).toContain("DOMAIN-SUFFIX,openai.com");
    expect(ruleList).not.toContain("PROCESS-NAME");

    const inlineConf = compileLoonConfig({
      profileName: "Loon Main",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: { proxyDelivery: "inline", ruleDelivery: "remote-rule" },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    expect(inlineConf).toContain("= VLESS, us.example.com, 443,");
    expect(inlineConf).toContain("= Hysteria2, jp.example.com, 8443,");
    expect(inlineConf).toContain("= TUIC, sg.example.com, 443,");
    expect(inlineConf).toContain("[Remote Rule]");
    expect(inlineConf).toContain("https://router.example.com/rules/loon/ai-openai.list, policy = US");
    expect(inlineConf).toContain("FINAL,PROXY");

    const remoteConf = compileLoonConfig({
      profileName: "Loon Remote",
      baseUrl: "https://router.example.com",
      nodesSubscriptionUrl: "https://router.example.com/sub/tok/nodes",
      finalPolicy: "PROXY",
      preset: { proxyDelivery: "remote-proxy", ruleDelivery: "remote-rule" },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    expect(remoteConf).toContain("[Remote Proxy]");
    expect(remoteConf).toContain("[Remote Filter]");
    expect(remoteConf).toContain('Filter_US = NameRegex, UnifiedNodes, FilterKey = "🇺🇸"');
  });

  it("compiles Quantumult X rulesets and gracefully skips Hysteria2/TUIC/SOCKS5", () => {
    const ruleList = compileQuantumultXRuleSetList(sampleCompiled);
    expect(ruleList).toContain("host, api.openai.com, proxy");
    expect(ruleList).toContain("host-suffix, openai.com, proxy");
    expect(ruleList).toContain("ip-cidr, 199.47.142.0/23, proxy");
    expect(ruleList).toContain("ip-asn, 401518, proxy");
    expect(ruleList).not.toContain("DOMAIN-REGEX");

    const qxConf = compileQuantumultXConfig({
      profileName: "QuanX Main",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: { proxyDelivery: "inline", ruleDelivery: "filter-remote" },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    expect(qxConf).toContain("[server_local]");
    expect(qxConf).toContain("vless=us.example.com:443, method=none, password=11111111-1111-1111-1111-111111111111");
    expect(qxConf).toContain("reality-base64-pubkey=pubkey-abc");
    expect(qxConf).toContain("Skipped 🇯🇵 JP-Hy2 (hysteria2 is not natively supported by Quantumult X)");
    expect(qxConf).toContain("Skipped 🏠 Home-SOCKS5 (socks5 is not natively supported by Quantumult X)");
    expect(qxConf).toContain(
      "https://router.example.com/rules/qx/ai-openai.list, tag=ai-openai, force-policy=US"
    );
    expect(qxConf).toContain(
      "https://router.example.com/rules/qx/ad-reject.list, tag=ad-reject, force-policy=reject"
    );
    expect(qxConf).toContain("geoip, cn, direct");
    expect(qxConf).toContain("final, PROXY");
  });

  it("compiles sing-box 1.12 & 1.11 JSON configs and v2 JSON source rule-sets cleanly", () => {
    const sourceJson = JSON.parse(compileSingBoxRuleSetJson(sampleCompiled)) as {
      version: number;
      rules: Array<Record<string, unknown>>;
    };
    expect(sourceJson.version).toBe(2);
    expect(sourceJson.rules[0].domain).toEqual(["api.openai.com"]);
    expect(sourceJson.rules[0].domain_suffix).toEqual(["openai.com"]);
    expect(sourceJson.rules[0].ip_cidr).toEqual(["199.47.142.0/23"]);
    expect(sourceJson.rules[0].process_name).toEqual(["ChatGPT"]);

    const sb112Raw = compileSingBoxConfig({
      profileName: "sing-box 1.12",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: { schemaVersion: "1.12", ruleDelivery: "rule-set" },
      aggregatedProxies: samplePool,
      proxyGroups: sampleGroups,
      routingRules: sampleRules,
      compiledRuleSets: {},
    });
    const sb112 = JSON.parse(sb112Raw) as {
      dns: { servers: Array<Record<string, unknown>> };
      outbounds: Array<Record<string, unknown>>;
      route: {
        default_domain_resolver?: string;
        rule_set?: Array<Record<string, unknown>>;
        rules: Array<Record<string, unknown>>;
        final: string;
      };
    };

    expect(sb112.route.default_domain_resolver).toBe("dns-direct");
    expect(sb112.dns.servers[0]).toMatchObject({ tag: "dns-direct", type: "udp", server: "223.5.5.5" });
    expect(sb112.dns.servers[0]).not.toHaveProperty("detour");
    expect(sb112.dns.servers[1]).toMatchObject({
      tag: "dns-remote",
      type: "https",
      server: "1.1.1.1",
    });
    expect(sb112.dns.servers[1]).not.toHaveProperty("domain_resolver");

    const outTags = sb112.outbounds.map((o) => o.tag);
    expect(outTags).toContain("PROXY");
    expect(outTags).toContain("US");
    expect(outTags).toContain("🇯🇵 JP-Hy2");
    expect(outTags).toContain("🇸🇬 SG-TUIC");
    expect(outTags).toContain("🏠 Home-SOCKS5");
    expect(outTags).toContain("direct");
    expect(outTags).not.toContain("block");

    const vlessOut = sb112.outbounds.find((o) => o.tag === "🇺🇸 US-Vision Test");
    expect(vlessOut?.type).toBe("vless");
    expect((vlessOut?.tls as Record<string, unknown>)?.reality).toEqual({
      enabled: true,
      public_key: "pubkey-abc",
      short_id: "1234abcd",
    });

    expect(sb112.route.rule_set?.some((rs) => rs.tag === "ai-openai" && rs.format === "source")).toBe(true);
    expect(sb112.route.rule_set?.some((rs) => rs.tag === "geoip-cn" && rs.format === "binary")).toBe(true);
    expect(sb112.route.rules).toContainEqual({ rule_set: ["ad-reject"], action: "reject" });
    expect(sb112.route.rules).toContainEqual({ protocol: "dns", action: "hijack-dns" });
    expect(sb112.route.final).toBe("PROXY");

    const sb111 = JSON.parse(
      compileSingBoxConfig({
        profileName: "sing-box 1.11",
        baseUrl: "https://router.example.com",
        finalPolicy: "PROXY",
        preset: { schemaVersion: "1.11", ruleDelivery: "rule-set" },
        aggregatedProxies: samplePool,
        proxyGroups: sampleGroups,
        routingRules: sampleRules,
        compiledRuleSets: {},
      })
    ) as {
      dns: { servers: Array<Record<string, unknown>> };
      route: Record<string, unknown>;
    };
    expect(sb111.route.default_domain_resolver).toBeUndefined();
    expect(sb111.dns.servers[0]).toHaveProperty("address", "223.5.5.5");
  });
});
