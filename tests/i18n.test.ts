import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  detectLocale,
  interpolate,
  LOCALE_MESSAGES,
  normalizeLocale,
  SUPPORTED_LOCALES,
} from "../src/web/i18n/core";
import { en } from "../src/web/i18n/locales/en";
import {
  validateProxyGroup,
  type ProxyGroupValidationMessages,
} from "../src/shared/proxyGroupValidation";
import type { ProxyGroupConfig } from "../src/shared/types";

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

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

describe("i18n system", () => {
  it("supports en, zh-CN, ja, es, ru, pt with English as default", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(SUPPORTED_LOCALES).toEqual(["en", "zh-CN", "ja", "es", "ru", "pt"]);
  });

  it("ensures every locale has exact key parity, non-empty values, and matching placeholders", () => {
    const enKeys = Object.keys(en).sort();

    for (const locale of SUPPORTED_LOCALES) {
      const dict = LOCALE_MESSAGES[locale];
      const keys = Object.keys(dict).sort();
      expect(keys).toEqual(enKeys);

      for (const key of enKeys) {
        const val = dict[key as keyof typeof en];
        expect(val.trim().length).toBeGreaterThan(0);
        expect(extractPlaceholders(val)).toEqual(
          extractPlaceholders(en[key as keyof typeof en])
        );
      }
    }
  });

  it("normalizes and detects browser locales with fallback to en", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("zh-CN")).toBe("zh-CN");
    expect(normalizeLocale("zh-TW")).toBe("zh-CN");
    expect(normalizeLocale("ja-JP")).toBe("ja");
    expect(normalizeLocale("es-MX")).toBe("es");
    expect(normalizeLocale("ru-RU")).toBe("ru");
    expect(normalizeLocale("pt-BR")).toBe("pt");
    expect(normalizeLocale("fr-FR")).toBeNull();

    expect(detectLocale(["fr-FR", "pt-BR"])).toBe("pt");
    expect(detectLocale(["zh-HK", "en-US"])).toBe("zh-CN");
    expect(detectLocale(["de-DE"])).toBe("en");
    expect(detectLocale([])).toBe("en");
  });

  it("interpolates placeholders cleanly", () => {
    expect(interpolate("Synced {count} rules ({ms}ms)", { count: 42, ms: 120 })).toBe(
      "Synced 42 rules (120ms)"
    );
    expect(interpolate("Hello {missing}", {})).toBe("Hello {missing}");
  });

  it("supports custom localized validation messages in validateProxyGroup", () => {
    const customMessages: ProxyGroupValidationMessages = {
      regexTooLong: (max) => `MAX:${max}`,
      regexControlChars: "CTRL",
      regexBackref: "BACKREF",
      regexLookaround: "LOOKAROUND",
      regexNestedQuantifier: "NESTED",
      regexAdjacentQuantifier: "ADJACENT",
      regexInvalid: "REGEX_INVALID",
      nameRequired: "CUSTOM_NAME_REQUIRED",
      nameTooLong: "NAME_LONG",
      nameControlChars: "NAME_CTRL",
      nameComma: "NAME_COMMA",
      nameReserved: (name) => `RESERVED:${name}`,
      nameDuplicate: (name) => `DUP:${name}`,
      filterInvalid: (reason) => `FILTER:${reason}`,
      excludeInvalid: (reason) => `EXCLUDE:${reason}`,
      urlRequired: "URL_REQ",
      urlScheme: "URL_SCHEME",
      urlInvalid: "URL_INV",
      intervalRange: "INTERVAL",
      toleranceRange: "TOLERANCE",
      membersRequired: "MEMBERS",
      cycle: (path) => `CYCLE:${path}`,
    };

    const errs = validateProxyGroup(makeGroup({ name: "" }), [], null, customMessages);
    expect(errs.name).toBe("CUSTOM_NAME_REQUIRED");

    const reservedErrs = validateProxyGroup(
      makeGroup({ name: "DIRECT" }),
      [],
      null,
      customMessages
    );
    expect(reservedErrs.name).toBe("RESERVED:DIRECT");
  });
});
