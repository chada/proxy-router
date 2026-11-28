# Proxy Router

[English](../README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [Español](README.es.md) | [Русский](README.ru.md) | **Português**

Gerador de configurações proxy e central de regras de roteamento full-stack construído sobre **Cloudflare Workers + D1 + KV + Hono + React**. Inspirado na arquitetura declarativa multi-fonte e de patches do [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules), permite orquestrar regras uma única vez e distribuir assinaturas para **Clash / Mihomo, OpenClash, ShadowRocket, Surge, Loon, Quantumult X e sing-box**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## Capturas de Tela

### Visão Geral (Tema Claro)
![Visão Geral](screenshots/dashboard.png)

### Orquestração Multi-Cliente (Tema Escuro)
![Orquestração de Perfis](screenshots/profiles.png)

### Prévia ao Vivo e Depurador de Regras
![Prévia e Depurador](screenshots/inspector.png)

---

## Principais Recursos

### 1. Central de Regras (Rule Hub)
- **Agregação Multi-Fonte**: Suporta fontes `clash-yaml`, `list`, `domain-list-community` e `inline` com normalização, deduplicação e ordenação automáticas.
- **Patches Precisos**: Aplique patches `include` e `exclude` por conjunto de regras para corrigir falsos positivos ou adicionar domínios/CIDRs/ASNs próprios.
- **Cache KV e Sincronização via Cron**: Cache compilado no KV com fallback em falhas; Cron Triggers (diariamente às `04:00` UTC) sincronizam regras e assinaturas automaticamente mantendo os últimos 500 logs.
- **10 Conjuntos Predefinidos**: Importação em um clique para `VPSDance/ai-proxy-rules` (OpenAI / Anthropic / Google AI / Global / CN), redes LAN privadas, bloqueio de anúncios (`blackmatrix7 AdvertisingLite`), direto China (`blackmatrix7 China`) e perfil inicial universal.

### 2. Nós e Assinaturas (Criptografia AES-256-GCM)
- **Fontes em Modo Duplo**:
  - **Assinaturas (`subscription`)**: Analisa Mihomo / Clash YAML, Base64 e listas URI; suporta `proxy-providers` no Clash / OpenClash e preserva cabeçalhos `Subscription-Userinfo`.
  - **Nós Estáticos (`static`)**: Suporta `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://`, `tuic://`, `socks5://`, `http://` e Clash YAML.
- **Proxies Encadeados e Filtragem**: Suporta `dialer-proxy` para relés, prefixos de nomes e regex de exclusão.
- **Criptografia Forte**: Todas as URLs, payloads estáticos e caches no KV são armazenados criptografados com **AES-256-GCM (HKDF v2 + AAD)**.

### 3. Perfis Universais e Matriz de 7 Clientes
Um único perfil é compilado automaticamente para todos os 7 clientes e seus conjuntos de regras:

| Cliente | Caminho da Assinatura | Caminho das Regras | Recursos e Modos |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | `desktop` / `openclash-fakeip` / `openclash-minimal`, `merged` vs `proxy-providers`, `rule-providers` vs inline, QR `clash://install-config` |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | Remove `PROCESS-NAME` automaticamente; inclui `sniffer`, filtros Fake-IP e DNS antivazamento |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | Filtra tipos não suportados, converte `MATCH -> FINAL`, suporta `update-url`, `rule-set`/inline, `simple`/`proxy-groups` e QR `shadowrocket://` + `sub://` |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | Managed-Config, `RULE-SET` remoto/inline, `inline` vs `policy-path` (`/sub/:token/surge-nodes.list`) e QR `surge:///install-config` |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | `remote-rule`/inline, `inline` vs `remote-proxy` e QR `loon://import` |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | Saídas `filter_remote`/inline e `server_remote` (`/sub/:token/qx-nodes.txt`) |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | Schemas `1.12` e `1.11`, inbounds TUN/Mixed, Source Rule-Sets e QR `sing-box://import-remote-profile` |

> **Endpoints Adicionais**:
> - `/sub/:token`: Detecta o cliente via `User-Agent` ou via `?format=...`.
> - `/sub/:token/nodes`: Lista universal de nós em Base64 (`?plain=1` para texto puro).
> - `/rules/clash/:slug.yaml` suporta `?behavior=classical|domain|ipcidr` e `?stripProcess=1`.

### 4. Console Administrativo e Segurança
- **Console Multi-Idioma Moderno**: Baseado em coss-ui (`@base-ui/react` + Tailwind CSS v4), com temas **Claro / Escuro / Sistema** e **6 idiomas** (`English`, `简体中文`, `日本語`, `Español`, `Русский`, `Português`). Inclui **Painel, Central de Regras, Nós e Assinaturas, Perfis e Prévia e Debug** com **Depurador de Regras** e modal QR.
- **Defesa em Profundidade**:
  - Login com **HS256 JWT**, cookie HttpOnly `__Host-pr_session`, limite de tentativas no KV (8 a cada 15 min) e revogação global ao sair.
  - Verificação opcional via **Cloudflare Access (Zero Trust)** JWKS ou `API_TOKEN` Bearer dedicado.
  - Proteção CSRF, validação SSRF, redação de URLs em logs e cabeçalhos de segurança rígidos.

---

## Stack Tecnológica

- **Runtime e Armazenamento**: Cloudflare Workers, Cloudflare D1 (Drizzle ORM), Cloudflare KV, Cron Triggers
- **Backend**: Hono, Zod v4
- **Frontend**: React 19, Vite 6 (`@cloudflare/vite-plugin`), Tailwind CSS v4, `@base-ui/react`, `lucide-react`, `qrcode`
- **Testes**: Vitest, TypeScript 5.8

---

## Implantação no Cloudflare Workers

### Opção 1: Implantação em Um Clique (Deploy to Cloudflare)

1. Clique no botão **Deploy to Cloudflare** no topo desta página.
2. O Cloudflare Workers Builds cria e vincula automaticamente o D1 (`DB`) e o KV (`RULE_CACHE`), aplicando as migrações remotas ([`scripts/deploy.mjs`](../scripts/deploy.mjs)).
3. No Cloudflare Dashboard → **Workers & Pages → seu Worker → Settings → Variables and Secrets**, adicione os **3 Secrets obrigatórios**:
   - `ADMIN_PASSWORD`: Senha do console administrativo
   - `ENCRYPTION_KEY`: String aleatória (mín. 16 caracteres, 32+ recomendados) para AES-256-GCM
   - `SESSION_SECRET`: String aleatória (mín. 16 caracteres, 32+ recomendados) para assinatura JWT
4. *(Opcional)* Vincule um domínio próprio em **Domains & Routes** e defina `PUBLIC_BASE_URL` (ex. `https://proxy.example.com`).

### Opção 2: CLI Local / CI Parametrizado

[`scripts/deploy.mjs`](../scripts/deploy.mjs) injeta variáveis no `dist/proxy_router/wrangler.json` durante o build, mantendo IDs e domínios fora de [`wrangler.jsonc`](../wrangler.jsonc).

1. Instale dependências e crie D1 e KV:
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. Prepare o `.env.deploy`:
   ```bash
   cp .env.deploy.example .env.deploy
   ```
3. Aplique migrações remotas:
   ```bash
   pnpm run db:migrate:remote
   ```
4. Configure os Secrets de produção:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. Compile e implante:
   ```bash
   pnpm run deploy
   ```

---

## Variáveis de Ambiente e Secrets

### Secrets / Variáveis de Execução (Dashboard ou `wrangler secret put`; `.dev.vars` local)

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Sim | Senha do console administrativo |
| `ENCRYPTION_KEY` | Sim | Chave mestra AES-256-GCM (mín. 16 caracteres, 32+ recomendados) |
| `SESSION_SECRET` | Sim | Chave de assinatura JWT (mín. 16 caracteres, 32+ recomendados) |
| `PUBLIC_BASE_URL` | Não | Origem pública canônica (ex. `https://proxy.example.com`) |
| `API_TOKEN` | Não | Token Bearer independente para automação (mín. 24 caracteres) |
| `TRUST_CF_ACCESS` | Não | `true` para habilitar verificação Cloudflare Access Zero Trust |
| `CF_ACCESS_TEAM_DOMAIN` | Condicional | Domínio da equipe no Cloudflare Access |
| `CF_ACCESS_AUD` | Condicional | Tag AUD da aplicação no Cloudflare Access |
| `CF_ACCESS_ALLOWED_EMAILS` | Não | Lista de e-mails permitidos separados por vírgula |

### Variáveis de Implantação (`.env.deploy` ou ambiente CI)

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `D1_DATABASE_ID` | Sim (Local/CI) | ID do banco de dados D1 |
| `KV_NAMESPACE_ID` | Sim (Local/CI) | ID do namespace KV |
| `CUSTOM_DOMAIN` | Não | Domínio personalizado vinculado ao Worker |
| `PUBLIC_BASE_URL` | Não | Padrão `https://$CUSTOM_DOMAIN` quando `CUSTOM_DOMAIN` é definido |
| `WORKERS_DEV` | Não | Habilitar subdomínio `*.workers.dev` (`true` / `false`) |

---

## Desenvolvimento Local

1. Instale dependências: `pnpm install`
2. Copie e edite `.dev.vars`: `cp .dev.vars.example .dev.vars`
3. Aplique migrações locais: `pnpm run db:migrate:local`
4. Inicie o servidor local: `pnpm run dev`

### Comandos Comuns

| Comando | Descrição |
| --- | --- |
| `pnpm run dev` | Inicia o servidor de desenvolvimento full-stack |
| `pnpm run build` | Compila frontend e Worker para produção |
| `pnpm run deploy` | Implanta no Cloudflare Workers |
| `pnpm run db:migrate:local` | Aplica migrações D1 locais |
| `pnpm run db:migrate:remote` | Aplica migrações D1 remotas |
| `pnpm run db:generate` | Gera SQL de migração a partir do Drizzle |
| `pnpm run typecheck` | Executa verificação de tipos TypeScript |
| `pnpm test` | Executa testes unitários com Vitest |
| `pnpm run cf-typegen` | Regenera `worker-configuration.d.ts` a partir do `wrangler.jsonc` |

---

## Contribuindo

Issues e Pull Requests são muito bem-vindos!

- Leia [CONTRIBUTING.md](../CONTRIBUTING.md) para ver o fluxo de desenvolvimento e verificações.
- Use os [modelos de Issue do GitHub](../.github/ISSUE_TEMPLATE/config.yml) para relatar bugs ou sugerir recursos.
- Para vulnerabilidades de segurança, siga [SECURITY.md](../SECURITY.md) e reporte em privado via GitHub Security Advisories.

---

## Licença

Distribuído sob a [MIT License](../LICENSE).
