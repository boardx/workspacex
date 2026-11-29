# R21：W029修订来源、D051/D052与GOAL-64继续验收

目标：GOAL-64，严格64角色/200 Skills分母；候选与正式分开。基线4077d88321dd2b8ce1ba7798ad6a994c320b5512。工作树干净且无活动测试，父会话确认唯一续接。完成判据沿唯一BACKLOG；本轮只能本地评审，不作发布资格声明。无外部数据/资源/权限变化。

```mermaid
flowchart TD
  G([目标：R21可信引用与逐角色验收])
  S1[1. 核对唯一执行者与当前基线]
  S2[2. 核查S067来源与W029修订]
  S3[3. 实现来源回执及独立业务]
  S4[4. 冻结验证并保存真实证据]
  S5[5. 本地提交并继续下一切片]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G doing
  class S1 tested
  %% evidence S1: git HEAD/status/process checks and scope-proof.json
  class S2 blocked
  %% blocked S2: s067-reference-audit.json: rich versioned frame/handoff and independent licensed baseline absent; G3/G5 remain red
  class S3 tested
  %% evidence S3: components-summary.json32/32; browser-summary.json7/7 and raw traces
  class S4 tested
  %% evidence S4: commands-and-cases.json, historical-receipt-parse.json and native receipts
  class S5 done
```


## 最终受测检查点

源码冻结 `de5fb335982810b8ae31aed24cd9269d778e05ef`，同冻结API/PG与组件 **32/32**、真实浏览器 **7/7**，0 skipped/flaky/unexpected，7 trace /139 PNG（包含附件副本）。API typecheck/lint与Web完整build/type检查通过；真实API、PG、Redis、MinIO/文件存储，模型上游受控合成。三张代表截图（D051负现金、D052情景、D003修订）已实际核图。原始文件在browser/，具体坐标在commands-and-cases.json与三个journey/receipt JSON。

第一次浏览器失败为测试残留PROCESS拒绝码，产品正确拒绝CREDIT；first-failure完整保留5过/1失败/1未跑及maximum-failure停止错误。修测试后0ab2ee8源码30/30与浏览器7/7封存在batch1；随后继续修正负经营现金和非有限DSCR，才得到最终32/7。几批高度重叠，不累加为新角色或更多用例。

原始64：7运行源码定义 +21候选 +36仅规格；累计受控候选21、受控标准业务2、历史聊天7分列。完整正式0/64、真实外部0、发布0。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现；93 manifests/84唯一、29套件/3注册为既有独立库存口径，本轮没有重跑全200 Runtime或把候选计算器当Skill。

## 已验证切片与边界

- 最终组件 `components-summary.json` 32/32（8文件），真实HTTP/PG与受控模型、域计算、不可变文件读回；早期6/8/15/30项均为重叠预检，不叠加。
- W029保留现行允许缺revise回落draft的合同；增加显式来源选择，损坏revise拒绝而不回落。persist保存实际sourceStage、draftFallback、原实例固定版本，以及frame/prioritize/draft/revise/kpi各自的outputId、attempt、序列化输出摘要。来源列表不是执行时序。该摘要不等于Skill包摘要，不证明语义正确或资格。
- 真实API/PG断言两个S067阶段都是1.0.0，实际采用不同revise正文；问题逐字取S064，优先级取S068，指标取S162；文件重开相同。新1.1.0未接线、调用0，不能借旧版回环证明新版本。
- 浏览器受控上游现在有可区分的合成草稿/修订标记，避免同一固定回复掩盖阶段选错。标记只证明装配和持久化，不证明理解输入、专业质量或独立评测。最终浏览器7/7；两个S067阶段实际仍1.0.0，绝不代证新1.1.0。
- W027 `w027-components-summary.json` 独立13/13组件验证：正常固定方法/冻结前序、缺适配器拒绝与真实FsObjectStore重开；模型端口和仓库等依赖为声明的受控测试，非W027真实浏览器/API/PG全链。最初把该文件误归W030，核对定义发现实际W027、Skill版本1.2.0，已更正且不计入W030。W030=prd-to-sprint，当前product-workflow-graphs工厂只返回元数据/pin记录，不调用Skill或业务效果；W030目前仅本批HTTP越权拒绝有证，正向readiness/handoff/planning/commit/publish执行仍未验证，不能借W029或W027充数。
- D051：按声明经营现金减维持性资本支出，计算DSCR、输入声明的最低DSCR所需现金与现金余量；150/30/100/1.3得到可用现金120、DSCR1.2、余量-10；经营现金180得到1.5与20。未知及零债务分母不补成安全/无限。后续候选原生执行器1.0.1扩展负经营现金：-10/30/100/1.3得可用现金-40、DSCR-0.4、余量-170；四份不同原生产物与审计、负现金产物刷新通过。极小有限债务导致非有限比值时拒绝，真实HTTP400且无新增写入，不记为无限覆盖。资本支出/债务服务仍须非负；并非完整财务、信用评级或授信业务。未核验财报或批准贷款。
- D052：连续年度、声明贴现率和终值，现金流现值与终值独立计算；两年各100、终值0、贴现率0.05得185.941；0.1得173.5537。未知终值不补零，现金可为负，期间缺失/重复拒绝。初版声明利率0至1、年末现金流、浮点计算/展示4位，不是完整专业估值或投资建议。
- 两个角色复用既有项目成员权限、不可变Artifact、对象字节校验和服务端generated审计；各自不同业务内核和原生产物。候选原生执行器1.0.0不是已资格Skill版本，不改官方安装、角色pin或200 Skill分母。普通成员写、observer不可写、无项目成员关系的组织管理员不可读、跨项目/工作区及无生成收据的复制产物拒绝。
- S067最小缺口见 `s067-reference-audit.json`：原合同要求版本化S064 handoff，旧简化W029不具备；现引用登记器明确不承担项目调用者读取授权，不擅自扩权。需要正常ACL下rich frame/PrdDraft不可变JSON映射，再接真实执行器；独立且许可明确的冻结参考输入/期望输出、baseline与正常人审仍缺。保留G3/G5红灯，不以本批组件测试注册伪基准。
- `scope-proof.json` 证实旧Skill、资格门、生产角色pin、独立套件及原保护分支不变。D005不拉镜像/不重建，S010旧阻塞不重复。

预检失败与修复：首次init缺XDG环境退出254（pnpm尝试只读home）；用本云端原有PATH/XDG配置重跑0。生成接线初次类型检查暴露错误过滤器返回string及测试process被替换，均修正；保留首轮类型检查原日志。只认可冻结后的独立 `api-typecheck.log`。计划脚本对done/doing不接受--note，首次参数调用退出1后去掉该参数成功，不是产品测试失败。

下一批可逆工作：S067先做正常授权的版本化PrdDraft JSON引用读取/保真与源上下文验证，不能将旧简化frame强转为rich handoff；D053原风险量化合同可作为下一独立切片；当前W030无内容执行器，应独立收敛真实适配器或缺适配器的明确拒绝，而不是借元数据成功充数。D054/D055/D056专业医疗/监管资格仍须各自合法方法与独立参考，不以通用模板填充。GOAL-64与唯一托管loop持续，发布仍不授权。


D051当前候选原生版本1.0.1；精确1.0.0历史元数据仍可通过当前收据契约解析，未知digest拒绝。historical-receipt-parse.json实际取batch1已跑过的三份旧浏览器收据验证3/3；只验证结构与精确坐标兼容，没有重跑旧方法、迁移旧数据库或宣称旧库升级回读已验收。新创建仍只允许当前executor坐标，正常读回仍须不可变文件校验、原服务端generated事件及原项目ACL。历史版本今后更改adapter/lock时必须保持其既有精确元数据，不能将当前值当历史执行证据。

复跑：在受测提交、现有云端配置下，从仓库根执行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round21/browser.sh`；组件替换末尾为components.sh。browser.sh不依赖已清理的旧seed；实际执行的隔离缓存拷贝命令另存browser-executed-with-seed.sh，仍执行完整build/类型检查，不共享服务。本轮闲置编译缓存与生成的.next目录在封存后清理，Docker栈由隔离wrapper释放。Next仅添加的tsconfig include已按实际diff恢复。

局部kernel装配文件临时规模豁免、负责人和移除期限只在canonical BACKLOG的R21记录；不借过期旧豁免、不加业务实现。本分支可本地审阅，不能发布；无推送、合并、部署或生产权限变动。GOAL-64尚未达到，唯一托管loop保持启用。
