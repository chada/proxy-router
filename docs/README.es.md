# Proxy Router

[English](../README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **Español** | [Русский](README.ru.md) | [Português](README.pt.md)

Generador de configuraciones proxy y centro de reglas de enrutamiento full-stack basado en **Cloudflare Workers + D1 + KV + Hono + React**. Inspirado en la arquitectura declarativa multi-fuente y de parches de [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules), permite orquestar reglas una sola vez y exportar suscripciones para **Clash / Mihomo, OpenClash, ShadowRocket, Surge, Loon, Quantumult X y sing-box**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## Capturas de Pantalla

### Panel de Resumen (Tema Claro)
![Panel de Resumen](screenshots/dashboard.png)

### Orquestación Multi-Cliente (Tema Oscuro)
![Orquestación de Perfiles](screenshots/profiles.png)

### Vista Previa en Vivo y Depurador de Reglas
![Vista Previa y Depurador](screenshots/inspector.png)

---

## Características Principales

### 1. Centro de Reglas (Rule Hub)
- **Agregación Multi-Fuente**: Compatible con fuentes `clash-yaml`, `list`, `domain-list-community` e `inline`, con normalización, deduplicación y ordenación automáticas.
- **Parches de Precisión**: Aplica parches `include` y `exclude` por conjunto de reglas para corregir falsos positivos o añadir dominios/CIDRs/ASNs propios.
- **Caché KV y Sincronización Cron**: Caché compilada en KV con respaldo ante fallos de origen; Cron Triggers (diario a las `04:00` UTC) sincronizan automáticamente reglas y suscripciones conservando los últimos 500 registros.
- **10 Conjuntos Predefinidos**: Importación en un clic para `VPSDance/ai-proxy-rules` (OpenAI / Anthropic / Google AI / Global / CN), redes LAN privadas, bloqueo de anuncios (`blackmatrix7 AdvertisingLite`), directo China (`blackmatrix7 China`) y un perfil inicial universal.

### 2. Nodos y Suscripciones (Cifrado AES-256-GCM)
- **Fuentes de Doble Modo**:
  - **Suscripciones (`subscription`)**: Analiza Mihomo / Clash YAML, Base64 y listas URI; soporta `proxy-providers` en Clash / OpenClash y preserva las cabeceras `Subscription-Userinfo`.
  - **Nodos Estáticos (`static`)**: Compatible con `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://`, `tuic://`, `socks5://`, `http://` y Clash YAML.
- **Proxies Encadenados y Filtrado**: Soporta `dialer-proxy` para relés, prefijos de nombre y expresiones regulares de exclusión.
- **Cifrado Fuerte**: Todas las URLs, cargas estáticas y cachés en KV se almacenan cifradas con **AES-256-GCM (HKDF v2 + AAD)**.

### 3. Perfiles Universales y Matriz de 7 Clientes
Un único perfil se compila automáticamente para los 7 clientes soportados y sus conjuntos de reglas:

| Cliente | Ruta de Suscripción | Ruta de Reglas | Capacidades y Modos |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | `desktop` / `openclash-fakeip` / `openclash-minimal`, `merged` vs `proxy-providers`, `rule-providers` vs inline, QR `clash://install-config` |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | Elimina automáticamente reglas `PROCESS-NAME`; incluye `sniffer`, filtros Fake-IP y DNS antifugas |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | Filtra tipos no soportados, convierte `MATCH -> FINAL`, soporta `update-url`, `rule-set`/inline, `simple`/`proxy-groups` y QR `shadowrocket://` + `sub://` |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | Managed-Config, `RULE-SET` remoto/inline, `inline` vs `policy-path` (`/sub/:token/surge-nodes.list`) y QR `surge:///install-config` |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | `remote-rule`/inline, `inline` vs `remote-proxy` y QR `loon://import` |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | Salidas `filter_remote`/inline y `server_remote` (`/sub/:token/qx-nodes.txt`) |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | Schemas `1.12` y `1.11`, inbounds TUN/Mixed, Source Rule-Sets y QR `sing-box://import-remote-profile` |

> **Endpoints Adicionales**:
> - `/sub/:token`: Detecta el cliente automáticamente por `User-Agent` o mediante `?format=...`.
> - `/sub/:token/nodes`: Lista universal de nodos en Base64 (añade `?plain=1` para texto plano).
> - `/rules/clash/:slug.yaml` soporta `?behavior=classical|domain|ipcidr` y `?stripProcess=1`.

### 4. Consola de Administración y Seguridad
- **Consola Multi-Idioma Moderna**: Construida con coss-ui (`@base-ui/react` + Tailwind CSS v4), con temas **Claro / Oscuro / Sistema** y **6 idiomas** (`English`, `简体中文`, `日本語`, `Español`, `Русский`, `Português`). Incluye **Panel, Centro de Reglas, Nodos y Suscripciones, Perfiles y Vista Previa y Debug** con un **Depurador de Reglas** y modal QR.
- **Defensa en Profundidad**:
  - Inicio de sesión con **HS256 JWT**, cookie HttpOnly `__Host-pr_session`, límite de intentos en KV (8 cada 15 min) y revocación global al cerrar sesión.
  - Verificación opcional con **Cloudflare Access (Zero Trust)** JWKS o `API_TOKEN` Bearer independiente.
  - Protección CSRF, validación SSRF, ocultación de URLs en logs y cabeceras de seguridad estrictas.

---

## Stack Tecnológico

- **Runtime y Almacenamiento**: Cloudflare Workers, Cloudflare D1 (Drizzle ORM), Cloudflare KV, Cron Triggers
- **Backend**: Hono, Zod v4
- **Frontend**: React 19, Vite 6 (`@cloudflare/vite-plugin`), Tailwind CSS v4, `@base-ui/react`, `lucide-react`, `qrcode`
- **Pruebas**: Vitest, TypeScript 5.8

---

## Despliegue en Cloudflare Workers

### Opción 1: Despliegue en Un Clic (Deploy to Cloudflare)

1. Haz clic en el botón **Deploy to Cloudflare** al inicio de esta página.
2. Cloudflare Workers Builds crea y vincula automáticamente la base D1 (`DB`) y el espacio KV (`RULE_CACHE`), ejecutando las migraciones remotas ([`scripts/deploy.mjs`](../scripts/deploy.mjs)).
3. En Cloudflare Dashboard → **Workers & Pages → tu Worker → Settings → Variables and Secrets**, añade estos **3 Secrets obligatorios**:
   - `ADMIN_PASSWORD`: Contraseña de administrador
   - `ENCRYPTION_KEY`: Cadena aleatoria (mín. 16 caracteres, recomendados 32+) para AES-256-GCM
   - `SESSION_SECRET`: Cadena aleatoria (mín. 16 caracteres, recomendados 32+) para firmar JWTs
4. *(Opcional)* Vincula un dominio propio en **Domains & Routes** y configura `PUBLIC_BASE_URL` (ej. `https://proxy.example.com`).

### Opción 2: CLI Local / CI Parametrizado

[`scripts/deploy.mjs`](../scripts/deploy.mjs) inyecta las variables en `dist/proxy_router/wrangler.json` al compilar, evitando exponer IDs o dominios en [`wrangler.jsonc`](../wrangler.jsonc).

1. Instala dependencias y crea D1 y KV:
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. Prepara `.env.deploy`:
   ```bash
   cp .env.deploy.example .env.deploy
   ```
3. Aplica migraciones remotas:
   ```bash
   pnpm run db:migrate:remote
   ```
4. Configura los Secrets en producción:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. Compila y despliega:
   ```bash
   pnpm run deploy
   ```

---

## Variables de Entorno y Secrets

### Secrets / Variables de Ejecución (Dashboard o `wrangler secret put`; `.dev.vars` en local)

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Sí | Contraseña de acceso al panel |
| `ENCRYPTION_KEY` | Sí | Clave maestra AES-256-GCM (mín. 16 caracteres, recomendados 32+) |
| `SESSION_SECRET` | Sí | Clave de firma para JWTs (mín. 16 caracteres, recomendados 32+) |
| `PUBLIC_BASE_URL` | No | Origen público canónico (ej. `https://proxy.example.com`) |
| `API_TOKEN` | No | Token Bearer independiente para automatización (mín. 24 caracteres) |
| `TRUST_CF_ACCESS` | No | `true` para habilitar validación Cloudflare Access Zero Trust |
| `CF_ACCESS_TEAM_DOMAIN` | Condicional | Dominio de equipo de Cloudflare Access |
| `CF_ACCESS_AUD` | Condicional | Etiqueta AUD de la aplicación en Cloudflare Access |
| `CF_ACCESS_ALLOWED_EMAILS` | No | Lista de correos permitidos separados por comas |

### Variables de Despliegue (`.env.deploy` o entorno CI)

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `D1_DATABASE_ID` | Sí (Local/CI) | ID de la base de datos D1 |
| `KV_NAMESPACE_ID` | Sí (Local/CI) | ID del espacio KV |
| `CUSTOM_DOMAIN` | No | Dominio personalizado vinculado al Worker |
| `PUBLIC_BASE_URL` | No | Por defecto `https://$CUSTOM_DOMAIN` si se define `CUSTOM_DOMAIN` |
| `WORKERS_DEV` | No | Habilitar subdominio `*.workers.dev` (`true` / `false`) |

---

## Desarrollo Local

1. Instala dependencias: `pnpm install`
2. Copia y edita `.dev.vars`: `cp .dev.vars.example .dev.vars`
3. Aplica migraciones locales: `pnpm run db:migrate:local`
4. Inicia el servidor local: `pnpm run dev`

### Comandos Comunes

| Comando | Descripción |
| --- | --- |
| `pnpm run dev` | Inicia el servidor de desarrollo full-stack |
| `pnpm run build` | Compila frontend y Worker para producción |
| `pnpm run deploy` | Despliega en Cloudflare Workers |
| `pnpm run db:migrate:local` | Aplica migraciones D1 locales |
| `pnpm run db:migrate:remote` | Aplica migraciones D1 remotas |
| `pnpm run db:generate` | Genera SQL de migración desde Drizzle |
| `pnpm run typecheck` | Ejecuta verificación de tipos TypeScript |
| `pnpm test` | Ejecuta pruebas unitarias con Vitest |
| `pnpm run cf-typegen` | Regenera `worker-configuration.d.ts` desde `wrangler.jsonc` |

---

## Contribuir

¡Los Issues y Pull Requests son bienvenidos!

- Consulta [CONTRIBUTING.md](../CONTRIBUTING.md) para ver el flujo de trabajo y las comprobaciones previas.
- Usa las [plantillas de GitHub Issues](../.github/ISSUE_TEMPLATE/config.yml) para reportar errores o sugerir mejoras.
- Para vulnerabilidades de seguridad, revisa [SECURITY.md](../SECURITY.md) y repórtalas de forma privada vía GitHub Security Advisories.

---

## Licencia

Distribuido bajo la licencia [MIT License](../LICENSE).
