# PB17 离线验收证据 — 在大脑页打开周会准备卡（Refs #9030）

## 验收范围与界面契约对照

本目录记录 `PB17`（`M2 · P0 — 在大脑页打开周会准备卡`）在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下执行的契约闭环与前端交互实测结果（[report.json](./report.json)）：

1. **首页直达与大脑私有页签**：
   - `/home` 顶部快捷入口渲染 **「准备周会」**（`data-testid="home-prepare-weekly-btn"`），点击直达 `/brain?tab=my-projects`；
   - `/brain` 新增本人私有页签 **「我的项目」**（`data-testid="brain-tab-my-projects"`），挂载 `WeeklyBriefCard`。
2. **范围选择、常驻检索状态条与优先行动展示**：
   - `brief-scope-selector` 支持逐项切换、「全选当前可读项目」与「一键排除」，未确认新项目标 `需确认纳入`（`brief-reauth-badge`），常驻展示本机推理位置（`brief-inference-location`）、数据截至时间（`brief-data-as-of`）与记忆暂停标记（`brief-memory-paused-badge`）；
   - `brief-channel-status` 在卡片收起态下依然常驻可见（修复 `GAP-PB04-05`），清晰提示降级检索通道、超预算未处理项目数及排除来源；
   - `brief-top-actions` 最多展示 3 项优先行动，已完成看板任务（如 `T1`「提交验收清单」）折叠在 `brief-completed-tasks` 不混入催办；点击角标（如 `[A2]`）打开 `ClaimSourceDrawer` 查阅原始对话摘录，并支持跳转回原项目工作台（`brief-return-project-link`）。
3. **单项目可分享预览与跨组织零残留（I-PB-1 / I-PB-2）**：
   - 切换 `brief-mode-project-preview` 触发单一 `targetProjectId` 独立重算，展示锁定横幅 `仅使用「<项目名>」项目成员共同可见资料生成 · 预览不会自动发送`（`brief-preview-lock-banner`）与「复制纯文本预览」（`brief-copy-preview-btn`），无自动群发或写看板入口；
   - 切换组织时立即清空上一组织的简报、预览及来源抽屉缓存。

## 复现命令

```bash
cd apps/web && npx vitest run tests/brain/pb17-weekly-brief-card.test.tsx
rm -rf apps/web/.next && pnpm --filter web run typecheck && pnpm --filter web run lint
node scripts/local-bundle/verify-pb17-weekly-brief-card.mjs --output evidence/personal-brain/pb17-weekly-brief-card/report.json
```
