# 会话交接 — Sprint 04/06

## 2026-12-21 · [#8555 访谈流程与跨场分析](./evidence/itv-8555.md)

从 `/itv#map` 选择场次，或在 `/itv#cross` 对照至少两场真人访谈。复跑 `node apps/web/scripts/verify-interview-journeys.cjs map`。跨场标记仅在当前页面保留，用户可导出综合报告。

## 2026-12-21 · [#8540 访谈报告十轮体验复核](./evidence/itv-8540-ux.md)

用 `node apps/web/scripts/verify-interview-journeys.cjs ux` 重跑十轮检查。完整导出每次单独选择备注。访客样本与模型替身的验证范围见记录。

## 2026-12-20 · 工作台报告交接 [#8540](https://github.com/boardx/workspacex/issues/8540)

- 入口位于 Studio 的模拟报告与真人报告。分析接口为 `POST /interviews/digital/:interviewId/studio/report`，使用工作区已保存的私有材料。真人模型分析要求在报告中主动确认。
- [复跑步骤与边界](./evidence/itv-8540.md) 记录访客浏览器验证及模型替身覆盖。线上模型质量、部署和合并状态以实际环境和 PR 为准。

## 当前已验证
- F06 仍为 `in_progress`，本轮增量已通过报告协议、真实数据库中途恢复、前端流式重连、迁移重放、契约 typecheck 与 lint；尚未经过 PR review/CI/harness passing 门禁。

## 本轮改动
- 报告模型输出改为 NDJSON `meta/section/finding` 事件，每条完整事件先持久化再推送。
- 新增 Bearer 鉴权的生成流与只读观察流；浏览器断开不取消服务端生成，重新进入从 workflow 的 `reportGeneration` 恢复并继续观察。
- 数据库保存 running/failed/completed、requestId、错误码及部分报告；最终事务失败也不会留下永久 running。
- Web 展示已完成的摘要、Markdown 和发现，并在刷新后自动恢复。
- 报告质量门已升级：必须按七个研究章节输出，结合完整 Persona 与逐题原回答，区分原意/归纳/推论，输出共识、分歧、优先级行动与验证计划；结构或来源覆盖不足时不允许完成。

## 仍损坏或未验证
- `pnpm harness tick` 因环境未配置 `COORD_GATEWAY_URL` 无法执行。
- 全仓 typecheck 有本次修改前已存在的 `@repo/dev-mode-accounts` 与 canvas/fabric-markdown 依赖错误；本次 contracts typecheck 已通过，目标 API/Web 测试均通过。
- PR #2479（流式生成与恢复）已合入 main；PR #2489（专业报告质量升级）等待 CI 与独立 reviewer；不得提前把 F06 标为 passing。

## 下一步最佳动作
- 继续 issue #2488 / PR #2489：review 按 exact SHA 验证后再进入 harness 门禁。不要手改 `active-features.json` 或把 F06 直接改成 passing。

## 命令
- 启动:`pnpm -w run dev`
- 验证:`pnpm harness verify --sprint 04/06`
- 调试:`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter api exec vitest run tests/itv/digital-interview-langgraph-persistence.test.ts -t 'persists streamed report sections' --testTimeout=30000`

### 2026-12-20 · #8527 · V8 访谈

- 交付分支 `codex/itv-v8-8527` 面向 `develop`。正式代码在 `apps/web/components/itv/studio/`，契约在 `packages/contracts/src/interview/digital-studio.ts`。版本冲突需重新加载，服务端拒绝覆盖更新的记录。
- 联调环境先应用 `20261220010000_digital_interview_studios.sql` 再启动同版本 API 和 Web。使用 `/itv` 创建两种访谈，从历史卡片恢复。旧文档入口和访问范围需一并核对。
- [验证记录](./evidence/itv-8527.md) 区分组件、HTTP 和未覆盖的部署环节。录音留在原浏览器，转录由访谈者录入并校对。不要把浏览器访客示例视为线上模型结果。

### 2026-12-20 · #8534 · 访谈操作回归

- 分支 `codex/itv-ten-8534` 面向 `develop`。按照[逐轮验证说明](./evidence/itv-8534.md)启动本地 Web 后，在仓库根目录运行 `node apps/web/scripts/verify-interview-journeys.cjs`。指定轮次可单独复现，输出写入临时目录。
- 复跑使用访客模式、虚构的审批材料和模拟麦克风。真实设备收音、云端账号同步、在线模型表现和部署环境均需单独验收。录音仍按受访者保存在原浏览器，转录由主持人录入并逐题核对。

### 2026-12-20 · #8538 · 新建访谈与历史卡片

- 分支 `codex/itv-v11-naming` 面向 `develop`。Web 与 API 配套使用，无新数据库迁移。按[验证记录](./evidence/itv-8538.md)从 `/itv` 进入，选用 AI 名称后再手改并重开，核对列表名称、主题及提纲。
- 命名复用数字访谈模型配置。访客只使用本地预填与手动命名。模型不可用时保留原名，允许重试和直接创建。外部模型效果、线上账号和发布环境待单独验收。
