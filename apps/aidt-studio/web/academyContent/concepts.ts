// AIDT Learning Center · Six-step concept library
// One concept = one tool/method actually used inside the AIDT workshop = one short video.
// Running case used across every example (so novices can follow one thread end-to-end):
//   「午高峰食堂」—— 一组传媒大学学生想改善午高峰食堂排队体验。

import type { BiText } from '../academyData';

const b = (zh: string, en: string): BiText => ({ zh, en });

export interface ConceptHowStep {
  t: BiText; // short title (spoken in the video)
  d: BiText; // one-line detail (shown on screen & in the card)
}

export interface AcademyConcept {
  id: string;
  stepIndex: number; // 0..5
  icon: string;
  short: BiText; // chip / tab label
  name: BiText; // full name
  origin?: BiText; // provenance (who / where it comes from)
  hook: BiText; // first spoken line of the video
  summary: BiText; // one-line definition
  whenToUse: BiText;
  steps: ConceptHowStep[]; // 3–6
  example: BiText; // concrete Chinese student example (running case)
  mistakes: BiText[]; // 2–3
  tip?: BiText; // pro tip (professor's note)
  timeBox: BiText;
}

export interface AcademyStepMeta {
  index: number;
  num: string;
  name: BiText;
  enName: string;
  accent: string;
  accentDark: string;
  question: BiText; // the one question this step answers
  goal: BiText;
  outputs: BiText; // what the AIDT app produces in this step
  mode: BiText; // diverge / converge
}

export const ACADEMY_STEPS: AcademyStepMeta[] = [
  {
    index: 0,
    num: '01',
    name: b('理解', 'Understand'),
    enName: 'Understand',
    accent: '#2563eb',
    accentDark: '#1e3a8a',
    question: b('我们到底要解决谁的什么问题？', 'Whose problem are we really solving?'),
    goal: b(
      '把模糊的大题目拆成“谁 · 在什么场景 · 遇到什么问题”，并搞清楚已有的事实与关系人。',
      'Break a fuzzy brief into “who · in what context · facing what problem”, and map existing facts and stakeholders.'
    ),
    outputs: b('1-1 设计命题卡', '1-1 Proposition Card'),
    mode: b('问题空间 · 发散了解', 'Problem space · Diverge'),
  },
  {
    index: 1,
    num: '02',
    name: b('共情', 'Empathize'),
    enName: 'Empathize',
    accent: '#e11d48',
    accentDark: '#881337',
    question: b('用户真实的经历、感受和需求是什么？', 'What do users truly experience, feel and need?'),
    goal: b(
      '走到真实用户身边去访谈和观察，收集原话、行为与情绪证据，而不是靠“我觉得”。',
      'Go to real users to interview and observe; collect quotes, behaviors and emotions instead of guessing.'
    ),
    outputs: b('2-1 访谈提纲 + 2-2 用户发现卡', '2-1 Interview Guide + 2-2 Discovery Cards'),
    mode: b('问题空间 · 发散调研', 'Problem space · Diverge'),
  },
  {
    index: 2,
    num: '03',
    name: b('定义', 'Define'),
    enName: 'Define',
    accent: '#d97706',
    accentDark: '#78350f',
    question: b('最值得解决的那个问题是什么？', 'Which problem is most worth solving?'),
    goal: b(
      '把调研碎片综合成用户画像与洞察，最终收敛为一句开放又聚焦的 HMW 设计挑战。',
      'Synthesize research into personas and insights, then converge on one open yet focused HMW challenge.'
    ),
    outputs: b('3-1 用户画像卡 + 3-2 HMW 问题卡', '3-1 Persona Cards + 3-2 HMW Card'),
    mode: b('问题空间 · 收敛聚焦', 'Problem space · Converge'),
  },
  {
    index: 3,
    num: '04',
    name: b('创意', 'Ideate'),
    enName: 'Ideate',
    accent: '#7c3aed',
    accentDark: '#4c1d95',
    question: b('有哪些可能的解法？哪个最值得试？', 'What could solve it, and which is worth trying?'),
    goal: b(
      '先追求数量、暂缓评判地大量发散，再用投票和评估矩阵收敛出 Top 3 方案。',
      'Go for quantity with judgment deferred, then converge to a Top 3 via voting and an evaluation matrix.'
    ),
    outputs: b('Crazy 8s 草图 · 白板便利贴 · SCAMPER · Top 3 方案', 'Crazy 8s · Sticky wall · SCAMPER · Top 3'),
    mode: b('方案空间 · 先发散后收敛', 'Solution space · Diverge → Converge'),
  },
  {
    index: 4,
    num: '05',
    name: b('原型', 'Prototype'),
    enName: 'Prototype',
    accent: '#0d9488',
    accentDark: '#134e4a',
    question: b('怎样最快做出一个能让用户“体验”的东西？', 'What is the fastest thing users can experience?'),
    goal: b(
      '用故事板、纸面/UI 原型或 3D 实体原型，把点子变成可被体验、可被测试的低成本实物。',
      'Turn ideas into cheap, testable artifacts: storyboards, paper/UI prototypes or 3D physical models.'
    ),
    outputs: b('5-1 多形态原型展示板', '5-1 Prototype Board'),
    mode: b('方案空间 · 具象化', 'Solution space · Make it tangible'),
  },
  {
    index: 5,
    num: '06',
    name: b('测试', 'Test'),
    enName: 'Test',
    accent: '#16a34a',
    accentDark: '#14532d',
    question: b('用户真的需要它吗？下一步改什么？', 'Do users need it? What do we change next?'),
    goal: b(
      '把原型交给真实用户，观察而不辩解，用四象限记录反馈，排出下一轮迭代优先级。',
      'Put the prototype in real hands, observe without defending, capture 4-quadrant feedback and prioritize iteration.'
    ),
    outputs: b('6-1 测试清单 + 6-2 四象限反馈表', '6-1 Test Checklist + 6-2 Feedback Grid'),
    mode: b('方案空间 · 收敛验证', 'Solution space · Converge & validate'),
  },
];

export const ACADEMY_CONCEPTS: AcademyConcept[] = [
  // ───────────────────────── 01 理解 Understand ─────────────────────────
  {
    id: 'problem-statement',
    stepIndex: 0,
    icon: '🎯',
    short: b('命题拆解', 'Problem Statement'),
    name: b('问题陈述 · 命题拆解', 'Problem Statement & Brief Breakdown'),
    hook: b('题目太大、无从下手？先别急着想点子。', 'Brief too big to start? Don’t jump to ideas yet.'),
    summary: b(
      '把一个宽泛的题目拆成“目标用户 + 具体场景 + 遇到的问题”，写成一句不含解决方案的问题陈述。',
      'Break a broad brief into “target user + concrete context + problem”, written as one statement with no solution in it.'
    ),
    whenToUse: b(
      '工作坊一开场、拿到题目时；或团队对“到底解决谁的什么问题”说法不一的时候。',
      'At kickoff when you receive the brief, or whenever teammates describe the problem differently.'
    ),
    steps: [
      { t: b('圈出关键词', 'Circle key words'), d: b('把题目里的人群、场景、动词圈出来，标出含糊的词。', 'Circle the people, places and verbs in the brief; flag vague words.') },
      { t: b('写下目标用户', 'Name the user'), d: b('越具体越好：“赶下午课的大二学生”胜过“学生”。', 'Be specific: “sophomores rushing to 12:20 class” beats “students”.') },
      { t: b('锁定具体场景', 'Pin the context'), d: b('何时、何地、在做什么事时遇到问题。', 'When, where and during which activity the problem occurs.') },
      { t: b('描述问题而非方案', 'Describe the problem'), d: b('写现状与痛点，不写“做一个 App”。', 'Describe the pain, not “build an app”.') },
      { t: b('合成一句命题', 'Combine into one line'), d: b('用户 + 场景 + 问题，比较 2–3 个候选后选 1 个。', 'User + context + problem; compare 2–3 candidates and pick one.') },
    ],
    example: b(
      '原题“改善校园食堂体验”太宽泛。拆解后写成：“赶 12:20 下午课的大二学生，在午高峰食堂排队时，常常不确定能否准时吃完饭。”',
      'The brief “improve the canteen” is too broad. Broken down: “Sophomores rushing to a 12:20 class often can’t tell, while queuing at the lunch rush, whether they’ll finish eating on time.”'
    ),
    mistakes: [
      b('把预设方案写进命题，比如“设计一个点餐小程序”，一下锁死了探索空间。', 'Baking a solution into the statement (“design an ordering app”) locks the exploration.'),
      b('用户写成“所有人”，场景写成“生活中”，太空泛就无法调研。', 'Writing “everyone” and “in daily life”: too vague to research.'),
    ],
    tip: b('好命题读起来像一个“真实的人在真实时刻的烦恼”，而不是一个口号。', 'A good statement sounds like a real person’s trouble in a real moment, not a slogan.'),
    timeBox: b('15 分钟', '15 min'),
  },
  {
    id: 'stakeholder-map',
    stepIndex: 0,
    icon: '🕸️',
    short: b('利益相关者地图', 'Stakeholder Map'),
    name: b('利益相关者地图', 'Stakeholder Map'),
    hook: b('一个问题背后，从来不只有一个人。', 'Behind every problem there is more than one person.'),
    summary: b(
      '用同心圆把与问题有关的所有人和组织画出来：核心用户在中心，越往外影响越间接，并标出他们之间的关系。',
      'Draw everyone connected to the problem on concentric circles: core users at the center, indirect players outward, with their relationships.'
    ),
    whenToUse: b(
      '确定命题后、出门调研前：帮你决定该去访谈谁，以及谁会影响方案能否落地。',
      'After framing and before fieldwork: decide whom to interview and who can make or break a solution.'
    ),
    steps: [
      { t: b('画三层同心圆', 'Draw 3 rings'), d: b('中心：直接用户；中层：直接相关者；外层：间接影响者。', 'Center: direct users; middle: directly involved; outer: indirect influencers.') },
      { t: b('便利贴列出所有人', 'List everyone'), d: b('每人一张便利贴，尽量多写，包括“反对者”。', 'One sticky per person or group—include possible opponents.') },
      { t: b('放到对应圈层', 'Place on rings'), d: b('按与问题的距离摆放，可以随讨论移动。', 'Place by closeness to the problem; move as you discuss.') },
      { t: b('连线标关系', 'Draw relations'), d: b('用箭头标出谁影响谁、利益冲突在哪里。', 'Arrow who influences whom and where interests clash.') },
      { t: b('圈出访谈对象', 'Pick interviewees'), d: b('选 3–5 类最值得访谈的人，写进访谈计划。', 'Pick 3–5 groups most worth interviewing.') },
    ],
    example: b(
      '午高峰食堂：中心是赶课学生；中层是打饭师傅、食堂经理、收银员；外层是后勤处、外卖骑手、校医。连线后发现“师傅出餐速度”和“经理排班”是关键关系。',
      'Lunch-rush canteen: center—students rushing to class; middle—servers, canteen manager, cashier; outer—logistics office, delivery riders, campus doctor. The links reveal “serving speed” and “staff scheduling” as key relations.'
    ),
    mistakes: [
      b('只画用户，忘了“供给端”的人（师傅、管理者），方案最后落不了地。', 'Mapping only users and forgetting the supply side (staff, managers), so solutions can’t land.'),
      b('画完就丢，不用它来决定访谈对象。', 'Drawing it and never using it to choose interviewees.'),
    ],
    timeBox: b('15–20 分钟', '15–20 min'),
  },
  {
    id: '5w1h',
    stepIndex: 0,
    icon: '❓',
    short: b('5W1H', '5W1H'),
    name: b('5W1H 六问分析', '5W1H Six Questions'),
    origin: b('源自新闻写作的六要素：Who / What / When / Where / Why / How', 'From journalism’s six questions: Who / What / When / Where / Why / How'),
    hook: b('六个问号，就能把一团乱麻理清楚。', 'Six question marks can untangle any mess.'),
    summary: b(
      '用“谁、什么、何时、何地、为什么、怎样”六个问题系统梳理问题现状，区分已知事实和待验证的假设。',
      'Use Who, What, When, Where, Why and How to systematically describe the situation, separating known facts from assumptions.'
    ),
    whenToUse: b(
      '理解阶段梳理命题时；或者感觉“信息很多但说不清楚”的时候。',
      'When framing the brief, or when you have lots of information but can’t explain the problem clearly.'
    ),
    steps: [
      { t: b('写下六个问题', 'Write six headers'), d: b('白板分 6 栏：Who / What / When / Where / Why / How。', 'Split the board into Who / What / When / Where / Why / How.') },
      { t: b('逐栏填答案', 'Fill each column'), d: b('每栏至少写 2 条，用短句。', 'At least two short answers per column.') },
      { t: b('区分事实与假设', 'Fact vs assumption'), d: b('有证据的标“✓”，猜测的标“?”。', 'Mark evidence with ✓ and guesses with ?.') },
      { t: b('找出最大空白', 'Spot the gaps'), d: b('“?”最多的那一栏，就是调研要优先回答的。', 'The column with most “?” is your research priority.') },
    ],
    example: b(
      'Who：赶课的大二学生；When：11:50–12:10；Where：一食堂二楼；What：排队超过 15 分钟；Why：可能是窗口集中开放？（待验证）；How：他们现在靠刷手机等。',
      'Who: sophomores with afternoon class; When: 11:50–12:10; Where: Canteen 1, 2F; What: queues over 15 min; Why: maybe windows open at once? (to verify); How: they kill time on phones.'
    ),
    mistakes: [
      b('把猜测当事实写进去，后面就不再去验证。', 'Writing guesses as facts and never verifying them.'),
      b('只停留在 What，不追问 Why。', 'Stopping at What without asking Why.'),
    ],
    timeBox: b('10 分钟', '10 min'),
  },
  {
    id: 'desk-research',
    stepIndex: 0,
    icon: '🔎',
    short: b('桌面研究', 'Desk Research'),
    name: b('桌面研究（二手资料调研）', 'Desk Research (Secondary Research)'),
    hook: b('出门访谈之前，先看看别人已经知道了什么。', 'Before fieldwork, learn what others already know.'),
    summary: b(
      '通过新闻、报告、数据、论文和已有产品等二手资料，快速了解问题背景、已有方案和关键数字。',
      'Use news, reports, data, papers and existing products to quickly learn the background, existing solutions and key numbers.'
    ),
    whenToUse: b(
      '理解阶段的前半段：在设计访谈提纲之前，避免问出网上一搜就知道的问题。',
      'Early in Understand, before writing the interview guide—so you don’t ask what a quick search could answer.'
    ),
    steps: [
      { t: b('列出要查的问题', 'List questions'), d: b('从 5W1H 的“?”里挑 3–5 个。', 'Pick 3–5 open “?” items from your 5W1H.') },
      { t: b('分工检索', 'Split the search'), d: b('新闻报道、统计数据、学术文章、竞品案例各一人。', 'News, statistics, papers and competitor cases—one person each.') },
      { t: b('记录来源与日期', 'Log sources'), d: b('每条信息注明出处和时间，判断是否可信。', 'Note source and date for every fact; judge credibility.') },
      { t: b('提炼 3 个发现', 'Extract 3 findings'), d: b('写成“我们发现……所以想去验证……”。', 'Write “We found…, so we want to verify…”.') },
    ],
    example: b(
      '团队查到：学校公众号去年问卷显示，68% 的学生午饭排队超过 10 分钟；另一所高校试点了“错峰预约取餐”。于是决定去访谈：学生为什么不错峰？',
      'The team found a campus survey: 68% of students queue over 10 minutes at lunch; another university piloted pre-order pickup. So they decide to ask: why don’t students avoid the peak?'
    ),
    mistakes: [
      b('只看一个来源就下结论，或用过时的数据。', 'Concluding from one source or outdated data.'),
      b('用桌面研究代替真实访谈——二手资料只能告诉你“是什么”，很难告诉你“为什么”。', 'Replacing real interviews with desk research—it tells you “what” but rarely “why”.'),
    ],
    timeBox: b('20–30 分钟', '20–30 min'),
  },

  // ───────────────────────── 02 共情 Empathize ─────────────────────────
  {
    id: 'interview-guide',
    stepIndex: 1,
    icon: '📝',
    short: b('访谈提纲', 'Interview Guide'),
    name: b('用户访谈提纲', 'User Interview Guide'),
    hook: b('好的访谈，不是临场发挥，而是有一份好提纲。', 'Great interviews aren’t improvised—they start with a good guide.'),
    summary: b(
      '一份按“暖场 → 讲故事 → 深挖 → 收尾”排列的开放式问题清单，帮助你引出真实经历而不是表面意见。',
      'A list of open questions ordered “warm-up → stories → deep dive → wrap-up” that draws out real experiences, not surface opinions.'
    ),
    whenToUse: b(
      '共情阶段出门访谈之前；在 AIDT 第 02 步先确认 2-1 访谈提纲，再开始访谈。',
      'Before interviews in Empathize; in AIDT Step 02 you confirm Guide 2-1 before interviewing.'
    ),
    steps: [
      { t: b('写清访谈目标', 'Set the goal'), d: b('这次最想了解的 1–2 件事是什么。', 'The one or two things you most want to learn.') },
      { t: b('暖场问题', 'Warm-up'), d: b('轻松的背景问题，如“平时几点吃午饭？”', 'Easy background questions: “When do you usually have lunch?”') },
      { t: b('讲故事问题', 'Story prompts'), d: b('“能讲讲最近一次……的经过吗？”', '“Tell me about the last time you…”') },
      { t: b('深挖与情绪', 'Dig into feelings'), d: b('“那一刻你在想什么？为什么？”', '“What were you thinking then? Why?”') },
      { t: b('收尾', 'Wrap-up'), d: b('“还有什么我没问到但很重要的？”并致谢。', '“Anything important I didn’t ask?” Then thank them.') },
    ],
    example: b(
      '目标：了解学生为什么不错峰吃饭。故事题：“能讲讲上周二中午从下课到吃上饭的全过程吗？”深挖题：“排队时看时间的那一刻，你心里在想什么？”',
      'Goal: learn why students don’t avoid the peak. Story: “Walk me through last Tuesday from the end of class to getting your food.” Deep dive: “When you checked the time in the queue, what were you thinking?”'
    ),
    mistakes: [
      b('问封闭或诱导性问题：“你会用预约小程序吗？”只能换来礼貌的“会”。', 'Closed or leading questions—“Would you use a pre-order app?”—only earn a polite “yes”.'),
      b('问题太多太长，变成问卷调查。8–12 个问题就够了。', 'Too many questions, turning it into a survey. 8–12 is enough.'),
    ],
    tip: b('提纲是地图，不是剧本：用户讲到意外的故事时，跟着故事走。', 'A guide is a map, not a script—follow unexpected stories.'),
    timeBox: b('15–20 分钟写提纲', '15–20 min to draft'),
  },
  {
    id: 'five-whys',
    stepIndex: 1,
    icon: '🪜',
    short: b('5 Why 追问', '5 Whys'),
    name: b('深度追问 · 5 Why', 'Deep Probing · 5 Whys'),
    origin: b('源自丰田生产方式（丰田佐吉 / 大野耐一）', 'From the Toyota Production System (Sakichi Toyoda / Taiichi Ohno)'),
    hook: b('用户说的第一个原因，往往不是真正的原因。', 'The first reason a user gives is rarely the real one.'),
    summary: b(
      '在访谈中对一个回答连续追问“为什么”，大约五层，从表面行为挖到背后的动机和根本原因。',
      'Keep asking “why” about one answer—about five times—to dig from surface behavior to the underlying motive or root cause.'
    ),
    whenToUse: b(
      '访谈中用户给出笼统回答（“就是麻烦”“习惯了”）时；或团队分析一个现象的根因时。',
      'When an interviewee gives a vague answer (“it’s just annoying”, “habit”), or when the team analyzes a root cause.'
    ),
    steps: [
      { t: b('抓住一个具体回答', 'Pick one answer'), d: b('选一个具体的行为或抱怨作为起点。', 'Start from one concrete behavior or complaint.') },
      { t: b('温和地问“为什么”', 'Ask why, gently'), d: b('换着说：“是什么让你……？”“能多讲讲吗？”', 'Vary it: “What makes you…?” “Tell me more?”') },
      { t: b('每层记下原话', 'Log each layer'), d: b('把每一层回答原话记下来，形成追问阶梯。', 'Write each answer verbatim to form a ladder.') },
      { t: b('停在可行动的根因', 'Stop at a root'), d: b('出现情绪、价值观或结构性原因时就可以停。', 'Stop when you hit an emotion, value or systemic cause.') },
    ],
    example: b(
      '“我不错峰吃饭。”为什么？“11 点半才下课。”为什么不晚点去？“怕好菜卖完。”为什么在意？“下午连上四节课，吃不好就没精神。”根因：担心下午的精力，而不是排队本身。',
      '“I don’t avoid the peak.” Why? “Class ends at 11:30.” Why not go later? “The good dishes sell out.” Why does that matter? “I have four classes after; a bad lunch drains me.” Root: worry about afternoon energy, not the queue itself.'
    ),
    mistakes: [
      b('像审讯一样连问“为什么为什么”，让对方有被质问的感觉。', 'Firing “why, why, why” like an interrogation.'),
      b('团队凭空编造因果链，没有用户原话做依据。', 'Inventing a causal chain without any user quotes.'),
    ],
    timeBox: b('每个话题 3–5 分钟', '3–5 min per topic'),
  },
  {
    id: 'observation',
    stepIndex: 1,
    icon: '👀',
    short: b('观察法', 'Observation'),
    name: b('观察法（现场观察）', 'Field Observation'),
    hook: b('人们说的，和人们做的，常常不一样。', 'What people say and what people do are often different.'),
    summary: b(
      '到问题发生的真实现场，安静地看用户怎么做，记录行为、环境和“变通办法”，发现用户自己说不出来的需求。',
      'Go where the problem happens, quietly watch what people do, and record behaviors, environment and workarounds—revealing needs users can’t articulate.'
    ),
    whenToUse: b(
      '共情阶段，和访谈搭配使用；尤其适合“用户习以为常、说不清楚”的问题。',
      'In Empathize, paired with interviews—especially for habits users take for granted.'
    ),
    steps: [
      { t: b('选好时间地点', 'Pick time & place'), d: b('在问题最典型的时刻到场，如 11:50 的食堂。', 'Be there at the typical moment, e.g., the canteen at 11:50.') },
      { t: b('只看不打扰', 'Watch, don’t interrupt'), d: b('先观察 15 分钟，不发问、不干预。', 'Observe 15 minutes without asking or intervening.') },
      { t: b('用 AEIOU 记录', 'Log with AEIOU'), d: b('活动、环境、互动、物品、用户五个维度。', 'Activities, Environments, Interactions, Objects, Users.') },
      { t: b('拍照留证据', 'Capture evidence'), d: b('征得同意后拍下场景和“变通办法”。', 'With consent, photograph scenes and workarounds.') },
      { t: b('标出意外之处', 'Mark surprises'), d: b('把“没想到”的行为圈出来，带回讨论。', 'Circle unexpected behaviors to discuss later.') },
    ],
    example: b(
      '团队在食堂观察 20 分钟，发现很多学生先派一个室友占座、另一个人同时排两个窗口——这种“分工排队”的变通办法，访谈里没人主动提过。',
      'Watching the canteen for 20 minutes, the team saw roommates split up—one saves seats while another queues at two windows. Nobody had mentioned this workaround in interviews.'
    ),
    mistakes: [
      b('一边看一边下结论（“他们就是懒”），而不是先记录事实。', 'Judging while watching (“they’re lazy”) instead of recording facts.'),
      b('只观察自己熟悉的人群，比如只看同班同学。', 'Only observing people like yourself, such as classmates.'),
    ],
    timeBox: b('20–30 分钟', '20–30 min'),
  },
  {
    id: 'discovery-card',
    stepIndex: 1,
    icon: '🗂️',
    short: b('用户发现卡', 'Discovery Card'),
    name: b('用户发现卡（引言 + 观察）', 'User Discovery Card (Quote + Observation)'),
    hook: b('访谈完最怕什么？记了一大堆，却说不出发现了什么。', 'Worst feeling after interviews? Pages of notes and no findings.'),
    summary: b(
      '每位受访者一张卡：一句最有代表性的用户原话（引言），加上一条学生自己的观察，配一张图，把访谈压缩成可比较的证据。',
      'One card per interviewee: one representative verbatim quote plus one observation by the student, with a picture—turning an interview into comparable evidence.'
    ),
    whenToUse: b(
      '每次访谈结束后立刻做；在 AIDT 第 02 步生成 2-2 用户发现卡。',
      'Right after each interview; AIDT Step 02 generates Discovery Card 2-2.'
    ),
    steps: [
      { t: b('访谈后 10 分钟内整理', 'Debrief fast'), d: b('趁记忆新鲜，回听录音或转写。', 'While fresh, replay the recording or transcript.') },
      { t: b('挑一句原话', 'Choose one quote'), d: b('选最有情绪、最出乎意料的一句，一字不改。', 'Pick the most emotional or surprising line, verbatim.') },
      { t: b('写一条观察', 'Add an observation'), d: b('写你看到的行为或矛盾，而不是评价。', 'Write a behavior or contradiction you noticed, not a judgment.') },
      { t: b('配图并标注', 'Add image & tags'), d: b('配场景照片或草图，标上用户类型。', 'Attach a scene photo or sketch; tag the user type.') },
    ],
    example: b(
      '引言：“我排队时一直看表，比饿还难受。”观察：她说不赶时间，但 5 分钟内看了 4 次手机时间。——这张卡揭示了“不确定感”比“等待”更折磨人。',
      'Quote: “I keep checking the time in line—it’s worse than being hungry.” Observation: she said she wasn’t in a hurry, yet checked her phone clock 4 times in 5 minutes. The card shows uncertainty hurts more than waiting.'
    ),
    mistakes: [
      b('把自己的话改写成“引言”，失去了用户真实的语气。', 'Paraphrasing yourself as a “quote”, losing the user’s real voice.'),
      b('观察写成结论（“她需要一个 App”），跳过了定义阶段。', 'Writing a conclusion (“she needs an app”) as the observation, skipping Define.'),
    ],
    timeBox: b('每张卡 5–10 分钟', '5–10 min per card'),
  },
  {
    id: 'empathy-map',
    stepIndex: 1,
    icon: '🧭',
    short: b('共情图', 'Empathy Map'),
    name: b('共情图（说 · 想 · 做 · 感受）', 'Empathy Map (Say · Think · Do · Feel)'),
    origin: b('由 Dave Gray（XPLANE）提出，d.school 广泛使用', 'Created by Dave Gray (XPLANE), widely used at the d.school'),
    hook: b('把一个人，拆成四个格子来看。', 'Look at one person through four boxes.'),
    summary: b(
      '把一位用户的调研材料分进“说、想、做、感受”四个象限，对比其中的矛盾，找出未被满足的需求。',
      'Sort one user’s research into Say, Think, Do and Feel quadrants, compare the contradictions, and surface unmet needs.'
    ),
    whenToUse: b(
      '访谈和观察之后、进入定义之前：帮团队从原始笔记过渡到洞察。',
      'After interviews and observation, before Define—bridging raw notes and insights.'
    ),
    steps: [
      { t: b('画四个象限', 'Draw 4 quadrants'), d: b('中间画用户，四格写：说 / 想 / 做 / 感受。', 'User in the middle; quadrants Say / Think / Do / Feel.') },
      { t: b('贴“说”和“做”', 'Fill Say & Do'), d: b('原话贴“说”，观察到的行为贴“做”。', 'Quotes go to Say; observed behaviors go to Do.') },
      { t: b('推断“想”和“感受”', 'Infer Think & Feel'), d: b('根据语气、表情推断，标为推断。', 'Infer from tone and expression; mark them as inferences.') },
      { t: b('找矛盾', 'Find tensions'), d: b('“说”和“做”不一致的地方，就是洞察入口。', 'Where Say and Do disagree is where insight begins.') },
      { t: b('写下需求', 'Write needs'), d: b('用动词写 2–3 条需求：“需要确认……”。', 'Write 2–3 needs as verbs: “needs to know…”.') },
    ],
    example: b(
      '说：“排队无所谓。”做：反复看手机时间。想：“会不会迟到？”感受：焦虑。矛盾点：嘴上说无所谓，行为却很焦虑——需求是“提前知道自己能否按时吃完”。',
      'Say: “I don’t mind queuing.” Do: keeps checking the time. Think: “Will I be late?” Feel: anxious. Tension: says she doesn’t mind but acts anxious—need: “to know in advance whether she’ll finish on time.”'
    ),
    mistakes: [
      b('把多个用户混在一张图里，结果谁也不像。', 'Mixing several users in one map until it resembles no one.'),
      b('“想”和“感受”全凭团队想象，没有任何证据支撑。', 'Filling Think and Feel purely from imagination, with no evidence.'),
    ],
    timeBox: b('每位用户 15 分钟', '15 min per user'),
  },

  // ───────────────────────── 03 定义 Define ─────────────────────────
  {
    id: 'persona',
    stepIndex: 2,
    icon: '🧑‍🎓',
    short: b('用户画像', 'Persona'),
    name: b('用户画像 Persona', 'User Persona'),
    origin: b('由 Alan Cooper 在 20 世纪 90 年代末引入交互设计并推广', 'Introduced to interaction design by Alan Cooper in the late 1990s'),
    hook: b('为“所有人”设计，等于没有为任何人设计。', 'Designing for everyone means designing for no one.'),
    summary: b(
      '基于真实调研综合出的典型用户形象，包含目标、痛点、行为和一句引言，让团队有共同的“设计对象”。',
      'A typical user synthesized from real research—goals, pains, behaviors and a quote—so the team shares one design target.'
    ),
    whenToUse: b(
      '定义阶段的第一件事：整理完发现卡和共情图之后。AIDT 第 03 步会生成 3-1 用户画像卡。',
      'First thing in Define, after discovery cards and empathy maps. AIDT Step 03 generates Persona Card 3-1.'
    ),
    steps: [
      { t: b('归类相似用户', 'Cluster users'), d: b('把发现卡按行为和目标相似度分组。', 'Group discovery cards by similar behaviors and goals.') },
      { t: b('选一个主画像', 'Pick a primary'), d: b('选最能代表核心问题的那一组。', 'Choose the group that best represents the core problem.') },
      { t: b('填写画像要素', 'Fill the fields'), d: b('姓名、背景、目标、痛点、典型行为、引言。', 'Name, background, goals, pain points, behaviors, quote.') },
      { t: b('每条都有证据', 'Back with evidence'), d: b('每个痛点都能指向一张发现卡。', 'Every pain point traces back to a discovery card.') },
      { t: b('团队确认', 'Team check'), d: b('问：“我们认识这样的人吗？”不像就改。', 'Ask: “Do we know someone like this?” Revise if not.') },
    ],
    example: b(
      '小林，20 岁，新闻系大二。目标：12:20 前吃完赶去上课。痛点：不知道哪个窗口快，排队时很焦虑。行为：和室友分工排队。引言：“我排队时一直看表，比饿还难受。”',
      'Xiao Lin, 20, journalism sophomore. Goal: finish lunch before 12:20 class. Pain: can’t tell which window is fastest; anxious in line. Behavior: splits queuing with roommates. Quote: “I keep checking the time—it’s worse than being hungry.”'
    ),
    mistakes: [
      b('凭想象编画像（“她喜欢旅行和咖啡”），细节和问题无关也没有证据。', 'Inventing traits (“loves travel and coffee”) unrelated to the problem and unsupported.'),
      b('画像写成人口统计表，只有年龄性别，没有目标和痛点。', 'Writing only demographics—age and gender—without goals or pains.'),
    ],
    timeBox: b('20–30 分钟', '20–30 min'),
  },
  {
    id: 'insight',
    stepIndex: 2,
    icon: '💡',
    short: b('洞察提炼', 'Insight'),
    name: b('洞察提炼', 'Insight Synthesis'),
    hook: b('发现是“看到了什么”，洞察是“明白了为什么”。', 'A finding is what you saw; an insight is why it happens.'),
    summary: b(
      '从多条发现中提炼出一个关于用户行为背后动机的、出人意料的解释，通常能用“我们注意到……因为……”说清楚。',
      'Distill several findings into a surprising explanation of the motive behind behavior—usually expressible as “We noticed… because…”.'
    ),
    whenToUse: b(
      '有了画像和共情图之后、写 HMW 之前；洞察是 HMW 的“原材料”。',
      'After personas and empathy maps, before writing HMW—insights are its raw material.'
    ),
    steps: [
      { t: b('把发现全部上墙', 'Post all findings'), d: b('发现卡、共情图里的矛盾都贴到墙上。', 'Put discovery cards and empathy-map tensions on the wall.') },
      { t: b('亲和归类', 'Affinity cluster'), d: b('相似的放一起，给每组起一句话标题。', 'Group similar notes and give each group a one-line title.') },
      { t: b('追问“为什么”', 'Ask why'), d: b('每组问：用户为什么会这样？', 'For each group: why do users act this way?') },
      { t: b('写成洞察句', 'Write the insight'), d: b('“我们注意到…，因为…，这意味着…”。', '“We noticed…, because…, which means…”.') },
      { t: b('检验是否意外', 'Test for surprise'), d: b('如果大家都早就知道，就再深挖一层。', 'If everyone already knew it, dig one level deeper.') },
    ],
    example: b(
      '发现：学生说不在乎排队，却频繁看时间；还会分工排队。洞察：我们注意到，学生真正焦虑的不是排队时长，而是“不知道要等多久”的不确定感。',
      'Findings: students say they don’t mind queuing, yet keep checking the time and split queues. Insight: what really stresses students isn’t the wait itself but not knowing how long it will be.'
    ),
    mistakes: [
      b('把事实当洞察：“排队时间长”只是现象，不是洞察。', 'Treating a fact as an insight: “queues are long” is an observation, not an insight.'),
      b('洞察里直接带出解决方案。', 'Smuggling a solution into the insight.'),
    ],
    timeBox: b('20 分钟', '20 min'),
  },
  {
    id: 'hmw',
    stepIndex: 2,
    icon: '🌉',
    short: b('HMW 我们如何能够', 'How Might We'),
    name: b('HMW · 我们如何能够', 'HMW · How Might We'),
    origin: b('20 世纪 70 年代源于宝洁（Min Basadur），后由 IDEO、Google 推广', 'Originated at P&G in the 1970s (Min Basadur), popularized by IDEO and Google'),
    hook: b('把一个痛点，变成一道邀请大家想办法的题。', 'Turn a pain point into an invitation to solve.'),
    summary: b(
      '用“我们如何能够……”开头，把洞察改写成一个开放、可行动、不预设答案的设计挑战问题。',
      'Rewrite an insight as an open, actionable challenge that starts with “How might we…” and doesn’t presuppose the answer.'
    ),
    whenToUse: b(
      '定义阶段的收尾、进入创意之前；AIDT 第 03 步生成 3-2 HMW 问题卡，并作为第 04 步发散的主题。',
      'At the end of Define, before Ideate; AIDT Step 03 creates HMW Card 3-2, which becomes the Step 04 brainstorm topic.'
    ),
    steps: [
      { t: b('从洞察出发', 'Start from insight'), d: b('选一条最有力量的洞察或 POV。', 'Pick your strongest insight or POV.') },
      { t: b('用“我们如何能够”开头', 'Start with HMW'), d: b('“如何”代表可解，“能够”代表可能，“我们”代表一起。', '“How” = solvable, “might” = possible, “we” = together.') },
      { t: b('写 5 个版本', 'Write 5 versions'), d: b('从宽到窄各写几条，不急着挑。', 'Write broad and narrow variants before choosing.') },
      { t: b('调到“刚刚好”', 'Find the sweet spot'), d: b('太宽无从下手，太窄只剩一个答案。', 'Too broad gives no handle; too narrow allows only one answer.') },
      { t: b('选定并张贴', 'Choose & post'), d: b('团队投票选 1 条，写在白板最上方。', 'Vote for one and post it at the top of the board.') },
    ],
    example: b(
      '太宽：“我们如何能够改善食堂？”太窄：“我们如何能够做一个显示排队人数的屏幕？”刚刚好：“我们如何能够让赶课的学生在排队时也能确信自己可以准时吃完？”',
      'Too broad: “HMW improve the canteen?” Too narrow: “HMW build a screen showing queue length?” Just right: “HMW help students rushing to class feel sure they’ll finish lunch on time?”'
    ),
    mistakes: [
      b('把方案藏进问题：“我们如何能够做一个排队 App？”', 'Hiding a solution in the question: “HMW build a queue app?”'),
      b('问题太大太空，比如“如何让大学生活更幸福”。', 'A question so broad it’s empty—“HMW make college life happier?”'),
    ],
    tip: b('一个好的 HMW，能让人立刻想出至少 5 个完全不同的点子。', 'A good HMW instantly sparks at least five very different ideas.'),
    timeBox: b('10–15 分钟', '10–15 min'),
  },
  {
    id: 'pov',
    stepIndex: 2,
    icon: '🗣️',
    short: b('POV 观点陈述', 'POV Statement'),
    name: b('POV 观点陈述', 'Point-of-View (POV) Statement'),
    origin: b('斯坦福 d.school 定义阶段的核心工具', 'A core Define tool at the Stanford d.school'),
    hook: b('一句话，说清楚：为谁、要什么、为什么。', 'One sentence: for whom, what they need, and why.'),
    summary: b(
      '用“[用户] 需要 [需求]，因为 [洞察]”的句式，把用户、需求和洞察压缩成一个有立场的问题定义。',
      'A sentence in the form “[User] needs [need] because [insight]” that compresses user, need and insight into an opinionated problem definition.'
    ),
    whenToUse: b(
      '有了画像和洞察之后、写 HMW 之前；也适合向老师或评委一句话讲清楚你们的问题。',
      'After persona and insight, before HMW—also great for explaining your problem to a mentor in one line.'
    ),
    steps: [
      { t: b('写用户', 'Write the user'), d: b('用画像里的具体描述，而不是“用户”。', 'Use the persona description, not “users”.') },
      { t: b('写需求（用动词）', 'Need as a verb'), d: b('写“需要确认/需要感到”，不写名词或产品。', 'Write “needs to know / to feel”, not a noun or product.') },
      { t: b('写洞察', 'Add the insight'), d: b('“因为”后面放让人意外的那个原因。', 'After “because”, put the surprising reason.') },
      { t: b('朗读检验', 'Read it aloud'), d: b('有没有画面感？有没有立场？会不会让人想追问？', 'Is it vivid, opinionated, and provocative?') },
    ],
    example: b(
      '赶 12:20 下午课的大二学生小林，需要在排队前就确认自己能按时吃完，因为让她焦虑的不是排队本身，而是“不知道要等多久”。',
      'Xiao Lin, a sophomore rushing to a 12:20 class, needs to know before queuing that she’ll finish on time, because what stresses her isn’t the queue but not knowing how long it will take.'
    ),
    mistakes: [
      b('需求写成方案：“小林需要一个排队 App”。', 'Writing a solution as the need: “Xiao Lin needs a queue app.”'),
      b('“因为”后面只写显而易见的事实，没有洞察。', 'Putting only an obvious fact after “because”, with no insight.'),
    ],
    timeBox: b('10 分钟', '10 min'),
  },

  // ───────────────────────── 04 创意 Ideate ─────────────────────────
  {
    id: 'crazy-8s',
    stepIndex: 3,
    icon: '⏱️',
    short: b('Crazy 8s', 'Crazy 8s'),
    name: b('Crazy 8s 疯狂八分钟', 'Crazy 8s'),
    origin: b('源自 Google Ventures 设计冲刺（Design Sprint）', 'From the Google Ventures Design Sprint'),
    hook: b('8 分钟，8 个点子。别怕画得丑。', 'Eight minutes, eight ideas. Ugly drawings welcome.'),
    summary: b(
      '把一张 A4 纸对折三次得到 8 格，每格约 1 分钟，围绕 HMW 独立快速画出 8 个不同点子，逼自己跳出第一个想法。',
      'Fold A4 into 8 panels and sketch 8 different ideas for your HMW, about a minute each, pushing past your first idea.'
    ),
    whenToUse: b(
      '创意阶段第 1 轮、HMW 确定之后；AIDT 第 04 步第 1 轮就是 Crazy 8s。',
      'Round 1 of Ideate, right after the HMW is set; AIDT Step 04 Round 1 is Crazy 8s.'
    ),
    steps: [
      { t: b('对折出 8 格', 'Fold 8 panels'), d: b('A4 纸对折三次，展开就是 8 个格子。', 'Fold A4 three times; unfold to get 8 panels.') },
      { t: b('计时 8 分钟', 'Set an 8-min timer'), d: b('每格约 1 分钟，全程安静独立完成。', 'About 1 minute per panel, silently and individually.') },
      { t: b('一格一个点子', 'One idea per panel'), d: b('火柴人加关键词即可，不追求美观。', 'Stick figures plus keywords—no polish needed.') },
      { t: b('后几格要更大胆', 'Push the last panels'), d: b('前几格常是常规想法，后面逼自己换角度。', 'Early panels are usually obvious; force new angles later.') },
      { t: b('分享并上墙', 'Share & post'), d: b('每人约 1 分钟讲解，贴到白板上。', 'Each person pitches ~1 min and posts to the board.') },
    ],
    example: b(
      '围绕“让赶课学生确信能准时吃完”，小林 8 格里画了：排队倒计时屏、窗口出餐速度灯、课前预约取餐、“快餐专线”、餐盒自取柜、和老师协调午休、室友代取码、移动餐车。',
      'For “help students feel sure they’ll finish on time”, Xiao Lin’s 8 panels: queue countdown screen, window speed lights, pre-class pre-order, express lane, pickup lockers, adjusting class times, roommate pickup codes, a mobile food cart.'
    ),
    mistakes: [
      b('边画边自我否定，或者停在一格上精雕细琢。', 'Judging yourself while sketching, or polishing one panel.'),
      b('一起讨论着画——Crazy 8s 要先独立发散，再分享。', 'Discussing while drawing—Crazy 8s is solo first, share after.'),
    ],
    timeBox: b('8 分钟画 + 约 10 分钟分享', '8 min sketch + ~10 min share'),
  },
  {
    id: 'brainstorm-rules',
    stepIndex: 3,
    icon: '🧠',
    short: b('头脑风暴 7 原则', 'Brainstorm Rules'),
    name: b('头脑风暴 · IDEO 七原则', 'Brainstorming · IDEO’s 7 Rules'),
    origin: b('“头脑风暴”由广告人 Alex Osborn 在 20 世纪 40 年代提出；七条规则由 IDEO 总结推广', 'Brainstorming was coined by ad executive Alex Osborn in the 1940s; the 7 rules were popularized by IDEO'),
    hook: b('头脑风暴不是随便聊天，它有七条规则。', 'Brainstorming isn’t chatting—it has seven rules.'),
    summary: b(
      '团队围绕 HMW 用便利贴大量产出点子，遵守七条规则：暂缓评判、鼓励疯狂想法、借题发挥、聚焦主题、一次一人发言、图像化、追求数量。',
      'Generating many sticky-note ideas for an HMW under 7 rules: defer judgment, encourage wild ideas, build on others, stay on topic, one conversation at a time, be visual, go for quantity.'
    ),
    whenToUse: b(
      '创意阶段第 2 轮、Crazy 8s 之后；AIDT 第 04 步第 2 轮是白板便利贴风暴。',
      'Round 2 of Ideate, after Crazy 8s; AIDT Step 04 Round 2 is the whiteboard sticky-note storm.'
    ),
    steps: [
      { t: b('写下 HMW', 'Post the HMW'), d: b('把 HMW 写在白板最上方，人人看得见。', 'Write the HMW at the top of the board for all to see.') },
      { t: b('宣读七原则', 'Read the 7 rules'), d: b('主持人开场念一遍，贴在墙上。', 'The facilitator reads them aloud and posts them.') },
      { t: b('一张便利贴一个点子', 'One idea per sticky'), d: b('写大字、配小图，边说边贴。', 'Big letters, a tiny sketch; say it as you post it.') },
      { t: b('用“是的，而且”接力', '“Yes, and…”'), d: b('在别人的点子上加一层，而不是反驳。', 'Add to others’ ideas instead of rebutting.') },
      { t: b('冲刺数量目标', 'Hit a number'), d: b('设定目标，如 30 分钟 60 张便利贴。', 'Set a target, e.g., 60 stickies in 30 minutes.') },
    ],
    example: b(
      '有人说“排队倒计时屏”，下一位接：“是的，而且可以推送到手机”；再下一位：“是的，而且按课表提醒最佳出发时间”。三个人接力出了一个更好的点子。',
      'Someone says “queue countdown screen”; the next adds, “Yes, and push it to phones”; another: “Yes, and suggest the best time to leave based on your timetable.” Three people built a better idea together.'
    ),
    mistakes: [
      b('有人说“这不可能”“预算不够”，评判一出现，大家就不敢说了。', 'Saying “impossible” or “no budget”—once judgment appears, people go quiet.'),
      b('声音最大的人一直说，内向的同学没有机会。先静默写 3 分钟再分享。', 'The loudest voice dominates; quiet teammates get no turn. Write silently for 3 minutes first.'),
    ],
    timeBox: b('20–30 分钟', '20–30 min'),
  },
  {
    id: 'scamper',
    stepIndex: 3,
    icon: '🔧',
    short: b('SCAMPER', 'SCAMPER'),
    name: b('SCAMPER 奔驰法', 'SCAMPER'),
    origin: b('Bob Eberle 于 1971 年在 Alex Osborn 检核表基础上整理', 'Compiled by Bob Eberle (1971) from Alex Osborn’s checklist'),
    hook: b('想不出新点子？用七个动词，把旧点子“改装”一下。', 'Out of ideas? Remix existing ones with seven verbs.'),
    summary: b(
      '用七个提问动词改造已有点子：替代 S、合并 C、借用改造 A、修改/放大缩小 M、挪作他用 P、消除 E、反转/重排 R。',
      'Transform an existing idea with seven prompts: Substitute, Combine, Adapt, Modify (magnify/minify), Put to other uses, Eliminate, Reverse/Rearrange.'
    ),
    whenToUse: b(
      '创意阶段第 3 轮（可选）：已有一批点子但不够新颖时，用它深化高潜力点子。',
      'Optional Round 3 of Ideate: when you have ideas but they feel ordinary, use it to deepen promising ones.'
    ),
    steps: [
      { t: b('选 1–2 个种子点子', 'Pick seed ideas'), d: b('从前两轮里挑最有潜力的点子。', 'Choose the most promising ideas from earlier rounds.') },
      { t: b('逐个字母提问', 'Ask letter by letter'), d: b('例如 S：能替换掉哪个环节？E：能去掉什么？', 'S: what can we substitute? E: what can we remove?') },
      { t: b('每个字母至少 1 个变体', '≥1 variant per letter'), d: b('写在便利贴上，标上字母。', 'Write each on a sticky labelled with its letter.') },
      { t: b('挑出最意外的', 'Keep the surprises'), d: b('把让人眼前一亮的变体加入候选池。', 'Add the most surprising variants to the pool.') },
    ],
    example: b(
      '种子点子“排队取餐”。E 消除：取消排队，改成课前预约到点取。R 反转：不是人去找饭，而是餐车到教学楼找人。C 合并：把取餐码和校园卡合并。',
      'Seed: “queue for food”. Eliminate: no queue—pre-order and pick up on time. Reverse: food comes to people—a cart at the teaching building. Combine: merge the pickup code with the campus card.'
    ),
    mistakes: [
      b('机械地把七个字母过一遍，每个只写一句敷衍的话。', 'Mechanically ticking all seven letters with token answers.'),
      b('还没有种子点子就用 SCAMPER，从零开始会很难。', 'Using SCAMPER with no seed ideas—starting from nothing is hard.'),
    ],
    timeBox: b('10 分钟', '10 min'),
  },
  {
    id: 'idea-voting',
    stepIndex: 3,
    icon: '🗳️',
    short: b('点子投票与评估', 'Dot Vote & Matrix'),
    name: b('点子投票 · 评估矩阵', 'Dot Voting & Idea Evaluation Matrix'),
    hook: b('点子够多了，怎么公平地选？', 'Plenty of ideas—how do you choose fairly?'),
    summary: b(
      '先用圆点静默投票快速看见团队偏好，再把高票点子放进“用户价值 × 可行性”二维矩阵，选出 Top 3 方案。',
      'First silent dot-vote to reveal team preferences, then place top ideas on a “user value × feasibility” 2×2 to choose a Top 3.'
    ),
    whenToUse: b(
      '创意阶段收尾：发散结束后、做原型之前；AIDT 第 04 步最后一步“投票选定方案”。',
      'At the end of Ideate, before prototyping; the final “Vote & Pick” in AIDT Step 04.'
    ),
    steps: [
      { t: b('每人 3 票', '3 dots each'), d: b('每人 3 个圆点贴纸，可以投给同一个点子。', 'Each person gets 3 dot stickers; stacking is allowed.') },
      { t: b('静默同时投票', 'Vote silently'), d: b('不讨论、不拉票，避免从众。', 'No discussion or lobbying, to avoid herd effects.') },
      { t: b('高票进入矩阵', 'Map the winners'), d: b('横轴可行性，纵轴用户价值。', 'X-axis feasibility, Y-axis user value.') },
      { t: b('选右上角', 'Pick the top-right'), d: b('高价值又可行的优先；保留 1 个大胆的“登月”点子。', 'Prioritize high-value, feasible ideas; keep one bold moonshot.') },
      { t: b('写下选择理由', 'Record the why'), d: b('每个 Top 3 都写一句为什么选它。', 'Write one line on why each Top 3 was chosen.') },
    ],
    example: b(
      '投票后“课前预约取餐”“窗口速度灯”“教学楼餐车”得票最高。矩阵里“窗口速度灯”价值高且最容易做原型，“教学楼餐车”价值高但较难，保留为大胆方案。',
      'After voting, “pre-order pickup”, “window speed lights” and “building food cart” lead. On the matrix, speed lights are high-value and easiest to prototype; the cart is high-value but harder—kept as the bold option.'
    ),
    mistakes: [
      b('边讨论边举手投票，结果大家跟着组长投。', 'Voting by show of hands mid-discussion—everyone follows the leader.'),
      b('只选最安全的点子，把所有大胆想法都淘汰掉。', 'Picking only the safest ideas and discarding every bold one.'),
    ],
    timeBox: b('10–15 分钟', '10–15 min'),
  },

  // ───────────────────────── 05 原型 Prototype ─────────────────────────
  {
    id: 'storyboard',
    stepIndex: 4,
    icon: '🎞️',
    short: b('故事板', 'Storyboard'),
    name: b('故事板 Storyboard', 'Storyboard'),
    origin: b('源自 20 世纪 30 年代迪士尼动画工作室', 'From the Disney animation studio in the 1930s'),
    hook: b('不写一行代码，用六格画面讲完整个体验。', 'Without a line of code, tell the whole experience in six frames.'),
    summary: b(
      '用 4–6 格连续画面，画出用户从遇到问题、使用方案到问题解决的完整故事，检验方案是否融入真实生活。',
      '4–6 sequential frames that tell the user’s story from problem to solution to relief—checking whether the idea fits real life.'
    ),
    whenToUse: b(
      '原型阶段，尤其适合服务和流程类方案；AIDT 第 05 步可选“故事板”形态并生成铅笔分镜。',
      'In Prototype, especially for services and flows; AIDT Step 05 offers a Storyboard format with pencil-sketch frames.'
    ),
    steps: [
      { t: b('确定主角和场景', 'Set hero & scene'), d: b('主角就是你的用户画像。', 'The hero is your persona.') },
      { t: b('第 1 格：痛点时刻', 'Frame 1: the pain'), d: b('画出问题发生的那一刻。', 'Draw the moment the problem hits.') },
      { t: b('中间格：使用过程', 'Middle: the use'), d: b('用户怎么发现、怎么用你的方案。', 'How the user discovers and uses your solution.') },
      { t: b('最后一格：改变', 'Last frame: change'), d: b('问题解决后用户的状态和情绪。', 'The user’s state and feeling after.') },
      { t: b('配一句旁白', 'Add captions'), d: b('每格下写一句话，说明发生了什么。', 'One line under each frame explaining what happens.') },
    ],
    example: b(
      '①11:30 小林下课看表皱眉；②手机提示“二号窗口约 4 分钟”；③她直接去二号窗口；④速度灯显示绿色；⑤12:02 吃上热饭；⑥从容走进教室。',
      '① 11:30 Xiao Lin frowns at the clock after class; ② her phone says “Window 2 ≈ 4 min”; ③ she heads straight there; ④ the speed light is green; ⑤ hot lunch at 12:02; ⑥ she walks into class calmly.'
    ),
    mistakes: [
      b('只画产品界面，不画人和场景，看不出体验。', 'Drawing only UI screens, no people or context—no experience visible.'),
      b('花大量时间把画面画精美，而不是讲清故事。', 'Spending ages making frames pretty instead of telling the story.'),
    ],
    timeBox: b('20–30 分钟', '20–30 min'),
  },
  {
    id: 'paper-prototype',
    stepIndex: 4,
    icon: '📱',
    short: b('纸面原型 / UI 线框', 'Paper / UI Wireframe'),
    name: b('纸面原型 · UI 线框图', 'Paper Prototype & UI Wireframe'),
    hook: b('一张纸、一支笔，就能“运行”一个 App。', 'Paper and a pen can “run” an app.'),
    summary: b(
      '用纸笔或简单线框画出关键界面，只保留布局、按钮和流程，让用户“点一点”就能测试交互是否顺畅。',
      'Sketch key screens on paper or as simple wireframes—layout, buttons and flow only—so users can “tap” through and test the interaction.'
    ),
    whenToUse: b(
      '原型阶段，方案涉及屏幕、App、小程序或网页时；AIDT 第 05 步可选“UI 界面”形态。',
      'In Prototype, when the idea involves screens, apps or web pages; AIDT Step 05 offers a UI format.'
    ),
    steps: [
      { t: b('选一条核心任务', 'Pick one task'), d: b('只做最关键的流程，如“查看哪个窗口最快”。', 'Only the key flow, e.g., “find the fastest window”.') },
      { t: b('画 3–5 个关键界面', 'Draw 3–5 screens'), d: b('每张纸一屏，用方框代替图片。', 'One screen per sheet; boxes stand in for images.') },
      { t: b('标出可点击元素', 'Mark tappables'), d: b('按钮画清楚，写上真实文字。', 'Draw buttons clearly with real labels.') },
      { t: b('模拟“电脑”换页', 'Play the computer'), d: b('用户点哪里，你就换上对应的那张纸。', 'When the user taps, swap in the next sheet.') },
    ],
    example: b(
      '团队画了 3 张纸屏：首页显示各窗口预计等待时间 → 点“二号窗口”看今日菜品 → 一键“我去这里”。测试时有同学找不到返回键，当场画了一个补上。',
      'The team drew 3 paper screens: home shows each window’s wait → tap “Window 2” for today’s dishes → “I’m going here”. A tester couldn’t find “back”, so they drew one on the spot.'
    ),
    mistakes: [
      b('一上来就用设计软件做高保真界面，改一次要很久。', 'Jumping into high-fidelity design software, making every change slow.'),
      b('用“Lorem ipsum”假文字，用户看不懂要干什么。', 'Using placeholder text, so users can’t tell what to do.'),
    ],
    timeBox: b('30 分钟', '30 min'),
  },
  {
    id: 'physical-prototype',
    stepIndex: 4,
    icon: '🧊',
    short: b('3D 实体原型', '3D Physical Prototype'),
    name: b('3D 实体原型', '3D Physical Prototype'),
    hook: b('有些点子，必须拿在手里才知道好不好。', 'Some ideas only make sense when you hold them.'),
    summary: b(
      '用纸板、黏土、积木或 3D 模型做出产品或空间的立体形态，测试尺寸、摆放位置和使用动作。',
      'Build the 3D form of a product or space with cardboard, clay, blocks or a 3D model to test size, placement and physical use.'
    ),
    whenToUse: b(
      '原型阶段，方案是实体产品、装置或空间改造时；AIDT 第 05 步可选“3D 实体”形态生成 3D 模型。',
      'In Prototype, for physical products, installations or spaces; AIDT Step 05 offers a 3D format that generates a model.'
    ),
    steps: [
      { t: b('明确要验证的问题', 'Name the question'), d: b('是尺寸？摆放位置？还是使用动作？', 'Size? Placement? Or the physical action?') },
      { t: b('选最快的材料', 'Pick fast materials'), d: b('纸板、胶带、黏土、乐高，或 AIDT 生成的 3D 模型。', 'Cardboard, tape, clay, LEGO—or an AIDT 3D model.') },
      { t: b('做 1:1 或比例模型', 'Build to scale'), d: b('关键部位做成真实大小，便于体验。', 'Make key parts life-size so people can try them.') },
      { t: b('放进真实场景', 'Place it in context'), d: b('把原型放到真实位置，看人怎么用。', 'Put it where it would really live and watch.') },
    ],
    example: b(
      '团队用纸箱和彩色纸做了一个“窗口速度灯”，贴在食堂二号窗口上方。测试发现灯太高，排队的人看不到，于是降到视线高度并加大字号。',
      'The team made a cardboard “window speed light” and taped it above Window 2. Testing showed it was too high for people in line to see, so they lowered it to eye level and enlarged the text.'
    ),
    mistakes: [
      b('追求精美外观，花一整天打磨模型。', 'Chasing a polished look and spending a whole day on the model.'),
      b('只在桌上看模型，不放到真实环境里测试。', 'Only admiring it on a table, never testing it in place.'),
    ],
    timeBox: b('30–45 分钟', '30–45 min'),
  },
  {
    id: 'lofi-principle',
    stepIndex: 4,
    icon: '✂️',
    short: b('低保真原则', 'Low-Fi Principle'),
    name: b('低保真原则', 'The Low-Fidelity Principle'),
    hook: b('原型越粗糙，反馈越真实。', 'The rougher the prototype, the more honest the feedback.'),
    summary: b(
      '早期原型只做到“刚好能被测试”的程度：便宜、快速、可丢弃，用最低成本验证最关键的假设。',
      'Early prototypes should be just good enough to test: cheap, fast and disposable—validating the riskiest assumption at the lowest cost.'
    ),
    whenToUse: b(
      '整个原型阶段的指导原则；每次想“再做精致一点”时，先问自己这条原则。',
      'The guiding rule for all of Prototype—check it every time you want to “polish a bit more”.'
    ),
    steps: [
      { t: b('写下最危险的假设', 'Name the riskiest assumption'), d: b('“如果这点不成立，整个方案就失败”。', '“If this is false, the whole idea fails.”') },
      { t: b('只做验证所需部分', 'Build only what tests it'), d: b('其他部分可以用文字或手势代替。', 'Fake everything else with words or gestures.') },
      { t: b('限时制作', 'Time-box the build'), d: b('给自己 30 分钟，到点就去测试。', 'Give yourself 30 minutes, then go test.') },
      { t: b('准备好被推翻', 'Be ready to toss it'), d: b('不舍得丢的原型，往往已经做太精致了。', 'If you can’t bear to throw it away, it’s too polished.') },
    ],
    example: b(
      '团队本想写代码做排队 App。按低保真原则，他们只用一张手写海报“二号窗口约 4 分钟”，每 5 分钟人工更新，就验证了“学生会不会因为预计时间换窗口”。',
      'The team wanted to code a queue app. Following low-fi, they used a handwritten poster—“Window 2 ≈ 4 min”—updated by hand every 5 minutes, testing whether students switch windows based on estimates.'
    ),
    mistakes: [
      b('原型太精美，用户不好意思批评，只会说“挺好的”。', 'A prototype so polished users feel shy to criticize and just say “nice”.'),
      b('一次想验证所有功能，结果哪个都没验证清楚。', 'Trying to test every feature at once and validating none.'),
    ],
    tip: b('“绿野仙踪”式原型：背后由人手动操作，假装系统是自动的，也是一种低保真。', 'Wizard-of-Oz prototypes—humans secretly operate what looks automatic—are low-fi too.'),
    timeBox: b('每个原型 ≤ 30 分钟', '≤ 30 min per prototype'),
  },

  // ───────────────────────── 06 测试 Test ─────────────────────────
  {
    id: 'test-plan',
    stepIndex: 5,
    icon: '📋',
    short: b('用户测试计划', 'Test Plan'),
    name: b('用户测试计划', 'User Test Plan'),
    hook: b('测试不是“给用户看看”，而是一次有目标的实验。', 'Testing isn’t “show users”—it’s a planned experiment.'),
    summary: b(
      '测试前写清：要验证的假设、测试对象、让用户完成的任务、观察指标和团队分工，保证每次测试都能得到可用的证据。',
      'Before testing, define the hypothesis, participants, tasks, what to observe, and team roles—so every session yields usable evidence.'
    ),
    whenToUse: b(
      '原型完成后、见用户之前；AIDT 第 06 步先“设定测试目标”，生成 6-1 测试清单。',
      'After the prototype, before meeting users; AIDT Step 06 starts with “Set Test Goal” and generates Checklist 6-1.'
    ),
    steps: [
      { t: b('写测试假设', 'Write the hypothesis'), d: b('“我们相信……如果……就说明成立”。', '“We believe…; if…, it holds.”') },
      { t: b('招募 3–5 位用户', 'Recruit 3–5 users'), d: b('找真实目标用户，不找组员和好朋友。', 'Real target users—not teammates or close friends.') },
      { t: b('设计任务而非问题', 'Design tasks'), d: b('“请你找到最快的窗口”，而不是“你喜欢吗”。', '“Find the fastest window,” not “Do you like it?”') },
      { t: b('分好角色', 'Assign roles'), d: b('主持人、观察员、记录员各一人。', 'One host, one observer, one note-taker.') },
      { t: b('定好观察指标', 'Define signals'), d: b('完成率、犹豫点、用时、原话。', 'Completion, hesitations, time taken, quotes.') },
    ],
    example: b(
      '假设：学生看到预计等待时间会换到更快的窗口。任务：“你 12:20 有课，请决定去哪个窗口。”指标：5 位中有几位换窗口、决策用了几秒。',
      'Hypothesis: students switch to a faster window when they see wait estimates. Task: “You have class at 12:20—choose a window.” Signals: how many of 5 switch, and how many seconds the decision takes.'
    ),
    mistakes: [
      b('只问“你喜欢吗？”，得到的都是客气话。', 'Only asking “Do you like it?”—you get politeness, not data.'),
      b('找组员或好朋友当测试者，结果毫无意外。', 'Testing with teammates or friends—no surprises at all.'),
    ],
    tip: b('可用性研究常说：5 位用户就能发现大部分主要问题（Nielsen）。', 'Usability research suggests 5 users reveal most major problems (Nielsen).'),
    timeBox: b('15 分钟制定', '15 min to plan'),
  },
  {
    id: 'feedback-grid',
    stepIndex: 5,
    icon: '➕',
    short: b('四象限反馈网格', 'Feedback Grid'),
    name: b('四象限反馈网格', 'Feedback Capture Grid'),
    origin: b('斯坦福 d.school “Feedback Capture Grid”', 'The Stanford d.school “Feedback Capture Grid”'),
    hook: b('一张田字格，接住用户所有的反馈。', 'One four-box grid catches every piece of feedback.'),
    summary: b(
      '把测试中听到和看到的反馈分进四格：喜欢（+）、需改进（△）、疑问（?）、新想法（💡），让反馈清晰、可比较、可行动。',
      'Sort what you hear and see during testing into four boxes: Likes (+), To improve (△), Questions (?), New ideas (💡)—clear, comparable and actionable.'
    ),
    whenToUse: b(
      '测试进行时实时记录，测试后汇总；AIDT 第 06 步生成 6-2 四象限反馈表。',
      'Live during testing and summarized after; AIDT Step 06 produces Feedback Grid 6-2.'
    ),
    steps: [
      { t: b('画田字格', 'Draw the grid'), d: b('左上喜欢 +，右上改进 △，左下疑问 ?，右下新想法 💡。', 'Top-left Likes +, top-right Improve △, bottom-left Questions ?, bottom-right Ideas 💡.') },
      { t: b('边测边记', 'Capture live'), d: b('记录员把原话和行为写在便利贴上。', 'The note-taker writes quotes and behaviors on stickies.') },
      { t: b('一条一张，放进对应格', 'Sort each note'), d: b('一张便利贴只写一条反馈。', 'One piece of feedback per sticky.') },
      { t: b('测试后合并归类', 'Cluster afterwards'), d: b('相同反馈叠在一起，数一数出现几次。', 'Stack duplicates and count them.') },
    ],
    example: b(
      '喜欢：“一眼就知道去哪个窗口”。改进：速度灯离太远看不清。疑问：“预计时间准不准？”新想法：“能不能显示今天剩下什么菜？”',
      'Like: “I instantly know which window to go to.” Improve: the speed light is too far to read. Question: “How accurate is the estimate?” Idea: “Could it show which dishes are left?”'
    ),
    mistakes: [
      b('只记录好听的“喜欢”，忽略批评和疑问。', 'Recording only the pleasant “likes”, ignoring criticism and questions.'),
      b('用户一提意见就当场解释辩护——请闭嘴，记下来。', 'Explaining and defending as soon as users object—stay quiet and write it down.'),
    ],
    timeBox: b('随测试进行，汇总 10 分钟', 'During tests + 10 min summary'),
  },
  {
    id: 'iteration-priority',
    stepIndex: 5,
    icon: '🔁',
    short: b('迭代优先级', 'Iteration Priority'),
    name: b('迭代优先级排序', 'Iteration Prioritization'),
    hook: b('反馈一大堆，先改哪一个？', 'Lots of feedback—what do you fix first?'),
    summary: b(
      '把测试发现的问题按“影响程度 × 出现频率”和“改动成本”排序，选出下一轮必须改的 Top 3，并决定是迭代、转向还是继续。',
      'Rank issues from testing by impact × frequency and cost to change, pick the Top 3 must-fix items, and decide whether to iterate, pivot or proceed.'
    ),
    whenToUse: b(
      '每轮测试结束后；AIDT 第 06 步最后“定改进并确认”，然后进入最终报告。',
      'After each test round; the final “Confirm & Improve” in AIDT Step 06 before the report.'
    ),
    steps: [
      { t: b('列出所有问题', 'List all issues'), d: b('来自四象限的“改进”和“疑问”。', 'From the Improve and Questions boxes.') },
      { t: b('打分', 'Score them'), d: b('影响 1–3 分 × 频率 1–3 分。', 'Impact 1–3 × frequency 1–3.') },
      { t: b('估算改动成本', 'Estimate effort'), d: b('小改 / 中改 / 大改。', 'Small / medium / large change.') },
      { t: b('选 Top 3', 'Pick Top 3'), d: b('高分且成本低的优先改。', 'High score and low effort first.') },
      { t: b('决定下一步', 'Decide next'), d: b('迭代原型、转向新方案，或进入报告。', 'Iterate, pivot, or move to the report.') },
    ],
    example: b(
      '“速度灯看不清”：影响 3 × 频率 3 = 9，小改，排第一；“预计时间不准”：影响 3 × 频率 2 = 6，中改，排第二；“显示剩菜”：新想法，放进下一轮。',
      '“Speed light unreadable”: impact 3 × frequency 3 = 9, small fix—#1. “Estimate inaccurate”: 3 × 2 = 6, medium—#2. “Show remaining dishes”: a new idea for the next round.'
    ),
    mistakes: [
      b('想一次改完所有问题，结果什么都没改好。', 'Trying to fix everything at once and fixing nothing well.'),
      b('只改容易的小问题，回避真正影响体验的大问题。', 'Only fixing easy cosmetic issues and dodging the ones that really matter.'),
    ],
    timeBox: b('15 分钟', '15 min'),
  },
];

export function conceptsForStep(stepIndex: number): AcademyConcept[] {
  return ACADEMY_CONCEPTS.filter((c) => c.stepIndex === stepIndex);
}

export function findConcept(id: string): AcademyConcept | undefined {
  return ACADEMY_CONCEPTS.find((c) => c.id === id);
}
