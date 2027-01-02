# PB16 离线验收证据 — 用目标解释冲突与下一步（Refs #8976）

## 验收范围与契约对照

本目录记录 `PB16`（`M2 · P0 — 用目标解释冲突与下一步`）在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下，基于真实 PGlite 迁移、真实本地模型 `qwen3.5:4b-mlx` 与看板 `TaskRepository.listVisibleWithin` 单源数据执行的端到端实测结果（[report.json](./report.json)）。

1. **纯程序确定性跨时区时段重叠判定（I-PB-3）**：
   - 统一将星河客户验收 `A2`（`2027-01-07T15:00:00+08:00`–`16:00:00+08:00`）与杉木受访者访谈 `B1`（`2027-01-07T07:30:00Z`–`08:30:00Z`）换算到时间戳，准确检出唯一 1 条本人重叠（`15:30–16:00+08:00`，`overlapMinutes: 30`）；
   - 边界相接（`16:00–17:00+08:00`，`endA === startB`）绝不判冲突；
   - 同日仅有截止时间无具体起止区间的事项归入 `unverifiedItems`（`DATE_ONLY_NO_INTERVAL`），未指明负责人归入 `OWNER_UNSPECIFIED`，待对方确认改期归入 `RESCHEDULE_PENDING_CONFIRMATION`，绝不误报冲突。
2. **个人目标解释双方案与已完成任务免催办（I-PB-4 / I-PB-7）**：
   - 结合本人已确认季度目标 `P1` 给出主建议（`recommendedOption`）、备选方案（`alternativeOption`）及尚缺确认信息（`missingConfirmation`）；
   - 已完成看板任务 `T1`（「提交验收清单」，`done`）折叠进 `completedTasks`，从 `topActions`（最多 3 条）中排除；
   - 每一条 `topActions` 的 `citationRefCodes` 均通过服务端证据包存在性复验，且每条结论引用经 `GET /knowledge-graph/claims/:id/sources` 实测返回 `HTTP 200`。
3. **单项目可分享预览物理零泄露（I-PB-2 / I-PB-10）**：
   - 多项目夹带调用 `purpose: "project_preview"` 被拦截返回 `400 KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT`；
   - 单项目「星河项目」预览在全新空白模型上下文（`history: []`，无 `threadId`）生成，物理跳过个人目标 `P1` 与杉木项目 `B1` 读取，输出文本零出现「杉木」「15:30」及私密目标，且行动建议句显式标注「建议」；
   - 调用前后 `tasks` 表与 `kg_extraction_queue` 表行数零变化。
4. **严格离线缺模型降级零云端回退（I-PB-8）**：
   - 关闭本地模型端口冷重启后，`POST /knowledge-graph/personal/project-brief` 返回 `HTTP 200`、`inferenceLocation.mode = "local"`、`degradedReason = "LOCAL_MODEL_UNAVAILABLE"`，完整保留确定性 30 分钟冲突、双方案与原文引用，全程 `lsof` 非回环套接字为 `0`。

## 复现命令

```bash
pnpm --filter @repo/contracts run typecheck
cd apps/api && npx vitest run --config vitest.kg-remediation-unit.config.ts
pnpm --filter @repo/api run typecheck && pnpm --filter @repo/api run lint
cargo test --manifest-path crates/workspacex-core/Cargo.toml --test pb16_goal_conflict_brief
node scripts/local-bundle/verify-pb16-goal-conflict-brief.mjs --output evidence/personal-brain/pb16-goal-conflict-brief/report.json
```
