import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { TARGET_CLIENTS, type CompiledRuleSetPayload, type TargetClient } from "@shared/types";
import { getDb } from "../db";
import { profiles } from "../db/schema";
import { getCompiledRuleSet } from "../engine/pipeline";
import { compileClashRuleSetYaml } from "../compilers/clash";
import { compileShadowrocketRuleSetList } from "../compilers/shadowrocket";
import { compileSurgeRuleSetList } from "../compilers/surge";
import { compileLoonRuleSetList } from "../compilers/loon";
import { compileQuantumultXRuleSetList } from "../compilers/quantumultx";
import { compileSingBoxRuleSetJson } from "../compilers/singbox";
import {
  parseProfileRow,
  renderProfileConfig,
  renderProfileNodesSubscription,
  renderProfileQxNodesList,
  renderProfileSurgeNodesList,
} from "../compilers/renderProfile";

const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-_]{1,63}$/;

export const publicRoutes = new Hono<{ Bindings: Env }>();

/**
 * Public Clash / Mihomo rule-provider endpoint:
 * GET /rules/clash/:slug.yaml?behavior=classical|domain|ipcidr&stripProcess=1
 * Never triggers upstream fetches on cache miss (prevents unauthenticated DoS amplification).
 */
publicRoutes.get("/rules/clash/:file", async (c) => {
  const rawFile = c.req.param("file");
  const slug = rawFile.replace(/\.(yaml|yml|txt|list)$/i, "").toLowerCase();
  if (!SAFE_SLUG_RE.test(slug)) {
    return c.text("# Invalid ruleset identifier\npayload: []\n", 400, {
      "Cache-Control": "public, max-age=60",
    });
  }

  const behaviorParam = c.req.query("behavior");
  const behavior =
    behaviorParam === "domain" || behaviorParam === "ipcidr" ? behaviorParam : "classical";
  const stripProcessName = c.req.query("stripProcess") === "1";

  const compiled = await getCompiledRuleSet(c.env.RULE_CACHE, slug);
  if (!compiled) {
    return c.text("# RuleSet not compiled yet; please sync from admin panel or wait for cron\npayload: []\n", 503, {
      "Retry-After": "60",
      "Cache-Control": "no-store",
    });
  }

  const yamlText = compileClashRuleSetYaml(compiled, { behavior, stripProcessName });
  return c.body(yamlText, 200, {
    "Content-Type": "text/yaml; charset=utf-8",
    "Cache-Control": "public, max-age=300",
    ETag: `"${compiled.contentHash}-${behavior}-${stripProcessName ? "1" : "0"}"`,
  });
});

async function serveTextRuleSetList(
  c: import("hono").Context<{ Bindings: Env }>,
  rawFile: string,
  stripExtRe: RegExp,
  etagSuffix: string,
  contentType: string,
  compiler: (payload: CompiledRuleSetPayload) => string
) {
  const slug = rawFile.replace(stripExtRe, "").toLowerCase();
  if (!SAFE_SLUG_RE.test(slug)) {
    return c.text("# Invalid ruleset identifier\n", 400, {
      "Cache-Control": "public, max-age=60",
    });
  }

  const compiled = await getCompiledRuleSet(c.env.RULE_CACHE, slug);
  if (!compiled) {
    return c.text("# RuleSet not compiled yet; please sync from admin panel or wait for cron\n", 503, {
      "Retry-After": "60",
      "Cache-Control": "no-store",
    });
  }

  return c.body(compiler(compiled), 200, {
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=300",
    ETag: `"${compiled.contentHash}-${etagSuffix}"`,
  });
}

/**
 * Public ShadowRocket / Surge / Loon / Quantumult X / sing-box RuleSet endpoints:
 */
publicRoutes.get("/rules/shadowrocket/:file", (c) =>
  serveTextRuleSetList(
    c,
    c.req.param("file"),
    /\.(list|txt|conf)$/i,
    "sr",
    "text/plain; charset=utf-8",
    compileShadowrocketRuleSetList
  )
);

publicRoutes.get("/rules/surge/:file", (c) =>
  serveTextRuleSetList(
    c,
    c.req.param("file"),
    /\.(list|txt|conf)$/i,
    "surge",
    "text/plain; charset=utf-8",
    compileSurgeRuleSetList
  )
);

publicRoutes.get("/rules/loon/:file", (c) =>
  serveTextRuleSetList(
    c,
    c.req.param("file"),
    /\.(list|txt|conf)$/i,
    "loon",
    "text/plain; charset=utf-8",
    compileLoonRuleSetList
  )
);

publicRoutes.get("/rules/qx/:file", (c) =>
  serveTextRuleSetList(
    c,
    c.req.param("file"),
    /\.(list|txt|conf)$/i,
    "qx",
    "text/plain; charset=utf-8",
    compileQuantumultXRuleSetList
  )
);

publicRoutes.get("/rules/sing-box/:file", (c) =>
  serveTextRuleSetList(
    c,
    c.req.param("file"),
    /\.(json)$/i,
    "singbox",
    "application/json; charset=utf-8",
    compileSingBoxRuleSetJson
  )
);

export function getCanonicalClientExtension(client: TargetClient): string {
  switch (client) {
    case "openclash":
      return "openclash.yaml";
    case "shadowrocket":
      return "shadowrocket.conf";
    case "surge":
      return "surge.conf";
    case "loon":
      return "loon.conf";
    case "quantumultx":
      return "qx.conf";
    case "singbox":
      return "sing-box.json";
    default:
      return "clash.yaml";
  }
}

function resolveClientFromQuery(raw?: string): TargetClient | undefined {
  if (!raw) return undefined;
  const q = raw.trim().toLowerCase();
  if (q === "qx") return "quantumultx";
  if (q === "sing-box") return "singbox";
  return TARGET_CLIENTS.includes(q as TargetClient) ? (q as TargetClient) : undefined;
}

function resolveClientFromFilename(raw: string, fallback: TargetClient): TargetClient | undefined {
  const f = raw.toLowerCase();
  if (f.includes("shadowrocket")) return "shadowrocket";
  if (f.includes("surge")) return "surge";
  if (f.includes("loon")) return "loon";
  if (f.includes("quantumult") || /(^|[-_.])qx(\.|$)/.test(f)) return "quantumultx";
  if (f.includes("sing-box") || f.includes("singbox") || f.endsWith(".json")) return "singbox";
  if (f.includes("openclash")) return "openclash";
  if (f.includes("clash")) return "clash";
  if (f.endsWith(".conf")) return "shadowrocket";
  if (f.endsWith(".yaml") || f.endsWith(".yml")) {
    return fallback === "openclash" ? "openclash" : "clash";
  }
  return undefined;
}

function detectClientFromUserAgent(uaRaw: string): TargetClient | undefined {
  const ua = uaRaw.toLowerCase();
  if (ua.includes("shadowrocket")) return "shadowrocket";
  if (ua.includes("surge")) return "surge";
  if (ua.includes("loon")) return "loon";
  if (ua.includes("quantumult")) return "quantumultx";
  if (
    ua.includes("sing-box") ||
    ua.includes("singbox") ||
    ua.includes("sfa") ||
    ua.includes("sfi") ||
    ua.includes("sfm") ||
    ua.includes("nekobox") ||
    ua.includes("hiddify")
  ) {
    return "singbox";
  }
  if (ua.includes("openclash")) return "openclash";
  return undefined;
}

async function handleProfileSubscription(
  c: import("hono").Context<{ Bindings: Env }>,
  token: string,
  filenameHint?: string
) {
  if (!token || token.length < 16 || token.length > 128) {
    return c.text("Profile not found", 404);
  }

  const db = getDb(c.env.DB);
  const [row] = await db.select().from(profiles).where(eq(profiles.token, token)).limit(1);
  if (!row || !row.enabled) {
    return c.text("Profile not found or disabled", 404);
  }

  const profile = parseProfileRow(row);
  const url = new URL(c.req.url);
  const canonicalOrigin = (c.env.PUBLIC_BASE_URL || url.origin).replace(/\/+$/, "");
  const formatQuery = c.req.query("format");

  // Auxiliary standalone node lists (Base64 URI, Surge node list, Quantumult X server list)
  const isBase64Nodes =
    filenameHint === "nodes" ||
    filenameHint === "nodes.txt" ||
    filenameHint === "shadowrocket-nodes.txt" ||
    formatQuery === "nodes" ||
    formatQuery === "base64";
  const isSurgeNodes = filenameHint === "surge-nodes.list" || formatQuery === "surge-nodes";
  const isQxNodes = filenameHint === "qx-nodes.txt" || formatQuery === "qx-nodes";

  if (isBase64Nodes || isSurgeNodes || isQxNodes) {
    const renderedNodes = isSurgeNodes
      ? await renderProfileSurgeNodesList(c.env, profile)
      : isQxNodes
        ? await renderProfileQxNodesList(c.env, profile)
        : await renderProfileNodesSubscription(c.env, profile, {
            plain: c.req.query("plain") === "1",
          });

    const nowIso = new Date().toISOString();
    c.executionCtx.waitUntil(
      db
        .update(profiles)
        .set({
          fetchCount: sql`${profiles.fetchCount} + 1`,
          lastFetchedAt: nowIso,
        })
        .where(eq(profiles.id, profile.id))
        .catch(() => {})
    );

    const headers: Record<string, string> = {
      "Content-Type": renderedNodes.contentType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(renderedNodes.filename)}`,
      "Profile-Update-Interval": "24",
      "Cache-Control": "no-store",
    };
    if (renderedNodes.userinfoHeader) {
      headers["Subscription-Userinfo"] = renderedNodes.userinfoHeader;
    }
    return c.body(renderedNodes.content, 200, headers);
  }

  const fallbackClient: TargetClient = TARGET_CLIENTS.includes(profile.targetClient as TargetClient)
    ? (profile.targetClient as TargetClient)
    : "clash";

  const overrideClient =
    resolveClientFromQuery(formatQuery) ??
    (filenameHint
      ? resolveClientFromFilename(filenameHint, fallbackClient)
      : detectClientFromUserAgent(c.req.header("User-Agent") || ""));

  const effectiveClient = overrideClient ?? fallbackClient;
  const canonicalExt = getCanonicalClientExtension(effectiveClient);

  const rendered = await renderProfileConfig(c.env, profile, canonicalOrigin, {
    overrideClient,
    updateUrl: `${canonicalOrigin}/sub/${profile.token}/${canonicalExt}`,
  });

  const nowIso = new Date().toISOString();
  c.executionCtx.waitUntil(
    db
      .update(profiles)
      .set({
        fetchCount: sql`${profiles.fetchCount} + 1`,
        lastFetchedAt: nowIso,
      })
      .where(eq(profiles.id, profile.id))
      .catch((err) => {
        console.error(
          JSON.stringify({
            message: "profile_fetch_count_update_failed",
            profileId: profile.id,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      })
  );

  const encodedFilename = encodeURIComponent(rendered.filename);
  const headers: Record<string, string> = {
    "Content-Type": rendered.contentType,
    "Content-Disposition": `inline; filename*=UTF-8''${encodedFilename}`,
    "Profile-Update-Interval": "24",
    "Cache-Control": "no-store",
  };
  if (rendered.userinfoHeader) {
    headers["Subscription-Userinfo"] = rendered.userinfoHeader;
  }
  return c.body(rendered.content, 200, headers);
}

publicRoutes.get("/sub/:token", async (c) => {
  return handleProfileSubscription(c, c.req.param("token"));
});

publicRoutes.get("/sub/:token/:filename", async (c) => {
  return handleProfileSubscription(c, c.req.param("token"), c.req.param("filename"));
});
