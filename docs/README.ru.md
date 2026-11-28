# Proxy Router

[English](../README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [Español](README.es.md) | **Русский** | [Português](README.pt.md)

Полнофункциональный генератор конфигураций прокси и центр правил маршрутизации на базе **Cloudflare Workers + D1 + KV + Hono + React**. Вдохновлён декларативной архитектурой агрегации источников и патчей [VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules) и позволяет управлять правилами один раз, выдавая подписки для **Clash / Mihomo, OpenClash, ShadowRocket, Surge, Loon, Quantumult X и sing-box**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chada/proxy-router)

---

## Скриншоты

### Обзор системы (Светлая тема)
![Обзор системы](screenshots/dashboard.png)

### Мультиклиентная оркестрация профилей (Тёмная тема)
![Оркестрация профилей](screenshots/profiles.png)

### Предпросмотр конфига и отладчик правил
![Предпросмотр и отладчик](screenshots/inspector.png)

---

## Основные возможности

### 1. Центр правил (Rule Hub)
- **Агрегация нескольких источников**: Поддержка `clash-yaml`, `list`, `domain-list-community` и `inline` с автоматической нормализацией, дедупликацией и сортировкой.
- **Точечные патчи**: Патчи `include` и `exclude` для каждого набора правил позволяют исправлять ложные срабатывания или добавлять свои домены/CIDR/ASN.
- **Кэш KV и Cron-синхронизация**: Встроенный кэш в KV с резервным использованием при сбоях; Cron Triggers (ежедневно в `04:00` UTC) синхронизируют все правила и подписки, храня 500 последних логов.
- **10 встроенных пресетов**: Импорт в один клик для `VPSDance/ai-proxy-rules` (OpenAI / Anthropic / Google AI / Global / CN), локальных подсетей, блокировки рекламы (`blackmatrix7 AdvertisingLite`), прямых маршрутов CN (`blackmatrix7 China`) и стартового профиля.

### 2. Узлы и подписки (Шифрование AES-256-GCM)
- **Два режима источников**:
  - **Подписки (`subscription`)**: Парсинг Mihomo / Clash YAML, Base64 и списков URI; поддержка `proxy-providers` для Clash / OpenClash и сохранение заголовка `Subscription-Userinfo`.
  - **Статические узлы (`static`)**: Поддержка `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://`, `tuic://`, `socks5://`, `http://` и Clash YAML.
- **Цепочки прокси и фильтрация**: Поддержка `dialer-proxy`, префиксов имён узлов и regex-фильтров исключения.
- **Надёжное шифрование**: Все URL подписок, статические узлы и кэш KV шифруются с помощью **AES-256-GCM (HKDF v2 + AAD)**.

### 3. Универсальные профили и матрица из 7 клиентов
Один профиль автоматически компилируется во все 7 клиентских форматов и эндпоинты наборов правил:

| Клиент | Путь подписки | Путь набора правил | Возможности и режимы |
| --- | --- | --- | --- |
| **Clash / Mihomo** | `/sub/:token/clash.yaml` | `/rules/clash/:slug.yaml` | `desktop` / `openclash-fakeip` / `openclash-minimal`, `merged` / `proxy-providers`, `rule-providers` / inline, QR `clash://install-config` |
| **OpenClash** | `/sub/:token/openclash.yaml` | `/rules/clash/:slug.yaml?stripProcess=1` | Удаление `PROCESS-NAME`, встроенный `sniffer`, фильтры Fake-IP и DNS от утечек |
| **ShadowRocket** | `/sub/:token/shadowrocket.conf` | `/rules/shadowrocket/:slug.list` | Фильтрация неподдерживаемых правил, `MATCH -> FINAL`, `update-url`, `rule-set`/inline, `simple`/`proxy-groups`, QR `shadowrocket://` и `sub://` |
| **Surge** | `/sub/:token/surge.conf` | `/rules/surge/:slug.list` | Managed-Config, удалённый `RULE-SET`/inline, `inline` / `policy-path` (`/sub/:token/surge-nodes.list`), QR `surge:///install-config` |
| **Loon** | `/sub/:token/loon.conf` | `/rules/loon/:slug.list` | `remote-rule`/inline, `inline` / `remote-proxy`, QR `loon://import` |
| **Quantumult X** | `/sub/:token/qx.conf` | `/rules/qx/:slug.list` | Вывод `filter_remote`/inline и `server_remote` (`/sub/:token/qx-nodes.txt`) |
| **sing-box** | `/sub/:token/sing-box.json` | `/rules/sing-box/:slug.json` | Схемы `1.12` и `1.11`, TUN / Mixed, Source Rule-Set и QR `sing-box://import-remote-profile` |

> **Дополнительные эндпоинты**:
> - `/sub/:token`: Автоопределение клиента по `User-Agent` или через `?format=...`.
> - `/sub/:token/nodes`: Универсальный список узлов в Base64 (`?plain=1` для открытого текста).
> - `/rules/clash/:slug.yaml` поддерживает `?behavior=classical|domain|ipcidr` и `?stripProcess=1`.

### 4. Панель управления и безопасность
- **Современная мультиязычная консоль**: На базе coss-ui (`@base-ui/react` + Tailwind CSS v4) со **Светлой / Тёмной / Системной** темами и **6 языками интерфейса** (`English`, `简体中文`, `日本語`, `Español`, `Русский`, `Português`). Включает разделы **Обзор, Центр правил, Узлы и подписки, Профили, Просмотр и отладка** с **Отладчиком правил** и QR-импортом.
- **Эшелонированная защита**:
  - Вход администратора на **HS256 JWT** с HttpOnly-cookie `__Host-pr_session`, ограничением попыток в KV (8 за 15 мин) и отзывом всех сессий при выходе.
  - Опциональная интеграция с **Cloudflare Access (Zero Trust)** или отдельный `API_TOKEN` для скриптов.
  - Проверка CSRF, защита от SSRF, маскирование URL в логах и строгие заголовки безопасности.

---

## Стек технологий

- **Среда и хранение**: Cloudflare Workers, Cloudflare D1 (Drizzle ORM), Cloudflare KV, Cron Triggers
- **Бэкенд**: Hono, Zod v4
- **Фронтенд**: React 19, Vite 6 (`@cloudflare/vite-plugin`), Tailwind CSS v4, `@base-ui/react`, `lucide-react`, `qrcode`
- **Тесты**: Vitest, TypeScript 5.8

---

## Развёртывание в Cloudflare Workers

### Вариант 1: В один клик (Deploy to Cloudflare)

1. Нажмите кнопку **Deploy to Cloudflare** вверху страницы.
2. Cloudflare Workers Builds автоматически создаст и привяжет D1 (`DB`) и KV (`RULE_CACHE`) и применит миграции ([`scripts/deploy.mjs`](../scripts/deploy.mjs)).
3. В Cloudflare Dashboard → **Workers & Pages → ваш Worker → Settings → Variables and Secrets** добавьте **3 обязательных Secret**:
   - `ADMIN_PASSWORD`: пароль администратора
   - `ENCRYPTION_KEY`: случайная строка (мин. 16 символов, рекомендуется 32+) для AES-256-GCM
   - `SESSION_SECRET`: случайная строка (мин. 16 символов, рекомендуется 32+) для подписи JWT
4. *(Опционально)* Привяжите свой домен в **Domains & Routes** и задайте `PUBLIC_BASE_URL` (напр. `https://proxy.example.com`).

### Вариант 2: Локальный CLI / CI

[`scripts/deploy.mjs`](../scripts/deploy.mjs) подставляет переменные в `dist/proxy_router/wrangler.json` на этапе сборки, не сохраняя личные ID в [`wrangler.jsonc`](../wrangler.jsonc).

1. Установите зависимости и создайте D1 и KV:
   ```bash
   pnpm install
   npx wrangler d1 create proxy-router-db
   npx wrangler kv namespace create RULE_CACHE
   ```
2. Подготовьте `.env.deploy`:
   ```bash
   cp .env.deploy.example .env.deploy
   ```
3. Примените удалённые миграции D1:
   ```bash
   pnpm run db:migrate:remote
   ```
4. Задайте продакшен Secrets:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put SESSION_SECRET
   ```
5. Соберите и задеплойте:
   ```bash
   pnpm run deploy
   ```

---

## Переменные окружения и Secrets

### Runtime Secrets / Переменные (Dashboard или `wrangler secret put`; `.dev.vars` локально)

| Переменная | Обязательна | Описание |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Да | Пароль администратора |
| `ENCRYPTION_KEY` | Да | Мастер-ключ AES-256-GCM (мин. 16 символов, реком. 32+) |
| `SESSION_SECRET` | Да | Ключ подписи JWT (мин. 16 символов, реком. 32+) |
| `PUBLIC_BASE_URL` | Нет | Канонический публичный URL (напр. `https://proxy.example.com`) |
| `API_TOKEN` | Нет | Отдельный Bearer-токен для автоматизации (мин. 24 символа) |
| `TRUST_CF_ACCESS` | Нет | `true` для включения проверки Cloudflare Access Zero Trust |
| `CF_ACCESS_TEAM_DOMAIN` | Условно | Домен команды Cloudflare Access |
| `CF_ACCESS_AUD` | Условно | AUD-тег приложения Cloudflare Access |
| `CF_ACCESS_ALLOWED_EMAILS` | Нет | Белый список email через запятую |

### Переменные деплоя (`.env.deploy` или окружение CI)

| Переменная | Обязательна | Описание |
| --- | --- | --- |
| `D1_DATABASE_ID` | Да (Local/CI) | ID базы данных D1 |
| `KV_NAMESPACE_ID` | Да (Local/CI) | ID пространства имён KV |
| `CUSTOM_DOMAIN` | Нет | Собственный домен Worker |
| `PUBLIC_BASE_URL` | Нет | По умолчанию `https://$CUSTOM_DOMAIN` при заданном `CUSTOM_DOMAIN` |
| `WORKERS_DEV` | Нет | Включить поддомен `*.workers.dev` (`true` / `false`) |

---

## Локальная разработка

1. Установите зависимости: `pnpm install`
2. Скопируйте и настройте `.dev.vars`: `cp .dev.vars.example .dev.vars`
3. Примените локальные миграции: `pnpm run db:migrate:local`
4. Запустите локальный сервер: `pnpm run dev`

### Основные команды

| Команда | Описание |
| --- | --- |
| `pnpm run dev` | Запуск локального сервера разработки |
| `pnpm run build` | Сборка фронтенда и Worker |
| `pnpm run deploy` | Деплой в Cloudflare Workers |
| `pnpm run db:migrate:local` | Локальные миграции D1 |
| `pnpm run db:migrate:remote` | Удалённые миграции D1 |
| `pnpm run db:generate` | Генерация SQL-миграций Drizzle |
| `pnpm run typecheck` | Проверка типов TypeScript |
| `pnpm test` | Запуск юнит-тестов Vitest |
| `pnpm run cf-typegen` | Перегенерация `worker-configuration.d.ts` |

---

## Участие в проекте

Мы рады любым Issue и Pull Request!

- Правила разработки описаны в [CONTRIBUTING.md](../CONTRIBUTING.md).
- Для багов и идей используйте [шаблоны GitHub Issue](../.github/ISSUE_TEMPLATE/config.yml).
- Об уязвимостях безопасности сообщайте приватно согласно [SECURITY.md](../SECURITY.md).

---

## Лицензия

Распространяется по лицензии [MIT License](../LICENSE).
