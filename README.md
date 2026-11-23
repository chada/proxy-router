# Proxy Router

基于 **Cloudflare Workers（全栈单部署）+ D1 + KV + Hono + React** 的代理配置生成与分流规则管理服务，参考 [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules) 的声明式多源聚合与补丁架构，初期专注支持 **Shadowrocket（小火箭）** 与 **Clash / Mihomo / OpenClash**。

## 核心特性

- **规则中心（Rule Hub）**：
  - 支持聚合多上游格式（`clash-yaml`、`list`、`domain-list-community`、`inline`），自动标准化去重与排序。
  - 支持 **Patch 精准增删**（参考 `ai-proxy-rules`），在管理后台一键追加域名或剔除误杀项（如宽泛 ASN）。
  - **KV 缓存 + 上游失败兜底 + Cron Triggers 每日自动同步**：上游 GitHub / jsDelivr 偶发超时不影响客户端拉取。
  - 对外暴露标准规则集地址：`/rules/clash/:slug.yaml`、`/rules/shadowrocket/:slug.list`。
- **节点与订阅源管理（AES-GCM 加密存储）**：
  - 机场订阅 URL 透传为 Mihomo / OpenClash `proxy-providers`（不中转机场流量、不触发 IP 封禁）。
  - 自建单节点解析支持 `vless://`、`vmess://`、`trojan://`、`ss://`、`hysteria2://`、`tuic://` 及 Clash YAML，并支持链式代理 `dialer-proxy`（机场中转落地纯净住宅 IP 访问 AI）。
- **多端配置编译器**：
  - **Clash / Mihomo & OpenClash**：支持桌面完整版、OpenClash Fake-IP 完整版与 OpenClash 精简版，自动剥离路由器无效的 `PROCESS-NAME`，内置 `sniffer` 与防污染 DNS。
  - **Shadowrocket**：自动剔除不兼容的 `DOMAIN-REGEX` / `PROCESS-NAME`、自动转换 `MATCH -> FINAL`，支持 `update-url` 一键更新、远程 `RULE-SET` 或内联展开切换、经典单代理或 `[Proxy Group]` 多策略组模式。
- **管理后台与调试器**：
  - 一键导入内置预设（含 `VPSDance/ai-proxy-rules` 的 OpenAI / Claude / Gemini / Global / CN 分组 + 局域网/国内直连/广告拦截 + 三套起步配置）。
  - 扫码导入二维码弹窗（支持 `shadowrocket://config/add/...` 与 `clash://install-config?...`）。
  - **规则命中测试器（Rule Debugger）**：输入任意域名、URL 或 IP，实时模拟客户端从上到下匹配并追踪出口策略。

---

## 本地开发

1. 安装依赖：
   ```bash
   pnpm install
   ```
2. 准备本地环境变量（已自动忽略提交）：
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
   打开浏览器访问控制台，使用 `.dev.vars` 中的 `ADMIN_PASSWORD` 登录，点击「一键导入 AI 预设」即可体验。

---

## 部署到 Cloudflare Workers

1. 创建 D1 数据库与 KV 命名空间：
   ```bash
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. 将返回的 `database_id` 与 KV `id` 填入 `wrangler.jsonc`。
3. 应用远程 D1 迁移：
   ```bash
   pnpm run db:migrate:remote
   ```
4. 配置生产环境 Secrets（切勿明文写入 `wrangler.jsonc`）：
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. 构建并部署：
   ```bash
   pnpm run deploy
   ```
6. （可选）在 Cloudflare Dashboard 为该 Worker 绑定自定义域名，便于国内设备与 OpenClash 路由器稳定拉取。
