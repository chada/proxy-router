import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import type { TargetClient } from "@shared/types";
import { getDb } from "../db";
import { profiles } from "../db/schema";
import { getCompiledRuleSet } from "../engine/pipeline";
import { compileClashRuleSetYaml } from "../compilers/clash";
import { compileShadowrocketRuleSetList } from "../compilers/shadowrocket";
import {
  parseProfileRow,
  renderProfileConfig,
  renderProfileNodesSubscription,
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

/**
 * Public Shadowrocket RULE-SET endpoint:
 * GET /rules/shadowrocket/:slug.list
 */
publicRoutes.get("/rules/shadowrocket/:file", async (c) => {
  const rawFile = c.req.param("file");
  const slug = rawFile.replace(/\.(list|txt|conf)$/i, "").toLowerCase();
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

  const listText = compileShadowrocketRuleSetList(compiled);
  return c.body(listText, 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "public, max-age=300",
    ETag: `"${compiled.contentHash}-sr"`,
  });
});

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

  // Unified Base64 node subscription for Shadowrocket / V2Ray clients
  const isNodesRequest =
    filenameHint === "nodes" ||
    filenameHint === "nodes.txt" ||
    filenameHint === "shadowrocket-nodes.txt" ||
    formatQuery === "nodes" ||
    formatQuery === "base64";

  if (isNodesRequest) {
    const renderedNodes = await renderProfileNodesSubscription(c.env, profile, {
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

  let overrideClient: TargetClient | undefined;
  if (formatQuery === "clash" || formatQuery === "openclash" || formatQuery === "shadowrocket") {
    overrideClient = formatQuery;
  } else if (filenameHint) {
    if (filenameHint.endsWith(".conf") || filenameHint.includes("shadowrocket")) {
      overrideClient = "shadowrocket";
    } else if (filenameHint.includes("openclash")) {
      overrideClient = "openclash";
    } else if (filenameHint.endsWith(".yaml") || filenameHint.endsWith(".yml")) {
      overrideClient = profile.targetClient === "openclash" ? "openclash" : "clash";
    }
  } else {
    const ua = (c.req.header("User-Agent") || "").toLowerCase();
    if (ua.includes("shadowrocket")) overrideClient = "shadowrocket";
  }

  const effectiveClient = overrideClient ?? profile.targetClient;
  const canonicalExt =
    effectiveClient === "shadowrocket"
      ? "shadowrocket.conf"
      : effectiveClient === "openclash"
        ? "openclash.yaml"
        : "clash.yaml";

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
