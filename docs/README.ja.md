# Proxy Router

[English](../README.md) | [简体中文](README.zh-CN.md) | **日本語** | [Español](README.es.md) | [Русский](README.ru.md) | [Português](README.pt.md)

**Cloudflare Workers + D1 + KV + Hono + React** 上に構築されたフルスタックのプロキシ設定生成・ルーティングルール管理ハブです。[VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules) の宣言的マルチソース集約とパッチ設計を参考に、**Clash / Mihomo、OpenClash、ShadowRocket、Surge、Loon、Quantumult X、sing-box** 向けの購読設定を一元管理・配信できます。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## スクリーンショット

### ダッシュボード（ライトテーマ）
![ダッシュボード](screenshots/dashboard.png)

### マルチクライアントプロファイル編成（ダークテーマ）
![プロファイル編成](screenshots/profiles.png)

### リアルタイム設定プレビュー＆ルール一致デバッガ
![プレビュー＆デバッガ](screenshots/inspector.png)

---

## 主な機能

### 1. ルールハブ（Rule Hub）
- **複数上流ソースの集約**：`clash-yaml`、`list`、`domain-list-community`、`inline` 形式に対応し、自動正規化・重複排除・ソートを実行します。
- **精密パッチ（Patch）**：ルールセット単位で `include`（追加）および `exclude`（除外）パッチを適用し、誤検知の修正や独自ドメインの追加が可能です。
- **KV キャッシュと Cron 自動同期**：KV コンパイルキャッシュと取得失敗時のフォールバックを内蔵。Cron Triggers（毎日 UTC `04:00`）により全ルールと購読を自動同期し、直近 500 件の同期ログを保持します。
- **10 種のプリセットルールセット**：`VPSDance/ai-proxy-rules`（OpenAI / Anthropic / Google AI / Global / CN）、LAN/プライベートアドレス、広告ブロック（`blackmatrix7 AdvertisingLite`）、中国直結（`blackmatrix7 China`）、カスタム直結/プロキシ用セット、および汎用スタータープロファイルをワンクリックで導入できます。

### 2. プロキシ・購読管理（AES-256-GCM 暗号化保存）
- **デュアルモードのソース管理**：
  - **購読（`subscription`）**：Mihomo / Clash YAML、Base64、平文 URI リストを自動解析。Clash / OpenClash 向け `proxy-providers` パススルーに対応し、`Subscription-Userinfo` ヘッダを保持します。
  - **静的ノード（`static`）**：`vless://`、`vmess://`、`trojan://`、`ss://`、`hysteria2://`、`tuic://`、`socks5://`、`http://` および Clash YAML に対応。
- **チェーンプロキシとノードフィルタ**：`dialer-proxy` 中継、ノード名プレフィックス、除外正規表現をサポートします。
- **強固な暗号化**：すべての購読 URL、静的ノード内容、KV キャッシュを **AES-256-GCM（HKDF v2 + AAD）** で暗号化保存します。

### 3. 全端末統合編成＆7 クライアント出力マトリクス
1 つのプロファイルから 7 種類のクライアント向け設定とルールセットを同時に生成します：

| クライアント | 購読設定パス | ルールセットパス | 主な機能・モード |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | `desktop` / `openclash-fakeip` / `openclash-minimal`、`merged` / `proxy-providers`、`rule-providers` / インライン、`clash://install-config` QR インポート |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | ルーターで無効な `PROCESS-NAME` を自動除外、`sniffer`・Fake-IP フィルタ・リーク防止 DNS を内蔵 |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | 非対応ルール除外、`MATCH -> FINAL` 変換、`update-url`、`rule-set`/インライン、`simple`/`proxy-groups`、`shadowrocket://config/add/...` および `sub://` QR インポート |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | Managed-Config、リモート `RULE-SET`/インライン、`inline` / `policy-path`（`/sub/:token/surge-nodes.list`）、`surge:///install-config` QR インポート |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | `remote-rule`/インライン、`inline` / `remote-proxy`、`loon://import` QR インポート |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | `filter_remote`/インライン、`server_remote`（`/sub/:token/qx-nodes.txt`）出力 |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | `1.12` / `1.11` スキーマ、TUN / Mixed インバウンド、Source Rule-Set、`sing-box://import-remote-profile` QR インポート |

> **追加エンドポイント**：
> - `/sub/:token`：`User-Agent` からクライアントを自動判別（`?format=...` で明示指定も可能）。
> - `/sub/:token/nodes`：汎用 Base64 ノードリスト（`?plain=1` で平文出力）。
> - `/rules/clash/:slug.yaml` は `?behavior=classical|domain|ipcidr` および `?stripProcess=1` に対応。

### 4. 管理コンソール＆セキュリティ設計
- **多言語対応モダンコンソール**：coss-ui（`@base-ui/react` + Tailwind CSS v4）採用。**ライト / ダーク / システム** テーマと **6 言語**（`English`、`简体中文`、`日本語`、`Español`、`Русский`、`Português`）に対応し、**ダッシュボード、ルールハブ、プロキシ・購読、プロファイル、プレビュー・デバッグ** を備えています。
- **多層防御セキュリティ**：
  - 管理者認証は **HS256 JWT** と `__Host-pr_session` HttpOnly Cookie、KV ベースの試行回数制限（15 分で 8 回）、ログアウト時の全セッション失効を実装。
  - オプションで **Cloudflare Access（Zero Trust）** JWKS 検証や自動化用 `API_TOKEN` Bearer 認証に対応。
  - 同一オリジン CSRF 検証、SSRF 対策、エラーログの URL マスク、厳格なセキュリティヘッダを標準有効化。

---

## 技術スタック

- **ランタイム・ストレージ**：Cloudflare Workers、Cloudflare D1（Drizzle ORM）、Cloudflare KV、Cron Triggers
- **バックエンド**：Hono、Zod v4
- **フロントエンド**：React 19、Vite 6（`@cloudflare/vite-plugin`）、Tailwind CSS v4、`@base-ui/react`、`lucide-react`、`qrcode`
- **テスト・開発**：Vitest、TypeScript 5.8

---

## Cloudflare Workers へのデプロイ

### 方法 1：ワンクリックデプロイ（Deploy to Cloudflare）

1. ページ上部の **Deploy to Cloudflare** ボタンをクリックします。
2. Cloudflare Workers Builds が自動で D1 データベース（`DB`）と KV ネームスペース（`RULE_CACHE`）を作成・バインドし、ビルド時にリモート D1 マイグレーションを実行します（[`scripts/deploy.mjs`](../scripts/deploy.mjs)）。
3. デプロイ後、Cloudflare Dashboard → **Workers & Pages → 対象 Worker → Settings → Variables and Secrets** に以下の **必須 Secret 3 つ** を追加してください：
   - `ADMIN_PASSWORD`：管理コンソールログインパスワード
   - `ENCRYPTION_KEY`：AES-256-GCM 暗号化キー（16 文字以上、32 文字以上推奨）
   - `SESSION_SECRET`：セッション JWT 署名キー（16 文字以上、32 文字以上推奨）
4. *（任意）* **Domains & Routes** で独自ドメインを設定し、`PUBLIC_BASE_URL`（例：`https://proxy.example.com`）を設定すると購読リンクに反映されます。

### 方法 2：ローカル CLI / CI パラメータデプロイ

[`scripts/deploy.mjs`](../scripts/deploy.mjs) がビルド時に環境変数を読み込み `dist/proxy_router/wrangler.json` に注入するため、[`wrangler.jsonc`](../wrangler.jsonc) に個人情報をハードコードせずに済みます。

1. 依存関係のインストールと D1 / KV の作成：
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. デプロイ用環境変数ファイルを準備（`.env.deploy` は `.gitignore` 対象）：
   ```bash
   cp .env.deploy.example .env.deploy
   # .env.deploy に D1_DATABASE_ID、KV_NAMESPACE_ID、任意の CUSTOM_DOMAIN / PUBLIC_BASE_URL を記入
   ```
3. リモート D1 マイグレーションの適用：
   ```bash
   pnpm run db:migrate:remote
   ```
4. 本番 Secret の登録：
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. ビルド＆デプロイ：
   ```bash
   pnpm run deploy
   ```

---

## 環境変数と Secrets

### ランタイム Secrets / 変数（本番は Dashboard / `wrangler secret put`、ローカルは `.dev.vars`）

| 変数名 | 必須 | 説明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | はい | 管理画面のログインパスワード |
| `ENCRYPTION_KEY` | はい | AES-256-GCM マスターキー（16 文字以上、32 文字以上推奨） |
| `SESSION_SECRET` | はい | JWT 署名キー（16 文字以上、32 文字以上推奨） |
| `PUBLIC_BASE_URL` | いいえ | 公開ベース URL（例：`https://proxy.example.com`） |
| `API_TOKEN` | いいえ | 自動化スクリプト用 Bearer トークン（24 文字以上） |
| `TRUST_CF_ACCESS` | いいえ | `true` で Cloudflare Access Zero Trust 検証を有効化 |
| `CF_ACCESS_TEAM_DOMAIN` | 条件付き | Cloudflare Access チームドメイン |
| `CF_ACCESS_AUD` | 条件付き | Cloudflare Access アプリ AUD タグ |
| `CF_ACCESS_ALLOWED_EMAILS` | いいえ | 許可メールアドレス一覧（カンマ区切り） |

### デプロイ時変数（`.env.deploy` または CI 環境変数）

| 変数名 | 必須 | 説明 |
| --- | --- | --- |
| `D1_DATABASE_ID` | はい（ローカル/CI） | D1 データベース ID |
| `KV_NAMESPACE_ID` | はい（ローカル/CI） | KV ネームスペース ID |
| `CUSTOM_DOMAIN` | いいえ | バインドする独自ドメイン |
| `PUBLIC_BASE_URL` | いいえ | `CUSTOM_DOMAIN` 指定時はデフォルトで `https://$CUSTOM_DOMAIN` |
| `WORKERS_DEV` | いいえ | `*.workers.dev` の有効化（`true` / `false`） |

---

## ローカル開発

1. 依存関係をインストール：
   ```bash
   pnpm install
   ```
2. ローカル環境変数を準備：
   ```bash
   cp .dev.vars.example .dev.vars
   # .dev.vars 内の ADMIN_PASSWORD / ENCRYPTION_KEY / SESSION_SECRET を編集
   ```
3. ローカル D1 マイグレーションを実行：
   ```bash
   pnpm run db:migrate:local
   ```
4. フルスタックローカル開発サーバーを起動：
   ```bash
   pnpm run dev
   ```
   ブラウザで開いて `.dev.vars` の `ADMIN_PASSWORD` でログインし、概要ページの「AI プリセットを導入」をクリックしてください。

### 主なコマンド

| コマンド | 説明 |
| --- | --- |
| `pnpm run dev` | ローカル開発サーバーを起動 |
| `pnpm run build` | フロントエンド＆Worker 本番ビルド |
| `pnpm run deploy` | `.env.deploy` / 環境変数を読み込んで Cloudflare Workers へデプロイ |
| `pnpm run db:migrate:local` | ローカル D1 マイグレーション適用 |
| `pnpm run db:migrate:remote` | リモート D1 マイグレーション適用 |
| `pnpm run db:generate` | Drizzle スキーマからマイグレーション SQL を生成 |
| `pnpm run typecheck` | TypeScript 型チェックを実行 |
| `pnpm test` | Vitest ユニットテストを実行 |
| `pnpm run cf-typegen` | `wrangler.jsonc` から `worker-configuration.d.ts` を再生成 |

---

## コントリビュート

Issue や Pull Request による貢献を歓迎します！

- 開発手順や規約については [CONTRIBUTING.md](../CONTRIBUTING.md) をご覧ください。
- バグ報告や機能提案には [GitHub Issue テンプレート](../.github/ISSUE_TEMPLATE/config.yml) をご利用ください。
- セキュリティ脆弱性は公開 Issue ではなく、[SECURITY.md](../SECURITY.md) に従い GitHub Security Advisories から非公開で報告してください。

---

## ライセンス

[MIT License](../LICENSE) の下で公開されています。
