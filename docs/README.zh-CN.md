# Proxy Router

[English](../README.md) | **简体中文** | [日本語](README.ja.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Português](README.pt.md)

基于 **Cloudflare Workers（全栈单部署）+ D1 + KV + Hono + React** 的代理配置生成与分流规则管理服务，参考 [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules) 的声明式多源聚合与补丁架构，支持 **Clash / Mihomo、OpenClash、ShadowRocket、Surge、Loon、Quantumult X 与 sing-box** 全端统一编排与订阅下发。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## 界面预览

### 系统总览（浅色主题）
![系统总览](screenshots/dashboard.png)

### 全端配置方案编排（深色主题）
![配置方案编排](screenshots/profiles.png)

### 在线预览与规则命中调试器
![在线预览与调试](screenshots/inspector.png)

---

## 核心特性

### 1. 规则中心（Rule Hub）
- **多上游格式聚合**：支持 `clash-yaml`、`list`、`domain-list-community` 与 `inline` 内联规则源，自动标准化、去重与排序。
- **Patch 精准微调**：支持针对单个规则集执行 `include`（追加）与 `exclude`（剔除）补丁，修正上游规则误杀或补充自定义域名。
- **KV 缓存与 Cron 自动同步**：内置 KV 编译缓存与上游请求失败兜底机制；通过 Cron Triggers（每日 UTC `04:00`）自动同步全部规则集与机场订阅，并保留最近 500 条同步日志。
- **内置 10 组预设规则集**：一键导入 `VPSDance/ai-proxy-rules`（OpenAI / Anthropic / Google AI / Global / CN）以及局域网私有地址、广告拦截（`blackmatrix7 AdvertisingLite`）、国内直连（`blackmatrix7 China`）、自定义直连/代理占位规则集与主力全端起步方案。

### 2. 节点与订阅源管理（AES-256-GCM 加密存储）
- **双模式节点源**：
  - **机场订阅（`subscription`）**：支持 Mihomo / Clash YAML、Base64 / URI 列表自动同步解析，透传为 Clash / OpenClash `proxy-providers`（不中转机场流量、不触发 IP 封禁），并在下发订阅时保留 `Subscription-Userinfo` 流量与到期信息头。
  - **自建静态节点（`static`）**：支持 `vless://`、`vmess://`、`trojan://`、`ss://`、`hysteria2://`、`tuic://`、`socks5://`、`http://` 及 Clash YAML。
- **链式代理与节点过滤**：支持 `dialer-proxy`（机场前置中转落地纯净住宅 IP 访问 AI）、节点名称前缀与正则排除规则。
- **高强度加密存储**：所有订阅源 URL、静态节点内容及 KV 缓存均使用 **AES-256-GCM（HKDF v2 + AAD）** 加密存储。

### 3. 全端统一编排与 7 端输出矩阵
一份配置方案（支持 `universal` 通用模式或指定单端模式）即可同时生成 7 类客户端配置与规则集：

| 客户端 | 订阅配置文件路径 | 规则集路径 | 特性与支持模式 |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | 支持 `desktop` / `openclash-fakeip` / `openclash-minimal`，`merged` 与 `proxy-providers` 切换，`rule-providers` 与内联切换，`clash://install-config` 扫码导入 |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | 自动剥离路由器无效的 `PROCESS-NAME`，内置 `sniffer`、Fake-IP 过滤与防污染 DNS |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | 自动过滤不兼容规则类型并转换 `MATCH -> FINAL`，支持 `update-url`、`rule-set` / 内联、`simple` / `proxy-groups` 模式，以及 `shadowrocket://config/add/...` 与独立节点 `sub://` 扫码导入 |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | 支持 Managed-Config、远程 `RULE-SET` / 内联、节点 `inline` / `policy-path`（`/sub/:token/surge-nodes.list`）与 `surge:///install-config` 扫码导入 |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | 支持 `remote-rule` / 内联、节点 `inline` / `remote-proxy` 与 `loon://import` 扫码导入 |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | 支持 `filter_remote` / 内联与 `server_remote`（`/sub/:token/qx-nodes.txt`）输出 |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | 支持 `1.12` 与 `1.11` schema、TUN / Mixed 入站、Source Rule-Set、`sing-box://import-remote-profile` 扫码导入 |

> **附加端点**：
> - `/sub/:token`：支持根据客户端 `User-Agent` 自动识别目标客户端，也可通过 `?format=...` 显式指定格式。
> - `/sub/:token/nodes`：通用 Base64 节点列表订阅（追加 `?plain=1` 可输出明文）。
> - `/rules/clash/:slug.yaml` 支持 `?behavior=classical|domain|ipcidr` 与 `?stripProcess=1`。

### 4. 管理后台与安全架构
- **多语言现代化控制台**：基于 coss-ui（`@base-ui/react` + Tailwind CSS v4），支持 **浅色 / 深色 / 跟随系统** 主题切换及 **6 种界面语言**（`English`、`简体中文`、`日本語`、`Español`、`Русский`、`Português`，默认根据浏览器自动识别并以英文为主语言）；提供 **总览、规则中心、节点与订阅、配置方案、预览与调试** 五大模块，内置**规则命中测试器（Rule Debugger）**与扫码导入弹窗。
- **纵深安全防护**：
  - 管理员密码登录采用 **HS256 JWT** 与 `__Host-pr_session` HttpOnly Cookie，内置 KV 登录失败限流（15 分钟 8 次）与登出全会话吊销。
  - 可选集成 **Cloudflare Access（Zero Trust）** JWKS 校验，或配置高熵独立 `API_TOKEN` 进行 Bearer API 调用。
  - 默认启用同源 CSRF 校验、SSRF 防护（拦截私网/回环/CGNAT/云元数据/Fake-IP/自身源）、错误日志 URL 脱敏及严格安全响应头。

---

## 技术栈

- **运行时与存储**：Cloudflare Workers、Cloudflare D1（Drizzle ORM）、Cloudflare KV、Cron Triggers
- **后端框架**：Hono、Zod v4
- **前端界面**：React 19、Vite 6（`@cloudflare/vite-plugin`）、Tailwind CSS v4、`@base-ui/react`、`lucide-react`、`qrcode`
- **测试工具**：Vitest、TypeScript 5.8

---

## 部署到 Cloudflare Workers

### 方式一：一键部署（Deploy to Cloudflare）

1. 点击页面顶部的 **Deploy to Cloudflare** 按钮。
2. Cloudflare Workers Builds 会自动创建并绑定 D1 数据库（`DB`）与 KV 命名空间（`RULE_CACHE`），并在构建部署阶段自动执行远程 D1 迁移（[`scripts/deploy.mjs`](../scripts/deploy.mjs) 在 `WORKERS_CI=1` 环境下自动执行 `migrate-remote`）。
3. 部署完成后，进入 Cloudflare Dashboard → **Workers & Pages → 你的 Worker → Settings → Variables and Secrets**，添加以下 **3 个必填 Secret**（均为加密 Secret 类型）：
   - `ADMIN_PASSWORD`：管理后台登录密码
   - `ENCRYPTION_KEY`：随机字符串（至少 16 位，推荐 32+ 位），用于 AES-256-GCM 加密存储节点与缓存
   - `SESSION_SECRET`：随机字符串（至少 16 位，推荐 32+ 位），用于签发管理会话 JWT
4. （可选）在 Worker 的 **Domains & Routes** 中绑定自定义域名，并在 Variables 中配置对应的 `PUBLIC_BASE_URL`（如 `https://proxy.example.com`），确保生成的订阅链接与 `update-url` 使用你的自定义域名。

### 方式二：本地 CLI / CI 变量化部署

项目通过 [`scripts/deploy.mjs`](../scripts/deploy.mjs) 读取变量并在构建阶段注入 `dist/proxy_router/wrangler.json`，避免将个人域名和资源 ID 硬编码进 [`wrangler.jsonc`](../wrangler.jsonc)。

1. 安装依赖并创建 D1 数据库与 KV 命名空间：
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. 准备部署环境变量文件（`.env.deploy` 已被 `.gitignore` 忽略）：
   ```bash
   cp .env.deploy.example .env.deploy
   # 编辑 .env.deploy，填入 D1_DATABASE_ID、KV_NAMESPACE_ID 以及可选的 CUSTOM_DOMAIN / PUBLIC_BASE_URL
   ```
   > 在 CI/CD 环境中，也可以不创建 `.env.deploy`，直接通过环境变量传入 `D1_DATABASE_ID`、`KV_NAMESPACE_ID`、`CUSTOM_DOMAIN`、`PUBLIC_BASE_URL`、`WORKERS_DEV`。
3. 应用远程 D1 迁移：
   ```bash
   pnpm run db:migrate:remote
   ```
4. 配置生产环境 Secrets：
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. 构建并部署：
   ```bash
   pnpm run deploy
   ```

---

## 环境变量与 Secrets 说明

### 运行时 Secrets / 环境变量（生产环境通过 Dashboard 或 `wrangler secret put` 配置，本地开发写入 `.dev.vars`）

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 是 | 管理后台登录密码 |
| `ENCRYPTION_KEY` | 是 | AES-256-GCM 加密主密钥（至少 16 位，建议 32+ 位随机字符） |
| `SESSION_SECRET` | 是 | 会话 JWT 签名密钥（至少 16 位，建议 32+ 位随机字符） |
| `PUBLIC_BASE_URL` | 否 | 规范公开源地址（例如 `https://proxy.example.com`），用于 `ShadowRocket` `update-url` 等链接生成 |
| `API_TOKEN` | 否 | 自动化脚本使用的独立 Bearer Token（需至少 24 位，不与 `ADMIN_PASSWORD` 复用） |
| `TRUST_CF_ACCESS` | 否 | 设为 `true` 时启用 Cloudflare Access Zero Trust 校验 |
| `CF_ACCESS_TEAM_DOMAIN` | 条件必填 | Cloudflare Access 团队域名（如 `your-team.cloudflareaccess.com`） |
| `CF_ACCESS_AUD` | 条件必填 | Cloudflare Access 应用 AUD Tag |
| `CF_ACCESS_ALLOWED_EMAILS` | 否 | 允许访问的邮箱白名单（逗号分隔） |

### 部署期变量（本地写入 `.env.deploy` 或通过 CI 环境变量传入）

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `D1_DATABASE_ID` | 是（本地/CI） | D1 数据库 ID（一键部署时由 Cloudflare 自动填入 `wrangler.jsonc`） |
| `KV_NAMESPACE_ID` | 是（本地/CI） | KV 命名空间 ID（一键部署时由 Cloudflare 自动填入 `wrangler.jsonc`） |
| `CUSTOM_DOMAIN` | 否 | 绑定到 Worker 的自定义域名（如 `proxy.example.com`） |
| `PUBLIC_BASE_URL` | 否 | 若配置了 `CUSTOM_DOMAIN` 且未单独指定，默认自动推导为 `https://$CUSTOM_DOMAIN` |
| `WORKERS_DEV` | 否 | 是否启用 `*.workers.dev` 子域（`true` / `false`，配置 `CUSTOM_DOMAIN` 时默认 `false`） |

---

## 本地开发

1. 安装依赖：
   ```bash
   pnpm install
   ```
2. 准备本地运行变量（已被 `.gitignore` 忽略）：
   ```bash
   cp .dev.vars.example .dev.vars
   # 修改 .dev.vars 中的 ADMIN_PASSWORD / ENCRYPTION_KEY / SESSION_SECRET
   ```
3. 应用本地 D1 数据库迁移：
   ```bash
   pnpm run db:migrate:local
   ```
4. 启动本地全栈开发服务器（Vite + Cloudflare Workers 运行时）：
   ```bash
   pnpm run dev
   ```
   打开浏览器访问控制台，使用 `.dev.vars` 中的 `ADMIN_PASSWORD` 登录，在总览页点击「导入 AI 预设」即可初始化内置规则集与全端起步配置方案。

### 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm run dev` | 启动本地全栈开发服务 |
| `pnpm run build` | 构建前端与 Worker 生产包 |
| `pnpm run deploy` | 读取 `.env.deploy` / 环境变量并部署到 Cloudflare Workers |
| `pnpm run db:migrate:local` | 应用本地 D1 数据库迁移 |
| `pnpm run db:migrate:remote` | 应用远程 D1 数据库迁移 |
| `pnpm run db:generate` | 根据 Drizzle schema 生成迁移 SQL |
| `pnpm run typecheck` | 运行全项目 TypeScript 类型检查 |
| `pnpm test` | 运行 Vitest 单元测试 |
| `pnpm run cf-typegen` | 根据 `wrangler.jsonc` 重新生成 `worker-configuration.d.ts` |

---

## 参与贡献

欢迎提交 Issue 与 Pull Request 改进本项目！

- 贡献流程、目录结构、提交规范与提交前检查清单请阅读 [CONTRIBUTING.md](../CONTRIBUTING.md)。
- 提交 Bug 或功能建议可使用项目内置的 [GitHub Issue 模板](../.github/ISSUE_TEMPLATE/config.yml)。
- 如发现安全漏洞，请勿公开创建 Issue，请参阅 [SECURITY.md](../SECURITY.md) 通过 GitHub Security Advisories 私密报告。

---

## 开源协议

本项目基于 [MIT License](../LICENSE) 开源。
