import { describe, expect, it } from "vitest";
import { buildHashRoute, parseHashRoute } from "../src/web/lib/router";

describe("Hash Router Utility", () => {
  it("parses valid hash routes and defaults unknown or empty hashes to dashboard", () => {
    expect(parseHashRoute("")).toEqual({ tab: "dashboard", params: {} });
    expect(parseHashRoute("#/")).toEqual({ tab: "dashboard", params: {} });
    expect(parseHashRoute("#/dashboard")).toEqual({ tab: "dashboard", params: {} });
    expect(parseHashRoute("#/rules")).toEqual({ tab: "rules", params: {} });
    expect(parseHashRoute("#/proxies")).toEqual({ tab: "proxies", params: {} });
    expect(parseHashRoute("#/profiles")).toEqual({ tab: "profiles", params: {} });
    expect(parseHashRoute("#/inspector")).toEqual({ tab: "inspector", params: {} });
    expect(parseHashRoute("#/unknown/subpath")).toEqual({ tab: "dashboard", params: {} });
  });

  it("parses query parameters cleanly and round-trips with buildHashRoute", () => {
    const parsedRules = parseHashRoute("#/rules?slug=ai-openai&tab=patches");
    expect(parsedRules).toEqual({
      tab: "rules",
      params: { slug: "ai-openai", tab: "patches" },
    });

    const parsedInspector = parseHashRoute("#/inspector?profile=prof-1&client=shadowrocket");
    expect(parsedInspector).toEqual({
      tab: "inspector",
      params: { profile: "prof-1", client: "shadowrocket" },
    });

    expect(
      buildHashRoute("rules", { slug: "ai-openai", tab: "patches", empty: "", missing: null })
    ).toBe("#/rules?slug=ai-openai&tab=patches");
    expect(buildHashRoute("profiles")).toBe("#/profiles");
    expect(parseHashRoute(buildHashRoute("inspector", { profile: "p1", client: "clash" }))).toEqual({
      tab: "inspector",
      params: { profile: "p1", client: "clash" },
    });
  });
});
