# 安全政策（Security Policy）

## 漏洞报告方式

如果你在 **Proxy Router** 中发现了安全漏洞，**请勿通过公开的 GitHub Issue 或 Pull Request 进行披露**。

请通过 GitHub Security Advisories 私密提交漏洞详情：
- [提交安全漏洞报告（GitHub Security Advisories）](https://github.com/chada/proxy-router/security/advisories/new)

报告时请尽量附带：
1. 漏洞影响的模块或接口路径（如 `/api/*`、`/sub/*`、编译器、解析器等）。
2. 清晰的复现步骤或最小 PoC（请勿附带任何真实用户的订阅链接或生产凭据）。
3. 潜在影响评估与可能的修复建议。

---

## 安全设计与边界说明

本项目内置了多层纵深防护机制，常见重点关注边界包括：

- **管理接口鉴权**：除 `/api/health` 与 `/api/auth/*` 外，所有 `/api/*` 默认拒绝未认证请求；支持密码登录（HS256 JWT + HttpOnly Cookie + KV 限流与全会话吊销）、独立高熵 `API_TOKEN` 与可选 **Cloudflare Access（Zero Trust）** JWKS 校验。
- **存储加密**：所有订阅源链接、静态节点配置与 KV 节点缓存均通过 **AES-256-GCM（HKDF v2 + AAD）** 加密存储。
- **SSRF 防护**：所有上游规则集与机场订阅拉取均校验协议与目标地址，拦截本地/回环/私网/CGNAT/云元数据/Fake-IP/自身源及重定向绕过。
- **配置注入防护**：各客户端编译器（Clash YAML、ShadowRocket / Surge / Loon / Quantumult X INI/Conf、sing-box JSON）均对节点名称、策略组名称与规则字段进行换行、控制字符与分隔符清洗。
- **同源与响应头防护**：状态变更接口默认校验同源 CSRF；响应全局注入 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`，并在订阅响应添加 `X-Robots-Tag: noindex, nofollow`。
