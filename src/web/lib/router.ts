export const TAB_KEYS = ["dashboard", "rules", "proxies", "profiles", "inspector"] as const;
export type TabKey = (typeof TAB_KEYS)[number];

export interface ParsedRoute {
  tab: TabKey;
  params: Record<string, string>;
}

const TAB_KEY_SET = new Set<string>(TAB_KEYS);

function extractParams(rawQuery: string): Record<string, string> {
  const params: Record<string, string> = {};
  if (!rawQuery) return params;
  const searchParams = new URLSearchParams(rawQuery);
  searchParams.forEach((value, key) => {
    if (value) params[key] = value;
  });
  return params;
}

export function parseRoute(pathname: string, search = "", hash = ""): ParsedRoute {
  const segments = pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 && hash.startsWith("#")) {
    const cleaned = hash.slice(1).trim();
    const [rawHashPath, rawHashQuery = ""] = cleaned.split("?");
    const hashSegments = rawHashPath
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const hashCandidate = hashSegments[0] ?? "";
    if (hash.startsWith("#/") || TAB_KEY_SET.has(hashCandidate)) {
      const tab: TabKey = TAB_KEY_SET.has(hashCandidate)
        ? (hashCandidate as TabKey)
        : "dashboard";
      return { tab, params: extractParams(rawHashQuery) };
    }
  }

  const candidate = segments[0] ?? "dashboard";
  const tab: TabKey = TAB_KEY_SET.has(candidate) ? (candidate as TabKey) : "dashboard";
  const normalizedSearch = search.startsWith("?") ? search.slice(1) : search;
  return { tab, params: extractParams(normalizedSearch) };
}

export function buildRoute(
  tab: TabKey,
  params?: Record<string, string | null | undefined>
): string {
  const basePath = tab === "dashboard" ? "/" : `/${tab}`;
  if (!params) return basePath;
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") {
      searchParams.set(key, value);
    }
  }
  const qs = searchParams.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
