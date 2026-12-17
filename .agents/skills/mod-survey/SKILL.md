---
name: mod-survey
description: 问卷创建、模板、题目编辑、发布、填写和结果分析；修改问卷能力时使用。
---

# 问卷模块

负责问卷从创建和模板选择，到题目、发布、填写、回收和结果分析的独立迭代边界。

## 代码地图

- 前端：`apps/web/app/studio/survey`、`apps/web/app/studio/survey/[surveyId]`、`apps/web/app/studio/survey/templates`
- API：先用 `rg -n "survey|questionnaire" apps/api/src packages/contracts/src` 定位现有 application/domain/controller。
- 契约与数据库迁移必须作为同一变更检查，避免前端 mock 成为第二事实源。

## 迭代约束

- 新建问卷应提供稳定默认名称；标签是可选元数据，不得阻塞创建。
- 草稿、已发布和已关闭状态要区分；发布后题目版本不可被静默覆盖。
- 结果分析只读取当前问卷版本的有效回答，并保留匿名/权限边界。
- 模板复用要复制内容而不是共享可变题目对象。

修改前先读问卷路由、契约、持久化实现和现有端到端测试。

## 模块 SOP

先读本文件与 feature 验证契约，在独立 worktree 中修改；题目、发布或结果变更跑问卷 UI/API 及版本回归测试。

## 踩坑与经验（append-only）

- 2026-11-09：设计器滚动条用 globals.css 的 survey-scrollbar scoped utility，透明轨道与主题滑块保留原生滚动；forced-colors 回退系统配色。不要全局隐藏滚动条。验证见 docs/testing/survey-scrollbar-6452/README.md（#6452）。

- 2026-09-26：遗留结构化问卷在读取时只引导一次 Markdown source；已经发布的快照不回填 sourceSnapshot。证据：`apps/api/tests/survey/survey-source-lifecycle.test.ts` 的 legacy-publication 回归。
- 2026-09-28：应用 AI Markdown 提案时，未生成的既有标签也必须保留在 canonical Markdown 中；只保留 React draft 元数据会在保存/刷新后丢失。证据：`apps/web/tests/ui/survey-live-workspace.test.tsx` 的 AI tag-preserving save 与 `apps/web/e2e/survey-complete-flow.spec.ts`（#4451）。
- 2026-09-28：带 base64 文件的 JSON 请求要按共享 envelope 上限注册专用 parser；默认 JSON parser 会在文件大小校验前拒绝合法输入。证据：`apps/api/tests/survey/survey-source-http.test.ts` 的 proposal envelope 回归（#4451）。
- 2026-09-28：问卷空列表同时展示页头和空态两个「新建问卷」，全页按同名按钮定位会触发 Playwright strict mode；端到端创建入口应使用页头的稳定 `survey-create-primary` test id，保留两个入口各自可见。证据：`apps/web/tests/ui/survey-live-library.test.tsx` 的 RED→GREEN 与 `apps/web/e2e/survey-complete-flow.spec.ts`（#4547）。
- 2026-09-29：问卷再次发布必须创建新的不可变回收批次；公开链接按 token 精确解析所属批次，答卷写入同一 `collectionBatchId`，已关闭旧 token 应返回 closed 而不是 not-found。证据：`apps/api/tests/survey/survey-runtime.test.ts` 的 republish 回归（#4611）。
- 2026-09-29：问卷空列表只保留页头一个主创建入口，替代 2026-09-28 保留两个入口的临时做法；答卷页先展示真实答卷，分析报告作为默认折叠的可选区，避免次要任务挤占核心闭环。证据：`apps/web/tests/ui/survey-live-library.test.tsx` 与 `survey-live-workspace.test.tsx`（#4675）。
- 2026-09-29：分析报告的样本数、有效率和平均用时必须排除 `analysis = excluded` 的答卷；没有有效样本时只展示报告结构和明确的“暂无结论”提示，不得继续渲染固定演示指标。证据：`apps/web/tests/ui/survey-workflow-model.test.ts` 的排除答卷回归（#4691 后续优化）。
- 2026-09-29：设计器的发布前试填必须复用正式题目渲染与条件可见性计算，但试填答案只留在本地状态，不触发草稿 `onChange`、保存或答卷提交。证据：`apps/web/tests/ui/survey-responsive-designer.test.tsx`（#4691）。

- #5673：导入工具栏统一收进 `问卷输入` group；原生文件入口由可键盘触发按钮控制，删除附件必须保留原文。共享语音使用默认关闭的 compact 参数；错误与恢复动作仍条件直接展示。证据：`survey-ai-proposal.test.tsx`、`interview-voice-input.test.tsx`、`survey-complete-flow.spec.ts` 与 `docs/proposals/survey-import-redesign-5673/proposal.md`。

## 知识回流规则

谁修改本模块，谁在 PR 中追加可验证经验；不删除旧条目，推翻时注明替代来源。
- 2026-12-17 #8404 再次发布问卷时，使用 `surveyBatchResponses` 按批次取数，`archiveSurveyBatchReport` 保存上一批有明确归属的报告。答卷复核会改变 `answerRevision`，只比较问卷版本会漏掉过期报告。证据见 `apps/api/tests/survey/survey-runtime.test.ts` 与 `apps/web/tests/ui/survey-live-workspace.test.tsx`。
- 2026-10-13：问卷 AI 导入可复用 `InterviewVoiceInput`，将 `onPreview` 仅投影到需求框，`onAppend` 落定后以函数式更新追加原文，`onBusyChange` 同时门控生成与文件/录音选择；不需要另造 ASR 或修改 proposal API。证据：issue #5660、`survey-inline-voice.test.tsx` 与 `survey-complete-flow.spec.ts` 的 inline 录音/保存链；受控浏览器音频与回环 ASR 不等于真人供应商证据。

- #6420：项目新建问卷入口使用 `/studio/survey?create=1&projectId=…`，由问卷页面打开组织同款创建方式弹窗；不能直接跳 `/studio/survey/new` 而跳过方式选择。验证：project-resource-section 与 survey-live-library 的真实页面初始化回归。

- #6431：题型工具箱与题目大纲分开；设计器顶部按钮打开单实例大纲弹层，选择后关闭并把焦点交给对应画布题目，Escape 返回触发按钮。保持同一搜索/排序状态及禁用、只读边界；验证见 survey-outline-popup 与原设计器回归。

- 2026-12-14：20 轮 9.3/10 升级沉淀了独立无副作用领域引擎与体验套件：`apps/api/src/domain/survey/survey-logic-engine.ts`（31 题型校验、AND/OR 跳题 DAG 与环路/回跳检查、单遍防 XSS `{{q1}}` 管道引用、种子随机化、不可变发布快照 diff）、`survey-collection-guard.ts`（多维配额与 90% 预警、0–100 反作弊质量评分、HMAC-SHA256 续填 token 与 webhook 签名、匿名模式 PII 剥离）、`survey-analytics-engine.ts`（NPS/CSAT/CES、Borda 排序、交叉表 + k-匿名遮蔽 + 卡方检验、流失漏斗、防公式注入 UTF-8 BOM CSV 与 Markdown 报告）以及 `apps/web/components/survey/survey-experience-kit.tsx`（对话式/经典双模式填写器与多组织隔离洞察面板）。证据：`docs/testing/survey-20-round-benchmark.md`，220/220 用例全绿。
- 2026-12-14：用户研究 20 轮 9.3/10 升级（R1–R4）：新增 `apps/api/src/domain/survey/survey-research-analytics.ts`，覆盖排除答卷过滤下的 NPS/Likert/流失漏斗分析、防公式注入 CSV 导出、跳题逻辑环路/不可达题校验、速填/直线作答/匿名 PII 质量守卫与 K-匿名（`<5`）交叉表显著性分析，经 44 项单测与真实 `qwen3.8-max` E2E 验证（出处：`docs/testing/user-research-20-round-benchmark.md`）。
