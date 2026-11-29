# R22：W030真实拒绝与终态归因、D053/D057受控候选

目标：GOAL-64继续，同一云端/分支与唯一BACKLOG。基线fa9cdd198c2879e9df8474ddafc5f319a4109618，现场工作树干净、无活动测试或容器。完整角色门槛、64/200分母、生产权限与发布禁令均保留。W030无可信批准PRD读取、readiness与业务执行适配器时必须明确拒绝，不能将元数据记录算执行。

```mermaid
flowchart TD
  G([目标：R22实际运行与剩余角色])
  S1[1. 核对空闲与R21基线]
  S2[2. 核对W030批准与执行合同]
  S3[3. 阻止元数据伪成功并推进独立角色]
  S4[4. 冻结真实接口和浏览器验证]
  S5[5. 保存同一账目与本地检查点]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G doing
  class S1 tested
  %% evidence S1: baseline fa9cdd198; initial git/worktree/process checks; scope-proof.json
  class S2 blocked
  %% blocked S2: w030-contract-audit.json and actual w029-g4-binding-observation.json; no S067 normal qualification/explicit approved version receipt
  class S3 tested
  %% evidence S3: components-summary.json35/35; browser-summary.json10/10; W030 is expected refusal
  class S4 tested
  %% evidence S4: commands-and-cases.json and native receipts; primary screenshots reviewed
  class S5 done
```


## 冻结结果

应用源码冻结 `2a1560807959083eb19c9b07ed494d33107eb021`：8个组件/API文件 **35/35**，同冻结真实浏览器 **10/10**，0 skipped/flaky/unexpected；10 trace /177 PNG（包含附件副本）。API/Web类型预检通过；最终Web完整build/type检查与API lint通过。代表W030刷新失败、D053损失表、D057挣值三张截图已实际核图。真实隔离API/PG/Files，业务数据合成；标准研究/PRD上游模型受控，两个新原生计算器执行真实代码，不冒充模型或已资格Skill。

首次d7f69cc4b8f678896431a1e959f7d46157754e8b组件34通过，但浏览器7过/1失败/2未跑。失败是真实产品缺陷：终态首次加载时SSE游标跳过已发生的stage_failed，界面只从实时日志取原因，丢掉具体说明。修复将有限枚举failureKind从持久化事件投影到可选只读字段，前端优先读投影、兼容旧投影缺字段；未知/任意失败内容不投影，成功/重试清理旧分类。没有降低断言、重放全部事件或曝光原始错误。旧快照解析有验证，真正旧客户端与新API混合发布兼容未验证；当前未部署。两批重叠，不相加为69组件或17浏览器用例。

预检失败分别保留：裸vitest被隔离保护拒绝（0 tests，未连共享库）；租约单测fixture缺holder/epoch字段导致类型检查失败，补完整WorkflowLease而非绕过类型；派生视图遗漏D057的重复路径映射被指纹检查拒绝，改成由既有sourcePaths统一核对唯一主domain/adapter，补齐旧条目的主domain路径，整64视图生成和--check通过。此处仅修文档生成器，应用/API/契约自冻结后未变。

## W030实际完成与仍未完成

- 默认未接线W030在intake明确失败，12个默认阶段均不能返回元数据伪成功；缺配置为非重试错误，区别模型供应商/格式/权限失败。
- 真实普通成员从D003目录卡片/详情进入W030，实际启动返回实例，API/PG记录failed/content_not_configured，1次尝试、无gate_opened/业务output/效果；结果为with_holds/null，重开同一失败和具体原因；他人读取404的HTTP验证保留。新增cause是事件派生，不需数据迁移，不改审批职责或角色权限。
- **不是W030正向执行器或新版S067验收**。现有发布pin元数据仍旧1.0.0且没有执行；S0671.1.0未调用。P0可信已批准版本读取、S067正常资格与引用上下文、S076交接、团队估点、S068/S070、真人负责人、S142和effect-gateway落卡仍缺。
- w029-g4-binding-observation.json是首批d7f69cc隔离浏览器库两次真实W029完成后的只读观察：G4默认payloadPreview只有stageId/sideEffect，后续虽有已保存file版本/hash，但没有W030合同要求的明确documentId/versionId/contentHash批准绑定。协议批准有效，不能代作该特定批准依据；没有创建、补签或修改审批记录。相关G4/P0源文件至最终冻结未改变。不借W027组件证据、W029旧版回环或候选schema代证W030。

## 新角色的独立业务证据

D053 Risk Analyst（human/53）：声明互斥概率表，9000基点无损失、900基点损失100、100基点损失1000，期望损失19、95%离散分位数100；重损改2000后期望29，分位数仍100；损失未知时总期望/分位数未知，已知子集贡献单列。不完整概率/未知不补0，不把分位数当最大损失或校准预测；过量概率、重复ID与越界拒绝。实际三份不同原生产物与generated审计，正常成员入口、刷新同一版本、不同输入回读与项目权限拒绝。

D057 Construction Project Analyst（human/57）：声明BAC1000、计划60%、已挣得50%、AC700，PV600/EV500、成本偏差-200、价值进度偏差-100、CPI0.7143/SPI0.8333、效率延续假设EAC1400；AC400后偏差100、CPI1.25、EAC800；AC未知则相应成本/预测未知，零分母与非正CPI不造EAC，非有限比值拒绝。三份不同原生产物、真实PG审计、成员入口、刷新与权限拒绝。不核验现场进度、RFI、变更批准或真实预测，不写外部工程系统。

两个执行器均是repository-native-component@1.0.0，NOT_A_QUALIFIED_SKILL；不是正式安装的数字人、原生Agent会话或完整Skill包。主kernel/adapter/lock指纹与Git冻结保留，不把主文件指纹当整个调用图资格。项目权限/声明来源越界/复制无服务端收据的拒绝已测；新角色的独立跨工作区成员浏览器旅程仍待扩展，标准W029跨工作区拒绝不能自动替它们计完整隐私验收。

## 总目标、限制与下一可做切片

原始64 =7运行源码定义+23候选+34仅规格，累计受控候选23、标准受控业务2、历史聊天7分列；不是23角色都在本提交重跑。完整正式0/64、真实外部0、发布0。200 Skills0PASS/56FAIL/28BLOCKED/116未实现，93manifest/84唯一、29套件/3注册口径不变；本轮没有全200 Runtime或独立G3/G5合格。S067没有新增已授权独立依据，本轮未重复旧搜索/资格测试；所需合法冻结输入/期望输出、独立baseline、正常资格与人审保留。D005仍只有安全拒绝，空间/隔离证明未变，没有拉镜像或重建；D003/W001403按原权限回归，不改角色决策。原辅助503及本次service-uptime fetch失败独立保留，不据主测试通过宣称这些已修好。

下一优先可逆片：给W029 G4展示/绑定冻结候选内容的版本/哈希，正常权限下只读核对P0，拒绝未绑定/过期/无权引用；不能从旧协议批准补造新版证据，也不执行未资格S0671.1.0。角色线可核原D058租赁现金流、D059负荷/电价合同做不同合成业务；D053/D057另补真实他工作区成员拒绝。需要外部数据/付费/人审时列最小解锁材料继续独立工作，不替人批准。

同一canonical BACKLOG记录kernel临时规模豁免、负责人/2026-12-06期限，不把DI接线扩展为业务实现或永久例外；发布前仍需拆分/复核。应用源码未改生产pin或权限，纯派生视图工具的路径去重修正在冻结之后单独留痕。

## 复跑与清理

从仓库根、受测提交及原云端工具环境执行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round22/browser.sh`；组件替换末尾为components.sh。browser.sh走全新编译，不依赖已清理seed；实际缓存拷贝执行脚本另存browser-executed-with-seed.sh，仍是唯一新缓存/新服务/新DB且完整build。设置原PATH、XDG_DATA_HOME=/workspace/.tooling、XDG_CACHE_HOME=/workspace/.tooling/cache、DOCKER_CONFIG=/workspace/.tooling/docker、PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。复跑不要与活动轮并发写或共用服务。

自动审查曾拒绝在活动构建时删除种子缓存，操作未执行；按要求读取消息上下文后未找到新缓存授权，未在活动期间重试。等验证exit0、实时进程/容器全部退出，记录cleanup-preconditions.json后，在新的空闲状态重试一次成功，剩余本轮生成缓存亦清理；没有变相绕过拒绝或待审批动作。证据见cache-cleanup-review.json。Next唯一自动添加include已恢复，原保护分支不变，无Mac/新环境/推送/合并/部署/付费/真实租户操作。GOAL-64未完成，唯一loop继续。
