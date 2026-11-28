export const SUPPORTED_LOCALES = ["en", "zh-CN", "ja", "es", "ru", "pt"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "pr-locale";

export const LOCALE_META: Record<
  Locale,
  { label: string; shortLabel: string; htmlLang: string }
> = {
  en: { label: "English", shortLabel: "EN", htmlLang: "en" },
  "zh-CN": { label: "简体中文", shortLabel: "中文", htmlLang: "zh-CN" },
  ja: { label: "日本語", shortLabel: "日本語", htmlLang: "ja" },
  es: { label: "Español", shortLabel: "ES", htmlLang: "es" },
  ru: { label: "Русский", shortLabel: "RU", htmlLang: "ru" },
  pt: { label: "Português", shortLabel: "PT", htmlLang: "pt" },
};

export function normalizeLocale(input: string | null | undefined): Locale | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  if (lower === "en" || lower.startsWith("en-")) return "en";
  if (lower === "zh" || lower.startsWith("zh-")) return "zh-CN";
  if (lower === "ja" || lower.startsWith("ja-")) return "ja";
  if (lower === "es" || lower.startsWith("es-")) return "es";
  if (lower === "ru" || lower.startsWith("ru-")) return "ru";
  if (lower === "pt" || lower.startsWith("pt-")) return "pt";

  return null;
}

export function detectLocale(preferredLanguages?: readonly string[]): Locale {
  if (!preferredLanguages || preferredLanguages.length === 0) {
    return DEFAULT_LOCALE;
  }
  for (const lang of preferredLanguages) {
    const normalized = normalizeLocale(lang);
    if (normalized) return normalized;
  }
  return DEFAULT_LOCALE;
}

export type TranslationParams = Record<string, string | number>;

export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return String(params[key]);
    }
    return match;
  });
}
