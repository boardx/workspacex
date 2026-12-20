# AI 转型项目设计预览与验证

## 九个完整行业项目 · [#8286](https://github.com/boardx/workspacex/issues/8286)

[行业决策与入口](../../../../docs/design/ai-transformation/sectors.md) ｜ [教育](sector-1440.png) ｜ [手机](sector-375.png) ｜ [零售异常](sector-retail.png) ｜ [跨境贸易](sector-trade.png) ｜ [制造复盘](sector-ledger.png)

本轮沿用下方酒店测试，加上 `tests/consulting-sectors.test.ts`、`e2e/consulting-sectors.spec.ts`。在 375、768、1024、1280、1440 像素复查选项、对比度与页面宽度。单测覆盖 9 个行业的 4 种组合和撤权、停止、模板隔离。浏览器独立跑建项、普通情境对照、反例、盲演、回看与角色定位。离线附件单独交付，19 条断网用例包含 270 步从零接收到复盘，逐行业追加条件并演练一次 05.1 退回。模拟回执不代表客户实际同意。

## 酒店从建项到独立接管 · #8286

[操作与行业规则](../../../../docs/design/ai-transformation/delivery.md) ｜ [实施路线图](../../../../docs/design/ai-transformation/delivery-implementation.md)

| 入口 | 复验 | 截图 |
|---|---|---|
| ?view=compose | 选模块、依赖和行业加项，关闭 AI，创建零回执副本 | [SOP 库](delivery-library.png) |
| ?view=delivery | 前台、FDE、AI、经理分工。提建议、拒绝、保留私稿和退回 | [现场](delivery-scene.png) · [退回](delivery-counter.png) · [手机](delivery-phone.png) |
| 全程分工 | 每个岗位的主责、协作和验收，切身份查看本人任务 | [分工](delivery-map.png) |
| 顾问离场盲演 | 外部身份关闭。酒店独立接手和复盘 | [换班](delivery-takeover.png) · [交付簿](delivery-ledger.png) |

本轮复验执行 Web typecheck、lint、六个咨询测试文件共 31 项、四个 Chromium 文件 23 条路径。包含 375、768、1024、1280、1440 像素走查。虚构案例按当前页面内存执行，无真实用户授权或运行效果。请核对最小委托、角色映射、盲演、延期与恢复责任。设计状态待评审。

```bash
pnpm --filter web exec vitest run tests/{ai-transformation-preview,consulting-field,fde-workspace,consulting-sop,consulting-industry,consulting-delivery}.test.ts
E2E_BASE_URL=http://127.0.0.1:3197 pnpm --filter web exec playwright test e2e/ai-transformation-preview.spec.ts e2e/consulting-sop.spec.ts e2e/consulting-industry.spec.ts e2e/consulting-delivery.spec.ts --workers=1
```

[设计方案](../../../../docs/design/ai-transformation/README.md) ｜ [研究方法](../../../../docs/design/ai-transformation/method.md) ｜ [体验说明](../../../../docs/design/ai-transformation/experience.md)

2026-12-14，项目设计提案 [#8279](https://github.com/boardx/workspacex/issues/8279)。预览路径 `/preview/ai-transformation`，沿用预览区生产防护。未变更已签核的项目材料或真实数据。

| 路径或动作 | 复验重点 | 截图 |
|---|---|---|
| ?view=portfolio&role=advisor | 顾问多客户组合。新建范围、确认邀请、切到客户业务、确认范围并提报场景 | [组合](portfolio.png) |
| ?view=sop | 项目共同版本、个人交接、退回和角色视角 | [流程](sop-overview.png) · [我参与的](sop-mine.png) · [手机](sop-mobile.png) |
| 组合 SOP | 选择起点，增删换序、改预计人时与 AI 参与方式，客户确认生效 | [编辑](sop-compose.png) · [交付字段](sop-output.png) |
| 设计质询 | 10 轮各 12 个模拟问题，按参与者查看职责与关联步骤 | [复盘](sop-questions.png) · [职责](sop-participation.png) |
| 默认首页 | FDE 驻场、记录问题、复测和现场工具 | [人机协作图](fde.png) |
| ?role=advisor | 四个场景分别处于评审、运营、验证和搁置 | [首页](project.png) |
| ?view=studio&role=advisor | 选择 03 做组织诊断和班次试算，07 留空写回次数。对照交付示例，填写并导出草稿 | [手册](studio.png) |
| 顾问发起评审后切客户业务 | 可读固定依据，无法从界面打开顾问底稿 | [客户评审](client.png) |
| 业务同意、IT 退回，顾问改为 20 单，双方分别签认 | IT 登记灰度，运营记录演练，业务验收。旧版意见保留 | [验收](accepted.png) |
| 运营价值 | 独立场景采用量与净工时试算，非法分母提示 | [价值](value.png) |
| 手机 375 | 项目全景、场景和需决定的事项 | [手机](mobile.png) |
| 推演分工 | 对照首条命中、全部转人工、先核对冲突三种做法 | [推演](what-if.png) |
| 质疑建议 | 查看反例，采纳前不改变复测范围 | [反例](challenge.png) |
| 客户复验 | 先独立复跑，再核对差异与此前排除的缺证项 | [IT 复跑](retest.png) |
| 共创与工程实验 | 隔离填写和样例，主持提示与模拟运行 | [服务蓝图](field.png) · [复演](replay.png) |
| 手机协作 | 依次浏览线索、判断和责任，跳到 AI 搭档 | [手机协作](phone-desk.png) |

## 人机协作版 · [#8286](https://github.com/boardx/workspacex/issues/8286)

[FDE 交付流程](../../../../docs/design/ai-transformation/fde.md) ｜ [主持指南](../../../../docs/design/ai-transformation/field-guide.md)

- 在独立工作树使用 `./init.sh` 快速检查、`pnpm --filter @repo/fabric-markdown build`、`pnpm --filter web typecheck` 和 `pnpm --filter web lint`，退出码均为 0。
- `pnpm --filter web exec vitest run tests/ai-transformation-preview.test.ts tests/consulting-field.test.ts tests/fde-workspace.test.ts tests/consulting-sop.test.ts` 共 20 项通过。含无权决定、退回重提、试验范围和历史、三种分工、停止期间的限制、双回执和正式签认隔离。
- 启动 Web 后运行 `E2E_BASE_URL=http://127.0.0.1:3197 pnpm --filter web exec playwright test e2e/ai-transformation-preview.spec.ts e2e/consulting-sop.spec.ts --workers=1`，Chromium 15 条流程通过。截图时指定 `WSX_PREVIEW_SHOTS`。覆盖五种身份、十个活动、七张画布、正常及六种预览状态，在 375、768、1280 和 1440 像素检查布局及关键动作。
- 初版手机横向溢出 62 像素，改用顺序布局后检查所有主工作面。复测范围缩小时，之前出现的缺证项保留在历史中，并在提交前与客户复验时披露。人工已填写的格子不能被 AI 覆盖。
- [项目 SOP](../../../../docs/design/ai-transformation/sop.md)包含交接定义、流程变更影响、既有材料例外及客户停止试点的路径。单测遍历完整流程中的每个主责和接收人。浏览器核对缺项、角色更换、输入来源、现场填写、版本与原草案隔离、流程导出和 12 类参与者的跳转。
- 仅证明合成数据下的交互。新增委托演练到场景提报，后续采用已准备的示例项目。切换身份无真实鉴权。未验证模型输出、真实数据隔离、并发协作、生产接口、发布或实际业务收益。

## 行业和阶段推演 · [#8286](https://github.com/boardx/workspacex/issues/8286)

[行业工作坊与方法依据](../../../../docs/design/ai-transformation/industries.md) ｜ [行业推演](industry-start.png) ｜ [同职能对照](industry-compare.png) ｜ [三步交接](industry-handoff.png) ｜ [迭代轨迹](industry-change.png) ｜ [阶段成果](industry-matrix.png) ｜ [手机](industry-phone.png)

- 设计路由为 `/preview/ai-transformation?view=industries`。合成数字用于验证反例、达标和缺证的差别，未接客户系统或模型。核验记录和授权分离，行业适配只在当前演练中生效。
- 在以上测试命令中同时加入 `tests/consulting-industry.test.ts` 和 `e2e/consulting-industry.spec.ts`，本地 Vitest 25 项、Chromium 19 条路径通过。包括 10 个行业各 10 个问题、每个问题的操作与复验、候选成果表、步骤接收边界、三种情境、重写证据后状态重置及新项目零接收。新增界面检查 375、768、1024、1280 及 1440 像素布局。
