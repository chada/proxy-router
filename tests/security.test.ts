import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { decryptSecret, encryptSecret } from "../src/worker/security/crypto";
import {
  readResponseTextWithLimit,
  redactUrlsFromText,
  validateOutboundUrl,
} from "../src/worker/security/net";
import { isSafeRegexPattern } from "../src/shared/proxyGroupValidation";
import { parseClashYaml } from "../src/worker/engine/parsers/rules";
import {
  parseSubscriptionPayload,
  parseSubscriptionUserinfo,
} from "../src/worker/engine/parsers/proxies";
import { compileClashConfig, compileClashRuleSetYaml } from "../src/worker/compilers/clash";
import { compileShadowrocketConfig } from "../src/worker/compilers/shadowrocket";

describe("Security Hardening Controls", () => {
  it("encrypts with HKDF v2 + AAD, rejects wrong AAD, and fails closed on plaintext", async () => {
    const key = "super-secret-test-encryption-key-32chars";
    const ct = await encryptSecret("https://airport.example/sub?token=abc", key, "proxy-source:row-1");
    expect(ct.startsWith("v2:")).toBe(true);

    const decrypted = await decryptSecret(ct, key, "proxy-source:row-1");
    expect(decrypted).toBe("https://airport.example/sub?token=abc");

    await expect(decryptSecret(ct, key, "proxy-source:row-2")).rejects.toThrow();
    await expect(decryptSecret("unencrypted-plaintext", key, "proxy-source:row-1")).rejects.toThrow();
  });

  it("blocks SSRF targets, non-HTTP schemes, embedded credentials, and self-origin", () => {
    expect(validateOutboundUrl("https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/README.md").hostname).toBe(
      "cdn.jsdelivr.net"
    );

    const blocked = [
      "file:///etc/passwd",
      "ftp://example.com/list",
      "https://user:pass@example.com/sub",
      "http://localhost:8787/api/health",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/internal",
      "http://192.168.1.1/router",
      "http://[::1]:8080/",
      "http://[::ffff:127.0.0.1]/",
      "http://2130706433/",
      "https://router.local/sub",
    ];
    for (const url of blocked) {
      expect(() => validateOutboundUrl(url, "https://my-worker.example.com")).toThrow();
    }
    expect(() =>
      validateOutboundUrl("https://my-worker.example.com/sub/tok", "https://my-worker.example.com")
    ).toThrow();
  });

  it("enforces bounded streaming response byte limits and redacts URLs in error messages", async () => {
    const oversized = new Response("a".repeat(2048));
    await expect(readResponseTextWithLimit(oversized, 1024)).rejects.toThrow("exceeded size limit");

    const okRes = new Response("hello world");
    expect(await readResponseTextWithLimit(okRes, 1024)).toBe("hello world");

    expect(redactUrlsFromText("Failed to fetch https://sub.example.com/api?token=secret123: 500")).toBe(
      "Failed to fetch [REDACTED_URL] 500"
    );
  });

  it("prevents CRLF/section injection in rule parsers, Shadowrocket .conf, and Clash YAML", () => {
    const maliciousYaml = `
payload:
  - |
    DOMAIN-SUFFIX,evil.com
    [MITM]
    enable = true
  - DOMAIN-SUFFIX,safe.example.com
`;
    const entries = parseClashYaml(maliciousYaml);
    expect(entries.map((e) => e.value)).toEqual(["safe.example.com"]);

    const srConf = compileShadowrocketConfig({
      profileName: "MyProfile\n[MITM]\nenable = true",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      preset: {
        dnsServer: "223.5.5.5\n[Script]\nfoo = bar",
        mitmEnabled: false,
      },
      proxyGroups: [],
      routingRules: [
        {
          id: "1",
          kind: "inline",
          ruleType: "DOMAIN-SUFFIX",
          value: "ok.com\n[MITM]\nhostname = *",
          policy: "PROXY",
          comment: "note\n[Host]\nbank.com = 1.2.3.4",
          enabled: true,
          noResolve: false,
        },
      ],
      compiledRuleSets: {},
    });
    expect(srConf).not.toContain("\n[MITM]");
    expect(srConf).not.toContain("\n[Script]");

    const clashYaml = compileClashConfig({
      profileName: "Desktop\nsecret: hacked",
      targetClient: "clash",
      baseUrl: "https://router.example.com",
      finalPolicy: "PROXY",
      subscriptionProviders: [],
      staticProxies: [],
      proxyGroups: [],
      routingRules: [
        {
          id: "bad-slug",
          kind: "ruleset",
          ruleSetSlug: "../../etc/passwd",
          policy: "PROXY",
          enabled: true,
          noResolve: false,
          comment: "",
        },
      ],
      compiledRuleSets: {},
    });
    const parsedClash = YAML.parse(clashYaml) as Record<string, unknown>;
    expect(parsedClash["allow-lan"]).toBe(false);
    expect(parsedClash["bind-address"]).toBe("127.0.0.1");
    expect(parsedClash["external-controller"]).toBeUndefined();
    expect(parsedClash["rule-providers"]).toBeUndefined();

    const safeRuleSetYaml = compileClashRuleSetYaml({
      slug: "test",
      name: "Test\ninjected: true",
      description: "Desc\nfoo: bar",
      updatedAt: "2026-11-23T00:00:00Z",
      contentHash: "abc",
      sourceStats: [],
      entries: [{ type: "DOMAIN-SUFFIX", value: "openai.com" }],
    });
    const parsedRs = YAML.parse(safeRuleSetYaml) as Record<string, unknown>;
    expect(Object.keys(parsedRs)).toEqual(["payload"]);
  });

  it("blocks ReDoS regexes, strips skip-cert-verify & unknown YAML keys, and bounds userinfo", () => {
    expect(isSafeRegexPattern("(a+)+$").safe).toBe(false);
    expect(isSafeRegexPattern("(?=foo)bar").safe).toBe(false);
    expect(isSafeRegexPattern("(foo)\\1").safe).toBe(false);
    expect(isSafeRegexPattern("a".repeat(250)).safe).toBe(false);
    expect(isSafeRegexPattern("(?i)港|HK|Hong\\s?Kong").safe).toBe(true);

    const untrustedClashYaml = `
proxies:
  - name: "US-01"
    type: trojan
    server: us.example.com
    port: 443
    password: secret
    skip-cert-verify: true
    dangerous-injected-key: evil
`;
    const nodes = parseSubscriptionPayload(untrustedClashYaml);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]["skip-cert-verify"]).toBeUndefined();
    expect(nodes[0]["dangerous-injected-key"]).toBeUndefined();

    expect(parseSubscriptionUserinfo("upload=-5; download=1e308; total=9999999999999999999")).toBeNull();
    expect(parseSubscriptionUserinfo("upload=100; download=200; total=1000")).toEqual({
      upload: 100,
      download: 200,
      total: 1000,
    });
  });
});
