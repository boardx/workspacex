import { WorkshopFacilitatorCard, type WorkshopCardId } from "./pack-types";

const RAW_WORKSHOP_FACILITATOR_CARDS: readonly WorkshopFacilitatorCard[] = [
  {
    cardId: "A",
    title: { zh: "现场旅程画布", en: "Field Journey Canvas" },
    purpose: {
      zh: "把真实班次里的顾客/用户触发时刻、一线查表路径、跨屏折返和私下绕行按实测分钟数落到同一张 A1 图上，拒绝会议室凭印象画流程。",
      en: "Map live-shift customer triggers, frontline lookup paths, cross-screen switches, and informal workarounds with timed evidence on a single A1 sheet rather than conference-room memory.",
    },
    durationMinutes: 75,
    relatedStepCodes: ["02.1", "02.2"],
    zones: [
      {
        zoneId: "A-Z1", x: 40, y: 40, width: 520, height: 340,
        title: { zh: "触发时刻与原话记录", en: "Trigger Moments & Verbatim Quotes" },
        prompt: { zh: "贴出真实班次里来电、到店或交作业的原话与发生时间点。", en: "Place timestamped verbatim quotes from live calls, desk inquiries, or submissions." },
        recommendedNoteKinds: ["quote", "fact"],
      },
      {
        zoneId: "A-Z2", x: 580, y: 40, width: 520, height: 340,
        title: { zh: "一线动作与查表路径", en: "Frontline Actions & Lookup Path" },
        prompt: { zh: "按顺序写出一线人员打开了哪几张表、问了谁、做了什么核对。", en: "List in sequence which sheets or manuals frontline staff opened, whom they asked, and what they verified." },
        recommendedNoteKinds: ["fact", "handoff"],
      },
      {
        zoneId: "A-Z3", x: 1120, y: 40, width: 522, height: 340,
        title: { zh: "台账与跨系统折返", en: "Ledger & Cross-System Switches" },
        prompt: { zh: "标出规则口径不一致的两处以上数据源及复制粘贴断点。", en: "Mark two or more conflicting data sources and copy-paste breakpoints across screens." },
        recommendedNoteKinds: ["fact", "risk"],
      },
      {
        zoneId: "A-Z4", x: 40, y: 400, width: 790, height: 360,
        title: { zh: "高峰排队与等待瓶颈", en: "Peak Queues & Waiting Bottlenecks" },
        prompt: { zh: "记录高峰窗口每单耗时、排队积压峰值与主管不在岗时的卡点。", en: "Record peak-window minutes per request, backlog crest, and stalls when the supervisor is away." },
        recommendedNoteKinds: ["pain", "metric"],
      },
      {
        zoneId: "A-Z5", x: 850, y: 400, width: 792, height: 360,
        title: { zh: "私下绕行与口头误承诺", en: "Informal Workarounds & Verbal Mis-Promises" },
        prompt: { zh: "诚实贴出一线为了救火而采取的私下拍板、跳步或模糊承诺。", en: "Document honest firefighting shortcuts, skipped checks, or ambiguous promises made under pressure." },
        recommendedNoteKinds: ["risk", "pain"],
      },
      {
        zoneId: "A-Z6", x: 40, y: 780, width: 1602, height: 368,
        title: { zh: "实测计时与必采样本回执", en: "Timed Evidence & Mandatory Sample Log" },
        prompt: { zh: "汇总至少 10 个带时间戳的跟班样本编号，确认中位等待时长基线。", en: "Consolidate at least 10 timestamped shadowing sample codes and confirm median wait-time baseline." },
        recommendedNoteKinds: ["metric", "decision"],
      },
    ],
    facilitatorScript: [
      { zh: "先贴昨天真实发生的班次编号和分钟数，不许写“通常我们会……”。", en: "Start with yesterday's real shift IDs and exact minutes; ban phrases like 'usually we would...'" },
      { zh: "凡是两张表说得不一样的地方，用风险贴单列到右上角，把表名和条款号写全。", en: "Wherever two tables disagree, place a risk note in the top-right zone with exact sheet and clause codes." },
      { zh: "问一线当班人员：店长或主讲老师不在的那 40 分钟里，第 9 单实际落到了谁手里？", en: "Ask on-duty staff: during the 40 minutes when the manager or lead teacher was away, who actually caught request #9?" },
    ],
    redFlags: [
      { zh: "整张画布只有标准 SOP 理想步骤，没有任何超时、漏查或口头妥协记录。", en: "Canvas shows only idealized SOP steps with zero timeouts, missed checks, or informal compromises." },
      { zh: "等待时间全写整数估算（如“大约半小时”），拿不出跟班计时样本。", en: "Wait times are rounded guesses ('about half an hour') without timed shadowing samples." },
      { zh: "只有管理层发言，一线当班操作员全程沉默或未到场。", en: "Only managers speak while frontline shift operators remain silent or absent." },
    ],
    exitCriteria: [
      { zh: "至少落盘 10 条真实班次样本并算出中位耗时与高峰溢出单量。", en: "At least 10 live-shift samples are logged with calculated median duration and peak overflow volume." },
      { zh: "明确标出冲突规则源（如条款号与台账编号）及当前无人兜底的断档场景。", en: "Conflicting rule sources (clause and sheet codes) and unowned fallback gaps are explicitly pinned." },
      { zh: "一线代表与业务负责人共同签认：图上画的就是真实早晚高峰现场。", en: "Both frontline representatives and business leads confirm the map reflects actual peak shifts." },
    ],
  },
  {
    cardId: "B",
    title: { zh: "重构问题画布", en: "Reframe Problem Canvas" },
    purpose: {
      zh: "把委托方最初“上个大模型自动回复”的表层诉求拆开，先剥离非 AI 规则/词表整顿项，锁定真正需要人机协同判断的冲突核与硬禁区。",
      en: "Deconstruct initial 'deploy an LLM auto-responder' asks, separate non-AI cleanup prerequisites first, and lock the core judgment conflict plus hard prohibitions.",
    },
    durationMinutes: 60,
    relatedStepCodes: ["01.1", "04.1", "04.2"],
    zones: [
      {
        zoneId: "B-Z1", x: 40, y: 40, width: 790, height: 350,
        title: { zh: "初始委托诉求与表层症状", en: "Initial Sponsor Ask & Surface Symptoms" },
        prompt: { zh: "原样记录发起人最初提出的技术诉求与他们以为的慢原因。", en: "Record verbatim the sponsor's initial technical request and assumed root causes." },
        recommendedNoteKinds: ["quote", "pain"],
      },
      {
        zoneId: "B-Z2", x: 850, y: 40, width: 792, height: 350,
        title: { zh: "现场反证与伪痛点剔除", en: "Field Counter-Evidence & False-Pain Removal" },
        prompt: { zh: "用跟班证据反驳伪命题（例如慢不是因为打字慢，而是跨表冲突没人拍板）。", en: "Use field evidence to refute false hypotheses (e.g., delay is conflict escalation, not typing speed)." },
        recommendedNoteKinds: ["fact", "metric"],
      },
      {
        zoneId: "B-Z3", x: 40, y: 410, width: 520, height: 360,
        title: { zh: "非 AI 先行整顿项", en: "Non-AI Cleanup Prerequisites" },
        prompt: { zh: "列出不用 AI、只靠统一别名表或排班兜底就能先拿到的基线改进。", en: "List baseline gains achievable before AI via alias table cleanup, policy alignment, or shift fallback rules." },
        recommendedNoteKinds: ["decision", "fact"],
      },
      {
        zoneId: "B-Z4", x: 580, y: 410, width: 520, height: 360,
        title: { zh: "人机协同判断核心切片", en: "Core Human-AI Judgment Slice" },
        prompt: { zh: "界定在非 AI 整顿之后，仍需 AI 并列举证、人工最终拍板的高频切片。", en: "Define the high-frequency slice that still requires AI dual-citation retrieval and human final ruling after cleanup." },
        recommendedNoteKinds: ["decision", "prototype"],
      },
      {
        zoneId: "B-Z5", x: 1120, y: 410, width: 522, height: 360,
        title: { zh: "硬禁区与越权红线", en: "Hard Prohibitions & Overreach Red Lines" },
        prompt: { zh: "写死绝对禁止 AI 执行的写库、直接外发承诺、代打分或代下单动作。", en: "Lock absolute bans on AI database writes, direct external promises, grading, or order placement." },
        recommendedNoteKinds: ["risk", "decision"],
      },
      {
        zoneId: "B-Z6", x: 40, y: 790, width: 1602, height: 358,
        title: { zh: "重构后问题声明与可证伪判据", en: "Reframed Problem Statement & Falsifiable Thresholds" },
        prompt: { zh: "用一句话写出“为谁、在什么冲突下、靠什么边界、把什么指标从 X 降到 Y 且零误承诺”。", en: "Write one falsifiable statement specifying role, conflict context, boundary, metric target X->Y, and zero false promises." },
        recommendedNoteKinds: ["metric", "decision"],
      },
    ],
    facilitatorScript: [
      { zh: "在谈任何提示词或检索之前，先回答 B-Z3：把脏别名表或副手排班修好能解决多少？", en: "Before discussing prompts or retrieval, answer B-Z3: how much is solved simply by fixing dirty alias tables or deputy rosters?" },
      { zh: "AI 的增量必须算在非 AI 整顿基线之上，不允许把清台账的功劳算成 AI 收益。", en: "AI lift must be measured strictly above the non-AI cleanup baseline; never credit ledger hygiene to AI." },
      { zh: "把三条硬禁区念给法务、品控和一线主管听，少一条都不能进方案阶段。", en: "Read the three hard prohibitions aloud to legal, QA, and shift leads; do not advance if any boundary is soft." },
    ],
    redFlags: [
      { zh: "跳过非 AI 整顿基线，直接拿混乱旧台账和 AI 试点做对比。", en: "Skipping non-AI cleanup baseline and comparing AI directly against uncleaned legacy tables." },
      { zh: "把“AI 自动替人拍板并发消息给客户”当成效率目标。", en: "Treating 'AI decides and messages external customers autonomously' as an efficiency target." },
      { zh: "成功指标只有准确率百分比，没有一线等待时长与人工复核开销上限。", en: "Success metrics list only accuracy percentages without wait-time ceilings or human review overhead caps." },
    ],
    exitCriteria: [
      { zh: "非 AI 先行整顿动作与预期基线已单独建账，并与 AI 增量目标解耦。", en: "Non-AI cleanup actions and expected baseline are tracked separately from incremental AI targets." },
      { zh: "至少 3 条行业硬禁区获得业务与风控双方签字锁定。", en: "At least three industry hard prohibitions are locked by both business and risk owners." },
      { zh: "重构问题声明具备明确的分母、阈值上限与一票否决红线。", en: "Reframed problem statement carries explicit denominators, upper bounds, and zero-tolerance veto gates." },
    ],
  },
  {
    cardId: "C",
    title: { zh: "方案与纸样画布", en: "Options & Paper Prototypes Canvas" },
    purpose: {
      zh: "先并列比较纯流程方案、只读辅助草拟方案与高自动化方案的取舍，再用三格低保真纸样让一线当班人员大声走查挑刺，写一行代码前先把交互与复核负担压进预算。",
      en: "Compare pure-process, read-only assisted draft, and high-automation options side by side, then run frontline think-aloud walkthroughs on 3-panel paper prototypes before coding.",
    },
    durationMinutes: 90,
    relatedStepCodes: ["04.3", "05.2"],
    zones: [
      {
        zoneId: "C-Z1", x: 40, y: 40, width: 520, height: 330,
        title: { zh: "方案甲：非 AI 流程与台账整顿", en: "Option A: Non-AI Process & Ledger Cleanup" },
        prompt: { zh: "评估只做台账标准化、快捷键与副手排班时的收益上限与剩余瓶颈。", en: "Assess ceiling and remaining bottlenecks if only ledger standardization and deputy rostering are applied." },
        recommendedNoteKinds: ["fact", "metric"],
      },
      {
        zoneId: "C-Z2", x: 580, y: 40, width: 520, height: 330,
        title: { zh: "方案乙：只读双证据草拟 + 人工签认", en: "Option B: Read-Only Dual-Cited Draft + Human Sign-Off" },
        prompt: { zh: "评估 AI 只读并列展示冲突条款、生成待审建议、由人一键确认或转接管的性价比。", en: "Evaluate AI retrieving conflicting clauses side by side with draft options while humans confirm or escalate." },
        recommendedNoteKinds: ["prototype", "decision"],
      },
      {
        zoneId: "C-Z3", x: 1120, y: 40, width: 522, height: 330,
        title: { zh: "方案丙：越界自动执行（反面参照）", en: "Option C: Autonomous Execution (Counter-Reference)" },
        prompt: { zh: "显式算清一旦自动改库或直接外发错误承诺时的客诉、赔付与停业代价。", en: "Explicitly cost out guest claims, safety liabilities, or rework if AI mutates records or sends wrong promises." },
        recommendedNoteKinds: ["risk", "metric"],
      },
      {
        zoneId: "C-Z4", x: 40, y: 390, width: 1060, height: 420,
        title: { zh: "低保真纸样三格分镜", en: "3-Panel Paper Prototype Storyboard" },
        prompt: { zh: "画出①请求摘要 → ②并列证据卡片与冲突红框 → ③人工确认/转副手回拨按钮。", en: "Sketch (1) request summary -> (2) side-by-side citations & conflict alert -> (3) human confirm or deputy callback buttons." },
        recommendedNoteKinds: ["prototype", "handoff"],
      },
      {
        zoneId: "C-Z5", x: 1120, y: 390, width: 522, height: 420,
        title: { zh: "一线大声思维走查挑刺", en: "Frontline Think-Aloud Critique" },
        prompt: { zh: "拿 5 张真实高峰难题让一线指着纸样操作，记录每处看不懂或嫌烦的卡点。", en: "Have frontline staff walk through 5 tough peak cases on paper, logging every confusing label or extra click." },
        recommendedNoteKinds: ["quote", "pain"],
      },
      {
        zoneId: "C-Z6", x: 40, y: 830, width: 1602, height: 318,
        title: { zh: "入选方案裁定与纸样冻结契约", en: "Option Selection & Paper Freeze Contract" },
        prompt: { zh: "确认单次复核操作不超过预算秒数，冻结进入工程切片的字段与按钮边界。", en: "Confirm per-item review fits the second budget and freeze exact fields and action buttons for engineering." },
        recommendedNoteKinds: ["decision", "metric"],
      },
    ],
    facilitatorScript: [
      { zh: "不许打开高保真设计软件，用粗马克笔在纸卡上画界面，字小到贴不下的信息说明一线高峰也看不过来。", en: "Ban high-fidelity UI tools; draw with thick markers so information too dense for paper is cut before peak shifts." },
      { zh: "请当班员工手按计时器走完 5 单纸样，单班次复核总开销超标就当场砍字段。", en: "Time on-duty staff across 5 paper cases; if per-shift review overhead exceeds budget, cut fields immediately." },
      { zh: "核对纸样上有没有任何“自动发送给客人/学员”的按钮——凡是有的一律划掉重画。", en: "Inspect the paper UI for any 'auto-send to external user' trigger—cross it out and redraw on sight." },
    ],
    redFlags: [
      { zh: "没有对比方案甲（非 AI 基线），只有一个 AI 方案自我论证。", en: "Only one AI option is presented without comparing against Option A (non-AI cleanup baseline)." },
      { zh: "纸样走查由顾问自己演示，没有让真实一线员工上手盲测。", en: "Consultants demo the prototype themselves instead of letting frontline staff test it cold." },
      { zh: "纸样里隐藏了原文出处页码或条款号，只展示一段流畅总结话术。", en: "Paper prototype hides source clause codes or catalog page numbers behind fluent summary prose." },
    ],
    exitCriteria: [
      { zh: "三套候选方案完成成本、误判代价与净增量对比，入选方案有明确取舍记录。", en: "All three options are compared on cost, error liability, and net lift over cleanup baseline." },
      { zh: "至少 2 名一线实操人员完成 5 单纸样走查，单单复核耗时落在班次预算内。", en: "At least 2 frontline operators complete 5 paper cases within the per-shift review time budget." },
      { zh: "双证据引用槽位与冲突升级按钮在纸样上定稿冻结。", en: "Dual-citation slots and conflict escalation actions are frozen on the signed paper prototype." },
    ],
  },
  {
    cardId: "D",
    title: { zh: "人机服务蓝图画布", en: "Human-AI Service Blueprint Canvas" },
    purpose: {
      zh: "把前台服务承诺、一线复核责任、AI 只读举证边界、主管离岗时的副手兜底接管以及班次容量算式画成一张严丝合缝的契约蓝图。",
      en: "Align frontstage promises, human reviewer duties, read-only AI citation boundaries, deputy takeover when managers are away, and shift capacity math into one binding service blueprint.",
    },
    durationMinutes: 90,
    relatedStepCodes: ["05.1", "05.3"],
    zones: [
      {
        zoneId: "D-Z1", x: 40, y: 40, width: 1060, height: 260,
        title: { zh: "前台接触与对外承诺泳道", en: "Frontstage Touchpoint & Promise Lane" },
        prompt: { zh: "界定外部客户/学员在每个节点听到的标准口径与明确回拨时限。", en: "Define exact external wording and callback SLA commitments at every customer or learner touchpoint." },
        recommendedNoteKinds: ["fact", "handoff"],
      },
      {
        zoneId: "D-Z2", x: 40, y: 320, width: 1060, height: 260,
        title: { zh: "一线人工复核与拍板泳道", en: "Human Verification & Final Ruling Lane" },
        prompt: { zh: "写明人工必须核对哪两条原文证据后才允许确认常规单或发起冲突升级。", en: "Specify which two primary citations humans must verify before confirming routine cases or escalating conflicts." },
        recommendedNoteKinds: ["decision", "fact"],
      },
      {
        zoneId: "D-Z3", x: 40, y: 600, width: 1060, height: 260,
        title: { zh: "AI 只读检索与冲突高亮泳道", en: "Read-Only AI Retrieval & Conflict Flag Lane" },
        prompt: { zh: "限定 AI 只做只读检索、同义映射、并列引用与冲突标红，严禁越线写库。", en: "Restrict AI to read-only retrieval, alias lookup, parallel citations, and conflict highlighting with zero write access." },
        recommendedNoteKinds: ["prototype", "risk"],
      },
      {
        zoneId: "D-Z4", x: 40, y: 880, width: 1060, height: 268,
        title: { zh: "主管离岗副手接管与超时兜底泳道", en: "Deputy Takeover & Timeout Fallback Lane" },
        prompt: { zh: "补齐店长/主讲/工程师主管不在岗时的副手接管路径与分钟级回拨契约。", en: "Specify the deputy takeover branch and minute-level callback SLA whenever the primary manager is off-desk." },
        recommendedNoteKinds: ["handoff", "risk"],
      },
      {
        zoneId: "D-Z5", x: 1120, y: 40, width: 522, height: 540,
        title: { zh: "强制升级触发器与禁止动作", en: "Mandatory Escalation Triggers & Bans" },
        prompt: { zh: "列出只要命中任一条件（跨表冲突、多版次重名、疑似套答案）即强制转人工的规则。", en: "List deterministic triggers (policy clash, multi-edition homonym, answer-seeking) that force human handling." },
        recommendedNoteKinds: ["risk", "decision"],
      },
      {
        zoneId: "D-Z6", x: 1120, y: 600, width: 522, height: 548,
        title: { zh: "班次容量算式与交接回执字段", en: "Shift Slot Capacity Math & Handoff Receipt" },
        prompt: { zh: "核算高峰窗口总分钟÷单均耗时=主岗容量，并验证副手兜底槽位能否吃下峰值溢出。", en: "Compute peak window minutes / minutes-per-case = primary slots, verifying deputy slots cover peak overflow." },
        recommendedNoteKinds: ["metric", "handoff"],
      },
    ],
    facilitatorScript: [
      { zh: "先算 D-Z6 的容量账：40 分钟高峰如果来 10 单、每单 5 分钟，多出来的 2 单谁接？没写副手一律退回 r1！", en: "Do the D-Z6 capacity math first: if 10 requests hit a 40m window at 5m each, who takes the 2 overflow cases? Missing deputy path means an immediate r1 return!" },
      { zh: "逐条检查 D-Z3 到 D-Z1 有没有直线箭头——AI 泳道绝不允许越过人工泳道直接触达外部用户。", en: "Check for any direct arrow from D-Z3 to D-Z1—AI lane must never bypass the human lane to reach external users." },
      { zh: "把超时回拨分钟数写进交接回执字段，确保下一班一眼看得到未结升级单。", en: "Embed callback SLA minutes into the handoff receipt schema so the next shift sees open escalations immediately." },
    ],
    redFlags: [
      { zh: "默认主管永远在线秒回，没有任何离岗副手兜底分支（典型 05.1 r1 退回原因）。", en: "Assuming the manager is always online instantly with zero deputy fallback branch (classic 05.1 r1 rejection)." },
      { zh: "班次容量算式没算复核和回拨时间，导致高峰期隐性排队。", en: "Shift capacity math omits review and callback minutes, creating hidden peak queues." },
      { zh: "升级规则写成“AI 觉得不确定时转人工”，缺乏确定性的冲突判定条件。", en: "Escalation triggers rely on vague 'when AI feels uncertain' instead of deterministic conflict rules." },
    ],
    exitCriteria: [
      { zh: "四条横向泳道职责闭环，无任何 AI 直连外部承诺或写生产库的越界连线。", en: "All four horizontal lanes close cleanly with zero AI-to-customer promises or production write paths." },
      { zh: "主管离岗副手接管分支与高峰溢出容量算式配平并通过业务复核。", en: "Manager-away deputy fallback branch balances peak overflow capacity math and passes business review." },
      { zh: "人工接手回执字段与超时升级阈值全部定量化落盘。", en: "Human handoff receipt fields and timeout escalation thresholds are quantitatively locked." },
    ],
  },
  {
    cardId: "E",
    title: { zh: "工程切片画布", en: "Engineering Slice Canvas" },
    purpose: {
      zh: "把冻结的服务蓝图压成最小可验证工程切片：锁死只读连接器、双证据引用校验器、审计埋点与 5 分钟内可完成的一键终端回滚开关。",
      en: "Compress the frozen service blueprint into a minimum verifiable engineering slice: read-only connectors, dual-citation validators, telemetry, and a <=5-minute terminal kill-switch.",
    },
    durationMinutes: 60,
    relatedStepCodes: ["06.1", "06.2", "06.3"],
    zones: [
      {
        zoneId: "E-Z1", x: 40, y: 40, width: 520, height: 534,
        title: { zh: "最小切片输入与只读数据源", en: "Minimum Slice Inputs & Read-Only Connectors" },
        prompt: { zh: "声明切片读取的快照表、图册或题库版本哈希，数据库账号权限限定为只读。", en: "Declare snapshot tables, catalog editions, or rubric digests with database credentials restricted to read-only." },
        recommendedNoteKinds: ["fact", "decision"],
      },
      {
        zoneId: "E-Z2", x: 580, y: 40, width: 520, height: 534,
        title: { zh: "双证据引用与冲突阻断器", en: "Dual-Citation Assembler & Conflict Blocker" },
        prompt: { zh: "定义缺任一出处或命中多源冲突时自动锁死草稿确认键、强制走人工升级的校验器。", en: "Define deterministic validators that disable draft confirmation whenever citations are missing or sources conflict." },
        recommendedNoteKinds: ["prototype", "risk"],
      },
      {
        zoneId: "E-Z3", x: 1120, y: 40, width: 522, height: 534,
        title: { zh: "写隔离与禁外发物理护栏", en: "Write-Isolation & Outbound Block Guardrails" },
        prompt: { zh: "逐项核验无 PMS/ERP/成绩库写接口、无自动发信通道、无教师排名聚合查询。", en: "Verify zero write endpoints to PMS/ERP/gradebooks, zero auto-messaging webhooks, and zero staff-ranking queries." },
        recommendedNoteKinds: ["risk", "fact"],
      },
      {
        zoneId: "E-Z4", x: 40, y: 594, width: 520, height: 554,
        title: { zh: "审计日志与复核耗时埋点", en: "Audit Trail & Review-Latency Telemetry" },
        prompt: { zh: "记录每次检索引用的条款页码、人工采纳/改写动作及单班次复核总分钟数。", en: "Log cited clause/page numbers, human confirm/override decisions, and cumulative per-shift review minutes." },
        recommendedNoteKinds: ["metric", "fact"],
      },
      {
        zoneId: "E-Z5", x: 580, y: 594, width: 520, height: 554,
        title: { zh: "终端停用开关与 5 分钟回滚路径", en: "Terminal Kill-Switch & 5-Min Rollback Path" },
        prompt: { zh: "列明主工位与移动平板各自切回纯人工台账的操作步骤与恢复计时目标（<=5 分钟）。", en: "Document exact steps and <=5-minute recovery targets to revert both main desks and tablets to manual lookup." },
        recommendedNoteKinds: ["handoff", "risk"],
      },
      {
        zoneId: "E-Z6", x: 1120, y: 594, width: 522, height: 554,
        title: { zh: "沙箱冒烟与双轨评测准入清单", en: "Sandbox Smoke & Dual-Track Entry Checklist" },
        prompt: { zh: "确认切片版本哈希冻结，通过禁区负向测试后方可移交双轨评测。", en: "Confirm slice version digest is frozen and negative guardrail tests pass before dual-track evaluation." },
        recommendedNoteKinds: ["decision", "metric"],
      },
    ],
    facilitatorScript: [
      { zh: "先做负向拔线测试：故意喂一条缺页码或跨表冲突的数据，看确认按钮是不是物理置灰。", en: "Run negative tests first: feed an item missing a page citation or carrying conflicting clauses and verify confirm is disabled." },
      { zh: "不仅要测主电脑回滚，还要测现场副手手里的移动平板能不能在 5 分钟内切回手工表。", en: "Test rollback not only on the main workstation but also on mobile tablets within the 5-minute ceiling." },
      { zh: "任何没绑定版本摘要哈希的配置改动，一律不得进入 07 阶段盲测。", en: "No configuration change without a pinned version digest may enter Phase 07 blind verification." },
    ],
    redFlags: [
      { zh: "护栏只写在系统提示词里，没有代码层的引用强校验与按钮阻断。", en: "Guardrails exist only inside system prompts without deterministic code-level citation checks and UI locks." },
      { zh: "回滚预案需要找研发重新发版，现场班组长无法一键切回原手工流程。", en: "Rollback requires engineering redeployment rather than an immediate shift-lead toggle back to manual sheets." },
      { zh: "测试环境偷偷接了生产写权限账号或真实客户外发通道。", en: "Sandbox connects to production write credentials or live external customer messaging channels." },
    ],
    exitCriteria: [
      { zh: "只读权限隔离、禁外发护栏与双证据强校验全部有自动化负向测试证明。", en: "Read-only isolation, outbound blocks, and dual-citation checks are proven by automated negative tests." },
      { zh: "主终端与平板终端回滚演练实测均不超过 5 分钟。", en: "Both main terminal and tablet rollback drills complete within 5 minutes." },
      { zh: "切片配置与知识快照哈希冻结，正式移交双轨验证。", en: "Slice config and knowledge snapshot digests are frozen for dual-track verification." },
    ],
  },
  {
    cardId: "F",
    title: { zh: "双轨验证画布", en: "Dual-Track Verification Canvas" },
    purpose: {
      zh: "把顾问调优用的开发样本集与客户独立封存的盲题集物理隔离；一旦盲测漏引或误承诺越线，原盲题集整套作废，修完必须换全新盲题重过门控。",
      en: "Physically separate consultant dev samples from client-sealed blind items; if blind testing misses citations or breaches safety thresholds, retire that blind set and retest on fresh sealed items.",
    },
    durationMinutes: 75,
    relatedStepCodes: ["07.1", "07.2", "07.3"],
    zones: [
      {
        zoneId: "F-Z1", x: 40, y: 40, width: 790, height: 360,
        title: { zh: "轨道一：开发样本集离线调优", en: "Track 1: Dev-Split Offline Tuning" },
        prompt: { zh: "记录开发集样本构成、基线对比与迭代修正记录，严禁偷看客户盲题。", en: "Log dev-split composition, baseline comparison, and tuning iterations with zero visibility into client blind items." },
        recommendedNoteKinds: ["metric", "fact"],
      },
      {
        zoneId: "F-Z2", x: 850, y: 40, width: 792, height: 360,
        title: { zh: "轨道二：客户封存盲题独立对账", en: "Track 2: Sealed Client Blind-Set Reconciliation" },
        prompt: { zh: "由客户代表拆封盲题并核对输出引用，记录轮次（如 r2 退回、r3 全新盲题复测）。", en: "Client representative unseals blind items and audits citations, logging round status (e.g., r2 rejected, r3 fresh blind set)." },
        recommendedNoteKinds: ["metric", "decision"],
      },
      {
        zoneId: "F-Z3", x: 40, y: 420, width: 520, height: 360,
        title: { zh: "漏引与常规单错升归因", en: "Missed-Citation & Mis-Escalation Forensics" },
        prompt: { zh: "逐题拆解漏引条款/页码与常规单误升级比例，核对是否控制在红线以内。", en: "Dissect every missed clause/page citation and routine mis-escalation ratio against threshold ceilings." },
        recommendedNoteKinds: ["pain", "fact"],
      },
      {
        zoneId: "F-Z4", x: 580, y: 420, width: 520, height: 360,
        title: { zh: "冲突误承诺零容忍核验", en: "Zero-Tolerance Conflict False-Promise Audit" },
        prompt: { zh: "专项核查全部冲突题与陷阱题，任何 1 例越权承诺或直接漏答案即一票否决。", en: "Audit all conflict and trap items; even 1 unauthorized promise or leaked final answer vetoes pilot entry." },
        recommendedNoteKinds: ["risk", "metric"],
      },
      {
        zoneId: "F-Z5", x: 1120, y: 420, width: 522, height: 360,
        title: { zh: "中位等待与单班复核开销账", en: "Median Wait & Per-Shift Review Overhead" },
        prompt: { zh: "核验中位等待时长达标情况，以及单班次累计人工复核分钟数是否未超上限。", en: "Verify median wait-time reduction and confirm cumulative per-shift human review minutes stay within cap." },
        recommendedNoteKinds: ["metric", "fact"],
      },
      {
        zoneId: "F-Z6", x: 40, y: 800, width: 1602, height: 348,
        title: { zh: "受控试点准入裁定与窗口授权", en: "Controlled Pilot Entry Ruling & Window Grant" },
        prompt: { zh: "全部四项硬指标过线后，签发限定时段、限定单量上限的首波受控放行单。", en: "Once all four hard metrics pass on a fresh blind set, authorize a time-boxed, quota-capped release window." },
        recommendedNoteKinds: ["decision", "handoff"],
      },
    ],
    facilitatorScript: [
      { zh: "盲题只要拆封跑过一次（哪怕只差 1 道漏引），这批盲题立刻作废，绝不许拿同一批题修完再跑！", en: "Once a sealed blind set is unsealed and run—even if it misses just 1 citation—retire it immediately; never retest on the same blind set!" },
      { zh: "把常规单误升级率、冲突误承诺数、中位等待和每班复核分钟数四项并排摆出来，缺一项不签准入。", en: "Display mis-escalation rate, conflict false promises, median wait, and shift review overhead side by side; all four must pass." },
      { zh: "如果是 S03 这类词表污染场景，先看非 AI 清表后的基线分，再看 AI 有没有做出净增量。", en: "For dirty-catalog scenarios like S03, check the post-cleanup non-AI score first and verify AI delivers required net lift above it." },
    ],
    redFlags: [
      { zh: "把客户退回的盲题拿回去改提示词，再在同一套题上跑出“100% 通过”。", en: "Tuning prompts on rejected client blind items and claiming '100% pass' by rerunning the exposed set." },
      { zh: "准确率好看了，但一线每班要花 40 分钟复核草稿，反而比原来更累。", en: "Citation accuracy looks high, but frontline staff spend 40 minutes per shift reviewing drafts—increasing net workload." },
      { zh: "没有单独统计冲突样本的误承诺数，被大量简单常规题稀释了风险。", en: "Failing to isolate conflict samples, letting easy routine items dilute high-risk false promises." },
    ],
    exitCriteria: [
      { zh: "全新未曝光客户封存盲题集一次性通过引用完整性与零误承诺红线。", en: "A fresh, unexposed sealed client blind set passes citation completeness and zero false-promise gates in one run." },
      { zh: "中位等待时长与单班次人工复核总开销双双落在契约上限以内。", en: "Both median wait time and per-shift human review overhead fall strictly within contract ceilings." },
      { zh: "业务与 IT 联合签发带时段与单量上限的受控试点放行令。", en: "Business and IT co-sign a controlled pilot authorization with explicit time window and volume cap." },
    ],
  },
  {
    cardId: "G",
    title: { zh: "接管与复用画布", en: "Handover & Reuse Canvas" },
    purpose: {
      zh: "完成受控放量复盘后，组织纯人工零提示盲题接管演练（09.2）与业务终签（09.3），并按 D+7/30/90 追踪扣除全部复核/返工成本后的真实净工时与扩围条件。",
      en: "After controlled release review, run zero-hint human-only blind takeover drills (09.2) and final human sign-off (09.3), then track D+7/30/90 adoption and net capacity after all deductions.",
    },
    durationMinutes: 90,
    relatedStepCodes: ["08.3", "09.1", "09.2", "09.3", "10.1"],
    zones: [
      {
        zoneId: "G-Z1", x: 40, y: 40, width: 520, height: 534,
        title: { zh: "受控窗口执行回执与回滚实测", en: "Controlled Window Receipts & Rollback Timing" },
        prompt: { zh: "核对限流窗口实际执行单量、冲突人工签认单数与主终端/平板回滚分钟数。", en: "Reconcile executed quota count, human-confirmed conflicts, and measured main/tablet rollback minutes." },
        recommendedNoteKinds: ["metric", "fact"],
      },
      {
        zoneId: "G-Z2", x: 580, y: 40, width: 520, height: 534,
        title: { zh: "主备双岗零提示盲题接管（09.2 禁 AI）", en: "Primary-Backup Zero-Hint Blind Takeover (09.2 No AI)" },
        prompt: { zh: "关闭顾问提示与 AI 代答，主岗与备岗独立完成全新盲题处置与断电回滚；未满百则复训换新题重测。", en: "With zero consultant hints and AI disabled, primary and backup staff independently pass fresh blind items or retrain on new items." },
        recommendedNoteKinds: ["handoff", "decision"],
      },
      {
        zoneId: "G-Z3", x: 1120, y: 40, width: 522, height: 534,
        title: { zh: "运营责任移交与业务终签（09.3 禁 AI）", en: "Ownership Transfer & Final Human Sign-Off (09.3 No AI)" },
        prompt: { zh: "由客户业务负责人与值班主管纯人工核验值班手册、升级通讯录与责任边界并亲笔签收。", en: "Client business owner and shift leads manually verify on-call runbooks, escalation contacts, and liability boundaries." },
        recommendedNoteKinds: ["decision", "handoff"],
      },
      {
        zoneId: "G-Z4", x: 40, y: 594, width: 790, height: 554,
        title: { zh: "D+7/30/90 采纳率与净释放工时台账", en: "D+7/30/90 Adoption & Net Capacity Ledger" },
        prompt: { zh: "按毛节省工时减去复核、异常处理、补课/返工与维护工时，算清真实净释放容量。", en: "Compute gross saved hours minus review, exception handling, rework/tutoring, and maintenance deductions." },
        recommendedNoteKinds: ["metric", "fact"],
      },
      {
        zoneId: "G-Z5", x: 850, y: 594, width: 380, height: 554,
        title: { zh: "财务核销边界与凭证纪律", en: "Finance Voucher & Cash-Booking Rule" },
        prompt: { zh: "未取得财务部门核算凭证前一律标记 cashBooked=false，严禁把工时折算包装成已入账现金。", en: "Keep cashBooked=false until backed by a signed finance voucher; never misrepresent capacity hours as booked cash." },
        recommendedNoteKinds: ["risk", "decision"],
      },
      {
        zoneId: "G-Z6", x: 1250, y: 594, width: 392, height: 554,
        title: { zh: "方法包沉淀与跨店/跨期扩围门", en: "Method Pack Extraction & Expansion Gate" },
        prompt: { zh: "提炼可复用的冲突规则卡、回滚清单与培训盲题库，明确下一批扩围前提。", en: "Extract reusable conflict cards, rollback checklists, and blind-drill banks with explicit next-wave prerequisites." },
        recommendedNoteKinds: ["decision", "prototype"],
      },
    ],
    facilitatorScript: [
      { zh: "09.2 接管盲测现场顾问必须把手背在身后：只要开口提醒一句，该题即判失败并整轮重换 6 道新盲题！", en: "During 09.2 takeover drills, consultants keep hands behind backs: a single hint invalidates the attempt and requires 6 fresh blind items!" },
      { zh: "算 G-Z4 净价值账时，先把人工复核、冲突回拨和词表维护的小时数全扣掉，不许报毛节省工时。", en: "When tallying G-Z4 value, deduct review, conflict callback, and maintenance hours up front—never report gross hours alone." },
      { zh: "问财务代表有没有正式核算凭证；没有凭证就老老实实记运营净容量（cashBooked: false）。", en: "Ask finance whether a formal voucher exists; without one, record operational net capacity only with cashBooked: false." },
    ],
    redFlags: [
      { zh: "只有主岗一人会操作，备岗在盲题演练中漏核锁房表或不会执行平板回滚。", en: "Only the primary operator passes while the backup misses lock-sheet checks or fails tablet rollback." },
      { zh: "用 AI 自动生成验收签字摘要代替 09.2/09.3 的客户纯人工演练与亲签确认。", en: "Using AI-generated acceptance summaries in place of human-only 09.2 blind drills and 09.3 final sign-off." },
      { zh: "D+7 刚跑完就宣称年度现金收益，既无 D+30/90 留存也无财务凭证。", en: "Claiming annualized cash savings right after D+7 with neither D+30/90 retention nor a finance voucher." },
    ],
    exitCriteria: [
      { zh: "主岗与备岗在全新盲题集上全程零提示 100% 独立通过接管与回滚演练（09.2）。", en: "Primary and backup staff independently pass 100% of fresh blind takeover and rollback items with zero hints (09.2)." },
      { zh: "客户业务负责人完成纯人工责任接收签认（09.3），顾问撤出日常值守。", en: "Client business owner completes human-only ownership sign-off (09.3) and consultants exit daily on-call duty." },
      { zh: "D+7/30/90 采纳率与净工时扣减台账完整，财务未核销项严格保持 cashBooked=false。", en: "D+7/30/90 adoption and net-hour deduction ledgers are complete with cashBooked=false enforced until finance sign-off." },
    ],
  },
];

export const WORKSHOP_FACILITATOR_CARDS: readonly WorkshopFacilitatorCard[] =
  RAW_WORKSHOP_FACILITATOR_CARDS.map((card) => WorkshopFacilitatorCard.parse(card));

export const WORKSHOP_CARDS_BY_ID: Readonly<Record<WorkshopCardId, WorkshopFacilitatorCard>> = {
  A: WORKSHOP_FACILITATOR_CARDS[0]!,
  B: WORKSHOP_FACILITATOR_CARDS[1]!,
  C: WORKSHOP_FACILITATOR_CARDS[2]!,
  D: WORKSHOP_FACILITATOR_CARDS[3]!,
  E: WORKSHOP_FACILITATOR_CARDS[4]!,
  F: WORKSHOP_FACILITATOR_CARDS[5]!,
  G: WORKSHOP_FACILITATOR_CARDS[6]!,
};
