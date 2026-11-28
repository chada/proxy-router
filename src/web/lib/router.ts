export const TAB_KEYS = ["dashboard", "rules", "proxies", "profiles", "inspector"] as const;
export type TabKey = (typeof TAB_KEYS)[number];

export interface ParsedHashRoute {
  tab: TabKey;
  params: Record<string, string>;
}

const TAB_KEY_SET = new Set<string>(TAB_KEYS);

export function parseHashRoute(rawHash: string): ParsedHashRoute {
  const cleaned = rawHash.replace(/^#/, "").trim();
  const [rawPath, rawQuery = ""] = cleaned.split("?");
  const segments = rawPath
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  const candidate = segments[0] ?? "dashboard";
  const tab: TabKey = TAB_KEY_SET.has(candidate) ? (candidate as TabKey) : "dashboard";

  const params: Record<string, string> = {};
  if (rawQuery) {
    const searchParams = new URLSearchParams(rawQuery);
    searchParams.forEach((value, key) => {
      if (value) params[key] = value;
    });
  }

  return { tab, params };
}

export function buildHashRoute(
  tab: TabKey,
  params?: Record<string, string | null | undefined>
): string {
  if (!params) return `#/${tab}`;
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") {
      searchParams.set(key, value);
    }
  }
  const qs = searchParams.toString();
  return qs ? `#/${tab}?${qs}` : `#/${tab}`;
}
