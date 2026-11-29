# GOAL-64 R47 — W055 精确来源与输入质量只读检查

基线ce74a12288244cfbb6cc5eabd30b24eb55b93a28；受测冻结3586d591a1534f71d71c88368820bce75eccccf8。干净原云端单执行者、5.6GB余量。PROP-W004-OWNER-001保持待审，文件未改，不采纳/创建职责、不改H1。

分支选择依据：W006 §3决策5明确capture-followups只产resolve-open-question、ownerHint=null、author-only/draft-not-sent，留CaptureReview只读清单，不落board/task。项目可见proposed或共享Files不能充私有暂存。本轮没有原生S017执行主体与独立私有保存/撤回合同可复用，因而按委托改做W055只读来源/输入质量检查，没有新增W006保存/晋升路径，不再重复试建“私有”项目文件。

实际应用：parseProcessInspection接受W055手动准备输入的严格有界子集，核mode必填、诊断trigger、pilot计划/结果引用、时区、重复来源/重复pilot；不改已发布Workflow schema。内部精确引用形式artifact-version:<native version ID>是本检查器的明确来源适配子集，不声称支持所有原合同opaque ref。PgProcessInputInspector经既有组织成员、Files可见版本谓词、authorize/read.allHands及discloseDecided逐来源判权，再验证原生upload单文件、实际对象字节和组合content hash。仅支持≤256KiB原生单文件上传，其他来源需独立适配，无latest/跨租户回退、不返回原文/存储键，不从输入声明owner产生权限。任一无权限/错版/坏输入/坏字节统一PROCESS_INPUT_UNAVAILABLE，无cause/内容。只读SQL，无写入、无新表/迁移/公共端点/注册。

业务结果是输入质量提示，不是S018/S011：只有policy-doc声明时NO_OBSERVATIONAL_SOURCE_DECLARED，加入另一精确event-log版本后该声明缺口消失；**observationVerified仍false**，不根据标签或文件存在推断真实观察。PROCESS_OWNER_BINDING_UNRESOLVED/POLICY_REFERENCE_NOT_RESOLVED始终保留；analysis-team提示须H1授予；pilot计划和指标另需resolver。workflowReady/writes恒false，不是P1准入成功、模式工作流、流程负责人确认或业务诊断。

真实PG验证：workspacex-r47/环回56447/数据库wsx_r47_process_input，本地已有PG镜像--no-build --pull never。合成普通consultant/project member A、同组织但无项目关系B、另一租户；2份原生上传版本，精确hash/size读回，新服务/新FsObjectStore重开一致，声明制度与制度+事件产生不同质量提示。缺trigger、非法timezone、重复ref、pilot缺引用、错版、同组织无权、跨org、撤项目成员后全部拒绝。前后版本2/workflow0/tasks0/provenance0完全一致（源文件是setup正常物化，本检查器未保存业务对象或审计事件）。pg-receipt.json保存原始结果与计数，所有文本合成，无真实客户/模型/Skill。

首轮1/1 exit0；冻结10/10四文件exit0（新PG综合1、原Sprint5/批准1/未接线保护3），first-tests/frozen-tests.log完整保留；expect/多种场景不计额外用例。API lint exit0；typecheck exit0。baseline/计划/diff check完成，无产品测试红灯。旧E2批准/失效组件回归保留，未重跑完整E2浏览器；没有新HTTP或UI截图/trace，内部检查器未挂公开入口。服务down --volumes结果见service-cleanup.log。

本切片不需要用户新权限；完整W055仍需原合同processOwnerRole权威解析、policy/plan/metric源resolver、mode运行图、精确方法与人审，不能以本组件代替。W004提案等用户审阅；S067独立材料、D005容量旧缺口只保留，未重跑门禁或拉镜像。下一可独立实施项为其余合法来源适配与pilot引用只读解析；到正式运行时必须保留负责人/权限/阶段门。

开发64/64=100%，受控正向60/64=93.75%，正式0/64=0%，goal.isComplete=false；64/200分母、真实外部/发布0不变。没有把输入检查当新D007正向。无Mac、push/merge/deploy、购买、真实租户或外部模型。

收尾：baseline/计划/diff check与冻结后源码无差异均exit0；专属PG容器/网络down exit0、无运行Docker容器，余量5.6GB。原始日志与回执哈希封存。
