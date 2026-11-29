# R18：D041 管道契约、D046 SLA 与原生 profile/私有输入准备边界

此目录是唯一 BACKLOG 的证据附件，不另开状态总表。基线f852402ae6d6905dfcde26728c3719ef3722dfa4；冻结3f4caad0703fbda98118886e6e42049f1218a36d。命令/退出码和逐项scope见commands-and-cases.json，最终浏览器summary与trace/截图另存。

D041 Data Engineer原合同任务为管道/模型/质量/集成/监控。本批 /agent→/work-stack/pipeline 是候选能力：声明source/target schema和显式列映射lineage，逐行类型/空值/缺列检查，不作字符串转数值；int→number可拓宽，反向不自动缩窄。初始amount→total的两行7/null，在目标不允许null时接收1/2并隔离1；明确把目标改可空才预览2/2。未知来源类型不能凭可用行反推契约；空样本不证明ready。目标列__proto__保留独立可序列化值，不通过普通对象原型setter丢列；不安全JSON整数隔离。只检查映射列和提供的样本，不执行ETL或写仓库，不声称完成正式Skill/Workflow/Agent合同。

D046 Customer Support Operations Specialist原合同任务为工单/知识库/SLA/升级/质量。本批 /agent→/work-stack/support 做声明24×7首次响应计时：09:00打开/10:00观察，暂停09:10–09:20与09:15–09:25取并集15分钟，有效45分钟，预算30得到逾期15，预算60得到剩余15；恰好预算为due-now，超过才逾期。已响应09:20时暂停窗口裁到响应时刻，计时10分钟；未知响应、暂停或政策不判达标。没有隐式工作日/节假日/时区政策，无真实工单变更或外发升级。

两角色各独立领域、精确源/adapter/lock摘要、普通成员目录入口和不可变Files/ObjectStore/PG产物；三个不同输入、保存/重开、generated审计与源项目/无项目管理员/观察员拒绝，复制JSON无执行审计404；creator=user、agent_run_id=null。D041 W058/W059/W056与S158/S159/S160/S173/S174/S177/S181/S179，D046 W007/W006/W058/W059与S187/S188/S189/S190/S194/S193/S162，正式版本资格尚不齐，未用候选组件冒充Skill。strict-dependency-readiness.json列出真实逐项缺口，不能强行挑一角色标正式。

关键澄清：R17任务桥属于兼容call_skill路径，不是native-v1方法运行。native-v1当前实际准入表没有call_skill，使用原生会话的execute运行挂载脚本。R18真实改动使ToolExecutionAuthority读取已有agent_runs.runtime_profile列，并引用原准入表拒绝在native-v1误用兼容call_skill；不改工具表、白名单或权限例外。实际native-v1上execute仍走L2审批，未代任何人批准。

S010受控准备证据：真实API/PG、真实固定1.0.1目录包，bindNativeInvocation→PgNativeSessionOwner→PgNativeRunInputs生成挂载请求；方法文件字节与PG固定包一致，私有附件内容是有效RiskCandidateInput。真实PG保存native-v1 profile、绑定/输入摘要和加密token；私有消息本人200，同项目其他成员404；跨组织/改变私有所有者/已释放绑定拒绝，恢复可见性后同一输入manifest恢复。真实Python同步/异步HTTP回调在native-v1上均拒绝call_skill且dispatch0。

但NativeSessionTransport明确为CONTROLLED_PROVISION_NO_EXECUTION，返回合成UUID/token并捕获请求；没有真实沙箱文件系统挂载、模型、方法执行或业务输出写回。nativeMethodExecutions=0，不能拿绑定元数据写入当方法结果写回。R17兼容桥与独立trial四次真实UDS/L2执行也不拼成原生全链。原生完整验收需要现有合规自有沙箱镜像/容器和真实UDS会话、安全探测、正常execute审批、方法输入放置与结果 staging/私有回复回写及用户入口。现存仅PG/Redis/MinIO镜像，WX_NATIVE_SANDBOX_CONTAINER未配置；无新VFS余量证明，不拉取/构建/run镜像，不降低隔离，不用在线DevApp替代。详见native-execution-blockers.json。

S010正式源门仍exit1，G3缺正式拒绝case、G5未通过；未改suite标签、基线、审批或官方pin。全部Skill包保持。没有具备本分支完整正式依赖证据的角色，完整通过仍不能增加。D005无新容量/隔离证据不重试，辅助503独立待核。

失败原记录保留：首轮D046夹具多括号使两套未加载，33已过不代表完整组；修正确保真实运行。SLA断言15分钟与同一长行的toHaveLength触发设计分母lint误报，按语句换行，不改lint/白名单/断言值。额外领域7+5=12用例与最终组件有重叠，不累加。Python环境沿用R16锁定环境，不重复建设。

进一步只调用未修改的默认BubblewrapProvider固定安全探测：available=false，bwrap存在，但既定/opt/sandbox/session-seccomp.bpf与/opt/sandbox/node_modules缺失。检查命令exit0不是原生执行通过；不移除seccomp、不传假filter、不装替代运行包。native-safety-probe.log保留原输出。


最终同冻结提交3f4caad0703fbda98118886e6e42049f1218a36d：API组件45/45（8文件）、协议schema1/1、证据设施12/12分别计数；领域12项与45重叠不累加。真实浏览器21/21（原19回归+D0411+D0461），0 skipped/flaky/unexpected，21份trace及277个PNG（含附件重复）。已人工核对D041原图接收1/2、隔离1、nullable-to-required；D046原图有效45分钟、暂停15、剩余-15、breached。API/Web typecheck、API完整lint、库存及角色生成/--check均exit0；正式S010门实际exit1，默认安全探测available=false。精确命令与退出状态见commands-and-cases.json，失败原日志保留。

逐角色派生视图为7运行源码定义+42仅规格+15候选入口=64；受控候选旅程15，原受控业务2及历史聊天7分别保留，不能相加为正式角色数。完整0/64、真实外部0、发布0。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现；本轮未做全200 Runtime重验。可交本地评审测试分支，不可发布。没有推送/合并/部署、生产权限或Mac操作；隔离容器已清理，原12390756分支保留。

下一批可核D045收入运营与D047学习体验的独立原合同及精确依赖再实装，不借候选绕过正式门。正式线先取得现有合法安全沙箱及正常execute审批条件，再验证真实方法输入、运行、输出staging和私有回复写回；当前没有原生方法执行或业务输出回写。G3独立拒绝case、G5合法独立基线、D005容量/隔离证明、辅助503继续按各自缺口跟踪，不扩权、不重建镜像、不代审批。
