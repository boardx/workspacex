# GOAL-64 R42 — W006 明确未配置与未批准 PRD 交接零写入

基线bd31f4b9fd7ec0b1495fb040167fb28ef8868a0d；受测冻结57ce5bdce3bc1b778bc65a40c4e17cd10f61c174。干净原云端、单执行者、5.6GB容量，无外部服务/真实租户/Mac。

W006首选核实：现有ingestProjectEvidence读项目AI设置允许的来源，以项目主体抽取并写同项目proposed；它不是普通成员自己私有的待审草案。W006原合同E-stage仍无正式私有暂存接线，S016/S063/S003/S017@1.0.0执行和人类G1/晋升回执没有在此串起。因此不能复用项目抽取来假称“本人私有、别人不能读写、不得自行晋升”。没有新建候选对象、代人确认、改变团队Skill权限或全局注册状态。

实际产品修复：toLinearGraph中的W006默认阶段现在统一抛既有WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED（workflowId=W006）。此前阶段会返回Skill版本指针，看似成功；现在在任何默认阶段明确未配置，不把指针充当产物/暂存/确认。未改目录可用性/已发布定义/冻结pins/allowlist/授权，其他研究图原默认行为保留。两项新增组件测试验证每个W006默认阶段均拒绝，其他W001默认和W006四个版本pin不变；阶段数量不是测试用例数。真实完整D006正向没有增加。

按备选继续原生引用接线：复用R41真实PG/内部Runtime/文件客户端，给现有checkPrdHandoff添加功能验收。即使普通成员能读取自己精确持久化PRD，它没有合法批准时仍prd_review_required。SQL直接比较前/后：workflow_instances=2、workflow_stage_outputs=2、artifact_versions=2、tasks=0、workflow_receipts=0，全部相同；无新Sprint实例、阶段输出、文件、任务或effect receipt。测试没写假批准；prod E2代码没改。旧approved-current/stale/无批准组件回归通过，旧blocking问题/双批准版本/真实plan-only UI证据保留但本轮未重跑，不将这一个拒绝场景扩大为全部E2通过、S067 readiness或W030全链。

真实隔离：本地已有PG镜像（同R41 digest），docker compose -f apps/api/docker-compose.dev.yml -p workspacex-r42 up -d --no-build --pull never postgres；环回PGPORT=56442、WORKSPACEX_DB=wsx_r42_native_reference；没有镜像构建/拉取或与别轮共享服务。合成身份/项目ID沿测试夹具命名r41，在新隔离DB重建，非复用旧租户。pg-receipt.json为本轮实际回执，记录版本、hash、pinned_by、重开和各拒绝、handoff前后SQL计数；PRD内容是合成fixture，真实PG/文件/判权不是模型或Skill执行。没有HTTP/浏览器新截图或trace，不冒用旧证据。服务已down --volumes退出0，容器/网络回收。

验证：首轮8/8、3文件exit0（扩大SQL计数前），first-tests.log。冻结后22/22、6文件exit0，frozen-tests.log：PG综合1、W006未配置2、Sprint5、研究定义12、原生引用1、批准读回1。setup/expect/11个阶段不计成额外用例；未出现本轮测试红灯，R41红灯历史未删。API lint exit0（93/93 manifest、2574文件架构检查）；API typecheck exit0。baseline --check/计划check/diff check均exit0，未新增正式资格套件或独立基线。

开发64/64=100%；受控正向60/64=93.75%；正式0/64=0%；goal.isComplete=false。Skills200仍0PASS/56FAIL/28BLOCKED/116未实现。S067合法独立参考、真实1.1主体/资格缺口保留；D005无新容量证据未操作。下一步：W006要先有带调用者所有权的原生私有proposed暂存合同/存储和真实模型执行凭据，再验证读写隔离及不得代晋升；或者从已授权精确引用消费处补真实用户入口。不能把本轮显式拒绝、PG组件或fixture当新正向角色。无推送/合并/部署/购买或外部账户。
