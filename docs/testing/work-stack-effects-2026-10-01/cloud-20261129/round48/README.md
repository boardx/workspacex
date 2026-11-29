# GOAL-64 R48 — 原生 PRD → 共享确定性检查 → 非发布准备模块

基线95528795ffcf848a86b6daea28b90a3ce0424944；受测冻结d92e9bf48363f82ff018b0f7d7769fee382d91fa。干净原云端单执行者、5.6GB余量。W004提案、Skill与canonical资格套件无改，不重试D005或S067旧门。

合同边界：S0671.1 §4 D4要求冻结PRD只读检查并定位阻塞；但当前W029原生产物不是1.1完整Draft，不能自动升级/补出acceptance/goals或假装模型/独立评议。新模块永远标W029_NATIVE_PRD_NOT_S067_1_1、requiresSemanticReview=true，requirements/goals=UNCHECKED_LEGACY_FORMAT、semanticAssessment=NOT_EXECUTED。无问题集只意味canonical输入映射无已知问题，不是正式ready。

实际应用接线：从prd-candidate-review提取collectPrdStructuralBlockers供完整候选结构检查与原生可验证子集复用，原14项开发规则回归不变。native-prd-preparation.prepareNativePrdReadiness经已验证的resolveNativePrdReference调用真实Runtime判权、PG阶段记录、组织内精确文件版本/组合hash校验；只从同一份已校验的不可变provenance读取canonical问题，不从调用者传入问题。当前批准/精确版本匹配后才把blocking-question检查标为已验证，其他前置明确不可用。没有将旧要求字段映射成1.1。

已有内部消费者checkCanonicalPrdQuestions改为消费同一准备逻辑的旧Output DTO，保留原状态/原因/阻塞字段；Runtime增加internal-only preparePrdReadiness。旧路径仍先正常get再解析引用，不改成员/发起人/审批人规则。输出startsWorkflow=false、writesPlanOrTasks=false，模块publishes=false；没有方法运行/注册、版本晋升、发布或新公共端点。这里的API实测是原生Runtime内部应用API，不是HTTP测试。旧canonical HTTP控制器保持原契约，但本轮未发HTTP/跑浏览器。

真实隔离PG跨层：workspacex-r48/环回56448/数据库wsx_r48_prd_preparation，已有PG镜像--no-build --pull never。普通合成consultant A发起、同org普通B/跨org A拒绝。一个原生artifact的真实版本1/2/3，三份合成PRD与持久化provenance：分别准确读出Q-R48-1、Q-R48-2、明确空集；新客户端/新Runtime重开一致，已有canonical消费者输出严格相等。追加版本后旧v1实际head=3，结果stale_prd，旧Q-R48-1为历史字节记录而非当前readiness；不换最新引用。错版/同org另一发起人/跨org/撤org成员后统一PRD_REFERENCE_UNAVAILABLE，无cause或被拒问题内容。此处验证的是撤组织成员，不声称只撤项目权限也同样影响既有Workflow可见策略。

**夹具边界**：PRD内容和approvedContent/approval数据库行是明确的隔离测试依赖（ISOLATED_FIXTURE_NOT_REAL_SIGNOFF）。使用真实原生物化、PG与文件hash/读者，不调用真实人类审批API、不代真实人签核、不把夹具当G4/Skill执行或独立基准证据。正常批准路径已有旧证据不在本轮重算。每版创建是setup；读取阶段前后各计数不变。最终版本3/实例3/阶段输出3/tasks0/receipts0，前后完全相等，未产生后续工作流/规划/任务或effect。pg-receipt.json保存版本/源hash/实际问题ID/准备状态/失效/拒绝与计数。

首次15/15二文件exit0；冻结22/22五文件exit0（新PG综合1+开发规则14/原生引用1/批准读回1/Sprint5），expect/3个版本不计额外用例。API typecheck/lint、baseline/计划/diff check均exit0；无本轮失败。完整first-tests/frozen-tests/log保留；没有新HTTP/浏览器截图/trace或真实模型/Skill评测。专属PG down --volumes清理见service-cleanup.log。

下一最小解锁：合法S0671.1原生格式/精确来源解析与真实语义主体、独立参考/审阅校准仍需原门，不能靠本准备模块替代。可继续只读支持其他已经存在的精确产物格式及验证缺失元数据，但不能静默改写旧PRD、补目标/验收或将未知当就绪。当前不发布/不晋升，S067 G3/G4/G5没有新通过，D005无容量新证据不操作。

开发64/64=100%、受控正向60/64=93.75%、正式0/64=0%，goal.isComplete=false；64/200分母、真实外部/发布0不变。无Mac、推送、合并、部署、购买、真实租户或外部服务。
