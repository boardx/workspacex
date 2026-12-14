// AIDT Learning Hub (DT Academy) — Publication-grade bilingual Design Thinking data & custom SVG illustrations
import { CONCEPT_VIDEOS } from './academyContent/conceptVideos';

export interface BiText {
  zh: string;
  en: string;
}

export interface HistoryMilestone {
  id: string;
  year: string;
  title: BiText;
  figure: BiText;
  summary: BiText;
  impact: BiText;
  quote?: BiText;
  whyNow?: BiText;
  accent: string;
}

export interface MindsetItem {
  id: string;
  num: string;
  title: BiText;
  tagline: BiText;
  desc: BiText;
  doTip: BiText;
  dontTip: BiText;
  metaphor?: BiText;
  badDialogue?: BiText;
  goodDialogue?: BiText;
  iconSvg: string;
  color: string;
}

export interface MicroVideoScene {
  durationSec: number;
  headline: BiText;
  subtitle: BiText;
  narration: BiText;
  visualSvg: string;
  bg: string;
}

export interface MicroVideoItem {
  id: string;
  title: BiText;
  durationLabel: BiText;
  category: BiText;
  voice: 'Ethan' | 'Cherry';
  voiceLabel: BiText;
  stepIndex?: number;
  /** Concept id (learning-center tool) this video explains — one video, one concept. */
  conceptId?: string;
  /** Languages that have a matching studio-recorded narration in /academy-audio. Others use browser TTS. */
  recordedAudio?: Array<'zh' | 'en'>;
  coverBg: string;
  coverSvg: string;
  scenes: MicroVideoScene[];
}

// ---------------------------------------------------------------------------
// 1. HISTORY MILESTONES (7 Key Eras)
// ---------------------------------------------------------------------------

export const HISTORY_MILESTONES: HistoryMilestone[] = [
  {
    id: 'era-1969',
    year: '1969',
    title: {
      zh: '人工科学：设计作为一种思维方式',
      en: 'The Sciences of the Artificial',
    },
    figure: {
      zh: '赫伯特·西蒙 (Herbert A. Simon)',
      en: 'Herbert A. Simon (Nobel Laureate)',
    },
    summary: {
      zh: '赫伯特·西蒙（1978 年获诺贝尔经济学奖）在 1969 年出版的《人工科学》中提出：“凡是将现有情境转化为理想情境的行动方案，皆为设计。”他将设计从单纯的造型工艺提升为一种普适的认知与问题求解范式。',
      en: 'In The Sciences of the Artificial (1969), Herbert Simon—later a 1978 Nobel laureate—argued that everyone designs who devises courses of action aimed at changing existing situations into preferred ones—elevating design from craft into a universal mode of inquiry.',
    },
    impact: {
      zh: '把设计描述为“生成方案—检验方案”的循环求解过程，为后来的设计方法研究与跨学科设计教育奠基。',
      en: 'Framed design as a generate-and-test problem-solving cycle, laying groundwork for design-methods research across disciplines.',
    },
    quote: {
      zh: '“凡是将现有情境转化为理想情境的行动方案，皆为设计。”——赫伯特·西蒙《人工科学》',
      en: '“Everyone designs who devises courses of action aimed at changing existing situations into preferred ones.” — Herbert A. Simon',
    },
    whyNow: {
      zh: '在今天的工作坊里，它提醒每个非设计专业的参与者：你不必会画画，只要你在改写一段糟糕的体验，你就在做设计。',
      en: 'In today’s studio, Simon’s insight liberates non-designers: you do not need to sketch like an artist—whenever you reshape a broken experience, you are designing.',
    },
    accent: '#475569',
  },
  {
    id: 'era-1987',
    year: '1987',
    title: {
      zh: '《设计思维》专著与“棘手问题”研究',
      en: 'First Systematic Book: Design Thinking',
    },
    figure: {
      zh: '彼得·罗 (Peter G. Rowe) · 哈佛设计学院',
      en: 'Peter G. Rowe · Harvard GSD',
    },
    summary: {
      zh: '哈佛大学设计研究生院前院长彼得·罗出版同名著作《Design Thinking》，系统记录了建筑师与城市规划师如何面对没有标准答案的“棘手问题”（Wicked Problems），并在约束条件下反复推演方案。',
      en: 'Harvard GSD dean Peter Rowe published Design Thinking, systematically documenting how architects and urban planners navigate ill-defined “wicked problems” through iterative framing, sketching, and hypothesis testing.',
    },
    impact: {
      zh: '“Design Thinking”一词并非首创于此书，但这本同名专著让它作为可被研究与教授的思维过程广为人知。',
      en: 'The term predates the book, but Rowe’s title made “Design Thinking” widely known as a teachable, researchable process.',
    },
    quote: {
      zh: '观点概述：面对没有标准答案的棘手问题，设计者会在约束中反复提出假设、试探与重构问题。（据彼得·罗《设计思维》）',
      en: 'Paraphrase: facing wicked problems, designers repeatedly frame, conjecture, and test against constraints. (after Peter G. Rowe, Design Thinking)',
    },
    whyNow: {
      zh: '当你发现课题越聊越复杂、找不到唯一正确答案时别焦虑——正是因为没有标准答案，设计思维才派得上用场。',
      en: 'When your workshop challenge feels tangled with no single textbook answer, do not panic—that ambiguity is the exact reason Design Thinking exists.',
    },
    accent: '#1d4ed8',
  },
  {
    id: 'era-1991',
    year: '1991',
    title: {
      zh: 'IDEO 创立：以人为本的创新文化',
      en: 'IDEO Founded: Human-Centered Innovation',
    },
    figure: {
      zh: '大卫·凯利 (David Kelley)、比尔·莫格里奇 (Bill Moggridge)、迈克·纳托尔 (Mike Nuttall)',
      en: 'David Kelley, Bill Moggridge & Mike Nuttall',
    },
    summary: {
      zh: 'IDEO 将设计思维从学术象牙塔推向商业与社会创新一线：深入真实场景观察用户、用低保真纸板原型快速验证、在跨学科团队中鼓励大胆发散。其前身 Hovey-Kelley 设计公司曾为苹果设计早期量产鼠标，IDEO 后来又设计了 Palm V 等标志性产品。',
      en: 'IDEO brought Design Thinking from academia into commercial and social innovation—pioneering deep field empathy, rapid cardboard prototyping, and multidisciplinary studios. Its predecessor Hovey-Kelley designed an early Apple mouse, and IDEO later designed icons like the Palm V.',
    },
    impact: {
      zh: '推广创新三要素交集（后由蒂姆·布朗等人广泛传播）：用户渴望度（Desirability）、技术可行性（Feasibility）与商业可持续性（Viability）。',
      en: 'Popularized the innovation sweet spot: Human Desirability, Technical Feasibility, and Business Viability.',
    },
    quote: {
      zh: '“经常失败，才能更快成功。”（Fail faster to succeed sooner）——大卫·凯利',
      en: '“Fail faster to succeed sooner.” — David Kelley',
    },
    whyNow: {
      zh: '走进工作室，拿起胶带、废纸和便利贴：把“先做出一个丑东西来测”变成团队的肌肉记忆，而不是在会议室里空转。',
      en: 'In modern workshops, IDEO’s spirit lives whenever a team grabs tape and paper to test a rough idea in ten minutes instead of debating it for two hours.',
    },
    accent: '#b4690e',
  },
  {
    id: 'era-2005',
    year: '2005',
    title: {
      zh: '斯坦福 d.school 与英国设计委员会双钻模型',
      en: 'Stanford d.school & UK Double Diamond',
    },
    figure: {
      zh: 'Stanford d.school & UK Design Council',
      en: 'Stanford d.school & UK Design Council',
    },
    summary: {
      zh: '2004–2005 年斯坦福 d.school（哈索·普拉特纳设计学院）成立，其教学逐步凝练为“共情—定义—构思—原型—测试”五个模式（2010 年前后经《Bootcamp Bootleg》广泛传播）；2005 年英国设计委员会发布双钻模型（Double Diamond），以“发散—收敛”双节奏区分问题空间与方案空间。',
      en: 'Stanford’s d.school (Hasso Plattner Institute of Design) opened in 2004–05; its teaching crystallized into five modes (Empathize, Define, Ideate, Prototype, Test), widely spread by the 2010 Bootcamp Bootleg. In 2005 the UK Design Council published the Double Diamond, separating Problem Space from Solution Space via Diverge–Converge cycles.',
    },
    impact: {
      zh: '成为全球高校与创新工作坊最通用的教学标准，让非设计背景的学习者也能在数小时内上手共创。',
      en: 'Became the global pedagogical standard, enabling non-designers worldwide to practice human-centered innovation.',
    },
    quote: {
      zh: '“先设计正确的事，再把事设计正确。”——双钻模型的常见概括（源自比尔·巴克斯顿“Getting the right design, and the design right”）',
      en: '“Design the right thing, then design the thing right.” — common summary of the Double Diamond (after Bill Buxton)',
    },
    whyNow: {
      zh: '这两套框架至今仍是每场工作坊的“节拍器”：提醒我们在该发散时别踩刹车，在该收敛时别犹豫不决。',
      en: 'These twin frameworks remain the heartbeat of every workshop—telling us when to open wide without judgment and when to narrow with courage.',
    },
    accent: '#b83a3a',
  },
  {
    id: 'era-2010s',
    year: '2010s',
    title: {
      zh: '全球企业规模化与高校通识教育浪潮',
      en: 'Enterprise Scale & Global University Adoption',
    },
    figure: {
      zh: 'Steelcase、SAP、IBM Design Thinking 与全球高校联盟',
      en: 'Steelcase, SAP, IBM Design Thinking & Global Universities',
    },
    summary: {
      zh: '以 Steelcase、SAP、IBM、Airbnb 为代表的制造与科技巨头将设计思维深度嵌入产品研发与企业战略：Steelcase 率先将人本观察与 IDEO 共创引入办公空间与工作方式革新，SAP 与 IBM 则通过 Enterprise Design Thinking（Hills、Playbacks、Sponsor Users）将其规模化至大型跨国团队，同时全球数百所高校开设跨学科工作坊。',
      en: 'Global leaders including Steelcase, SAP, IBM, and Airbnb embedded Design Thinking into R&D and corporate strategy: Steelcase pioneered human-centered workplace and spatial innovation with IDEO, while SAP and IBM scaled it across distributed teams via Enterprise Design Thinking (Hills, Playbacks, Sponsor Users) alongside hundreds of university studios.',
    },
    impact: {
      zh: '设计思维从“产品外观升级”演进为组织转型、服务设计与公共政策创新的核心引擎。',
      en: 'Expanded beyond physical products into service design, organizational culture, healthcare, and public policy.',
    },
    quote: {
      zh: '“好设计就是好生意。”——小托马斯·沃森（IBM，1973）',
      en: '“Good design is good business.” — Thomas J. Watson Jr., IBM (1973)',
    },
    whyNow: {
      zh: '它证明设计思维不是小作坊里的头脑风暴游戏，而是能驱动跨部门协作、服务医院与城市公共治理的通用操作系统。',
      en: 'This era proved Design Thinking scales beyond boutique studios—serving as a shared operating language across engineering, healthcare, and public policy.',
    },
    accent: '#0a7a61',
  },
  {
    id: 'era-2020s',
    year: '2020s',
    title: {
      zh: '中国传媒大学设计思维学院与社会创新实践',
      en: 'CUC School of Design Thinking & Social Innovation',
    },
    figure: {
      zh: '中国传媒大学设计思维学院 (CUC)',
      en: 'Communication University of China (CUC)',
    },
    summary: {
      zh: '立足中国本土语境，中国传媒大学设计思维学院将媒介传播、艺术科技与社会创新深度融合，围绕乡村振兴、适老化改造、智慧校园与文化传承等真实议题，探索高频迭代的项目制共创教学。',
      en: 'Rooted in local social contexts, CUC’s School of Design Thinking integrates media, art-tech, and social innovation—tackling aging-friendly design, rural revitalization, smart campuses, and cultural heritage through studio-based co-creation.',
    },
    impact: {
      zh: '形成“真实场域调研 + A1 视觉画布沉淀 + 跨专业导师引导”的中国高校设计思维教学范式。',
      en: 'Forged a studio pedagogy uniting real-world fieldwork, A1 visual synthesis canvases, and cross-disciplinary facilitation.',
    },
    quote: {
      zh: '“走出教室的围墙，把设计做在社区的烟火气里，让技术带着温度落地。”——中传设计思维实践理念',
      en: '“Step beyond classroom walls—ground design in the warmth of real communities so technology lands with humanity.” — CUC Studio Ethos',
    },
    whyNow: {
      zh: '它把西方方法论真正扎根进中国本土议题，让我们看到一张 A1 视觉画布如何连接乡村老人、青年创作者与真实社会改变。',
      en: 'It rooted global methods in vivid local realities, showing how an A1 canvas can connect elders, students, and civic partners around tangible social change.',
    },
    accent: '#9f1239',
  },
  {
    id: 'era-2025',
    year: '2025+',
    title: {
      zh: 'AI 原生设计思维工作坊 (AIDT)',
      en: 'AI-Native Design Thinking (AIDT)',
    },
    figure: {
      zh: '本地大模型 · 实时语音转录 · 快速视觉原型',
      en: 'Local LLM Facilitation · Live ASR · Rapid SD Prototyping',
    },
    summary: {
      zh: 'AIDT 将端侧大模型引导、离线实时访谈转写、自动观点提炼与 Stable Diffusion 概念可视化无缝融入“6 步 + 最终报告”的标准工作坊：AI 负责消除记录与制图摩擦，人类团队聚焦深度共情、价值判断与创造性飞跃。',
      en: 'AIDT weaves local LLM facilitation, real-time offline interview transcription, automated insight synthesis, and rapid Stable Diffusion prototyping into a 6-step studio plus final report—removing documentation friction so teams focus on empathy, judgment, and creative leaps.',
    },
    impact: {
      zh: '全流程数据本地可控、支持离线教室部署，让每个 4 人小组都拥有 24 小时在线的 AI 助教与视觉制图师。',
      en: 'Privacy-first and offline-ready, giving every student team an always-on AI facilitator and rapid visualization partner.',
    },
    quote: {
      zh: '“AI 负责整理碎片与绘制草图，人类负责看见眼泪、听懂叹气，并决定什么值得被创造。”——AIDT 宣言',
      en: '“AI synthesizes the notes and renders the sketch; humans notice the sigh, feel the stakes, and decide what deserves to be built.” — AIDT Manifesto',
    },
    whyNow: {
      zh: '此刻，你正在亲手体验这个时代：让本地 AI 接管重复劳动，把每一分钟都留给更有温度的对话与更大胆的想象。',
      en: 'You are stepping into this chapter right now—handing clerical friction to local AI so every studio minute goes to deeper listening and bolder leaps.',
    },
    accent: '#6d28d9',
  },
];

// ---------------------------------------------------------------------------
// 2. CORE MINDSETS (6 Essential Mindsets with custom 24x24 SVGs)
// ---------------------------------------------------------------------------

export const MINDSET_ITEMS: MindsetItem[] = [
  {
    id: 'mindset-empathy',
    num: '01',
    title: {
      zh: '以人为本 · 深度共情',
      en: 'Human-Centered Empathy',
    },
    tagline: {
      zh: '你不是用户，去真实场域里听见未说出口的渴望。',
      en: 'You are not the user—listen for unspoken needs in real contexts.',
    },
    desc: {
      zh: '一切有意义的创新都始于对真实人物的理解。放下预设方案与专家视角，通过开放式访谈、沉浸观察和情绪捕捉，理解用户行为背后的动机、矛盾与环境约束。',
      en: 'Meaningful innovation begins with understanding real people. Set aside assumptions and expert bias to observe behaviors, contradictions, and emotional undercurrents in the user’s actual environment.',
    },
    doTip: {
      zh: '多问“能讲讲最近一次发生这件事的经过吗？”并记录原话与微表情。',
      en: 'Ask “Walk me through the last time that happened” and capture verbatim quotes and emotions.',
    },
    dontTip: {
      zh: '不要问“你觉得我这个 App 功能好不好？”这类引导性推销问题。',
      en: 'Avoid leading pitch questions like “Would you use an app that does X?”',
    },
    metaphor: {
      zh: '像纪录片导演一样先架起镜头静静凝视，而不是急着上台替主角写台词。',
      en: 'Act like a documentary filmmaker holding a quiet lens—not a playwright rewriting the subject’s lines.',
    },
    badDialogue: {
      zh: '“我们打算做一个一键挂号小程序，字体超大，你肯定会每天用吧？”',
      en: '“We’re building a one-tap clinic app with huge buttons—you’d totally use it every day, right?”',
    },
    goodDialogue: {
      zh: '“阿姨，能讲讲您上周去医院挂号那次吗？站在自助机前面时，您当时心里在想什么？”',
      en: '“Walk me through your clinic visit last week—what went through your mind standing in front of that kiosk?”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-9.2-9C1.6 8.3 3.7 5 7 5c2 0 3.5 1.1 5 2.8C13.5 6.1 15 5 17 5c3.3 0 5.4 3.3 4.2 6.5-1.7 4.4-9.2 9-9.2 9Z"/><circle cx="12" cy="11.5" r="2.2"/></svg>`,
    color: '#b83a3a',
  },
  {
    id: 'mindset-ambiguity',
    num: '02',
    title: {
      zh: '拥抱模糊 · 延后答案',
      en: 'Embrace Ambiguity',
    },
    tagline: {
      zh: '未知不是障碍，而是发现真正问题的必经之地。',
      en: 'Uncertainty is not a flaw—it is the space where real breakthroughs emerge.',
    },
    desc: {
      zh: '真实世界的复杂问题很少一开始就清晰明了。保持探索的耐心，允许团队在“还没想清楚最终方案”的状态下继续收集线索，避免过早锁定平庸的第一直觉。',
      en: 'Wicked problems rarely arrive neatly defined. Stay comfortable navigating fog without rushing to the first familiar fix, allowing unexpected insights to reshape the problem itself.',
    },
    doTip: {
      zh: '用“目前我们发现了 3 个有趣线索，还缺什么证据？”来保持探索张力。',
      en: 'Frame discussions as “We have 3 intriguing clues—what evidence are we still missing?”',
    },
    dontTip: {
      zh: '不要在调研第一小时就急着画最终界面或争论技术架构。',
      en: 'Do not lock onto a final UI or technical stack during the first hour of discovery.',
    },
    metaphor: {
      zh: '像在浓雾里航行的航海家，先看罗盘收集风向，而不是为了安心就随便靠岸。',
      en: 'Sail like a navigator reading wind and currents in the mist—never docking at the first shoreline just for comfort.',
    },
    badDialogue: {
      zh: '“别聊那么虚了，咱们赶紧定下来到底做 App 还是硬件，不然今天做不完！”',
      en: '“This feels too messy—let’s just pick an app or a kiosk right now so we can start building!”',
    },
    goodDialogue: {
      zh: '“现在还有点模糊很正常。我们手里有 3 个反常现象，先再访谈两位极端用户，再决定往哪拐。”',
      en: '“It’s okay that the path is foggy. We have three surprising clues—let’s interview two extreme users before locking a direction.”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>`,
    color: '#1d4ed8',
  },
  {
    id: 'mindset-show',
    num: '03',
    title: {
      zh: '展示而非空谈',
      en: 'Show, Don’t Tell',
    },
    tagline: {
      zh: '一张草图、一个纸板模型，胜过 30 分钟的抽象争论。',
      en: 'One rough sketch or cardboard mockup beats 30 minutes of abstract debate.',
    },
    desc: {
      zh: '语言容易产生各自脑补的错觉，而可视化草图、故事板、角色扮演与低保真原型能立刻对齐团队认知，让用户用手指、用动作给出最真实的反馈。',
      en: 'Words hide divergent mental models. Visual sketches, storyboards, role-play, and tangible mockups align teams instantly and invite concrete reactions from real users.',
    },
    doTip: {
      zh: '用 3 分钟画出 4 格使用场景分镜，把“脑海里的想法”摆到桌面上讨论。',
      en: 'Spend 3 minutes sketching a 4-frame storyboard so everyone reacts to the same artifact.',
    },
    dontTip: {
      zh: '不要花 1 小时写大段纯文字提案，却没有任何可供用户触摸或点击的原型。',
      en: 'Do not spend an hour writing dense text proposals with nothing users can see or try.',
    },
    metaphor: {
      zh: '把想法从“脑内电影”搬到“桌面舞台”，让每个人手指着同一个东西说话。',
      en: 'Move ideas out of private mental movies onto the tabletop stage so everyone can point at the same thing.',
    },
    badDialogue: {
      zh: '“我的意思是一个去中心化的、充满情感化微交互的智能陪伴生态，你懂我意思吧？”',
      en: '“Picture a seamless, emotionally intelligent ecosystem with ambient micro-interactions—make sense?”',
    },
    goodDialogue: {
      zh: '“来，我用 2 分钟画了 4 张便利贴分镜——你看，用户扫完码第 2 秒看到的就是这张卡片，对吗？”',
      en: '“Give me two minutes—I sketched four sticky-note frames. Here’s what they see two seconds after scanning. Is this what you meant?”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="m7 14 3-3 2.5 2.5L16 10l2 2"/><path d="M8 21h8"/><path d="M12 18v3"/></svg>`,
    color: '#0a7a61',
  },
  {
    id: 'mindset-iterate',
    num: '04',
    title: {
      zh: '快速试错 · 小步迭代',
      en: 'Fail Early, Learn Fast',
    },
    tagline: {
      zh: '用最低成本验证最危险的假设，把失败变成学习燃料。',
      en: 'Test your riskiest assumption cheaply—turn early misses into rapid learning.',
    },
    desc: {
      zh: '原型不是用来展示“我多聪明”，而是用来加速发现“哪里行不通”。越早以最小投入暴露缺陷，就越能在截止时间前完成多轮高质量进化。',
      en: 'A prototype is a question, not a trophy. The cheaper and earlier you uncover what fails, the more iteration cycles you earn before committing real resources.',
    },
    doTip: {
      zh: '每次测试前先写下 1 个最想验证的核心假设，测试后立刻记录要改动的 1 处设计。',
      en: 'Write down one critical assumption before testing, and one concrete change right after.',
    },
    dontTip: {
      zh: '不要因为投入了太多精力美化原型，而在用户提出质疑时忙着辩解。',
      en: 'Avoid over-polishing prototypes—attachment makes teams defend flaws instead of learning.',
    },
    metaphor: {
      zh: '原型不是陶瓷展品，而是乐高积木——拆得越痛快，拼得越惊艳。',
      en: 'Treat prototypes like LEGO bricks, not porcelain vases—the faster you pull them apart, the smarter the next build becomes.',
    },
    badDialogue: {
      zh: '“你点错地方了，其实我们这个按钮藏在右上角，你仔细看说明就能明白它多好用。”',
      en: '“Oh, you tapped the wrong spot—the button is actually up here; once you read the guide it’s super intuitive!”',
    },
    goodDialogue: {
      zh: '“太好了！连续两位用户都在这里犹豫了五秒，说明这个入口不直观——我们现在就用白纸重贴一版再测。”',
      en: '“Gold! Two users hesitated right here for five seconds—that entry point isn’t obvious. Let’s tape a fresh paper version and test again.”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M21 21v-5h-5"/></svg>`,
    color: '#b4690e',
  },
  {
    id: 'mindset-defer',
    num: '05',
    title: {
      zh: '延迟评判 · 先量后质',
      en: 'Defer Judgment',
    },
    tagline: {
      zh: '发散阶段只踩油门不踩刹车，用“是的，而且……”接力灵感。',
      en: 'Hit the gas before the brakes—build on wild ideas with “Yes, and…”.',
    },
    desc: {
      zh: '批判性思维非常宝贵，但如果在构思阶段过早登场，就会瞬间扼杀尚未成型的创意火花。将“疯狂发散”与“理性筛选”严格拆分为两个独立时段。',
      en: 'Critical evaluation is vital, yet premature critique kills fragile ideas before they evolve. Strictly separate generative divergence from analytical convergence.',
    },
    doTip: {
      zh: '用“是的，而且如果加上……”延续队友的奇思妙想，追求 8 分钟产出 8 个不同方向。',
      en: 'Use “Yes, and what if we also…” to stretch teammates’ sparks toward quantity first.',
    },
    dontTip: {
      zh: '不要在头脑风暴中途说出“这预算不够”“技术做不到”“以前有人试过”。',
      en: 'Ban phrase-killers like “No budget,” “Too hard,” or “We tried that before” during ideation.',
    },
    metaphor: {
      zh: '发散时像点燃篝火一样不断添柴，等火苗旺了再挑最亮的炭，别在刚冒烟时泼冷水。',
      en: 'Feed the campfire during divergence and pick the brightest embers later—never pour cold water on the first spark.',
    },
    badDialogue: {
      zh: '“把候诊区改成声音花园？太不现实了，医院肯定不批预算，换个正常的吧。”',
      en: '“Turn the waiting room into a sound garden? Too unrealistic—hospitals would never fund that. Let’s be practical.”',
    },
    goodDialogue: {
      zh: '“是的，而且如果不用装修，只靠耳机和扫码播放定制自然白噪音，是不是连零预算也能先试一把？”',
      en: '“Yes, and what if we skip renovation and test it tomorrow with QR-triggered nature soundscapes on patients’ own headphones?”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/><path d="M12 6a5.5 5.5 0 0 0-3.5 9.7c.7.6 1 1.3 1 2.3h5c0-1 .3-1.7 1-2.3A5.5 5.5 0 0 0 12 6Z"/></svg>`,
    color: '#6d28d9',
  },
  {
    id: 'mindset-collab',
    num: '06',
    title: {
      zh: '跨学科深度共创',
      en: 'Radical Collaboration',
    },
    tagline: {
      zh: '突破性方案往往诞生于不同专业视角的碰撞边界。',
      en: 'Breakthroughs spark where diverse disciplines, lived experiences, and roles collide.',
    },
    desc: {
      zh: '单一专业往往只看见问题的某一个切面。把设计师、工程师、传播学者、商业分析者乃至真实用户拉到同一张画布前，用便利贴与平等发言权激发群体智慧。',
      en: 'Single disciplines see only one slice of a system. Bring designers, engineers, researchers, and end users around the same canvas with sticky notes and equal voice.',
    },
    doTip: {
      zh: '先让每人静默书写 3 分钟便利贴，再轮流上墙讲述，确保内向成员的洞见被看见。',
      en: 'Start with 3 minutes of silent sticky-note writing before sharing so every voice lands.',
    },
    dontTip: {
      zh: '不要让声音最大或资历最深的人垄断白板与最终拍板权。',
      en: 'Never let the loudest voice or highest title hijack the whiteboard and voting.',
    },
    metaphor: {
      zh: '像爵士乐队即兴合奏：每个人带着不同乐器上场，彼此倾听接拍，而不是一人独奏到底。',
      en: 'Play like a jazz ensemble—each discipline brings a different instrument, listening and riffing off one another rather than soloing over the room.',
    },
    badDialogue: {
      zh: '“交互的事听学设计的，代码的事等开发最后再接，其他人先记一下会议纪要就行。”',
      en: '“Designers handle the UX, engineers will build it later, and everyone else can just take notes.”',
    },
    goodDialogue: {
      zh: '“先静默 3 分钟，请写代码的、学传播的和社区社工都各自写下 3 张便签——我们看看不同视角撞出了什么！”',
      en: '“Three minutes of silent stickies—engineers, storytellers, and community workers all write three ideas. Let’s see what collides on the wall!”',
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8.5" r="3"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.8 19.5a5.5 5.5 0 0 1 10.4 0"/><path d="M13.8 19.5a4.8 4.8 0 0 1 7.4-1.5"/><path d="M11.5 13.2h2.2"/></svg>`,
    color: '#0f766e',
  },
];

// ---------------------------------------------------------------------------
// 3. DOUBLE DIAMOND SVG (viewBox="0 0 820 260")
// ---------------------------------------------------------------------------

export function DOUBLE_DIAMOND_SVG(en: boolean): string {
  const txt = en
    ? {
        aria: 'UK Design Council Double Diamond Model: Discover, Define, Develop, Deliver',
        probSpace: 'PROBLEM SPACE · Design the Right Thing',
        solSpace: 'SOLUTION SPACE · Design Things Right',
        discover: 'DISCOVER',
        discoverSub: 'Diverge · Research',
        define: 'DEFINE',
        defineSub: 'Converge · Synthesis',
        develop: 'DEVELOP',
        developSub: 'Diverge · Ideate',
        deliver: 'DELIVER',
        deliverSub: 'Converge · Test',
        start: 'Challenge',
        mid: 'HMW Brief',
        end: 'Solution',
        diverge: 'Diverge',
        converge: 'Converge',
      }
    : {
        aria: '英国设计委员会双钻模型：探索发现、定义聚焦、发散构思、原型交付',
        probSpace: '问题空间 · 做正确的事 (Problem Space)',
        solSpace: '方案空间 · 把事做正确 (Solution Space)',
        discover: '探索 Discover',
        discoverSub: '发散调研 · 洞察痛点',
        define: '定义 Define',
        defineSub: '收敛聚焦 · 锚定核心',
        develop: '构思 Develop',
        developSub: '发散创意 · 多维原型',
        deliver: '交付 Deliver',
        deliverSub: '收敛测试 · 迭代落地',
        start: '初始挑战',
        mid: 'HMW 问题定义',
        end: '可测方案',
        diverge: '发散 ↗',
        converge: '收敛 ↘',
      };

  return `<svg viewBox="0 0 820 260" width="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${txt.aria}" style="display:block;font-family:'PingFang SC','Noto Sans SC',system-ui,-apple-system,sans-serif;">
  <defs>
    <linearGradient id="dd-prob-fill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#b83a3a" stop-opacity="0.14"/>
      <stop offset="50%" stop-color="#b83a3a" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#b83a3a" stop-opacity="0.16"/>
    </linearGradient>
    <linearGradient id="dd-sol-fill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0a7a61" stop-opacity="0.14"/>
      <stop offset="50%" stop-color="#0a7a61" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#0a7a61" stop-opacity="0.16"/>
    </linearGradient>
    <marker id="dd-arr-red" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#b83a3a"/>
    </marker>
    <marker id="dd-arr-teal" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#0a7a61"/>
    </marker>
  </defs>

  <!-- Subtle backdrop zones -->
  <rect x="34" y="14" width="372" height="232" rx="14" fill="#fdf2f2" fill-opacity="0.45" stroke="#f0d6d6" stroke-width="1"/>
  <rect x="414" y="14" width="372" height="232" rx="14" fill="#ecf8f4" fill-opacity="0.48" stroke="#cdeae0" stroke-width="1"/>

  <!-- Space header pills -->
  <rect x="64" y="24" width="312" height="24" rx="12" fill="#b83a3a" fill-opacity="0.11"/>
  <text x="220" y="40" text-anchor="middle" font-size="11.5" font-weight="700" fill="#9e2d2d" letter-spacing="0.03em">${txt.probSpace}</text>

  <rect x="444" y="24" width="312" height="24" rx="12" fill="#0a7a61" fill-opacity="0.11"/>
  <text x="600" y="40" text-anchor="middle" font-size="11.5" font-weight="700" fill="#08634e" letter-spacing="0.03em">${txt.solSpace}</text>

  <!-- Center axis -->
  <line x1="60" y1="146" x2="760" y2="146" stroke="#d0ccc4" stroke-width="1" stroke-dasharray="4 4"/>

  <!-- Diamond 1: Problem Space -->
  <polygon points="62,146 236,64 410,146 236,228" fill="url(#dd-prob-fill)" stroke="#b83a3a" stroke-width="2.2" stroke-linejoin="round"/>
  <!-- Diamond 2: Solution Space -->
  <polygon points="410,146 584,64 758,146 584,228" fill="url(#dd-sol-fill)" stroke="#0a7a61" stroke-width="2.2" stroke-linejoin="round"/>

  <!-- Vertical quarter dividers -->
  <line x1="236" y1="64" x2="236" y2="228" stroke="#b83a3a" stroke-width="1.2" stroke-dasharray="4 4" stroke-opacity="0.55"/>
  <line x1="584" y1="64" x2="584" y2="228" stroke="#0a7a61" stroke-width="1.2" stroke-dasharray="4 4" stroke-opacity="0.55"/>

  <!-- Directional Diverge / Converge arrows along upper edges -->
  <line x1="94" y1="121" x2="206" y2="68" stroke="#b83a3a" stroke-width="2" marker-end="url(#dd-arr-red)"/>
  <line x1="266" y1="68" x2="378" y2="121" stroke="#b83a3a" stroke-width="2" marker-end="url(#dd-arr-red)"/>
  <line x1="442" y1="121" x2="554" y2="68" stroke="#0a7a61" stroke-width="2" marker-end="url(#dd-arr-teal)"/>
  <line x1="614" y1="68" x2="726" y2="121" stroke="#0a7a61" stroke-width="2" marker-end="url(#dd-arr-teal)"/>

  <!-- Diverge / Converge micro tags -->
  <text x="142" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#b83a3a">${txt.diverge}</text>
  <text x="330" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#b83a3a">${txt.converge}</text>
  <text x="490" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#0a7a61">${txt.diverge}</text>
  <text x="678" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#0a7a61">${txt.converge}</text>

  <!-- Quadrant labels -->
  <text x="166" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.discover}</text>
  <text x="166" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.discoverSub}</text>

  <text x="306" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.define}</text>
  <text x="306" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.defineSub}</text>

  <text x="514" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.develop}</text>
  <text x="514" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.developSub}</text>

  <text x="654" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.deliver}</text>
  <text x="654" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.deliverSub}</text>

  <!-- Key milestone nodes -->
  <circle cx="62" cy="146" r="7" fill="#ffffff" stroke="#b83a3a" stroke-width="2.5"/>
  <text x="62" y="177" text-anchor="middle" font-size="10.5" font-weight="600" fill="#18181b">${txt.start}</text>

  <circle cx="410" cy="146" r="8.5" fill="#18181b" stroke="#ffffff" stroke-width="2.5"/>
  <rect x="358" y="166" width="104" height="22" rx="11" fill="#18181b"/>
  <text x="410" y="181" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff">${txt.mid}</text>

  <circle cx="758" cy="146" r="7" fill="#0a7a61" stroke="#ffffff" stroke-width="2.5"/>
  <text x="758" y="177" text-anchor="middle" font-size="10.5" font-weight="600" fill="#0a7a61">${txt.end}</text>
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. FRAMEWORK MAP SVG: Stanford d.school 5 Modes -> AIDT 6 Steps + Report (820x220)
// ---------------------------------------------------------------------------

export function FRAMEWORK_MAP_SVG(en: boolean): string {
  const topLabel = en
    ? 'STANFORD d.school · 5 CLASSIC MODES'
    : '斯坦福 d.school · 经典 5 模式';
  const botLabel = en
    ? 'AIDT STUDIO · 6 WORKSHOP STEPS + FINAL REPORT'
    : 'AIDT 智能工作坊 · 6 步实战流程 + 最终报告';
  const extTag = en ? 'AI Extension' : 'AIDT 扩展';

  const dschool = [
    { x: 185, label: en ? 'Empathize' : '共情', color: '#b83a3a' },
    { x: 298, label: en ? 'Define' : '定义', color: '#c2410c' },
    { x: 410, label: en ? 'Ideate' : '构思', color: '#b4690e' },
    { x: 522, label: en ? 'Prototype' : '原型', color: '#0a7a61' },
    { x: 635, label: en ? 'Test' : '测试', color: '#1d4ed8' },
  ];

  const aidt = [
    { x: 72, num: '01', label: en ? 'Understand' : '理解', color: '#2563eb', ext: true, tag: en ? 'HPI model' : 'HPI 六步模型' },
    { x: 185, num: '02', label: en ? 'Empathize' : '共情', color: '#b83a3a', ext: false, tag: '' },
    { x: 298, num: '03', label: en ? 'Define' : '定义', color: '#c2410c', ext: false, tag: '' },
    { x: 410, num: '04', label: en ? 'Ideate' : '创意', color: '#b4690e', ext: false, tag: '' },
    { x: 522, num: '05', label: en ? 'Prototype' : '原型', color: '#0a7a61', ext: false, tag: '' },
    { x: 635, num: '06', label: en ? 'Test' : '测试', color: '#1d4ed8', ext: false, tag: '' },
    { x: 748, num: 'END', label: en ? 'Report' : '最终报告', color: '#6d28d9', ext: true, tag: extTag },
  ];

  const topNodes = dschool
    .map(
      (s, i) => `
    <g>
      <rect x="${s.x - 48}" y="38" width="96" height="36" rx="18" fill="${s.color}" fill-opacity="0.11" stroke="${s.color}" stroke-width="1.6"/>
      <text x="${s.x}" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="${s.color}">${i + 1}. ${s.label}</text>
    </g>`
    )
    .join('');

  const topArrows = [0, 1, 2, 3]
    .map(
      (i) =>
        `<line x1="${dschool[i].x + 50}" y1="56" x2="${dschool[i + 1].x - 50}" y2="56" stroke="#d0ccc4" stroke-width="1.5" marker-end="url(#fm-arr)"/>`
    )
    .join('');

  const connectors = dschool
    .map(
      (s) => `
    <path d="M ${s.x} 74 C ${s.x} 102, ${s.x} 112, ${s.x} 136" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-opacity="0.65" marker-end="url(#fm-arr-down)"/>`
    )
    .join('');

  const botNodes = aidt
    .map(
      (s) => `
    <g>
      <rect x="${s.x - 48}" y="142" width="96" height="46" rx="10" fill="${s.ext ? '#f7f6f3' : '#ffffff'}" stroke="${s.color}" stroke-width="${s.ext ? '1.6' : '1.8'}" ${s.ext ? 'stroke-dasharray="4 3"' : ''}/>
      <text x="${s.x}" y="160" text-anchor="middle" font-size="10.5" font-weight="800" fill="${s.color}" letter-spacing="0.06em">${s.num === 'END' ? 'FINAL' : `STEP ${s.num}`}</text>
      <text x="${s.x}" y="177" text-anchor="middle" font-size="12" font-weight="700" fill="#18181b">${s.label}</text>
      ${s.ext ? `<rect x="${s.x - 38}" y="114" width="76" height="18" rx="9" fill="${s.color}" fill-opacity="0.12"/><text x="${s.x}" y="126.5" text-anchor="middle" font-size="9.5" font-weight="700" fill="${s.color}">${s.tag}</text>` : ''}
    </g>`
    )
    .join('');

  const botArrows = [0, 1, 2, 3, 4, 5]
    .map(
      (i) =>
        `<line x1="${aidt[i].x + 50}" y1="165" x2="${aidt[i + 1].x - 50}" y2="165" stroke="#d0ccc4" stroke-width="1.4"/>`
    )
    .join('');

  return `<svg viewBox="0 0 820 220" width="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${topLabel} -> ${botLabel}" style="display:block;font-family:'PingFang SC','Noto Sans SC',system-ui,-apple-system,sans-serif;">
  <defs>
    <marker id="fm-arr" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#a8a29e"/>
    </marker>
    <marker id="fm-arr-down" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#64615b"/>
    </marker>
  </defs>

  <rect x="8" y="8" width="804" height="204" rx="14" fill="#faf9f7" stroke="#e5e2dc" stroke-width="1"/>

  <text x="410" y="26" text-anchor="middle" font-size="10.5" font-weight="700" fill="#64615b" letter-spacing="0.08em">${topLabel}</text>
  ${topArrows}
  ${topNodes}

  ${connectors}

  ${botArrows}
  ${botNodes}
  <text x="410" y="204" text-anchor="middle" font-size="10.5" font-weight="700" fill="#18181b" letter-spacing="0.06em">${botLabel}</text>
</svg>`;
}

// ---------------------------------------------------------------------------
// 6. FOUNDATION MICRO-VIDEOS (history · double diamond · mindsets · interview)
// ---------------------------------------------------------------------------

export const FOUNDATION_VIDEOS: MicroVideoItem[] = [
  // =========================================================================
  // VIDEO 1: 55 Years of Design Thinking in 60s
  // =========================================================================
  {
    id: 'vid-history',
    title: {
      zh: '看懂设计思维 55 年演进史',
      en: '55 Years of Design Thinking',
    },
    durationLabel: { zh: '01:05 · 4 幕动画', en: '01:05 · 4 Scenes' },
    category: { zh: '历史演进', en: 'History' },
    recordedAudio: ['zh', 'en'],
    voice: 'Ethan',
    voiceLabel: { zh: 'Ethan · 百炼高清男声', en: 'Ethan · Bailian HD Male' },
    coverBg: 'linear-gradient(135deg, #1e293b 0%, #7f1d1d 100%)',
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <line x1="36" y1="108" x2="284" y2="108" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="4 4"/>
      <circle cx="56" cy="108" r="10" fill="#94a3b8"/>
      <circle cx="124" cy="108" r="12" fill="#f59e0b"/>
      <circle cx="196" cy="108" r="14" fill="#ef4444"/>
      <circle cx="268" cy="108" r="16" fill="#a78bfa"/>
      <text x="56" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#e2e8f0" font-family="system-ui">1969</text>
      <text x="124" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#fde68a" font-family="system-ui">1991</text>
      <text x="196" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#fecaca" font-family="system-ui">2005</text>
      <text x="268" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#ddd6fe" font-family="system-ui">2025+</text>
      <text x="160" y="54" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff" font-family="system-ui" letter-spacing="0.06em">SIMON → IDEO → d.school → AI</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: '1969–1987 · 当设计成为一门科学',
          en: '1969–1987 · When Design Became a Science',
        },
        subtitle: {
          zh: '西蒙把设计定义为“改变现状”的思维方式；彼得·罗的同名专著让“设计思维”广为人知。',
          en: 'Simon framed design as changing situations; Rowe’s 1987 book made “Design Thinking” widely known.',
        },
        narration: {
          zh: '1969年，后来获得诺贝尔奖的赫伯特·西蒙提出：凡是把现状变成更理想状态的行动，都是设计。1987年，哈佛学者彼得·罗出版专著《设计思维》，让这个词广为人知。',
          en: 'In 1969, Herbert Simon—a future Nobel laureate—argued that anyone changing an existing situation into a preferred one is designing. In 1987, Harvard’s Peter Rowe published the book Design Thinking, making the term widely known.',
        },
        bg: 'linear-gradient(135deg, #1e293b 0%, #334155 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="64" width="210" height="190" rx="16" fill="#ffffff" fill-opacity="0.08" stroke="#94a3b8" stroke-width="1.5"/>
          <text x="169" y="114" text-anchor="middle" font-size="34" font-weight="800" fill="#f8fafc">1969</text>
          <text x="169" y="148" text-anchor="middle" font-size="15" font-weight="700" fill="#cbd5e1">Herbert Simon</text>
          <text x="169" y="176" text-anchor="middle" font-size="12" fill="#94a3b8">Sciences of the Artificial</text>
          <path d="M 284 160 L 354 160" stroke="#f59e0b" stroke-width="3" stroke-dasharray="6 4">
            <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.2s" repeatCount="indefinite"/>
          </path>
          <polygon points="354,153 368,160 354,167" fill="#f59e0b"/>
          <rect x="376" y="64" width="200" height="190" rx="16" fill="#3b82f6" fill-opacity="0.16" stroke="#60a5fa" stroke-width="1.5"/>
          <text x="476" y="114" text-anchor="middle" font-size="34" font-weight="800" fill="#ffffff">1987</text>
          <text x="476" y="148" text-anchor="middle" font-size="15" font-weight="700" fill="#bfdbfe">Peter Rowe</text>
          <text x="476" y="176" text-anchor="middle" font-size="12" fill="#93c5fd">Design Thinking</text>
          <circle cx="169" cy="218" r="7" fill="#f59e0b">
            <animate attributeName="r" values="6;9;6" dur="2s" repeatCount="indefinite"/>
          </circle>
          <circle cx="476" cy="218" r="7" fill="#60a5fa">
            <animate attributeName="r" values="6;9;6" dur="2s" begin="0.6s" repeatCount="indefinite"/>
          </circle>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '1991 · IDEO 与人间烟火里的三环交集',
          en: '1991 · IDEO & the Human-Centered Sweet Spot',
        },
        subtitle: {
          zh: '走出象牙塔，在用户渴望、技术可行与商业可持续的交汇处点亮突破。',
          en: 'Stepping into real streets to unite what people desire with what endures.',
        },
        narration: {
          zh: '1991年，IDEO 成立，把以人为本的设计方法带进商业与社会创新。他们先观察普通人的困惑，再用胶带和纸板快速做原型——寻找用户渴望、技术可行与商业可持续的交汇点。',
          en: 'In 1991, IDEO carried Design Thinking out of academia and into messy, living streets. Watching real people first and prototyping with tape and cardboard, they searched the sweet spot where desire, feasibility, and viability meet.',
        },
        bg: 'linear-gradient(135deg, #451a03 0%, #92400e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g opacity="0.9">
            <circle cx="320" cy="118" r="78" fill="#ef4444" fill-opacity="0.32" stroke="#fca5a5" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" repeatCount="indefinite"/>
            </circle>
            <circle cx="258" cy="204" r="78" fill="#3b82f6" fill-opacity="0.32" stroke="#93c5fd" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" begin="0.5s" repeatCount="indefinite"/>
            </circle>
            <circle cx="382" cy="204" r="78" fill="#10b981" fill-opacity="0.32" stroke="#6ee7b7" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" begin="1s" repeatCount="indefinite"/>
            </circle>
          </g>
          <text x="320" y="92" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">Desirability · 渴望度</text>
          <text x="236" y="232" text-anchor="middle" font-size="13" font-weight="700" fill="#dbeafe">Feasibility · 可行性</text>
          <text x="404" y="232" text-anchor="middle" font-size="13" font-weight="700" fill="#d1fae5">Viability · 商业性</text>
          <circle cx="320" cy="172" r="24" fill="#ffffff" fill-opacity="0.92"/>
          <text x="320" y="177" text-anchor="middle" font-size="11.5" font-weight="800" fill="#92400e">INNOVATE</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '2004–2005 · 两座灯塔，一种全球共创语言',
          en: '2004–05 · Two Landmarks, One Global Language',
        },
        subtitle: {
          zh: '斯坦福五步法与英国双钻模型，让每一个学科都能携手推开创新的门。',
          en: 'Stanford’s five stages and the Double Diamond gave every discipline a shared map to innovate.',
        },
        narration: {
          zh: '2004年前后，斯坦福 d.school 成立，后来把教学凝练为共情、定义、构思、原型、测试五个模式；2005年，英国设计委员会发布双钻模型。从此，工程师、医生和学生都能沿着“先发散、再收敛”的节拍一起创新。',
          en: 'Around 2004, Stanford’s d.school opened and later distilled its teaching into five modes—empathize, define, ideate, prototype, test. In 2005 the UK Design Council published the Double Diamond, giving engineers, doctors and students a shared diverge-then-converge rhythm.',
        },
        bg: 'linear-gradient(135deg, #7f1d1d 0%, #b83a3a 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g transform="translate(46, 118)">
            <rect x="0" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="48" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">01</text>
            <text x="48" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Empathize</text>

            <rect x="112" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="160" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">02</text>
            <text x="160" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Define</text>

            <rect x="224" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="272" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">03</text>
            <text x="272" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Ideate</text>

            <rect x="336" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="384" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">04</text>
            <text x="384" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Prototype</text>

            <rect x="448" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="496" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">05</text>
            <text x="496" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Test</text>

            <circle cx="48" cy="-18" r="6" fill="#fde047">
              <animate attributeName="cx" values="48;160;272;384;496;48" dur="5s" repeatCount="indefinite"/>
            </circle>
          </g>
          <text x="320" y="246" text-anchor="middle" font-size="13" font-weight="600" fill="#fee2e2" letter-spacing="0.06em">d.school 5 MODES · DOUBLE DIAMOND (2005)</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '2025+ · AIDT，把时间还给共情与想象',
          en: '2025+ · AIDT: Returning Time to Empathy',
        },
        subtitle: {
          zh: '本地 AI 接管记录与制图，让人类专注于倾听、判断与创造性飞跃。',
          en: 'Local AI handles the friction so humans can focus on listening, judgment, and bold leaps.',
        },
        narration: {
          zh: '今天，故事写到你眼前。AIDT 把本地大模型、实时转写与概念生图融入“六步加最终报告”的工作坊：理解、共情、定义、创意、原型、测试。AI 接管繁琐记录，人类专注倾听与想象。',
          en: 'Today, the next chapter opens with you. AIDT weaves local AI, live transcription and instant visuals into six steps plus a final report: understand, empathize, define, ideate, prototype, test—so humans can listen deeper and imagine boldly.',
        },
        bg: 'linear-gradient(135deg, #312e81 0%, #6d28d9 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <circle cx="320" cy="156" r="56" fill="#ffffff" fill-opacity="0.14" stroke="#c4b5fd" stroke-width="2"/>
          <circle cx="320" cy="156" r="88" fill="none" stroke="#a78bfa" stroke-width="1.2" stroke-dasharray="6 6">
            <animateTransform attributeName="transform" type="rotate" from="0 320 156" to="360 320 156" dur="14s" repeatCount="indefinite"/>
          </circle>
          <text x="320" y="152" text-anchor="middle" font-size="22" font-weight="800" fill="#ffffff">AIDT</text>
          <text x="320" y="174" text-anchor="middle" font-size="11" font-weight="600" fill="#ddd6fe">Human + Local AI</text>

          <rect x="64" y="72" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="132" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Local LLM 引导</text>

          <rect x="440" y="72" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="508" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Live ASR 访谈转写</text>

          <rect x="64" y="200" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="132" y="227" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">SD 概念原型图</text>

          <rect x="440" y="200" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="508" y="227" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">A1 报告自动生成</text>
        </svg>`,
      },
    ],
  },

  // =========================================================================
  // VIDEO 2: Double Diamond — Diverge Before Converge
  // =========================================================================
  {
    id: 'vid-diamond',
    recordedAudio: ['zh', 'en'],
    title: {
      zh: '双钻模型：为什么必须先发散再收敛？',
      en: 'Double Diamond: Diverge Before Converge',
    },
    durationLabel: { zh: '00:40 · 4 幕动画', en: '00:40 · 4 Scenes' },
    category: { zh: '核心框架', en: 'Framework' },
    voice: 'Ethan',
    voiceLabel: { zh: 'Ethan · 百炼高清男声', en: 'Ethan · Bailian HD Male' },
    coverBg: 'linear-gradient(135deg, #991b1b 0%, #0f766e 100%)',
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <polygon points="34,94 97,46 160,94 97,142" fill="#ffffff" fill-opacity="0.18" stroke="#fecaca" stroke-width="2.2"/>
      <polygon points="160,94 223,46 286,94 223,142" fill="#ffffff" fill-opacity="0.18" stroke="#99f6e4" stroke-width="2.2"/>
      <circle cx="160" cy="94" r="6" fill="#ffffff"/>
      <text x="97" y="98" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" font-family="system-ui">PROBLEM</text>
      <text x="223" y="98" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" font-family="system-ui">SOLUTION</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: '最昂贵的陷阱：把错题答得很漂亮',
          en: 'The Costliest Trap: Perfecting the Wrong Answer',
        },
        subtitle: {
          zh: '跳过问题探索直奔方案，往往只是用 80% 的心血打造没人需要的精致外壳。',
          en: 'Rushing past discovery means spending 80% of your craft building something nobody asked for.',
        },
        narration: {
          zh: '你一定见过这一幕：刚拿到题目不到五分钟，会议室里已经开始争论按钮该放哪儿。结果忙活两周，才发现用户根本不需要它。双钻模型的第一条智慧，就是把“问题”与“方案”彻底分开。',
          en: 'You have seen this movie before: five minutes into a brief, the room is already debating button colors—only to learn weeks later no one needed the app. The Double Diamond begins by separating problem from solution.',
        },
        bg: 'linear-gradient(135deg, #18181b 0%, #3f3f46 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <line x1="90" y1="160" x2="520" y2="160" stroke="#ef4444" stroke-width="3" stroke-dasharray="8 6"/>
          <circle cx="90" cy="160" r="14" fill="#f8fafc"/>
          <text x="90" y="196" text-anchor="middle" font-size="12" font-weight="700" fill="#e4e4e7">Brief 命题</text>
          <circle cx="520" cy="160" r="16" fill="#ef4444"/>
          <path d="M512 152 L528 168 M528 152 L512 168" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
          <text x="520" y="198" text-anchor="middle" font-size="12" font-weight="700" fill="#fca5a5">Wrong Solution</text>
          <circle cx="90" cy="160" r="7" fill="#fbbf24">
            <animate attributeName="cx" values="90;520" dur="2.6s" repeatCount="indefinite"/>
          </circle>
          <text x="305" y="136" text-anchor="middle" font-size="14" font-weight="700" fill="#fca5a5">跳过调研 · 直奔预设方案 ✕</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '第一颗钻石：先敞开视野，再精准落锚',
          en: 'Diamond 1: Explore Wide, Anchor Deep',
        },
        subtitle: {
          zh: '走进真实场景搜集意外线索，再将其凝练为一句直击痛点的 HMW。',
          en: 'Gather surprising human clues in the field, then distill them into one piercing HMW.',
        },
        narration: {
          zh: '第一颗钻石，属于未知的问题空间。我们先像探险家一样向外发散，走进现场听见意想不到的故事；再冷静收敛，把满墙线索锻造成一句直击要害的发问——确保我们真正在做正确的事。',
          en: 'The first diamond belongs to discovery. First, diverge outward like a field explorer, collecting unexpected human truths; then converge inward into one piercing question—making certain you are solving the right problem.',
        },
        bg: 'linear-gradient(135deg, #7f1d1d 0%, #b83a3a 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="100,160 320,56 540,160 320,264" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-width="2.5"/>
          <line x1="320" y1="56" x2="320" y2="264" stroke="#fecaca" stroke-width="1.5" stroke-dasharray="5 5"/>
          <text x="218" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DISCOVER ↗</text>
          <text x="218" y="180" text-anchor="middle" font-size="12" fill="#fee2e2">访谈 · 观察 · 痛点线索</text>
          <text x="422" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DEFINE ↘</text>
          <text x="422" y="180" text-anchor="middle" font-size="12" fill="#fee2e2">画像 · 洞察 · HMW</text>
          <circle cx="540" cy="160" r="10" fill="#fde047">
            <animate attributeName="r" values="8;12;8" dur="1.8s" repeatCount="indefinite"/>
          </circle>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '第二颗钻石：先疯狂绽放，再真实淬炼',
          en: 'Diamond 2: Imagine Wildly, Refine in Reality',
        },
        subtitle: {
          zh: '围绕好问题激荡出多元解法，再用低保真原型让真实用户投票。',
          en: 'Spark competing possibilities around the challenge, then let real users shape the winner.',
        },
        narration: {
          zh: '握紧那句好问题，才算踏入第二颗钻石。这一次，我们先大胆发散，用疯狂八分钟画下截然不同的解法；再迅速做成纸面原型递到用户手里，让真实世界的回声，帮我们筛出最动人的答案。',
          en: 'Only with that sharp question do you enter the second diamond. Diverge boldly with rough sketches and wild alternatives, then hand scrappy prototypes to real people—letting lived reactions guide what survives into reality.',
        },
        bg: 'linear-gradient(135deg, #064e3b 0%, #0a7a61 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="100,160 320,56 540,160 320,264" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-width="2.5"/>
          <line x1="320" y1="56" x2="320" y2="264" stroke="#a7f3d0" stroke-width="1.5" stroke-dasharray="5 5"/>
          <text x="218" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DEVELOP ↗</text>
          <text x="218" y="180" text-anchor="middle" font-size="12" fill="#d1fae5">Crazy 8s · SCAMPER</text>
          <text x="422" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DELIVER ↘</text>
          <text x="422" y="180" text-anchor="middle" font-size="12" fill="#d1fae5">快速原型 · 反馈迭代</text>
          <circle cx="540" cy="160" r="10" fill="#34d399">
            <animate attributeName="r" values="8;12;8" dur="1.8s" repeatCount="indefinite"/>
          </circle>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '如呼吸般的创新节拍：随时回溯，永不止步',
          en: 'The Breathing Rhythm of Great Design',
        },
        subtitle: {
          zh: '先做正确的事，再把事做正确——每一次回溯，都让你更靠近真相。',
          en: 'First design the right thing, then design things right—looping back whenever truth calls.',
        },
        narration: {
          zh: '把双钻想象成一次深呼吸——吸气时敞开想象，呼气时果断取舍。它更不是一条单行道：只要测试揭开了新真相，就勇敢转身再走一圈。先做正确的事，再把事做正确，创新便有了方向。',
          en: 'Think of the Double Diamond as breathing—inhale wide without judgment, exhale with decisive clarity. And it is never a one-way street: whenever testing reveals a deeper truth, loop back freely. Design the right thing, then design it right.',
        },
        bg: 'linear-gradient(135deg, #1e1b4b 0%, #0f766e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="60,160 190,82 320,160 190,238" fill="#ef4444" fill-opacity="0.24" stroke="#fca5a5" stroke-width="2.2"/>
          <polygon points="320,160 450,82 580,160 450,238" fill="#10b981" fill-opacity="0.24" stroke="#6ee7b7" stroke-width="2.2"/>
          <path d="M 480 236 C 400 290, 240 290, 170 236" fill="none" stroke="#fde047" stroke-width="2.2" stroke-dasharray="6 4">
            <animate attributeName="stroke-dashoffset" from="24" to="0" dur="1.6s" repeatCount="indefinite"/>
          </path>
          <text x="320" y="294" text-anchor="middle" font-size="12.5" font-weight="700" fill="#fde047">↻ Iterate Anytime · 随时回溯迭代</text>
          <text x="190" y="165" text-anchor="middle" font-size="13.5" font-weight="800" fill="#ffffff">做正确的事</text>
          <text x="450" y="165" text-anchor="middle" font-size="13.5" font-weight="800" fill="#ffffff">把事做正确</text>
        </svg>`,
      },
    ],
  },

  // =========================================================================
  // VIDEO 3: 6 Essential Design Thinking Mindsets
  // =========================================================================
  {
    id: 'vid-mindset',
    recordedAudio: ['zh', 'en'],
    title: {
      zh: '新手必学：设计思维 6 大核心 Mindset',
      en: '6 Essential Design Thinking Mindsets',
    },
    durationLabel: { zh: '00:40 · 4 幕动画', en: '00:40 · 4 Scenes' },
    category: { zh: '思维心智', en: 'Mindsets' },
    voice: 'Cherry',
    voiceLabel: { zh: 'Cherry · 百炼高清女声', en: 'Cherry · Bailian HD Female' },
    coverBg: 'linear-gradient(135deg, #1d4ed8 0%, #6d28d9 100%)',
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5">
        <rect x="34" y="34" width="76" height="48" rx="10"/>
        <rect x="122" y="34" width="76" height="48" rx="10"/>
        <rect x="210" y="34" width="76" height="48" rx="10"/>
        <rect x="34" y="96" width="76" height="48" rx="10"/>
        <rect x="122" y="96" width="76" height="48" rx="10"/>
        <rect x="210" y="96" width="76" height="48" rx="10"/>
      </g>
      <text x="72" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">01 共情</text>
      <text x="160" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">02 模糊</text>
      <text x="248" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">03 展示</text>
      <text x="72" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">04 试错</text>
      <text x="160" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">05 延迟</text>
      <text x="248" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">06 共创</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: '画布是舞台，心智才是灵魂',
          en: 'Canvases Are the Stage; Mindsets Are the Soul',
        },
        subtitle: {
          zh: '满墙便利贴并不等于创新，真正点亮工作坊的是 6 种底层思维习惯。',
          en: 'Sticky notes alone never spark breakthroughs—six creative mindsets bring every studio to life.',
        },
        narration: {
          zh: '把整面墙贴满五颜六色的便利贴，就等于在做设计思维了吗？其实，画布和工具只是舞台——真正让工作坊发光的，藏在团队的六种底层心智里。',
          en: 'Does covering a wall in colorful sticky notes automatically mean you are practicing Design Thinking? Not quite. Canvases are only the stage—what makes a studio come alive are six quiet, transformative mindsets.',
        },
        bg: 'linear-gradient(135deg, #1e3a8a 0%, #3730a3 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <circle cx="320" cy="160" r="88" fill="#ffffff" fill-opacity="0.1" stroke="#93c5fd" stroke-width="2"/>
          <circle cx="320" cy="160" r="52" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="2">
            <animate attributeName="r" values="48;56;48" dur="2.6s" repeatCount="indefinite"/>
          </circle>
          <text x="320" y="156" text-anchor="middle" font-size="22" font-weight="800" fill="#ffffff">6 MINDSETS</text>
          <text x="320" y="178" text-anchor="middle" font-size="11.5" fill="#dbeafe">The Operating System</text>
          <circle cx="150" cy="96" r="10" fill="#f87171"/>
          <circle cx="490" cy="96" r="10" fill="#34d399"/>
          <circle cx="130" cy="218" r="10" fill="#fbbf24"/>
          <circle cx="510" cy="218" r="10" fill="#c084fc"/>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '01 以人为本  &  02 拥抱模糊',
          en: '01 Human Empathy & 02 Embrace Ambiguity',
        },
        subtitle: {
          zh: '放下“我以为”走近真实人群，在迷雾未散时依然保持探索的从容。',
          en: 'Trade assumptions for curiosity, and stay calm in the mist until deeper truths appear.',
        },
        narration: {
          zh: '前两种心智，教你看见真相。以人为本，提醒你放下“我以为”，去听见用户未说出口的渴望；拥抱模糊，让你在浓雾里依然沉得住气，不急着抓起第一个平庸答案。',
          en: 'The first two mindsets sharpen how you see. Human empathy asks you to trade assumptions for curiosity, while embracing ambiguity lets you breathe calmly in the fog instead of grabbing the first safe answer.',
        },
        bg: 'linear-gradient(135deg, #881337 0%, #1d4ed8 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#fda4af" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#fda4af">01</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">以人为本 · Empathy</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#ffe4e6">倾听原话 · 观察真实场景</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#93c5fd" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#93c5fd">02</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">拥抱模糊 · Ambiguity</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#dbeafe">延后定论 · 享受探索过程</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '03 展示而非空谈  &  04 快速试错',
          en: '03 Show, Don’t Tell & 04 Fail Early',
        },
        subtitle: {
          zh: '三分钟草图胜过半小时空辩，把原型当乐高而非瓷器，越快迭代越惊艳。',
          en: 'A three-minute sketch beats endless debate—treat prototypes like LEGO, not porcelain.',
        },
        narration: {
          zh: '接下来，是把灵感落地的双引擎。展示而非空谈，用三分钟潦草草图终结半小时争执；快速试错，把原型当成乐高而非瓷器——越早发现哪里行不通，就越快遇见惊喜。',
          en: 'Next come the engines of momentum. Show, don’t tell settles half-hour debates with a three-minute sketch, while failing early treats prototypes like LEGO, not porcelain—turning every stumble into faster discovery.',
        },
        bg: 'linear-gradient(135deg, #065f46 0%, #92400e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#6ee7b7" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#6ee7b7">03</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">展示而非空谈</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#d1fae5">草图 · 故事板 · 低保真模型</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#fcd34d" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#fcd34d">04</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">快速试错迭代</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#fef3c7">小步验证 · 把失败变洞见</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '05 延迟评判  &  06 跨学科共创',
          en: '05 Defer Judgment & 06 Radical Collaboration',
        },
        subtitle: {
          zh: '用“是的，而且……”守护脆弱火花，像爵士乐队般在碰撞中即兴合奏。',
          en: 'Protect fragile sparks with “Yes, and…” and riff together like a jazz ensemble.',
        },
        narration: {
          zh: '最后两种心智，决定团队能走多远。发散时延迟评判，用“是的，而且……”护住每颗脆弱火花；跨学科共创，让不同背景像爵士乐队般即兴合奏——当心智就位，好点子自然生长。',
          en: 'The final two mindsets unlock the whole room. Defer judgment with “Yes, and…” to protect fragile sparks, and collaborate radically like a jazz ensemble—because when the right mindsets take root, great ideas grow naturally.',
        },
        bg: 'linear-gradient(135deg, #4c1d95 0%, #0f766e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#ddd6fe" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#ddd6fe">05</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">延迟评判 · Yes, and</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#ede9fe">先量后质 · 保护脆弱火花</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#5eead4" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#5eead4">06</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">跨学科共创</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#ccfbf1">静默书写 · 多视角碰撞</text>
        </svg>`,
      },
    ],
  },

  // =========================================================================
  // VIDEO 4: Running an Unbiased Empathy Interview (Step 02)
  // =========================================================================
  {
    id: 'vid-interview',
    recordedAudio: ['zh', 'en'],
    title: {
      zh: '如何做好一场不带偏见的同理心访谈',
      en: 'Running an Unbiased Empathy Interview',
    },
    durationLabel: { zh: '00:40 · 4 幕动画', en: '00:40 · 4 Scenes' },
    category: { zh: 'Step 02 实战', en: 'Step 02 Practice' },
    voice: 'Cherry',
    voiceLabel: { zh: 'Cherry · 百炼高清女声', en: 'Cherry · Bailian HD Female' },
    stepIndex: 1,
    coverBg: 'linear-gradient(135deg, #9f1239 0%, #b83a3a 100%)',
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect x="44" y="42" width="124" height="52" rx="14" fill="#ffffff" fill-opacity="0.2" stroke="#ffffff" stroke-width="1.8"/>
      <text x="106" y="73" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">Tell me a story...</text>
      <rect x="152" y="96" width="124" height="48" rx="14" fill="#fde047" fill-opacity="0.22" stroke="#fde047" stroke-width="1.8"/>
      <text x="214" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#fef08a" font-family="system-ui">Last week I felt...</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: '铁律一：打捞真实故事，拒绝假设推销',
          en: 'Rule 1: Gather Real Stories, Skip Hypotheticals',
        },
        subtitle: {
          zh: '少问“你会用吗”，多问“能讲讲最近一次让你卡住的经过吗？”',
          en: 'Trade “Would you use this?” for “Walk me through the last time you felt stuck.”',
        },
        narration: {
          zh: '想象你走进一家咖啡馆，先别急着推销你的点子——问“你会用这个功能吗”，往往只换来礼貌的点头。换一句“能讲讲上次卡住你的经过吗？”，真实的故事才会向你敞开。',
          en: 'Picture sitting across from someone at a café. Pitching “Would you use this feature?” only earns polite nods. Ask instead, “Walk me through the last time you felt stuck”—and watch real stories unfold.',
        },
        bg: 'linear-gradient(135deg, #881337 0%, #be123c 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="56" y="76" width="244" height="156" rx="16" fill="#000000" fill-opacity="0.25" stroke="#fda4af" stroke-width="1.5" stroke-dasharray="5 4"/>
          <text x="178" y="114" text-anchor="middle" font-size="13" font-weight="800" fill="#fda4af">✕ AVOID · 避免</text>
          <text x="178" y="152" text-anchor="middle" font-size="14" font-weight="600" fill="#ffe4e6">“你觉得我们这个</text>
          <text x="178" y="176" text-anchor="middle" font-size="14" font-weight="600" fill="#ffe4e6">新功能好用吗？”</text>

          <rect x="340" y="76" width="244" height="156" rx="16" fill="#ffffff" fill-opacity="0.16" stroke="#6ee7b7" stroke-width="2.2"/>
          <text x="462" y="114" text-anchor="middle" font-size="13" font-weight="800" fill="#6ee7b7">✓ ASK · 推荐</text>
          <text x="462" y="152" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">“能讲讲最近一次</text>
          <text x="462" y="176" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">让你卡住的经历吗？”</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '铁律二：80% 倾听，守住黄金 3 秒沉默',
          en: 'Rule 2: Listen 80% & Trust the 3-Second Silence',
        },
        subtitle: {
          zh: '别急着填满停顿——最坦诚的心里话，往往诞生在那三秒安静之后。',
          en: 'Hold three quiet seconds after a pause—the deepest honesty lives right inside the silence.',
        },
        narration: {
          zh: '一场动人的访谈，你只说两成，把八成的空间留给对方。当受访者说完停顿下来，请温柔地默数三秒，别急着接话——最滚烫的真心话，常常就藏在那三秒安静之后。',
          en: 'In a truly human interview, speak twenty percent and listen eighty. When your partner pauses, hold three quiet seconds without rushing in—the most honest confession almost always blooms inside that silence.',
        },
        bg: 'linear-gradient(135deg, #1e293b 0%, #0f766e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="96" y="116" width="448" height="36" rx="18" fill="#ffffff" fill-opacity="0.14"/>
          <rect x="96" y="116" width="90" height="36" rx="18" fill="#f87171"/>
          <rect x="192" y="116" width="352" height="36" rx="18" fill="#10b981"/>
          <text x="141" y="139" text-anchor="middle" font-size="12" font-weight="800" fill="#ffffff">20% 提问</text>
          <text x="368" y="139" text-anchor="middle" font-size="13" font-weight="800" fill="#ffffff">80% 深度倾听 · Deep Listening</text>

          <g transform="translate(320, 218)">
            <circle cx="0" cy="0" r="28" fill="none" stroke="#5eead4" stroke-width="2" opacity="0.8">
              <animate attributeName="r" values="24;42;24" dur="3s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.9;0.2;0.9" dur="3s" repeatCount="indefinite"/>
            </circle>
            <text x="0" y="6" text-anchor="middle" font-size="15" font-weight="800" fill="#ffffff">3s 停顿</text>
          </g>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '铁律三：情绪波澜处，就是洞察的暗门',
          en: 'Rule 3: Follow the Sigh to Find the Insight',
        },
        subtitle: {
          zh: '捕捉叹气、皱眉与眼里的光，温柔追问背后的感受与原因。',
          en: 'Notice every sigh, frown, or spark—gently ask how it felt and why it mattered.',
        },
        narration: {
          zh: '留心对方突然的皱眉、一声轻叹，或眼里闪过的亮光。就在那一刻停下来，轻轻追问：“当时你心里是什么感觉？”因为每一个情绪的波澜，都是通往深层洞察的暗门。',
          en: 'Watch closely for a subtle frown, a quiet sigh, or a sudden spark in their eyes. Pause right there and ask gently, “How did that moment feel?” Every emotional ripple is a doorway into deeper insight.',
        },
        bg: 'linear-gradient(135deg, #431407 0%, #b4690e 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <path d="M 80 210 Q 170 210, 230 160 T 380 118 T 560 175" fill="none" stroke="#fde047" stroke-width="3.5" stroke-linecap="round"/>
          <circle cx="230" cy="160" r="10" fill="#ffffff" stroke="#b4690e" stroke-width="3"/>
          <circle cx="380" cy="118" r="13" fill="#fde047">
            <animate attributeName="r" values="11;16;11" dur="1.8s" repeatCount="indefinite"/>
          </circle>
          <rect x="292" y="54" width="176" height="40" rx="12" fill="#ffffff" fill-opacity="0.18" stroke="#fde047" stroke-width="1.5"/>
          <text x="380" y="79" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">情绪峰值 → 追问 Why?</text>
          <text x="320" y="264" text-anchor="middle" font-size="12.5" fill="#fef3c7">捕捉原话 · 动作 · 情绪转折</text>
        </svg>`,
      },
      {
        durationSec: 10,
        headline: {
          zh: '把笔交给 AI，把眼神留给眼前的人',
          en: 'Hand Notes to AI, Give Your Eyes to the Person',
        },
        subtitle: {
          zh: 'AIDT 离线转写自动记录原话，助你专注倾听并一键凝练同理心地图。',
          en: 'AIDT’s offline transcription frees you to stay present, then maps every quote cleanly.',
        },
        narration: {
          zh: '在 AIDT 第二步里，打开本地离线语音转写，把记笔记交给 AI，把眼神和温度留给眼前的人。访谈结束，原话瞬间汇入同理心地图——当你真正听懂了人，好设计已在路上。',
          en: 'In AIDT Step 02, turn on offline live transcription—let local AI capture every quote while you offer your full eye contact and warmth. When you truly hear someone, the right design is already taking shape.',
        },
        bg: 'linear-gradient(135deg, #1e1b4b 0%, #9f1239 100%)',
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="130" y="56" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#fda4af" stroke-width="1.5"/>
          <text x="220" y="100" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">SAY</text>
          <text x="220" y="124" text-anchor="middle" font-size="11.5" fill="#ffe4e6">真实原话</text>

          <rect x="330" y="56" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#93c5fd" stroke-width="1.5"/>
          <text x="420" y="100" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">THINK</text>
          <text x="420" y="124" text-anchor="middle" font-size="11.5" fill="#dbeafe">潜台词与顾虑</text>

          <rect x="130" y="168" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#6ee7b7" stroke-width="1.5"/>
          <text x="220" y="212" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">DO</text>
          <text x="220" y="236" text-anchor="middle" font-size="11.5" fill="#d1fae5">行为与替代动作</text>

          <rect x="330" y="168" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#fde047" stroke-width="1.5"/>
          <text x="420" y="212" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">FEEL</text>
          <text x="420" y="236" text-anchor="middle" font-size="11.5" fill="#fef9c3">核心情绪</text>
        </svg>`,
      },
    ],
  },

];

// All short videos: 4 foundation videos + one video per concept (see academyContent/).
export const MICRO_VIDEOS: MicroVideoItem[] = [...FOUNDATION_VIDEOS, ...CONCEPT_VIDEOS];
