import { en, type TranslationKey } from "./locales/en";
import { es } from "./locales/es";
import { ja } from "./locales/ja";
import { pt } from "./locales/pt";
import { ru } from "./locales/ru";
import { zhCN } from "./locales/zh-CN";
import {
  DEFAULT_LOCALE,
  detectLocale,
  interpolate,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  type Locale,
  type TranslationParams,
} from "./types";

export {
  DEFAULT_LOCALE,
  detectLocale,
  interpolate,
  LOCALE_META,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  SUPPORTED_LOCALES,
  type Locale,
  type TranslationParams,
} from "./types";
export type { TranslationKey } from "./locales/en";

export const LOCALE_MESSAGES: Record<Locale, Record<TranslationKey, string>> = {
  en,
  "zh-CN": zhCN,
  ja,
  es,
  ru,
  pt,
};

let activeLocale: Locale = DEFAULT_LOCALE;

export function getActiveLocale(): Locale {
  return activeLocale;
}

export function setActiveLocale(next: Locale): void {
  activeLocale = next;
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES[DEFAULT_LOCALE];
  const template = dict[key] ?? LOCALE_MESSAGES[DEFAULT_LOCALE][key] ?? key;
  return interpolate(template, params);
}

export function getStoredOrDetectedLocale(): Locale {
  try {
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    const stored = normalizeLocale(raw);
    if (stored) return stored;
  } catch {
    // ignore storage errors
  }

  if (typeof navigator !== "undefined") {
    const langs =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : [];
    return detectLocale(langs);
  }

  return DEFAULT_LOCALE;
}
