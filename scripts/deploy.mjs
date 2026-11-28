import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

/** Load `.env.deploy` key-value pairs without overwriting existing `process.env` values. */
function loadDeployEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = normalized.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = normalized.slice(0, eqIdx).trim();
    let value = normalized.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function isPlaceholderId(value) {
  return !value || /^0+(-0+)*$/.test(value);
}

/** Read default compatibility date and resource IDs from `wrangler.jsonc` (if provisioned). */
function readWranglerDefaults() {
  const wranglerJsoncPath = path.join(rootDir, "wrangler.jsonc");
  if (!fs.existsSync(wranglerJsoncPath)) {
    return { compatibilityDate: "2026-11-19", d1DatabaseId: "", kvNamespaceId: "" };
  }
  const text = fs.readFileSync(wranglerJsoncPath, "utf8");
  const compatMatch = text.match(/"compatibility_date"\s*:\s*"([^"]+)"/);
  const d1Match = text.match(/"database_id"\s*:\s*"([^"]+)"/);
  const kvSectionMatch = text.match(/"kv_namespaces"\s*:\s*\[([\s\S]*?)\]/);
  const kvIdMatch = kvSectionMatch ? kvSectionMatch[1].match(/"id"\s*:\s*"([^"]+)"/) : null;

  return {
    compatibilityDate: compatMatch ? compatMatch[1] : "2026-11-19",
    d1DatabaseId: d1Match ? d1Match[1] : "",
    kvNamespaceId: kvIdMatch ? kvIdMatch[1] : "",
  };
}

function resolveResourceId(envName, fallbackValue) {
  const fromEnv = (process.env[envName] ?? "").trim();
  if (!isPlaceholderId(fromEnv)) {
    return fromEnv;
  }
  const fromConfig = (fallbackValue ?? "").trim();
  if (!isPlaceholderId(fromConfig)) {
    return fromConfig;
  }
  console.error(
    `[deploy] 缺少有效的 ${envName}。请在 .env.deploy 中配置（参考 .env.deploy.example）、通过环境变量传入，或在 wrangler.jsonc 中填写有效资源 ID。`
  );
  process.exit(1);
}

function runLocalBin(binName, args) {
  const binPath = path.join(rootDir, "node_modules", ".bin", binName);
  const res = spawnSync(binPath, args, {
    cwd: rootDir,
    stdio: "inherit",
    env: process.env,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function stripLeadingDoubleDash(args) {
  return args[0] === "--" ? args.slice(1) : args;
}

function runMigrateRemote(extraArgs, providedD1Id, providedCompatDate) {
  const defaults = readWranglerDefaults();
  const d1DatabaseId = providedD1Id || resolveResourceId("D1_DATABASE_ID", defaults.d1DatabaseId);
  const compatibilityDate = providedCompatDate || defaults.compatibilityDate;

  const deployMetaDir = path.join(rootDir, ".wrangler", "deploy");
  fs.mkdirSync(deployMetaDir, { recursive: true });
  const tempConfigPath = path.join(deployMetaDir, "wrangler.migrate.json");
  const migrateConfig = {
    name: "proxy-router",
    compatibility_date: compatibilityDate,
    d1_databases: [
      {
        binding: "DB",
        database_name: "proxy-router-db",
        database_id: d1DatabaseId,
        migrations_dir: "../../drizzle",
      },
    ],
  };

  fs.writeFileSync(tempConfigPath, `${JSON.stringify(migrateConfig, null, 2)}\n`, "utf8");
  try {
    runLocalBin("wrangler", [
      "d1",
      "migrations",
      "apply",
      "DB",
      "--remote",
      "-c",
      tempConfigPath,
      ...extraArgs,
    ]);
  } finally {
    if (fs.existsSync(tempConfigPath)) {
      fs.unlinkSync(tempConfigPath);
    }
  }
}

function resolveBuiltWranglerConfigPath() {
  const deployMetaDir = path.join(rootDir, ".wrangler", "deploy");
  const redirectConfigPath = path.join(deployMetaDir, "config.json");
  if (fs.existsSync(redirectConfigPath)) {
    const parsed = JSON.parse(fs.readFileSync(redirectConfigPath, "utf8"));
    if (parsed.configPath) {
      return path.resolve(deployMetaDir, parsed.configPath);
    }
  }
  return path.join(rootDir, "dist", "proxy_router", "wrangler.json");
}

function patchBuiltWranglerConfig(configPath, d1DatabaseId, kvNamespaceId) {
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

  if (Array.isArray(config.d1_databases) && config.d1_databases.length > 0) {
    const dbEntry =
      config.d1_databases.find((item) => item.binding === "DB") ?? config.d1_databases[0];
    dbEntry.database_id = d1DatabaseId;
  }

  if (Array.isArray(config.kv_namespaces) && config.kv_namespaces.length > 0) {
    const kvEntry =
      config.kv_namespaces.find((item) => item.binding === "RULE_CACHE") ?? config.kv_namespaces[0];
    kvEntry.id = kvNamespaceId;
  }

  const customDomain = (process.env.CUSTOM_DOMAIN ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  if (customDomain) {
    config.routes = [{ pattern: customDomain, custom_domain: true }];
    config.workers_dev = process.env.WORKERS_DEV === "true";
  } else if (process.env.WORKERS_DEV === "true" || process.env.WORKERS_DEV === "false") {
    config.workers_dev = process.env.WORKERS_DEV === "true";
  }

  const publicBaseUrl = (
    process.env.PUBLIC_BASE_URL || (customDomain ? `https://${customDomain}` : "")
  )
    .trim()
    .replace(/\/+$/, "");

  if (publicBaseUrl) {
    config.vars = config.vars ?? {};
    config.vars.PUBLIC_BASE_URL = publicBaseUrl;
  }

  fs.writeFileSync(configPath, `${JSON.stringify(config)}\n`, "utf8");
}

function runDeploy(extraArgs) {
  const defaults = readWranglerDefaults();
  const d1DatabaseId = resolveResourceId("D1_DATABASE_ID", defaults.d1DatabaseId);
  const kvNamespaceId = resolveResourceId("KV_NAMESPACE_ID", defaults.kvNamespaceId);

  if (
    (process.env.WORKERS_CI === "1" || process.env.AUTO_MIGRATE === "true") &&
    !extraArgs.includes("--dry-run") &&
    process.env.SKIP_DB_MIGRATE !== "true"
  ) {
    runMigrateRemote(["-y"], d1DatabaseId, defaults.compatibilityDate);
  }

  runLocalBin("vite", ["build"]);

  const builtConfigPath = resolveBuiltWranglerConfigPath();
  if (!fs.existsSync(builtConfigPath)) {
    console.error(`[deploy] 未找到构建产物配置文件：${builtConfigPath}`);
    process.exit(1);
  }

  patchBuiltWranglerConfig(builtConfigPath, d1DatabaseId, kvNamespaceId);
  runLocalBin("wrangler", ["deploy", ...extraArgs]);
}

loadDeployEnv(path.join(rootDir, ".env.deploy"));

const rawArgs = process.argv.slice(2);
if (rawArgs[0] === "migrate-remote") {
  runMigrateRemote(stripLeadingDoubleDash(rawArgs.slice(1)));
} else {
  runDeploy(stripLeadingDoubleDash(rawArgs));
}
