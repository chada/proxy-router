import { describe, expect, it } from "vitest";
import type { CompiledRuleSetPayload, RoutingRuleItem } from "../src/shared/types";
import { testRuleMatch } from "../src/worker/engine/matcher";

const compiledMap: Record<string, CompiledRuleSetPayload> = {
  "lan-private": {
    slug: "lan-private",
    name: "LAN",
    description: "",
    updatedAt: "",
    contentHash: "",
    sourceStats: [],
    entries: [{ type: "IP-CIDR", value: "192.168.0.0/16", noResolve: true }],
  },
  "ai-openai": {
    slug: "ai-openai",
    name: "OpenAI",
    description: "",
    updatedAt: "",
    contentHash: "",
    sourceStats: [],
    entries: [{ type: "DOMAIN-SUFFIX", value: "openai.com" }],
  },
  "ai-global": {
    slug: "ai-global",
    name: "Global AI",
    description: "",
    updatedAt: "",
    contentHash: "",
    sourceStats: [],
    entries: [
      { type: "DOMAIN-SUFFIX", value: "openai.com" },
      { type: "DOMAIN-SUFFIX", value: "claude.ai" },
    ],
  },
};

const routingRules: RoutingRuleItem[] = [
  { id: "1", kind: "ruleset", ruleSetSlug: "lan-private", policy: "DIRECT", enabled: true, noResolve: false, comment: "" },
  { id: "2", kind: "ruleset", ruleSetSlug: "ai-openai", policy: "AI-US", enabled: true, noResolve: false, comment: "" },
  { id: "3", kind: "ruleset", ruleSetSlug: "ai-global", policy: "AI-Global", enabled: true, noResolve: false, comment: "" },
];

describe("Rule Hit Matcher", () => {
  it("matches earlier rule first (top-down precedence)", () => {
    const res = testRuleMatch("https://api.openai.com/v1/responses", routingRules, compiledMap, "PROXY");
    expect(res.matched).toBe(true);
    expect(res.policy).toBe("AI-US");
    expect(res.ruleSetSlug).toBe("ai-openai");
  });

  it("matches IPv4 CIDR subnet accurately", () => {
    const res = testRuleMatch("192.168.31.1", routingRules, compiledMap, "PROXY");
    expect(res.matched).toBe(true);
    expect(res.policy).toBe("DIRECT");
  });

  it("falls back to finalPolicy when unmatched", () => {
    const res = testRuleMatch("example.org", routingRules, compiledMap, "PROXY");
    expect(res.matched).toBe(false);
    expect(res.policy).toBe("PROXY");
  });
});
