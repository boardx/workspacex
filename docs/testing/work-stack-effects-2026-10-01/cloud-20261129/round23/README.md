# R23 — 租赁现金流、负荷成本与G4内容绑定（受控批次封存，正式门未过）

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D058/D059真实候选与W029 G4不可变内容绑定；总目标仍64正式角色
- **完成判据**：隔离API/PG组件与真实成员浏览器、产物回读/拒绝；精确冻结证据
- **不做什么**：不发布、不推送合并、不代审批、不使用真实数据或付费；候选不算正式
- **假设与待确认**：沿原授权云端/分支/唯一backlog；S067独立资格仍阻塞

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：一句话目标])
  S1[1. 核对空闲基线与原合同]
  S2[2. 实现G4不可变批准内容绑定]
  S3[3. 实装租赁现金流与负荷电价候选]
  S4[4. 冻结并跑API及真实成员浏览器]
  S5[5. 同一backlog证据与本地检查点]

  S6[6. S067独立资格及完整W030执行]
  G --> S1 --> S2 --> S3 --> S4 --> S5
  S2 --> S6

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G doing
  class S1 tested
  %% evidence S1: baseline2d9c2a2 clean and init exit0; scope-proof.json and init.log
  class S2 tested
  %% evidence S2: 28313746 component42/42 and browser12/12 exit0; W029-approval-binding.json and W029-version-supersession.json; edit-to-reapproval UI not verified
  class S3 tested
  %% evidence S3: 28313746 component42/42 and browser12/12 exit0; D058-journey.json and D059-journey.json
  class S4 tested
  %% evidence S4: commands-and-cases.json; components-summary.json42/42 and browser-summary.json12/12; traces and screenshots archived
  class S5 done
  class S6 blocked
  %% blocked S6: 没有新增合法独立参考/评测基线与正常资格；W030原型、估算和后续内容适配器仍缺，拒绝不算正向通过
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |


## 实际交付与结果

应用受测冻结 **28313746db0822ed1cddee6ff293bdc31f2e29d1**，父基线2d9c2a2756a7094aa7ae11b90d646065e77bffa1。之后只维护本证据、canonical BACKLOG和生成视图；[scope-proof.json](scope-proof.json)核全部本轮应用文件字节与冻结一致、原权限/官方pin/锁文件未变。原保护分支12390756e732057dd459030f4bd5ba6fe3614e76保持。没有远端推送、合并、发布、部署、付费、真实租户、外发、Mac或新云端环境操作。

最终 **组件42/42（10文件）+浏览器12/12（11文件）**，均exit0；没有跳过、flaky或把setup expect计用例。原始命令、实际用例清单和结果见[commands-and-cases.json](commands-and-cases.json)、[components-summary.json](components-summary.json)、[browser-summary.json](browser-summary.json)。12份trace、207张PNG（含attachment副本）在[browser](browser)。API typecheck/lint、Next完整build及其类型/静态检查、角色视图及库存--check、最终init快速路径均通过；没有运行全仓验证、全部64角色或200 Skills Runtime。Web另有前置typecheck0，后续Web应用字节未改，最终完整构建重查；不把混合旧客户端部署视为已验证。

第一次冻结2e77d24c9077223592a35177573656e619fd672d：组件35/35、浏览器10过/1失败/1未运行、exit1。D058业务/保存/刷新已成功，拒绝403却被统一异常过滤器移除reasonCode，UI只显示http_403；原trace/日志保留[first-failure](first-failure)。修复按两份候选ErrorCode契约做窄披露，并加真实HTTP拒绝信封断言；没有放宽403或改变matcher。代码复查还补了显式绑定门的预览组装异常进入正常有限重试/失败终态，StopRun/lease/permission控制流保持。完整42/12在修正冻结上重跑，旧结果不累加为新用例。开发阶段28/35组件检查和一次已修复TS类型错误单独保留[development-checks](development-checks)。

## D058 / D059各自的业务与入口

- **D058 Real Estate Analyst / human/58**：`/agent`→`/work-stack/lease`，原合同租赁/现金流切片。[回执](D058-journey.json)：2026-11租约A整月1000、B从16日600/月，分别30/15日，应计1300，运营费用200，净额1100；A改2000后净额2100；A金额未知则总额未知。另测闰日、期间外已知零、未知日期/费用、非法日期/月、重复与外源拒绝。机械年化13200与声明价值对应0.11只是本月重复12次的合成算术，不是预测、市场资本化率、估值或租约签署。输入视为独立声明收入流，未核真实资产/租约或同资产冲突。
- **D059 Energy Analyst / human/59**：`/agent`→`/work-stack/energy`，原合同负荷/价格切片。[回执](D059-journey.json)：2小时100kW×100/MWh和1小时200kW×300/MWh，总400kWh、能量成本80；高峰改400kW后成本140；未知负荷使完整总额未知。另测负电价、零分母、等价时区重叠、重复和外源拒绝。不外推未覆盖区间，不含需量/网络费或税，不预测、调度、交易或连接真实计量/市场服务。

两者运行源码/适配器/锁文件摘要固定的repository-native-component@1.0.0，有真实普通成员产品入口、真实API/PG/ArtifactStore的3份独立产物、不可变版本重开/刷新、实际actor的generated审计、拒绝后零新增与伪造JSON回执拒绝。API有另一组织中已具备正常项目成员资格的用户拒绝；浏览器验普通成员正向与同组织无项目权限管理员拒绝，尚未补逐新角色的另一工作区普通成员浏览器旅程。**都是候选，未安装为官方Agent、未走多Skill/AgentRuntime、未达原角色完整合同；不得凭此晋升。** 来源只是声明的synthetic字段，不是已核验引用。

## G4、版本失效与W030边界

真实普通成员W029 G4展示可区分revise正文，刷新保持同一审查快照，再由现有workflow_initiator/allowSelfApproval政策确认。preview绑定来源outputId、canonical输出摘要和语义pin，以及拟物化的完整版本hash；没有更改审批资格。reviewVersion是阶段修订坐标，snapshot.documentId沿内部实例ID，**不是提前存在的artifact_versions ID或W030富DocumentVersionRef**。实际artifactId/versionId在正常persist后分配，回读记录它们与批准hash一致；保存前再次比较组装内容，effect approvalRequestId关联真实G4。证据[W029-approval-binding.json](W029-approval-binding.json)。正文仍取S064证据、S068优先级、S162指标及S067 revise；现有1.0.0受控模型证据不代表1.1.0合格或真实模型质量。

绑定门显式opt-in，改变内容会开新的持久化gate、旧gate不可决定新内容；改回旧值也不能复活旧批准。真实PG通用门测试含不同合法合成审批人、无工具调用直到新门正常批准；工具体为已声明组件桩，不是外部邮件。普通其他门保留原行为。预览非法会正常失败并释放lease，不泄漏原始内容或一直running。

实际新文件head大于批准版本时，原批准不可授权交接；GET输出和UI提供`superseded_requires_reapproval`，历史已批准文件仍可读，不篡改旧回执、不替人补审。真实HTTP/PG/ObjectStore的[版本失效回执](W029-version-supersession.json)由隔离测试经正常materializeArtifact端口追加合成版本，不是浏览器编辑/人审；pure-unit另验FS存储、拒绝历史无绑定/错坐标/无权引用。**正常产品编辑→新版本→重新G4批准的完整浏览器路径未验证/未补齐，旧在途无绑定实例也不自动迁移为可信批准。**

W030新增`loadCurrentApprovedPrd`只读P0积木，复用普通实例授权、真实文件读/哈希和head校验；当前是legacy PrdArtifact绑定检查组件，纯单元有覆盖，未注册为W030正向内容执行器，不能代替富PrdDraft、final prototype或完整P0。本冻结真实成员W030仍明确拒绝未配置内容执行器、无产物/审批/写入，刷新保留原因；不存在已跑通Sprint/估算/工作项的证据。S0671.1.0缺合法独立参考、冻结输入/期望输出与baseline及正常G3/G5/人审条件，本轮没有重复旧寻找或伪造资格。D003/W001403按既有角色政策保留。

## 严格总账与下一片

| 指标 | R22起点 | R23受控结果 |
|---|---|---|
| 开发覆盖（运行源码或已验证候选，原ID去重） | 30/64 =46.875% | **32/64 =50%** |
| 正式验收（全部现行门槛） | 0/64 =0% | **0/64 =0%** |

原始64=7运行源码定义+25候选+32仅规格；25受控候选为累计证据，本冻结只回归所列12条，不冒称25全重跑。标准受控业务旅程仍2，历史聊天7另列，真实外部0、发布0。原工程矩阵60、原目录64/200 Skills分别保留。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现；93manifest/84唯一、29套件/3注册口径不变，本轮库存检查不替代资格执行。无生产pin变更或任何Skill晋升。

下一可逆片：正常权限下把“过期批准须重审”接到具名版本修订/新G4流程，固定版本CAS、只批准显示的字节、拒绝无权/过期来源，并补完整普通成员编辑→重审→相同产物版本回读；不篡改旧审批，不把旧版简化PRD伪作1.1.0输入。W030可继续做真正正常来源/最终原型的只读接线，S067资格未齐时不执行新版或写看板。余下32仅规格可先核D043 UX Researcher、D044 Content Strategist的独立原合同/来源追溯，不借D058/D059同输出充数。候选接线回归须包含统一异常过滤器reasonCode，避免本次遗漏。

D005仍只有安全边界、没有CRM正向查询；未新增VFS解包容量/隔离证明，不拉取/构建/运行镜像。释放本轮Next缓存后的空闲空间不构成D005证明。服务uptime fetch失败本轮仍观察、辅助503沿既有独立项保留，未据主测试通过宣称修复。kernel临时规模豁免仍同一负责人、2026-12-06到期且任何发布前拆分复核，3937→3947行仅DI/import/controller接线，业务计算独立文件。可本地评审，**不可发布**。

## 复跑、清理与循环

同一原云端、仓库根，设置工具环境：`PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH`、`XDG_DATA_HOME=/workspace/.tooling`、`XDG_CACHE_HOME=/workspace/.tooling/cache`、`DOCKER_CONFIG=/workspace/.tooling/docker`、`PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers`。组件运行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round23/components.sh`；浏览器替换末尾为`browser.sh`，该脚本支持全新编译。实际最终调用另存`browser-executed-with-seed.sh`作历史原命令（seed已清理，不能当现成重跑前置）；当时从已结束的本轮编译缓存按实测未压缩容量复制到新目录，仍完整build、全新API/PG/服务，没有共享测试服务或缩弱隔离，见[cache-copy-preconditions.json](cache-copy-preconditions.json)。

测试exit0、动态进程/容器为空后才清理本轮两个Next缓存及生成输出；证据[cleanup-preconditions.json](cleanup-preconditions.json)、[cleanup.json](cleanup.json)。所有日志/回执/截图/trace保留；Next唯一生成include精确恢复，未覆盖其他源码。最后本地证据提交及SHA256SUMS验核后留干净工作树，原保护分支不变。唯一既有GOAL-64小时检查本轮只读确认启用，没有新建任务，不从空托管历史推断执行或送达；总目标未完成，不标结项、不暂停循环。
