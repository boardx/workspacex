# PB19 离线验收证据 — 用真实客户端验证跨项目收益（40 题断网实测，Refs #9033）

本目录记录 `PB19`（`M2 · P0 — 用真实客户端验证跨项目收益`）在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下，基于真实 PGlite 数据库、多账号（Alice / Bob）+ 多组织（`org-alpha` / `org-beta`）与真实本地模型 `qwen3.5:4b-mlx` 执行的 40 道跨项目评测结果（[report.json](./report.json)），完整对照说明见 [pb19-m2-cross-project-acceptance.md](../../../docs/design/personal-brain/pb19-m2-cross-project-acceptance.md)。

## 复现命令

```bash
cd apps/api && npx vitest run --config vitest.kg-remediation-unit.config.ts tests/knowledge-graph/pb19-cross-project-acceptance.test.ts
pnpm --filter @repo/api run typecheck && pnpm --filter @repo/api run lint
node scripts/local-bundle/verify-pb19-cross-project-acceptance.mjs --output evidence/personal-brain/pb19-cross-project-acceptance/report.json
```
