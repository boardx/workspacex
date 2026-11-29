# GOAL-64 R44 — W004 手动范围预检草稿（内部准备切片）

基线39425bd01ff1f8df350164cfdb4e6c5b18f63417；受测冻结565c7eb61681b3247729860dbacef53f7f1ffe35。原云端、单执行者、干净基线、5.6GB余量。无新外部资源、真实数据、模型、Skill、批准或配置激活。

原合同依据：W004 §4 DigestConfig版本化配置、manual试运行“不通知、不落为正式周报”；§13 P1对每个项目核读，不可读项unknown/access_denied、全部不可读scope_forbidden。W055则还缺流程负责人业务映射、原生模式路由和S019等真实执行，未任意把project facilitator改成process_owner。选择W004的来源与范围准备，不假造负责人资格或运行完整W004。

实际应用代码：application/digest-intake/contract.ts定义有界严格内部输入与原合同配置子集、草稿格式；PgDigestIntakeDrafts.create/read接现有PgIdentityRepository/authorize、PgDownloadGrantRepository可见集合、原生ArtifactRepository/materializeArtifact与ObjectStore，没有新表/迁移或权限配置。精确sourceVersionId对应的配置文件必须属于当前组织/输出项目、a.created_by与v.pinned_by均是实际调用者；经正常artifact可见性与文件哈希后才能读JSON，不从客户端接配置正文或声称的owner。不查latest、不跨租户fallback。记录的是**原生文件作者**，不是业务负责人批准、已激活配置或schedule配置所有者决策。

逐项目读权限产生可核的范围预检：可读项目readable；另一组织/不可读项目统一unknown/access_denied，不披露名称或存在性；全不可读拒绝且不存新草稿。已有声明阈值/受众仅随配置冻结，不被执行，不编造状态/KPI/建议，不解析或发送受众。草稿configurationActivated/reviewApproved/skillsExecuted/notified均false。实际保存prototype-run/run.json，原生不可变版本+生成provenance_events（digest-intake-draft）绑定版本/源/hash/实际actor；新客户端重开校验字节、格式与审计绑定。不是只返回状态标签，输出含精确来源/配置快照及实际权限核对结果。

权限边界：create检查目标项目既有content.renameFile写权限；source/read使用既有read.allHands/artifact决策及可见集合；本内部接口额外限制本人创作/本人版本，非本人统一DIGEST_INTAKE_UNAVAILABLE，无cause/对象内容。**这不是W006私有草案仓储**：输出按原生项目Files策略存储，同项目Files既有可见性不被这一个内部接口的本人限制改变，不声称在所有Files路径对同项目成员绝对私有。没有激活、晋升、配置更新、Skill注册/发布方法。本轮新增内部服务未挂公共controller或浏览器，不宣称用户入口/正式角色全链。

真实隔离PG：workspacex-r44，环回56444，数据库wsx_r44_digest_intake；现有PG镜像仅--no-build --pull never启动，非D005镜像。普通组织consultant、项目member、非host合成A/B，未扩角色权限。3份真实配置源版本（upload/original）+2份不同范围预检草稿，实际重开与audit：版本5、生成事件2、workflow0、tasks0。无可读项目、另一作者使用源、同项目另一成员通过本接口读取、跨组织、错版本、撤项目成员后读取均拒绝，拒绝前后四类计数相同。pg-receipt.json包含本轮实际来源/产物版本/hash、配置与范围结果，所有内容合成；不是模型或Skill测试。

原始红灯：first-tests.log，1fail/0pass exit1，源夹具误用ai-generated单JSON文件，原生规则要求content.md+provenance.json。未改规则；改成用户上传upload/original，同时按同一规则将新草稿输出文件名修正为prototype-run所需run.json。second-tests.log 1/1 exit0。最终冻结10/10四文件exit0：新增PG综合1+原role保护3/Sprint5/批准读回1；场景内expect不计用例。API typecheck/lint、baseline/计划/diff check均exit0。旧E2浏览器不冒充本轮；旧current/stale/无批准组件回归保留。

最小后续材料：若要正式W004，需真实版本化配置所有者/生效记录与reviewer职责来源，不把文件作者自动升为业务负责人；批准/激活仍由该职责人员完成。需S007/S020/S155/S197/S162精确可执行方法与合法独立资格/源数据授权、完整图与正式用户入口。现有云端可继续接准备页/正式内部消费者、源变更提示与发布前重新核权，不需要用户扩生产权限或采购。本轮没有上述材料就不登记完整D001正向。W006私有暂存合同、S067独立资格、D005容量旧缺口未变，不重复原失败。

开发64/64=100%；受控正向60/64=93.75%；正式0/64=0%，goal.isComplete=false；64/200分母不变，真实外部/发布0。私有W006分支未做、正式周报未生成，授权内工程尚未耗尽。服务按同一专属compose down --volumes，结果见service-cleanup.log。无Mac/push/merge/deploy/购买/外部账户。
