# AI 转型项目设计预览与验证

[设计方案](../../../../docs/design/ai-transformation/README.md) ｜ [研究方法](../../../../docs/design/ai-transformation/method.md) ｜ [体验说明](../../../../docs/design/ai-transformation/experience.md)

2026-12-14，项目设计提案 [#8279](https://github.com/boardx/workspacex/issues/8279)。预览路径 `/preview/ai-transformation`，沿用预览区生产防护。未变更已签核的项目材料或真实数据。

| 路径或动作 | 复验重点 | 截图 |
|---|---|---|
| ?view=portfolio | 顾问多客户组合。新建范围、确认邀请、切到客户业务、确认范围并提报场景 | [组合](portfolio.png) |
| 默认首页 | FDE 驻场、记录问题、复测和现场工具 | [今日驻场](fde.png) |
| ?role=advisor | 四个场景分别处于评审、运营、验证和搁置 | [首页](project.png) |
| ?view=studio | 选择 03 做组织诊断和班次试算，07 留空写回次数。对照交付示例，填写并导出草稿 | [手册](studio.png) |
| 顾问发起评审后切客户业务 | 可读固定依据，无法从界面打开顾问底稿 | [客户评审](client.png) |
| 业务同意、IT 退回，顾问改为 20 单，双方分别签认 | IT 登记灰度，运营记录演练，业务验收。旧版意见保留 | [验收](accepted.png) |
| 运营价值 | 独立场景采用量与净工时试算，非法分母提示 | [价值](value.png) |
| 手机 375 | 先看当前决定，场景行折叠阶段 | [手机](mobile.png) |

## 第一版验证记录

- `./init.sh` 快速健康检查、`pnpm --filter @repo/fabric-markdown build`、`pnpm --filter web typecheck`、`pnpm --filter web lint` 全部退出 0。
- `pnpm --filter web exec vitest run tests/ai-transformation-preview.test.ts` 四项通过。覆盖职责隔离、退回重提、暂停回退、试算和导出。
- 运行 Web 后执行 `E2E_BASE_URL=http://127.0.0.1:3197 pnpm --filter web exec playwright test e2e/ai-transformation-preview.spec.ts --workers=1`，Chromium 四项通过。截图时将 `WSX_PREVIEW_SHOTS` 指向本目录。覆盖 10 份工作表入口、原有四个身份、正常及六种预览状态、375/768/1280 宽度。
- 首次浏览器验证发现联合行动和讨论切换角色时使用相同的组件键，造成列表重复。改用不同前缀并验证只出现一份任务区。大屏以并行场景为主，小屏优先显示需要人决定的事项。
- 以上只证明模拟交互。角色切换无真实鉴权，填写与测算保留于本页内存。新建项目只演示到提报，交付与接管用预置案例演示。未验证模型、真实消息、后端、客户数据隔离、执行系统、生产部署或实际收益。

## 需要在产品评审中确认

客户是否始终持有计划与移交版本。咨询公司的权限是否按委托到期。岗位实操能否作为接管必要条件。首期应优先验证哪一条客户价值流。

## 选择性使用设计思维与 FDE · #8286

[主持指南与案例](../../../../docs/design/ai-transformation/field-guide.md) · [人机服务蓝图](field.png) · [客户独立复演](replay.png)

- 使用 `?view=field` 或从活动中进入对应的可选画布。示例与填写分离，不动审批状态。只在同一页面内模拟联合记录。被禁止访问时不显示工作区。
- `pnpm --filter web exec vitest run tests/ai-transformation-preview.test.ts tests/consulting-field.test.ts` 共 7 项通过。覆盖活动与画布双向导航映射、单张导出范围、5 个合成场景及两版规则差异。
- 按上方 Playwright 命令执行 6 条流程通过。包含从顾问个人底稿进入共创、切换客户身份、确认导出隔离及回到原工作表。在 375、768、1280 宽度检查所有画布案例、填写和复演页面宽度。
- 复演只有本地规则和合成输入。未验证模型质量、真实客户权限、线上审计、实时多人编辑、真实试点效果和生产放行。

## FDE 优先的评审稿 · #8286

默认入口见[今日驻场](fde.png)。可走查[现场工作与角色说明](../../../../docs/design/ai-transformation/fde.md)。预览新增 FDE 角色，之前的顾问项目总览从 `?role=advisor` 进入。

- Web 类型、风格检查通过。`pnpm --filter web exec vitest run tests/ai-transformation-preview.test.ts tests/consulting-field.test.ts tests/fde-workspace.test.ts` 共 9 项通过。覆盖退回、重提、回执与放行隔离。
- 按上方 Playwright 命令执行，7 条浏览器流程通过。追加验证从 FDE 记录到客户独立复跑、运营演练、导出，覆盖 375、768、1440 宽度。同一合成样例用于不同问题时，画布按问题编号分开保存。
- 当前复演仅演示合成规则。现场输入不会变成可运行代码，切换身份代表本机演练，不是线上协作或授权。
