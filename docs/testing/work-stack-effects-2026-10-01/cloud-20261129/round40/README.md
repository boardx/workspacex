# GOAL-64 R40 — 原生只读 PRD 引用边界

基线8579c65859b531b1968201b59df507313b992547；冻结受测ac6c7e05b6b94183420885a57b43daa6d02cd0ca。干净单执行者，磁盘5.6GB。原云端，无新服务或浏览器，不用Mac。

W006先核真实合同：固定S016/S063/S003/S017@1.0.0，来源范围受限的捕获、综合、跨层去重与问题，不是任意摘要。现行默认图只产阶段Skill指针；规范E-stage仍proposed-unwired，确认/晋升必须真人从既有UI直接执行，运行时只记receipt。缺合法实际执行/暂存和门回执串联，不能代人调用晋升或写假receipt。因此未跑W006，D006正向不增加。源文件哈希和具体缺项见source-inspection.json。

落实备选：resolve-native-prd-reference.ts 是内部原生只读应用边界，复用getContentInstanceOutput（runtime.get首先判组织/用户/实例，再读阶段输出）及readSavedContentParts（组织内版本元数据、artifact身份/版本/存储键/组合内容哈希一致）。仅接documentId=原生W029 instanceId与精确versionId，严格拒绝额外body，不查latest、不跨组织fallback。授权/不存在/错版/损坏统一PRD_REFERENCE_UNAVAILABLE，不附被拒对象内容或原始异常cause；成功不返回存储键。不新造权限、不改旧读取默认行为，无写入/审批/Skill执行。返回显式W029_NATIVE_PRD_NOT_S067_1_1标记，未伪装为1.1.0合约；S064 frame解析、S0671.1语义执行/资格仍缺。该内部building block尚未挂新HTTP入口，不宣称用户全链完成。

功能验证：native-prd-reference.test.ts 使用真实原生PRD组装/发布器/FsObjectStore/新客户端重开/哈希读取，两份合成PDF和CSV分别保持不同产物digest与真实落盘字节。错误组织、其他成员、不存在实例先拒绝，断言无阶段或文件查询；错version、额外body、文件篡改统一拒绝且不泄漏秘密错误内容；所有读操作后版本创建数仍2。元数据/Runtime授权是明确的内存测试端口，非PG/RLS证明；测试不调用模型，不称其真实独立Skill能力。

首次18/18，冻结后18/18、3文件exit0（1个新综合用例+3原文件+14开发审阅，场景内expect不算独立用例）。实际命令：pnpm --filter @repo/api exec vitest run tests/work-content/native-prd-reference.test.ts tests/work-content/prd-file-publication.test.ts tests/work-content/prd-candidate-review.test.ts。日志first-component.log/frozen-component.log。API lint exit0，typecheck首轮exit2（新测试2处string|undefined），仅测试类型收窄后重跑见typecheck.log；产品源码不变；没有浏览器/API/PG集成或新原生角色旅程。既有R38/R39证据不重算。

一次验证环境错误保留：baseline --check最初未导出项目Node22/pnpm路径，系统Node24.19.0/pnpm触发子命令失败（Command failed: pnpm --filter @repo/api exec tsx -e ...），不是应用测试失败；外层最终git diff导致shell exit0不能当该步通过。随后用既有Node22/pnpm路径重跑，单独捕获真实exit，见baseline-check.log。没有为此改锁文件/依赖。

开发64/64=100%，受控正向60/64=93.75%，正式0/64=0%，goal.isComplete=false。Skills200口径不变；S067正式suite/fixtures/graderVersion仍缺，G3缺suite/G4 NO_SUITE/G5 PRIOR_GATE_FAILED，不是独立baseline失败。D005无新VFS容量与隔离证据未拉/构建。下一步是按既有权限把原生引用边界接入获准的真实1.1执行主体（先明确W029旧格式→1.1缺口，不能自动升级），并用隔离PG/runtime及真实成员入口验证；W006另需原合同暂存/人类门回执实现和精确依赖资格。无推送/合并/部署/购买/真实外部账户或数据。

冻结前68196e5的组件18/18保留prior-freeze-component.log；首次类型失败完整保留typecheck-first-failure.log，修正后冻结为ac6c7e05。所有首次失败不当作通过。

精确读取范围：只接受该原生实例现有持久化输出所绑定的文件版本；其他历史版本明确拒绝，不提供任意artifact/version浏览或隐式最新回退。授权合法不等于已批准/语义ready，本边界不补造审批。

最终typecheck exit0，类型修正后18/18 exit0；计划check、baseline --check、git diff --check、冻结源码无差异均exit0。
