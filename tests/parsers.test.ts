import { describe, expect, it } from "vitest";
import {
  mergeAndPatchRules,
  parseClashYaml,
  parseDomainListCommunity,
  parseListText,
} from "../src/worker/engine/parsers/rules";
import {
  encodeNodesToBase64Subscription,
  mergeSubscriptionUserinfoHeaders,
  parseStaticProxies,
  parseSubscriptionPayload,
  serializeProxyToUri,
} from "../src/worker/engine/parsers/proxies";

describe("Rule Parsers", () => {
  it("parses VPSDance/ai-proxy-rules Clash classical YAML accurately", () => {
    const sample = `
# AI Proxy Rules - OpenAI
payload:
  - DOMAIN-SUFFIX,openai.com
  - DOMAIN-KEYWORD,openai
  - PROCESS-NAME,ChatGPT
  - IP-CIDR,199.47.142.0/23,no-resolve
  - IP-ASN,401518,no-resolve
  - DOMAIN-REGEX,^chatgpt-async-webps-prod-\\S+-\\d+\\.webpubsub\\.azure\\.com$
`;
    const parsed = parseClashYaml(sample, { source: "vpsdance" });
    expect(parsed).toHaveLength(6);
    expect(parsed.find((e) => e.type === "DOMAIN-SUFFIX")?.value).toBe("openai.com");
    expect(parsed.find((e) => e.type === "IP-ASN")?.noResolve).toBe(true);
    expect(parsed.find((e) => e.type === "DOMAIN-REGEX")?.value).toContain("webpubsub");
  });

  it("parses domain-behavior Clash YAML and v2fly domain-list-community", () => {
    const domainYaml = `payload:\n  - '+.claude.ai'\n  - 'api.anthropic.com'\n`;
    const parsedYaml = parseClashYaml(domainYaml);
    expect(parsedYaml).toEqual([
      { type: "DOMAIN-SUFFIX", value: "claude.ai", noResolve: false, group: undefined, source: undefined },
      { type: "DOMAIN", value: "api.anthropic.com", noResolve: false, group: undefined, source: undefined },
    ]);

    const v2fly = `
# comment
include:other-list
full:api.openai.com
domain:chatgpt.com @cn
keyword:anthropic
regexp:^foo\\.bar$
sora.com
`;
    const parsedV2 = parseDomainListCommunity(v2fly);
    expect(parsedV2.map((e) => `${e.type}:${e.value}`)).toEqual([
      "DOMAIN:api.openai.com",
      "DOMAIN-SUFFIX:chatgpt.com",
      "DOMAIN-KEYWORD:anthropic",
      "DOMAIN-REGEX:^foo\\.bar$",
      "DOMAIN-SUFFIX:sora.com",
    ]);
  });

  it("normalizes Shadowrocket/Surge .list with trailing policies", () => {
    const listText = `
DOMAIN-SUFFIX,OpenAI.com,PROXY
DEST-PORT,443,PROXY
IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
`;
    const parsed = parseListText(listText);
    expect(parsed.map((e) => `${e.type},${e.value}`)).toEqual([
      "DOMAIN-SUFFIX,openai.com",
      "DST-PORT,443",
      "IP-CIDR,192.168.0.0/16",
    ]);
  });

  it("applies include/exclude patches and deduplicates deterministically", () => {
    const base = parseListText(`
DOMAIN-SUFFIX,openai.com
DOMAIN-SUFFIX,OPENAI.COM
IP-ASN,20473,no-resolve
`);
    const merged = mergeAndPatchRules(base, [
      { action: "exclude", ruleType: "IP-ASN", value: "20473" },
      { action: "include", ruleType: "IP-ASN", value: "401518", noResolve: true },
      { action: "include", ruleType: "DOMAIN", value: "api.openai.com" },
    ]);
    expect(merged.map((e) => `${e.type},${e.value}`)).toEqual([
      "DOMAIN,api.openai.com",
      "DOMAIN-SUFFIX,openai.com",
      "IP-ASN,401518",
    ]);
  });
});

describe("Static Proxy URI & YAML Parser", () => {
  it("parses vless reality, hysteria2, trojan URIs and applies prefix + dialer-proxy", () => {
    const uris = [
      "vless://11111111-2222-3333-4444-555555555555@us.example.com:443?security=reality&sni=www.apple.com&fp=chrome&pbk=PUBKEY&sid=abcd#US-Clean",
      "hysteria2://secretpass@jp.example.com:8443?sni=jp.example.com&insecure=1#JP-Hy2",
      "trojan://mypass@sg.example.com:443?sni=sg.example.com#SG-Trojan",
    ].join("\n");

    const nodes = parseStaticProxies(uris, { prefix: "[AI] ", dialerProxy: "HK" });
    expect(nodes).toHaveLength(3);
    expect(nodes[0]).toMatchObject({
      name: "[AI] US-Clean",
      type: "vless",
      server: "us.example.com",
      port: 443,
      tls: true,
      servername: "www.apple.com",
      "dialer-proxy": "HK",
    });
    expect(nodes[1]).toMatchObject({
      name: "[AI] JP-Hy2",
      type: "hysteria2",
      "dialer-proxy": "HK",
    });
    expect(nodes[1]["skip-cert-verify"]).toBeUndefined();

    const insecureNodes = parseStaticProxies(uris, {
      prefix: "[AI] ",
      dialerProxy: "HK",
      allowInsecure: true,
    });
    expect(insecureNodes[1]["skip-cert-verify"]).toBe(true);
    expect(nodes[2]).toMatchObject({
      name: "[AI] SG-Trojan",
      type: "trojan",
      sni: "sg.example.com",
    });
  });

  it("parses Base64 airport subscription, filters junk nodes, and serializes back to Shadowrocket URIs", () => {
    const rawUris = [
      "trojan://pass1@hk.example.com:443?sni=hk.example.com#HK-01",
      "vless://11111111-2222-3333-4444-555555555555@us.example.com:443?security=tls&sni=us.example.com&type=ws&path=/ws#US-AI",
      "ss://YWVzLTI1Ni1nY206c2VjcmV0@info.example.com:443#剩余流量：99GB",
    ].join("\n");
    const b64 = Buffer.from(rawUris, "utf8").toString("base64");

    const parsed = parseSubscriptionPayload(b64, {
      prefix: "[A] ",
      excludePattern: "(?i)剩余流量|过期",
    });
    expect(parsed).toHaveLength(2);
    expect(parsed.map((n) => n.name)).toEqual(["[A] HK-01", "[A] US-AI"]);

    const uri0 = serializeProxyToUri(parsed[0]);
    expect(uri0).toContain("trojan://pass1@hk.example.com:443");
    const sub = encodeNodesToBase64Subscription(parsed);
    expect(sub.uris).toHaveLength(2);
    expect(sub.skippedCount).toBe(0);
    expect(Buffer.from(sub.base64, "base64").toString("utf8")).toContain("vless://");
  });

  it("merges Subscription-Userinfo headers across multiple airports", () => {
    const merged = mergeSubscriptionUserinfoHeaders([
      "upload=100; download=200; total=1000; expire=1800000000",
      "upload=50; download=150; total=2000; expire=1750000000",
    ]);
    expect(merged).toBe("upload=150; download=350; total=3000; expire=1750000000");
  });
});
