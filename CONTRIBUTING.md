# 贡献指南（Contributing）

感谢你对 **Proxy Router** 的关注与支持！欢迎通过提交 Issue、完善文档、修复 Bug 或新增客户端编译器来一起改进这个项目。

---

## 参与方式

- **报告 Bug**：请使用 [Bug 反馈模板](.github/ISSUE_TEMPLATE/bug_report.yml)，附带复现步骤、目标客户端类型及脱敏后的日志或配置片段。
- **功能建议**：请使用 [功能建议模板](.github/ISSUE_TEMPLATE/feature_request.yml)，说明使用场景与预期方案。
- **代码贡献**：针对现有 Issue 或新想法提交 Pull Request。较大架构调整建议先开 Issue 沟通设计方案。
- **安全漏洞披露**：请勿在公开 Issue 中披露安全漏洞，请参阅 [SECURITY.md](SECURITY.md) 通过私密通道上报。

---

## 本地开发环境搭建

1. **安装依赖**（项目使用 `pnpm`）：
   ```bash
   pnpm install
   ```
2. **准备本地环境变量**：
   ```bash
   cp .dev.vars.example .dev.vars
   # 在 .dev.vars 中设置 ADMIN_PASSWORD、ENCRYPTION_KEY、SESSION_SECRET
   ```
3. **初始化本地 D1 数据库**：
   ```bash
   pnpm run db:migrate:local
   ```
4. **启动本地全栈开发服务**：
   ```bash
   pnpm run dev
   ```

---

## 目录结构导览

| 路径 | 职责说明 |
| --- | --- |
| `src/shared/` | 前后端共享类型（Zod schemas）、预设规则集与策略组校验 |
| `src/worker/compilers/` | 各客户端配置与规则集编译器（Clash / OpenClash / ShadowRocket / Surge / Loon / Quantumult X / sing-box） |
| `src/worker/engine/` | 上游规则与订阅抓取解析、规则集编译流水线及规则命中测试器 |
| `src/worker/routes/` | Hono API 路由与公开订阅/规则集下发接口 |
| `src/worker/security/` | 会话认证、Cloudflare Access、AES-GCM 加密与 SSRF/CSRF 防护 |
| `src/worker/db/` | Drizzle ORM schema、预设初始化引导与数据库封装 |
| `src/web/` | React + Tailwind CSS v4 + `@base-ui/react` 管理控制台 |
| `tests/` | Vitest 单元测试（解析器、编译器、匹配器、安全与前端路由/预览） |

---

## 提交规范与代码风格

- 建议遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范编写 Commit Message，例如：
  - `feat(compilers): ...`
  - `fix(web): ...`
  - `docs: ...`
  - `test: ...`
- 新增或修改编译器、解析器、安全逻辑时，请同步在 `tests/` 下补充对应的单元测试。
- 与客户端输出格式相关的改动，请确认不引入配置注入（如 CRLF / 逗号 / YAML 键注入）或 SSRF 风险。

---

## Pull Request 提交前检查清单

提交 PR 前请确保在本地通过以下全部检查：

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

并确认：
- 未将 `.dev.vars`、`.env.deploy`、真实域名、机场订阅链接、D1/KV 资源 ID 或密钥带入提交历史。
- 如修改了 `wrangler.jsonc` 绑定，已运行 `pnpm run cf-typegen` 同步类型。
- 如修改了 Drizzle schema，已通过 `pnpm run db:generate` 生成对应的迁移 SQL。
