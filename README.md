# Proxy Router

**English** | [简体中文](docs/README.zh-CN.md) | [日本語](docs/README.ja.md) | [Español](docs/README.es.md) | [Русский](docs/README.ru.md) | [Português](docs/README.pt.md)

A full-stack proxy configuration generator and routing rule hub built on **Cloudflare Workers + D1 + KV + Hono + React**. Inspired by the declarative multi-source aggregation and patch architecture of [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules), it lets you orchestrate rules and proxy groups once and serve subscriptions across **Clash / Mihomo, OpenClash, ShadowRocket, Surge, Loon, Quantumult X, and sing-box**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## Screenshots

### Dashboard Overview (Light Theme)
![Dashboard Overview](docs/screenshots/dashboard.png)

### Multi-Client Profile Orchestration (Dark Theme)
![Profile Orchestration](docs/screenshots/profiles.png)

### Live Config Preview & Rule Hit Debugger
![Preview & Debugger](docs/screenshots/inspector.png)

---

## Key Features

### 1. Rule Hub
- **Multi-Source Aggregation**: Supports `clash-yaml`, `list`, `domain-list-community`, and `inline` rule sources with automatic normalization, deduplication, and sorting.
- **Fine-Grained Patches**: Apply per-rule-set `include` and `exclude` patches to fix upstream false positives or append custom domains/CIDRs/ASNs.
- **KV Cache & Automated Cron Sync**: Built-in KV compilation cache with stale-cache fallback on upstream errors; Cron Triggers (daily at `04:00` UTC) automatically sync all rule sets and subscriptions while retaining the latest 500 sync logs.
- **10 Built-In Preset Rule Sets**: One-click import for `VPSDance/ai-proxy-rules` (OpenAI / Anthropic / Google AI / Global / CN), private LAN ranges, ad-blocking (`blackmatrix7 AdvertisingLite`), China direct (`blackmatrix7 China`), custom direct/proxy stubs, and a universal AI-routing starter profile.

### 2. Proxies & Subscriptions (AES-256-GCM Encrypted at Rest)
- **Dual-Mode Proxy Sources**:
  - **Subscriptions (`subscription`)**: Automatically parses Mihomo / Clash YAML, Base64, and plain URI lists; supports pass-through Clash / OpenClash `proxy-providers` (avoiding Worker IP proxying/bans) and preserves `Subscription-Userinfo` headers.
  - **Static Nodes (`static`)**: Supports `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://`, `tuic://`, `socks5://`, `http://`, and Clash YAML.
- **Chained Proxies & Node Filtering**: Supports `dialer-proxy` relay chaining (e.g., routing residential AI nodes through a transit group), node name prefixes, and regex exclusion patterns.
- **Strong Encryption**: All subscription URLs, static node payloads, and KV caches are encrypted at rest with **AES-256-GCM (HKDF v2 + AAD)**.

### 3. Universal Profiles & 7-Client Output Matrix
A single profile (supporting `universal` mode or per-client presets) compiles into all 7 client formats and rule-set endpoints:

| Client | Profile Subscription Path | Rule Set Path | Capabilities & Modes |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | `desktop` / `openclash-fakeip` / `openclash-minimal`, `merged` vs `proxy-providers`, `rule-providers` vs inline, `clash://install-config` QR import |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | Automatically strips router-invalid `PROCESS-NAME` rules; includes `sniffer`, Fake-IP filters, and anti-leak DNS |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | Filters unsupported rule types, translates `MATCH -> FINAL`, supports `update-url`, `rule-set`/inline, `simple`/`proxy-groups`, plus `shadowrocket://config/add/...` & `sub://` QR import |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | Managed-Config header, remote `RULE-SET`/inline, `inline` vs `policy-path` (`/sub/:token/surge-nodes.list`), and `surge:///install-config` QR import |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | `remote-rule`/inline, `inline` vs `remote-proxy`, and `loon://import` QR import |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | `filter_remote`/inline and `server_remote` (`/sub/:token/qx-nodes.txt`) outputs |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | Supports `1.12` & `1.11` schemas, TUN/Mixed inbounds, Source Rule-Sets, and `sing-box://import-remote-profile` QR import |

> **Additional Endpoints**:
> - `/sub/:token`: Auto-detects the client from `User-Agent`, or override explicitly via `?format=...`.
> - `/sub/:token/nodes`: Universal Base64 node list subscription (append `?plain=1` for plain text).
> - `/rules/clash/:slug.yaml` supports `?behavior=classical|domain|ipcidr` and `?stripProcess=1`.

### 4. Admin Console & Security Architecture
- **Modern Multi-Language Console**: Built with coss-ui (`@base-ui/react` + Tailwind CSS v4), featuring **Light / Dark / System** themes and **6 UI languages** (`English`, `简体中文`, `日本語`, `Español`, `Русский`, `Português`) with automatic browser detection; includes **Dashboard, Rule Hub, Proxies & Subs, Profiles, and Preview & Debug** with a live **Rule Hit Debugger** and QR import modal.
- **Defense in Depth**:
  - Admin login uses **HS256 JWT** with `__Host-pr_session` HttpOnly cookies, KV-backed login rate limiting (8 attempts per 15 min), and global session revocation on logout.
  - Optional **Cloudflare Access (Zero Trust)** JWKS verification or independent high-entropy `API_TOKEN` Bearer auth for automation.
  - Same-origin CSRF protection, SSRF validation (blocking private/loopback/CGNAT/metadata/Fake-IP/self-origin targets), URL redaction in error logs, and strict security response headers.

---

## Tech Stack

- **Runtime & Storage**: Cloudflare Workers, Cloudflare D1 (Drizzle ORM), Cloudflare KV, Cron Triggers
- **Backend**: Hono, Zod v4
- **Frontend**: React 19, Vite 6 (`@cloudflare/vite-plugin`), Tailwind CSS v4, `@base-ui/react`, `lucide-react`, `qrcode`
- **Testing & Tooling**: Vitest, TypeScript 5.8

---

## Deploy to Cloudflare Workers

### Option 1: One-Click Deploy (Deploy to Cloudflare)

1. Click the **Deploy to Cloudflare** button at the top of this page.
2. Cloudflare Workers Builds automatically provisions and binds the D1 database (`DB`) and KV namespace (`RULE_CACHE`), and runs remote D1 migrations during build ([`scripts/deploy.mjs`](scripts/deploy.mjs) runs `migrate-remote` when `WORKERS_CI=1`).
3. After deployment, open Cloudflare Dashboard → **Workers & Pages → your Worker → Settings → Variables and Secrets** and add these **3 required Secrets** (as encrypted Secrets):
   - `ADMIN_PASSWORD`: Admin console login password
   - `ENCRYPTION_KEY`: Random string (at least 16 chars, 32+ recommended) for AES-256-GCM encryption
   - `SESSION_SECRET`: Random string (at least 16 chars, 32+ recommended) for signing session JWTs
4. *(Optional)* Bind a custom domain under **Domains & Routes** and set `PUBLIC_BASE_URL` (e.g., `https://proxy.example.com`) so generated subscription links and `update-url` headers use your custom domain.

### Option 2: Local CLI / CI Parameterized Deployment

[`scripts/deploy.mjs`](scripts/deploy.mjs) injects environment variables into `dist/proxy_router/wrangler.json` at build time so personal domains and resource IDs stay out of [`wrangler.jsonc`](wrangler.jsonc).

1. Install dependencies and create your D1 database and KV namespace:
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. Prepare your deploy env file (`.env.deploy` is ignored by `.gitignore`):
   ```bash
   cp .env.deploy.example .env.deploy
   # Edit .env.deploy with D1_DATABASE_ID, KV_NAMESPACE_ID, and optional CUSTOM_DOMAIN / PUBLIC_BASE_URL
   ```
   > In CI/CD pipelines, you can omit `.env.deploy` and pass `D1_DATABASE_ID`, `KV_NAMESPACE_ID`, `CUSTOM_DOMAIN`, `PUBLIC_BASE_URL`, and `WORKERS_DEV` directly as environment variables.
3. Apply remote D1 migrations:
   ```bash
   pnpm run db:migrate:remote
   ```
4. Set production Secrets:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. Build and deploy:
   ```bash
   pnpm run deploy
   ```

---

## Environment Variables & Secrets

### Runtime Secrets / Variables (Dashboard or `wrangler secret put` in production; `.dev.vars` locally)

| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Yes | Admin console login password |
| `ENCRYPTION_KEY` | Yes | Master key for AES-256-GCM encryption (min 16 chars, 32+ random chars recommended) |
| `SESSION_SECRET` | Yes | Signing key for session JWTs (min 16 chars, 32+ random chars recommended) |
| `PUBLIC_BASE_URL` | No | Canonical public origin (e.g. `https://proxy.example.com`) for generating subscription & `update-url` links |
| `API_TOKEN` | No | Standalone Bearer token for automation scripts (min 24 chars, distinct from `ADMIN_PASSWORD`) |
| `TRUST_CF_ACCESS` | No | Set to `true` to enable Cloudflare Access Zero Trust JWT verification |
| `CF_ACCESS_TEAM_DOMAIN` | Conditional | Cloudflare Access team domain (e.g. `your-team.cloudflareaccess.com`) |
| `CF_ACCESS_AUD` | Conditional | Cloudflare Access application AUD tag |
| `CF_ACCESS_ALLOWED_EMAILS` | No | Comma-separated email allowlist for Cloudflare Access |

### Build / Deploy Variables (`.env.deploy` locally or CI environment variables)

| Variable | Required | Description |
| --- | --- | --- |
| `D1_DATABASE_ID` | Yes (Local/CI) | D1 database ID (auto-populated during one-click deploy) |
| `KV_NAMESPACE_ID` | Yes (Local/CI) | KV namespace ID (auto-populated during one-click deploy) |
| `CUSTOM_DOMAIN` | No | Custom domain bound to the Worker (e.g. `proxy.example.com`) |
| `PUBLIC_BASE_URL` | No | Defaults to `https://$CUSTOM_DOMAIN` when `CUSTOM_DOMAIN` is set |
| `WORKERS_DEV` | No | Enable `*.workers.dev` route (`true` / `false`; defaults to `false` when `CUSTOM_DOMAIN` is set) |

---

## Local Development

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Prepare local runtime secrets (ignored by `.gitignore`):
   ```bash
   cp .dev.vars.example .dev.vars
   # Update ADMIN_PASSWORD / ENCRYPTION_KEY / SESSION_SECRET in .dev.vars
   ```
3. Apply local D1 migrations:
   ```bash
   pnpm run db:migrate:local
   ```
4. Start the full-stack local dev server (Vite + Cloudflare Workers runtime):
   ```bash
   pnpm run dev
   ```
   Open the console in your browser, sign in with `ADMIN_PASSWORD` from `.dev.vars`, and click **Import AI Presets** on the Dashboard to seed the built-in rule sets and universal starter profile.

### Common Commands

| Command | Description |
| --- | --- |
| `pnpm run dev` | Start full-stack local development server |
| `pnpm run build` | Build frontend and Worker production bundle |
| `pnpm run deploy` | Read `.env.deploy` / env vars and deploy to Cloudflare Workers |
| `pnpm run db:migrate:local` | Apply local D1 database migrations |
| `pnpm run db:migrate:remote` | Apply remote D1 database migrations |
| `pnpm run db:generate` | Generate migration SQL from Drizzle schema |
| `pnpm run typecheck` | Run full TypeScript typecheck |
| `pnpm test` | Run Vitest unit test suite |
| `pnpm run cf-typegen` | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc` |

---

## Contributing

Issues and Pull Requests are always welcome!

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow, project layout, commit conventions, and pre-submission checks.
- Report bugs or request features using the [GitHub Issue templates](.github/ISSUE_TEMPLATE/config.yml).
- Do not open public issues for security vulnerabilities—see [SECURITY.md](SECURITY.md) to report privately via GitHub Security Advisories.

---

## License

Released under the [MIT License](LICENSE).
