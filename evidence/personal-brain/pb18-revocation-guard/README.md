# PB18 离线验收证据 — 撤权立即阻止旧内容再出现（Refs #9032）

## 验收范围与安全不变量核验（I-PB-9）

本目录记录 `PB18`（`M2 · P0 — 撤权立即阻止旧内容再出现`）在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下，基于真实 PGlite 迁移与真实本地模型 `qwen3.5:4b-mlx` 执行的端到端撤权防重现核验结果（[report.json](./report.json)）：

1. **生成中途撤权 / 关来源二次验权与整段废弃重算（`PERMISSION_REVOKED_MIDWAY` / `EVIDENCE_WITHDRAWN_MIDWAY`）**：
   - 在真实本地模型 `qwen3.5:4b-mlx` 首次归纳执行期间关闭杉木项目的 `chat` AI 来源开关，服务端返回前二次验权检测到权限快照指纹变化（`revocationRecomputed: true`），当场整段废弃含杉木访谈的旧模型输出并以剩余合法证据集干净重算；
   - 关闭 `chat` AI 来源后，该项目的历史对话结论（`clm_pb18_b1`）连带立即停止读取。
2. **反向检查 2 硬约束（`plan.md` §03 场景 ④）**：
   - 撤除杉木 `B1` 后重算仅报告 `在当前可用资料内未发现时段重叠（仅反映本次已授权纳入的项目与有效证据，不代表其他时段或未纳入项目空闲）`，并对模型输出做防御过滤，**严禁宣称「周四下午全天空闲」**。
3. **结论撤回与成员移除不可区分性**：
   - 撤回 `B1` 结论或移除杉木项目成员资格后，摘要、引文、计数中零残留杉木项目名、项目 ID 与 `B1` 内容，无权项目与不存在项目对外表现完全不可区分。

## 复现命令

```bash
cd apps/api && npx vitest run --config vitest.kg-remediation-unit.config.ts tests/knowledge-graph/pb18-revocation-guard.test.ts
pnpm --filter @repo/api run typecheck && pnpm --filter @repo/api run lint
cargo test --manifest-path crates/workspacex-core/Cargo.toml --test pb18_revocation_guard
node scripts/local-bundle/verify-pb18-revocation-guard.mjs --output evidence/personal-brain/pb18-revocation-guard/report.json
```
