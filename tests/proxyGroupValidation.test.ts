import { describe, expect, it } from "vitest";
import type { ProxyGroupConfig } from "../src/shared/types";
import {
  detectProxyGroupCycle,
  hasValidationErrors,
  validateProxyGroup,
} from "../src/shared/proxyGroupValidation";

function makeGroup(overrides: Partial<ProxyGroupConfig> = {}): ProxyGroupConfig {
  return {
    name: "AI-US",
    type: "select",
    proxies: ["US-01"],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter: "",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
    strategy: "consistent-hashing",
    lazy: true,
    hidden: false,
    ...overrides,
  };
}

describe("ProxyGroup Protocol Validator", () => {
  it("accepts a valid select group and a valid load-balance group", () => {
    const existing = [makeGroup({ name: "HK", proxies: ["HK-01"] })];
    const validSelect = makeGroup({ name: "AI-US", proxies: ["HK", "DIRECT"] });
    expect(hasValidationErrors(validateProxyGroup(validSelect, existing, null))).toBe(false);

    const validLb = makeGroup({
      name: "AI-LB",
      type: "load-balance",
      proxies: [],
      filter: "(?i)US|AI",
      strategy: "consistent-hashing",
      url: "https://cp.cloudflare.com/generate_204",
      interval: 600,
    });
    expect(hasValidationErrors(validateProxyGroup(validLb, existing, null))).toBe(false);
  });

  it("rejects reserved names, commas, duplicates, invalid regexes, and empty groups", () => {
    const existing = [makeGroup({ name: "PROXY", proxies: ["DIRECT"] })];

    expect(validateProxyGroup(makeGroup({ name: "DIRECT" }), existing, null).name).toBeTruthy();
    expect(validateProxyGroup(makeGroup({ name: "AI,US" }), existing, null).name).toBeTruthy();
    expect(validateProxyGroup(makeGroup({ name: "proxy" }), existing, null).name).toBeTruthy();
    // Editing index 0 with same name "PROXY" should NOT flag duplicate
    expect(validateProxyGroup(makeGroup({ name: "PROXY" }), existing, 0).name).toBeUndefined();

    expect(validateProxyGroup(makeGroup({ filter: "(?i)[unclosed" }), existing, null).filter).toBeTruthy();
    expect(
      validateProxyGroup(
        makeGroup({ proxies: [], includeAllProxies: false, filter: "", sourceIds: [] }),
        existing,
        null
      ).members
    ).toBeTruthy();
  });

  it("validates health-check url, interval, and tolerance on url-test groups", () => {
    const errs = validateProxyGroup(
      makeGroup({
        name: "Auto",
        type: "url-test",
        url: "ftp://invalid",
        interval: 10,
        tolerance: 5000,
        includeAllProxies: true,
        proxies: [],
      }),
      [],
      null
    );
    expect(errs.url).toBeTruthy();
    expect(errs.interval).toBeTruthy();
    expect(errs.tolerance).toBeTruthy();
  });

  it("detects direct self-reference and indirect circular references between groups", () => {
    const groups = [
      makeGroup({ name: "PROXY", proxies: ["AI-US"] }),
      makeGroup({ name: "AI-US", proxies: ["US"] }),
      makeGroup({ name: "US", proxies: ["US-01"] }),
    ];

    expect(detectProxyGroupCycle(makeGroup({ name: "Self", proxies: ["Self"] }), groups, null)).toEqual([
      "Self",
      "Self",
    ]);

    // Changing US to reference PROXY creates US -> PROXY -> AI-US -> US
    const cycleErr = validateProxyGroup(
      makeGroup({ name: "US", proxies: ["PROXY"] }),
      groups,
      2
    ).cycle;
    expect(cycleErr).toContain("US → PROXY → AI-US → US");
  });
});
