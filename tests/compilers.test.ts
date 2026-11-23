import { describe, expect, it } from "vitest";
import YAML from "yaml";
import type { CompiledRuleSetPayload } from "../src/shared/types";
import {
  compileClashConfig,
  compileClashRuleSetYaml,
} from "../src/worker/compilers/clash";
import { generateRecommendedProxyGroups } from "../src/worker/engine/subscriptions";
import {
  compileShadowrocketConfig,
  compileShadowrocketRuleSetList,
} from "../src/worker/compilers/shadowrocket";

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
    const srcBGroup = parsed["proxy-groups"].find((g) => g.name === "订阅-SelfHost");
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
});
