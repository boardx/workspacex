# GOAL-64 R41 — 内部原生引用接线与真实 PG 隔离

基线 `e5b0e051246f87080950c78e43c7262e46b6da94`，最终受测冻结 `0d933f85a2311ac082061e48a1d89d61d3759c42`。原云端单执行者、工作树干净开工，5.6GB余量。没有新公共路由、权限授予、模型调用或真实数据。

实际接线：`loadCurrentApprovedPrd` 改用原生精确引用边界，再校验原有artifactId/contentHash/有效批准状态；仍拒绝历史无批准与已失效批准，canonical问题保留。现有Runtime增加internal-only `nativePrdReference`，默认由同一runtime.get判组织成员/发起人或指定审批人，输出PG阶段记录及组织内不可变版本/真实文件组合哈希校验。现有checkPrdHandoff对统一拒绝保持其原有prd_review_required错误映射，无新增端点。成功读取返回的批准仅来自原持久化绑定，没有新审批。旧W029格式显式不是S0671.1。

真实隔离资源：已存在镜像 `localhost/workspacex-postgres-age:pg16-age1.6.0`，ID `sha256:7a5e2ac761cea433b92105bc4e3982530184c6c414c49fa561c89251b558d8a3`；`PGPORT=56441 docker compose -f apps/api/docker-compose.dev.yml -p workspacex-r41 up -d --no-build --pull never postgres`，只启动自己独立PG、环回端口，不构建/拉取镜像或复用其他服务。数据库`wsx_r41_native_reference`，现有迁移/隔离容量检查实际通过；没有改迁移/生产配置。down --volumes清理见service-cleanup.log。没有D005镜像操作。

PG功能证据：`native-prd-reference-pg.test.ts` 通过真实PgDatabase/PgWorkflowAccess/实例与阶段表/PgArtifactRepository/FsObjectStore及原生Runtime内部服务运行，所有身份/数据合成。两名普通组织consultant（Runtime归member），各是两个不同workshop项目的member、非host；两份产物真实materialize入对应project_id，分别PDF/CSV不同digest/字节。实例与persist阶段为明确测试夹具，未执行模型/Skill或模拟真人审批，不是新W029端到端证据。

逐项实证：本人同组织读取；新Runtime/新文件客户端重开相同；同组织另一个发起人双向拒绝；另一组织同一用户拒绝；错版本拒绝；删除A组织成员关系后本人同样拒绝，B仍能读自己版本。错误统一PRD_REFERENCE_UNAVAILABLE，无cause/被拒内容；版本数保持2，读取不新增版本。注意原Workflow策略是组织成员+发起人/审批人，不是项目成员共享；项目成员/项目artifact只是这次合成数据语境，没有扩展为新项目ACL规则。撤的是合成组织成员关系，不是只撤project权限。`pg-receipt.json`保存实际组织、项目、版本、归属pinned_by与content_hash；属于版本与读回归属证据，没有声称新增read审计事件或人类批准。

最终冻结测试：3/3、3文件exit0（真实PG综合用例1、原生读回组件1、批准读回组件1），frozen-tests.log；每个综合场景内多个expect不计作额外用例。另22/22、3文件exit0（Sprint5、文件3、开发审阅14），component-regression.log。合计25/25、6文件；非角色正式验收。API lint exit0，typecheck最终exit0（首次exit2原日志保留）；baseline --check、计划check、diff check实际运行。没有HTTP请求/浏览器截图或trace：新边界是内部入口，现有交接UI尚未单独验证本次接线；旧截图不冒充新证据。

原始失败保留：first-tests（1fail/2pass，participant不是当前项目角色）；second-tests（1fail/2pass，general项目误用workshop成员表）；third-tests（1fail/2pass，存储接口实际叫put而非putIfAbsent）；第四组3/3通过；随后frozen-first-failure（1fail/2pass，仅回执SQL误用v.created_by，现为v.pinned_by）；最初typecheck exit2也指出错误putIfAbsent，typecheck-first-failure.log保留。均修测试以匹配现有合同，没有放宽角色/数据库约束。最终冻结再次3/3真实通过，不能把早期失败报绿。

W006第二优先：前轮已经核实默认图仅存指针，暂存E-stage及人工门回执缺真实接线；本轮不把人类确认变为运行时代批。没有独立安全暂存授权合同或已接的主体可用于本次成员链，所以仍明确未配置，不制造候选/门回执。S067独立合法套件/引用解析语义执行主体/人类校准及G3/G4/G5缺口未清零，不因本次PG读取而算资格；D005容量证据无变不拉镜像。

开发64/64=100%，受控正向60/64=93.75%，正式0/64=0%，goal.isComplete=false。Skills200口径保持0PASS/56FAIL/28BLOCKED/116未实现。下一步可从已有内部引用消费处补确切的现有HTTP/用户入口回归，或实施原合同明确授权的W006 proposed暂存+人类回执，均需单独验收；真实S0671.1依赖和外部材料不伪造。无Mac、推送、合并、部署、购买、真实租户或外部服务。

封存：baseline/计划/diff check exit0、冻结后源码无差异；自有PG容器网络down exit0，最终Docker运行列表空、磁盘5.6GB。SHA256SUMS覆盖本轮证据，失败原日志不删除。
