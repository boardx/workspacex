# R24 — 可用性观察、编辑容量与用户版本重审（受控批次封存）

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D043/D044独立候选与W029真实用户编辑/重审，继续64正式目标
- **完成判据**：隔离API/PG组件和真实成员UI保存/重开/拒绝；冻结SHA与原始证据
- **不做什么**：不推送合并部署付费/真实数据或代生产批准，不改旧版本/pin
- **假设与待确认**：现有合法审批政策；S067和D005旧阻塞无新证据不重试

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：一句话目标])
  S1[1. 理解目标并确认完成判据]
  S2[2. 勘探现状 / 定位要改的地方]
  S3[3. 实现最小改动]
  S4[4. 跑验证命令留证据]
  S5[5. 收尾：PR / 交接]

  S6[6. S067资格与W030真实内容执行]
  G --> S1 --> S2 --> S3 --> S4 --> S5
  S2 --> S6

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G doing
  class S1 tested
  %% evidence S1: baselinee7c8c0 clean; init0 and scope-proof.json
  class S2 tested
  %% evidence S2: 2cdb556: components45/45 and browser15/15 exit0; W029-human-revision.json, W029-api-revision.json and replay red/green
  class S3 tested
  %% evidence S3: 2cdb556:45/45 and15/15 exit0; D043-journey.json and D044-journey.json
  class S4 tested
  %% evidence S4: commands-and-cases.json, components-summary.json45 and browser-summary.json15; raw trace/screenshots
  class S5 done
  class S6 blocked
  %% blocked S6: 没有S0671.1.0合法独立资格新依据；W030尚缺富PrdDraft/最终原型、真实阶段适配器、团队估算及后续执行；只读批准引用检查不算全链
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |


## 实际结果与严格百分比

应用冻结 **2cdb5566f4dea4253dd88d3261cc3808657a391b**；父基线e7c8c0c1e0b958797b020cd2f3d0f5456ccf3b0c。最终 **组件45/45（12文件）与浏览器15/15（14文件）exit0**，无跳过/flaky，没有把setup expect计作用例。15份trace、249张PNG（含附件副本）在[browser](browser)；实际命令/用例[commands-and-cases.json](commands-and-cases.json)、原始[组件报告](components-summary.json)、[浏览器报告](browser-summary.json)。API类型/lint、Web前置类型检查、最终完整Next build/类型/静态检查及派生视图检查通过；最终init仅快速路径，不是全仓/全64/全200运行。未验证混合旧客户端部署。

| 指标 | R23 | R24 |
|---|---|---|
| 开发覆盖：运行源码或已验证候选，原ID去重 | 32/64=50% | **34/64=53.125%** |
| 正式验收：全部现行门槛 | 0/64=0% | **0/64=0%** |

原64=7运行源码定义+27受控候选+30仅规格；27为累计，不冒称全部在本提交重跑。标准受控业务旅程仍2、历史普通聊天7分列，真实外部0、发布0。工程矩阵60与原master64分别保留。原200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现（93manifest/84唯一、29套件/3注册既有口径）；本轮没有Skill资格晋升或替人签核。开发覆盖不等于结项。

## D043 / D044各自真实业务

D043 UX Researcher / human/43：`/agent`→`/work-stack/usability`，[原始回执](D043-journey.json)。3名声明参与者、2成功1失败时完整完成率2/3=0.6667、成功计时中位40秒；把第三位改成功后完成率1、中位50秒；未知结果时完整率未知，已知分母率与缺失算术上下界另列。重复参与者/任务拒绝、问题影响人数跨任务去重、失败时间不混入成功中位数、未知时间不补零；不是置信区间、群体推断或真实访谈结论。

D044 Content Strategist / human/44：`/agent`→`/work-stack/editorial`，[原始回执](D044-journey.json)。发现阶段需2条、计划2条但只有1条有声明依据，缺口1；首日所有草案工时7、容量6，超额1；改容量10后超额0但证据覆盖缺口仍1；未知容量时超额未知。受众/阶段覆盖与编辑容量不同维度，未就绪草案仍计工时，不凭计划条数推断触达/转化/专业质量，不生成实际发布或分发。

两者各有三种不同输入/原生产物，真实普通成员登录、保存、刷新/重开同一不可变版本、实际actor generated审计、拒绝后零新增、复制JSON伪造回执拒绝。API另有另一组织里具正常项目成员身份的合成用户拒绝；浏览器含本项目普通成员正向及无项目权限管理员拒绝，逐新角色“另一工作区普通成员”浏览器仍待补。固定native component@1.0.0源码/适配器/锁摘要；**未安装官方Agent、未通过SkillRuntime/G3/G5、未完成原多Skill/Workflow/10意图/交接/记忆/头像与KPI等完整角色合同**。输入只为声明的synthetic字段，未检索或核验真实来源。

## W029正常用户编辑→文件v2→重审→准确引用

本轮新增独立代码图 `problem-to-prd:3`（同一W029允许键）的可选手工文字修订。它不自动进入组织已发布/默认定义；真实浏览器里由合法合成组织管理员走现有publish API配置3版，旧1/2定义、生产pin和角色allowlist未改。该隔离组织发布后最新版本确为3；未来生产启用的默认版本选择、组织定制审批职责和兼容性仍需评审，不能把本测试配置当生产批准。

真实普通成员从已有W029结果页点“编辑并重新审批”，修改标题/需求文字，经正常startInstance版本3、同一runtime/lease/事件/effect-gateway、原生materializeArtifact固定版本CAS，保存同一artifact的**实际v2文件**，而非临时预览号。保持原S064问题/证据、S068优先级、S162指标，记录humanEdited/revisionOf，不伪装S067新执行。原文件v1字节保留，旧批准立即不能覆盖文件头v2；旧结果页显示失效/重审，旧引用与未批准v2的检查均409。

G4展示v2用户修订正文及实际pendingFile `{artifactId,versionId,versionNumber,contentHash}`，沿隔离组织原 `workflow_initiator/allowSelfApproval` 政策由合法发起人确认；没有擅自添加独立审批人或改角色政策。批准后再校验当前版本/字节和能力，保存批准回执而不额外写v3，真实PG断言同一artifact仅2个版本。新结果刷新读回同一v2与hash；准确v2通过只读引用检查，错误hash/旧版/待审引用拒绝，另一工作区用户404。证据[W029-human-revision.json](W029-human-revision.json)与[真实HTTP/PG回执](W029-api-revision.json)。组织管理员是配置者，实际编辑/G4是普通成员；测试账号的协议操作不代表独立人类专业评测。

只允许源发起人编辑其可读的已审阅历史基底；UI显示基底版本与当前文件头，提交CAS当前head，旧表单拒绝且不新增版本。历史基底编辑仍产生新的待审版本，不复活旧批准，也不覆盖未审版本。取消/拒绝后重新提交的完整浏览器分支尚未单独验证；通用门拒绝/权限撤回已有本冻结回归，不能冒充该专项完整证据。旧无绑定历史实例不自动获得新批准。

手工修订流程没有Skill/模型阶段，源W029 v2仍用已有1.0.0受控上游，不代表S0671.1.0运行或资格合格。readonly `prd-handoff-check` 复用实例可见性、存储/版本/hash及当前批准检查，只返回 `APPROVED_REFERENCE_ONLY` + `w030Execution:NOT_CONFIGURED`；UI明确未启动下一流程。它不是长期权限票据，后续真正执行须重新核对权限与版本。

## 故障、修复和未覆盖

9fbf519首次Next构建因我把import放在use client前而失败，**零浏览器用例执行**，不是通过或业务断言失败；[first-build-failure](first-build-failure)完整保留。f1861f5修正后组件44/44和浏览器15/15，保留[first-browser-pass](first-browser-pass)，不累加为新用例。开发阶段的测试样本属性复制错误和新错误码i18n遗漏已修，原日志在[development-checks](development-checks)。

继续复查发现“效果完成、阶段输出丢失”的恢复边界：自身写v2后源head前进，过早head判定误拒绝已完成效果回放。[replay-red](replay-red)实际1用例失败 `PRD_REVISION_SOURCE_DENIED_OR_STALE`；修复只把实时head检查留在**新效果执行回调**内，完成回执可重放，源可见性/所有权/正确基底检查、正常能力复核及原生唯一索引CAS保持。真实FS+受控端口的[green报告](replay-green-summary.json)证明一次写后重复返回相同v2、不多建版本；新请求的过期head依然拒绝。**未跑真实进程kill、PG lease/checkpoint接管故障注入**，不将受控端口单元当完整生产恢复。最后45/15在修正后的2cdb556同冻结重跑。

W030仍缺：富PrdDraft与final prototype的正常固定来源映射、S067合格精确版本/真实执行、S076交接与团队估算/正常职责确认、S068/S070/S142后续适配、G5及effect-gateway看板写入。当前legacy PrdArtifact的准确批准引用检查仅是一项必要前置，不是完整P0，更不是Sprint正向全链。S067无新增合法独立许可参考输入/期望输出、baseline及正常G3/G5条件，未重复寻找或伪造；D003/W001既有403不改。

D005无新VFS解包/隔离容量证明，不拉取、重建或运行镜像，不接真实CRM/外部工具。清理Next后空闲空间不证明D005可运行。服务uptime fetch失败本轮仍观察；辅助503沿既有独立项保留，未据用例通过宣称修复。原正式/真实模型/真实外部服务/发布门均保留。

## 下一可逆片与复跑

下一角色可按已核原合同推进D042（威胁/日志/漏洞/IAM的离线合成权限路径，禁止真实扫描/响应动作）与D060（声明活动/因子的指标核算与缺失，禁止冒称标准合规/认证）；必要Skill资格另列，不拿同模板/同产物充数。关键路径继续W030准确PRD及最终原型只读来源接线；资格未齐不执行新版、不造估算或代确认。补手工修订拒绝/重提、权限撤回、真实恢复故障注入，并评审可选3版的默认选择/旧客户端兼容；不把未授权生产发布当可做项。

复跑仅同一原云端/分支，仓库根设置PATH为`/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH`，XDG_DATA_HOME=/workspace/.tooling、XDG_CACHE_HOME=/workspace/.tooling/cache、DOCKER_CONFIG=/workspace/.tooling/docker、PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。运行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round24/components.sh` 或末尾换`browser.sh`（全新编译）。实际最终浏览器命令见`browser-executed-with-seed.sh`，其seed已清理、只作历史命令；当时从已完成15/15的自有编译缓存按实测未压缩余量复制到新目录，仍完整build、全新API/PG/浏览器/服务，[容量前置](cache-copy-preconditions.json)，没有共用测试服务或弱化隔离。

[scope-proof.json](scope-proof.json)列冻结应用字节、旧角色pin/权限/1/2定义/锁未变。kernel3947→3957仅候选DI/import/controller，业务独立文件，临时豁免仍原负责人、2026-12-06到期及任何发布前拆分/复核。不借过期豁免、未跑全仓。验证结束、动态容器/测试进程为空后才清本轮自有Next缓存，原始证据全部保留，[cleanup-preconditions.json](cleanup-preconditions.json)、[cleanup.json](cleanup.json)。原保护分支12390756保持，未推送/合并/生产部署/付费/真实数据/外发/代生产批准/Mac/新云端。最后本地证据提交、SHA256SUMS核验与干净工作树交接；可本地评审，**不可发布**。GOAL-64未完成，同一闭环继续。
