import { describe, expect, it } from "vitest";
import { buildRoute, parseRoute } from "../src/web/lib/router";

describe("Pathname Router Utility", () => {
  it("parses valid pathname routes and defaults unknown or root paths to dashboard", () => {
    expect(parseRoute("")).toEqual({ tab: "dashboard", params: {} });
    expect(parseRoute("/")).toEqual({ tab: "dashboard", params: {} });
    expect(parseRoute("/dashboard")).toEqual({ tab: "dashboard", params: {} });
    expect(parseRoute("/rules")).toEqual({ tab: "rules", params: {} });
    expect(parseRoute("/rules/")).toEqual({ tab: "rules", params: {} });
    expect(parseRoute("/proxies")).toEqual({ tab: "proxies", params: {} });
    expect(parseRoute("/profiles")).toEqual({ tab: "profiles", params: {} });
    expect(parseRoute("/inspector")).toEqual({ tab: "inspector", params: {} });
    expect(parseRoute("/unknown/subpath")).toEqual({ tab: "dashboard", params: {} });
  });

  it("parses query parameters cleanly and round-trips with buildRoute", () => {
    const parsedRules = parseRoute("/rules", "?slug=ai-openai&tab=patches");
    expect(parsedRules).toEqual({
      tab: "rules",
      params: { slug: "ai-openai", tab: "patches" },
    });

    const parsedInspector = parseRoute("/inspector", "?profile=prof-1&client=shadowrocket");
    expect(parsedInspector).toEqual({
      tab: "inspector",
      params: { profile: "prof-1", client: "shadowrocket" },
    });

    expect(buildRoute("dashboard")).toBe("/");
    expect(
      buildRoute("rules", { slug: "ai-openai", tab: "patches", empty: "", missing: null })
    ).toBe("/rules?slug=ai-openai&tab=patches");
    expect(buildRoute("profiles")).toBe("/profiles");
    expect(parseRoute("/inspector", "?profile=p1&client=clash")).toEqual({
      tab: "inspector",
      params: { profile: "p1", client: "clash" },
    });
    const rebuilt = buildRoute("inspector", { profile: "p1", client: "clash" });
    const [pathPart, queryPart = ""] = rebuilt.split("?");
    expect(parseRoute(pathPart, queryPart ? `?${queryPart}` : "")).toEqual({
      tab: "inspector",
      params: { profile: "p1", client: "clash" },
    });
  });

  it("supports legacy hash routes for backward compatibility", () => {
    expect(parseRoute("/", "", "#/rules?slug=ai-openai&tab=patches")).toEqual({
      tab: "rules",
      params: { slug: "ai-openai", tab: "patches" },
    });
    expect(parseRoute("/", "", "#/dashboard")).toEqual({
      tab: "dashboard",
      params: {},
    });
    expect(parseRoute("/", "", "#/inspector?profile=p1&client=clash")).toEqual({
      tab: "inspector",
      params: { profile: "p1", client: "clash" },
    });
  });
});
