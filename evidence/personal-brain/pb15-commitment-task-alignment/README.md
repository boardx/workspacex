# PB15 对齐承诺与真实任务 — 断网真机实测证据

- **关联事项**：`M2 · P0 · PB15`（Issue `#8965`，Refs `#8864`）
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb15-commitment-task-alignment.mjs
  ```
- **实测覆盖项**：
  1. **时间区间与单点截止分离（`D-PB-03 = Option A`）**：迁移 `20261231140000_pb15_claim_intervals_and_task_links.sql` 在 `claims` 扩展可空列 `event_start_at` / `event_end_at` 及 `claims_event_interval_chk` 约束；`kg_copy_inherits_time` 在晋升副本（`promoteToProject`）时自动继承持续时段；`kg_set_claim_event_interval` 遵循 `kg_scoped_write_guard` 唯一写入口并写入 `ontology_actions` 审计行。
  2. **本人私有承诺—任务弱引用与看板单源对齐（`I-PB-4`）**：`kg_personal_commitment_task_links` 启用本人私有 `FORCE ROW LEVEL SECURITY` 与组织冻结策略，只存引用不复制任务状态；对齐查询与「我的今天」（`GET /tasks/today`）唯一共用 `TaskRepository.listVisibleWithin` 实时读取负责人、截止与五态状态，严格遵守 `observer` 禁读看板的 R5 规则。
  3. **已完成免催办、未关联仅提醒、改期不生成新任务**：关联已完成任务 `T1`（「提交验收清单」，`status: "done"`）的承诺移入 `completedCommitments`（`suppressedFromReminder: true`），不再出现在 `activeCommitments`；未关联看板任务的承诺保持 `unlinkedReminder: true`；对承诺调用 `event-interval` 改期前后 `tasks` 表行数与更新时间完全不变（零新建、零修改看板任务）。
  4. **冷重启保留与严格断网零外发**：关闭 NestJS + PGlite 冷重启后持续时段与任务弱引用完整保留，`sandbox-exec` + `lsof` 非回环 TCP 套接字为 `0`。
