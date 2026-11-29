# R17：D036 FMEA、D040 指标分母与受限原生 S010 任务适配

本目录仅是 canonical BACKLOG 的证据附件，不另维护总表。基线71479abddb5a4296ea8cdf41e3bf7ede5fbf3cd8；运行代码3dcecdb729706fc960f877fec2c9a549ea11ccaa；修正合法超限测试夹具后的冻结f631f3bdd18b547d1cb928ec818120ca3f4de061，二者运行代码相同。具体命令、退出码、冻结SHA及原始summary见commands-and-cases.json。

D036依据原角色合同FMEA/控制计划任务，新增 /agent→/work-stack/quality 狭窄候选组件：RPN=S×O×D，评分为声明1–10序数，不是概率；高严重度独立复核，低RPN不能掩盖。10/1/1与5/2/1同RPN10却有不同复核状态，未知评分不补零；建议评分变坏要标出，控制证据即使documented也只待人工验证，不能自动关闭CAPA/接受风险。字段阈值是声明值，不是已批准组织政策。它不是已资格FMEA Skill、正式D036 Agent或完整质量闭环。

D040依据指标/数据解释任务，新增 /agent→/work-stack/analytics：小组1/2、大组90/100合计91/102=89.2157%，不是平均分组百分比70%。把大组分母改200得到45.0495%；缺失时只给已知子集比例，完整指标为未知，未知分母不能声称加权覆盖率。零分母不是0%，分子超分母/重复组/非互斥声明拒绝。分组互斥与总体完整性仍是声明，未读真实SQL、未验证源总体或因果/显著性，不写仓库。

两角色业务内核、精确源/adapter/lock坐标、专属接口、三种输入的不可变产物与generated事件分开；复用既有Files/ObjectStore/PG和项目权限，普通成员真实目录入口、刷新同版、跨项目声明/无项目管理员/观察员拒绝，复制JSON无真实执行审计404。creator=user/agent_run_id=null，不伪造AgentRun。原合同要求已批准Skill/Workflow和Agent生命周期，当前只是候选能力证据，不声称已满足正式合同或创建另一套Agent执行栈。D036 W055/W056/W057/W059，S011/S158/S161/S162/S156/S018/S010及FMEA/SPC/Control Plan缺口；D040 W057/W058/W059/W060，S157/S158/S159/S160/S161/S162/S164/S172，正式依赖与资格未完成，不把领域组件当Skill。

S010产品代码小步：显式S010-role-trial-v1任务经现有ToolExecutionAuthority逐次许可后，读取同一run的既有findLocator端口和真实唯一挂载不可变包，复用原适配器；要求prepared subjectRef.projectId等于真实项目，缺项目/跨项目/不支持版本或输入拒绝。新1.0.1必须明确给合成风险，不推断旧文本；旧1.0.0显式JSON任务保留原始字节，普通自由文本未改。D001/D007标签仅兼容协议输入，不授予角色身份。响应含原始任务SHA256和服务端版本坐标，Python中间件在审批/复查后验证原始任务摘要，再只把派生task交给工具处理器，检查/审批仍绑定原始调用。准备任务包8KiB UTF8 JSON预算，保留既有受限HTTP回调，不放大传输或隔离。

真实独立合成PG run/lease/context和真实S010两版本导入，内部注册HTTP与Python同步/异步中间件实测：双版本拒绝dispatch0；单版新协议传入处理器的JSON与RiskCandidateInput逐字段相等，正向handler各调用1次；跨项目、无项目、取消和合法但超预算输入拒绝；旧版任务字节/版本保持。处理器只是探针，未调用模型、真正call_skill方法或Skill脚本，未声称普通成员发起官方私有会话；独立trial四执行另有真实UDS/L2和对象回读，不拼成同一条私有全链。原始nativeTaskPreparation/nativeS010Authorization见s010-evidence，derived摘要注明来源。

权限路径lint最初拒绝新增chat_threads查询，原失败日志保留；撤回该查询，改用已存在findLocator，不动白名单/权限例外。超限测试第一次用900字符cause，违反已有200上限而42/43；保留原日志/summary/回执，改用字段合法的20个200字符cause，先验证输入合同且整体>8KiB再断言拒绝。没有改Skill schema或预算来让测试过。

S010正式源门仍exit1，G3缺正式拒绝case，G5未通过；没有改suite标签、基线、审批或Skill通道，官方pin和所有Skill包字节保持。正式私有角色资格、完整模型/Skill运行、远端Skill内容一致性和发布前复核仍待验证。D005无新VFS累计解包/暂存/可写空间证据，保持不拉取/run/构建镜像，不触发ACR；复用原Python锁定环境，无新环境建设。辅助503独立待核。

最终：同冻结候选浏览器19/19，0 skipped/flaky；API组件43/43、schema1/1、Python权限中间件28/28、证据设施12/12分开计数。最终API typecheck、Web typecheck/构建、完整API lint及派生检查均exit0。19trace、253原PNG含附件重复；两角色业务原图已核对。64来源7运行源码+44仅规格+13候选，受控候选13，原受控业务2/历史聊天7另计；完整0/64、真实外部0、发布0。Skills严格200分母未变。下一批D041 schema/lineage、D046支持SLA与真实Skill/普通私有会话未验证段。可交本地评审，不可发布。

复现沿用components.sh/browser.sh与仓库with-test-isolation入口；Python环境配置见上一轮commands-and-cases.json的锁定uv命令，现有环境直接复用。本轮无新的依赖环境建设或镜像操作。
