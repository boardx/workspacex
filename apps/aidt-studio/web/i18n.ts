export type Lang = 'zh' | 'en';

const STORAGE_KEY = 'aidt_lang_v1';
const SHELL_LANG_KEY = 'wsx_shell_lang';
export const WORKSPACEX_LOCALE_COOKIE = 'workspacex-locale';
export const AIDT_LOCALE_MESSAGE_TYPE = 'wsx:aidt-locale' as const;
export const AIDT_LOCALE_READY_MESSAGE_TYPE = 'wsx:aidt-locale-ready' as const;

export function normalizeLangInput(raw: unknown): Lang | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'en' || clean === 'en-us' || clean === 'en-gb' || clean.startsWith('en-')) return 'en';
  if (clean === 'zh' || clean === 'zh-cn' || clean === 'zh-hans' || clean.startsWith('zh')) return 'zh';
  return null;
}

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

function detectInitialLang(): Lang {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = normalizeLangInput(params.get('lang') ?? params.get('locale'));
      if (fromUrl) return fromUrl;
    }
  } catch {}
  try {
    const fromCookie = normalizeLangInput(readCookieValue(WORKSPACEX_LOCALE_COOKIE));
    if (fromCookie) return fromCookie;
  } catch {}
  try {
    const fromSaved =
      normalizeLangInput(localStorage.getItem(STORAGE_KEY)) ??
      normalizeLangInput(localStorage.getItem(SHELL_LANG_KEY));
    if (fromSaved) return fromSaved;
  } catch {}
  try {
    const nav = (navigator.language || (navigator.languages && navigator.languages[0]) || 'zh-CN').toLowerCase();
    return nav.startsWith('zh') ? 'zh' : 'en';
  } catch {
    return 'zh';
  }
}

let currentLang: Lang = detectInitialLang();

export function getLang(): Lang {
  return currentLang;
}

export function isEn(): boolean {
  return currentLang === 'en';
}

export function getSpeechLocale(): string {
  return currentLang === 'en' ? 'en-US' : 'zh-CN';
}

function applyDocumentLang(lang: Lang) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    document.title =
      lang === 'en'
        ? 'AIDT Design Thinking Workshop · Powered by WorkspaceX'
        : 'AIDT 设计思维工作坊 · 中国传媒大学设计思维学院';
  }
}

export function setLang(lang: Lang, opts?: { notifyParent?: boolean }) {
  currentLang = lang;
  const wsxLocale = lang === 'en' ? 'en' : 'zh-CN';
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  if (typeof document !== 'undefined') {
    applyDocumentLang(lang);
    try {
      document.cookie = `${WORKSPACEX_LOCALE_COOKIE}=${wsxLocale}; Path=/; SameSite=Lax; Max-Age=31536000`;
    } catch {}
  }
  if (opts?.notifyParent !== false && typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: AIDT_LOCALE_MESSAGE_TYPE, lang, locale: wsxLocale }, '*');
    } catch {}
  }
}

// Initialize document lang/title on load without emitting parent postMessage before bridge init
applyDocumentLang(currentLang);

export function t(zh: string, en: string): string {
  return currentLang === 'en' ? en : zh;
}

export const topicOpening = {
  zh: '先聊一件身边的事吧。比如，新生在食堂排队时，快到窗口才发现排错了队。你最近见到谁遇到了什么麻烦？说不清也没关系，随时可以问我。',
  en: 'Start with something you noticed. For example, a new student reached the cafeteria counter only to find they had joined the wrong line. Who have you seen struggling with something recently? Ask me any questions along the way.',
};

export const STEP_META_EN: Array<{
  title: string;
  subtitle: string;
  prompt: string;
  tableAction: string;
}> = [
  {
    title: 'Understand & Frame the Problem',
    subtitle: 'Turn an experience into a question you can investigate.',
    prompt: topicOpening.en,
    tableAction: '📌 Tabletop Activity: Each member writes Target User, Context, and Problem on 3 sticky notes, clusters them on the whiteboard, then shares with the facilitator.',
  },
  {
    title: 'Empathize with Users',
    subtitle: 'Design a two-column interview guide, record real interviews, and build a Participant Discovery Card.',
    prompt: 'First define your Interviewee and Interview Goal to generate the guide, then record the interview and select the strongest user quote.',
    tableAction: '📌 Tabletop Activity: Finalize your interview guide on the whiteboard, conduct & record the real interview, then highlight the most striking user quote.',
  },
  {
    title: 'Synthesize & Define',
    subtitle: 'Distill interview evidence into an A1 Landscape User Persona and an open-ended HMW statement.',
    prompt: 'Review the core persona fields, choose a persona focus, then share your How Might We (HMW) draft.',
    tableAction: '📌 Tabletop Activity: Sketch user needs and obstacles together on the whiteboard and co-write 2–3 open-ended HMW questions.',
  },
  {
    title: 'Ideate Solutions',
    subtitle: 'Discuss your ideas, vote for your top three, and pick one concept card for prototyping.',
    prompt: '① Crazy 8s (8m solo sketch + 10m team share) → ② 30-Min Whiteboard Sticky-Note Brainstorm (IDEO rules, fresh recording) → ③ Optional SCAMPER → ④ Enter your top three ideas in vote order, optionally attach a photo, and pick one idea card.',
    tableAction: '📌 Tabletop Activity: Fold an A4 sheet into 8 panels for 8-minute rapid sketching, post on the whiteboard, and dot-vote for 1 winning idea.',
  },
  {
    title: 'Prototype',
    subtitle: 'Turn the chosen idea into a testable visual prototype or 9-panel storyboard.',
    prompt: 'Describe the prototype purpose and key visual elements, then choose a prototype format or generate visuals locally.',
    tableAction: '📌 Tabletop Activity: Draw a low-fidelity UI sketch or 9-panel storyboard on the whiteboard/paper and upload a photo.',
  },
  {
    title: 'Test & Iterate',
    subtitle: 'Test with a clear goal and turn live feedback into prioritized improvements.',
    prompt: 'Confirm your testing goal, run the test with real users, then share live feedback and this round’s top improvements.',
    tableAction: '📌 Tabletop Activity: Walk testers through the prototype and sort sticky notes into the 4-quadrant Feedback Grid (+, −, ?, ✦).',
  },
];

export const ACTIVITY_SPEC_EN: Array<{
  title: string;
  guideTip: string;
  photoPrompt: string;
  startVoicePrompt: string;
  endVoicePrompt: string;
}> = [
  {
    title: '5-Min Problem Framing & Sticky-Note Clustering',
    guideTip: 'Each member writes Target User, Context, and Problem on 3 sticky notes and clusters them on the whiteboard.',
    photoPrompt: 'Take a photo of your clustered Problem sticky notes on the whiteboard and upload it here.',
    startVoicePrompt:
      'Welcome to Step 1: Understand and Frame the Problem! Grab three sticky notes each and write down the target user, specific context, and core problem, then cluster and discuss them on the whiteboard. Your 5-minute timer and live recording have started — snap and upload a whiteboard photo when done!',
    endVoicePrompt:
      'Step 1 discussion time is up! Please upload a photo of your problem sticky notes on the whiteboard, and I will summarize your core problem right away.',
  },
  {
    title: '8-Min Field Interview & Quote Debrief',
    guideTip: 'Conduct or debrief your real interview and capture striking user quotes and observed behaviors.',
    photoPrompt: 'Upload a photo of your interview scene or handwritten interview sticky-note wall.',
    startVoicePrompt:
      'Welcome to Step 2: Empathize with Users! Use your interview guide to listen for real stories, emotional pain points, and verbatim user quotes. Your 8-minute timer and recording are running — upload a photo of your interview notes when finished!',
    endVoicePrompt:
      'Step 2 interview recording time is up! Upload your interview notes or whiteboard photo, and I will help extract key user quotes and insights.',
  },
  {
    title: '6-Min Persona & HMW Co-Creation',
    guideTip: 'Map key user pains and goals on the whiteboard and draft 2–3 open-ended HMW statements.',
    photoPrompt: 'Upload a photo of your team’s Persona & HMW whiteboard.',
    startVoicePrompt:
      'Welcome to Step 3: Synthesize and Define! Cluster your interview sticky notes on the whiteboard, name your typical user persona, capture their core needs and obstacles, and draft an open-ended How Might We question. Your 6-minute timer and recording have started!',
    endVoicePrompt:
      'Step 3 discussion time is up! Upload a photo of your Persona and HMW whiteboard so I can organize your persona card and HMW candidates.',
  },
  {
    title: 'Round 1 · 18-Min Crazy 8s (8m Solo Sketch + 10m Team Share)',
    guideTip: 'Fold an A4 sheet into 8 panels: sketch 8 rapid ideas silently for 8 minutes, then share and post on the whiteboard for 10 minutes.',
    photoPrompt: 'Upload photos of your Crazy 8s sketches and whiteboard voting results.',
    startVoicePrompt:
      'Welcome to Step 4 Round 1: Crazy 8s! Fold an A4 sheet three times into eight panels. Sketch silently for the first 8 minutes — one idea per minute — then recording will capture your 10-minute team share at the whiteboard. Let us begin!',
    endVoicePrompt:
      'Round 1 Crazy 8s sharing is complete! Upload a photo of your eight-panel sketch sheets and I will compile your core ideas right away.',
  },
  {
    title: '10-Min Low-Fidelity Prototype Co-Creation',
    guideTip: 'Sketch a testable interface or 9-panel storyboard showing the key user flow.',
    photoPrompt: 'Upload photos of your hand-drawn prototype or storyboard.',
    startVoicePrompt:
      'Welcome to Step 5: Prototype! Turn your selected concept into a clear, testable sketch, storyboard, UI flow, or 3D structure on paper or the whiteboard. Your 10-minute timer and recording have started — snap and upload your sketch when finished!',
    endVoicePrompt:
      'Step 5 prototyping time is up! Upload your hand-drawn prototype sketch, then generate high-definition storyboards, 3D models, or UI screens directly in the studio.',
  },
  {
    title: '6-Min User Testing & 4-Quadrant Feedback Grid',
    guideTip: 'Observe testers using your prototype and sort feedback into +, −, ?, and ✦ sticky notes.',
    photoPrompt: 'Upload a photo of your 4-quadrant Feedback Grid whiteboard.',
    startVoicePrompt:
      'Welcome to Step 6: Test and Iterate! Draw a four-quadrant feedback grid on the whiteboard to capture what worked, friction points, questions, and new ideas as real users try your prototype. Your 6-minute timer and recording have started!',
    endVoicePrompt:
      'Step 6 testing time is up! Upload a photo of your four-quadrant feedback grid and I will synthesize your top iteration priorities.',
  },
  {
    title: '5-Min Final Showcase & Team Reflection',
    guideTip: 'Review all 6 stages together, highlight key learnings, and prepare your final illustrated project report.',
    photoPrompt: 'Upload a team group photo or final showcase board photo.',
    startVoicePrompt:
      'Welcome to Step 7: Final Reflection and Project Report! Review your whiteboard artifacts together and share your team roles, test outcomes, and next steps. Your 5-minute timer and recording are active!',
    endVoicePrompt:
      'Step 7 reflection time is up! Upload your final showcase photo and generate your complete six-chapter Design Thinking Project Report.',
  },
];

export const FIELD_LABELS_EN: Record<string, string> = {
  // Step 1: Problem Framing
  目标用户: 'Target User',
  具体场景: 'Specific Context',
  遇到的问题: 'Core Problem',
  核心问题: 'Core Problem',
  本轮命题: 'Chosen Proposition',
  为什么值得研究: 'Why It Matters',
  仍需了解什么: 'Still Need to Learn',
  // Step 2: Empathize
  访谈对象: 'Interviewee',
  想了解什么: 'Interview Goal',
  访谈目的: 'Interview Goal',
  主要问题: 'Core Questions',
  扩展问题: 'Follow-up Questions',
  一句原话: 'Key User Quote',
  用户原话: 'Key User Quote',
  学生选出的一句原话: 'Selected User Quote',
  当时情境: 'What Happened',
  当时发生了什么: 'What Happened',
  观察到的行为: 'Observed Behavior',
  主要行为: 'Key Behaviors',
  核心痛点: 'Core Pain Points',
  现场照片或情境图: 'Field Photo or Context Sketch',
  // Step 3: Synthesize & Define
  画像名称: 'Persona Name',
  人物姓名与背景: 'Persona Name & Background',
  核心需求: 'Core Needs',
  核心阻碍: 'Core Obstacles',
  主要障碍: 'Main Obstacles',
  期望结果: 'Desired Outcome',
  HMW问题: 'HMW Question',
  'HMW 问题': 'HMW Question',
  姓名: 'Name',
  性别: 'Gender',
  年龄: 'Age',
  职位: 'Role / Occupation',
  行业: 'Industry',
  区域: 'Region',
  教育水平: 'Education',
  家庭情况: 'Family',
  收入水平: 'Income',
  用户描述: 'User Bio',
  目标和需求: 'Goals & Needs',
  行为与偏好: 'Behaviors & Preferences',
  痛点和挑战: 'Pains & Challenges',
  动机: 'Motivations',
  影响因素: 'Influences',
  '目标用户 / 对象': 'Target User',
  '具体场景 / 关键时刻': 'Specific Context / Key Moment',
  '核心痛点 / 阻碍': 'Core Pain / Obstacle',
  '期望结果 / 创造价值': 'Desired Outcome / Value',
  // Step 4: Ideate
  一句话点子: 'One-Line Idea',
  核心特点: 'Key Features',
  使用过程: 'User Flow',
  用户会怎样使用: 'How Users Will Use It',
  '如何回应本轮 HMW': 'How It Answers HMW',
  最想验证什么: 'Key Hypothesis to Test',
  贴纸照片或草图: 'Sticky-Note Photo or Sketch',
  // Step 5: Prototype
  原型用途: 'Prototype Purpose',
  展示图说明: 'Visual Explanation',
  // Step 6: Test & Iterate
  测试目标: 'Testing Goal',
  测试目的: 'Testing Goal',
  本轮唯一测试目标: 'Single Testing Goal for This Round',
  使用的原型版本: 'Prototype Version Used',
  要请参与者做什么: 'Tasks for Participants',
  要问的问题: 'Questions to Ask',
  现场观察重点: 'Key Observation Focus',
  现场反馈: 'Live Feedback',
  测试反馈: 'Test Feedback',
  本轮改进: 'Key Improvements',
  改进要点: 'Key Improvements',
  '＋ 有效的地方': '+ What Worked',
  '− 不顺的地方': '− What Struggled',
  '？ 疑问': '? Questions',
  '✦ 新点子': '✦ New Ideas',
  测试发现与证据: 'Test Findings & Evidence',
  当前要改进的列表: 'Priority Improvements List',
};

export function tField(zhKey: string): string {
  if (!isEn()) return zhKey;
  return FIELD_LABELS_EN[zhKey] || zhKey;
}

export const ARTIFACT_TITLES_EN: Record<string, string> = {
  问题方向卡: 'Problem Direction Card',
  问题定义卡: 'Problem Definition Card',
  访谈提纲: 'Interview Guide',
  访谈指南: 'Interview Guide',
  用户发现卡: 'Participant Discovery Card',
  人物发现卡: 'Participant Discovery Card',
  用户画像卡: 'User Persona Card',
  人物画像卡: 'User Persona Card',
  'HMW 问题定义卡': 'HMW Question Card',
  HMW问题卡: 'HMW Question Card',
  点子描述单: 'Idea Concept Card',
  疯狂八分钟与点子方案卡: 'Crazy 8s & Idea Concept Card',
  原型展示板: 'Prototype Board',
  测试问题清单: 'Test Checklist',
  四格反馈表: 'Feedback Capture Grid',
  迭代记录卡: 'Iteration Record Card',
  测试反馈与迭代卡: 'Test Feedback & Iteration Card',
  项目总结海报: 'Project Summary Poster',
};

export function tArtifactTitle(zhTitle: string): string {
  if (!isEn()) return zhTitle;
  return ARTIFACT_TITLES_EN[zhTitle] || zhTitle;
}

export const SCAMPER_METHODS_EN: Record<string, string> = {
  'S · 替换': 'S · Substitute',
  'C · 组合': 'C · Combine',
  'A · 借鉴': 'A · Adapt',
  'M · 调整': 'M · Modify',
  'P · 转作他用': 'P · Put to Another Use',
  'E · 去除': 'E · Eliminate',
  'R · 反转或重排': 'R · Reverse / Rearrange',
};

export function tScamper(zhMethod: string): string {
  if (!isEn()) return zhMethod;
  return SCAMPER_METHODS_EN[zhMethod] || zhMethod;
}

const MODEL_NAME_EN: Record<string, string> = {
  'sensevoice-small-int8': 'SenseVoice-Small INT8 (Built-in Offline Bilingual STT)',
  'qwen3-tts-q5-k': 'Qwen3-TTS Q5_K (Default Offline Neural TTS)',
  'forma-3d-engine': 'Forma + Sand3D (Built-in 3D CAD Engine)',
  'flux2-klein-4b': 'FLUX.2 Klein 4B Q4 (stable-diffusion.cpp · 4-Step Fast)',
};

const MODEL_DESC_EN: Record<string, string> = {
  'ollama:hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M': 'Flagship balanced choice (Unsloth GGUF · 8K context) · ~6.6 GB',
  'ollama:qwen3.5:4b': 'Lower memory & latency (Official Ollama weights) · ~3.4 GB',
  'ollama:qwen3.5:4b-mlx': 'Apple Silicon MLX-accelerated build · ~4.0 GB',
  'sensevoice-small-int8': 'Bundled with installer · 100% offline bilingual real-time speech recognition · CPU millisecond latency, no download needed',
  'qwen3-tts-q5-k': 'On-demand download · Open-source offline bilingual neural TTS (9 HD voices · Apache 2.0, default voice narrator)',
  'forma-3d-engine': 'Bundled with installer · 1.7 MB pure-Rust GPU-free 3D modeling (8 Sand3D templates · GLB & 3D-printable STL export)',
  'flux2-klein-4b': 'Optional on-demand download · Black Forest Labs FLUX.2 Klein 4B Q4_K_M + Qwen3-4B encoder + FLUX.2 VAE · 4-step fast generation via stable-diffusion.cpp (no Python) · ~5.06 GB',
};

export function tModelName(id: string, fallbackZh: string): string {
  if (!isEn()) return fallbackZh;
  return MODEL_NAME_EN[id] || fallbackZh;
}

export function tModelDesc(id: string, fallbackZh: string): string {
  if (!isEn()) return fallbackZh;
  return MODEL_DESC_EN[id] || tSizeLabel(fallbackZh);
}

export function tSizeLabel(zh: string): string {
  if (!isEn() || !zh) return zh;
  return zh
    .replace(/系统内置/g, 'System Built-in')
    .replace(/已内置\s*·\s*/g, 'Built-in · ')
    .replace(/已内置/g, 'Built-in')
    .replace(/约\s*/g, '~');
}

export function tHwTier(tier: string, fallbackZh: string): string {
  if (!isEn()) return fallbackZh;
  if (tier === 'high') return 'High-Spec Workstation';
  if (tier === 'balanced') return 'Balanced Mainstream';
  if (tier === 'light') return 'Lightweight / Portable';
  return fallbackZh;
}

export function tHwGpu(zh: string): string {
  if (!isEn() || !zh) return zh;
  if (zh.includes('Apple Silicon')) return 'Apple Silicon Unified Memory (Metal / MLX)';
  if (zh.includes('集成显卡')) return 'Integrated GPU / CPU';
  return zh.replace(/统一内存/g, 'Unified Memory').replace(/加速/g, 'Accelerated').replace(/显存/g, 'VRAM');
}

export function tHwRole(role: string, fallbackZh: string): string {
  if (!isEn()) return fallbackZh;
  if (role === 'llm') return 'Text LLM';
  if (role === 'voice') return 'Voice Model';
  if (role === 'image') return 'Image Model';
  return fallbackZh;
}

export function tHwReason(role: string, modelId: string, fallbackZh: string): string {
  if (!isEn()) return fallbackZh;
  if (role === 'voice') return '100% offline bilingual real-time speech recognition and discussion transcription with millisecond CPU latency.';
  if (modelId === 'flux2-klein-4b') return 'Recommended 4-step fast local image engine for minimalist outline storyboards and concept sketches.';
  if (modelId.includes('9B')) return 'Best 9B flagship choice for high-RAM workstations — top workshop guidance and report quality.';
  if (modelId.includes('mlx')) return 'Apple Silicon MLX-accelerated build — balances fast response with high-quality workshop guidance.';
  if (modelId.includes('4b')) return 'Sweet spot for mainstream RAM — responsive and reliable workshop facilitation.';
  if (modelId.includes('1.5b')) return 'Ultra-fast 1.5B model (<1s latency) for smooth multitasking on lighter devices.';
  return fallbackZh;
}

export function tEngineMsg(zh: string): string {
  if (!isEn() || !zh) return zh;
  const mReady = zh.match(/^本地引擎就绪\s*·\s*(.+)$/);
  if (mReady) return `Local engine ready · ${mReady[1]}`;
  if (zh.includes('内置中英离线实时语音已就绪')) return 'Built-in offline bilingual voice ready · SenseVoice-Small INT8';
  if (zh.includes('sd-cli') && zh.includes('未检测到')) {
    const weights = zh.includes('无需重复下载') ? 'FLUX.2 weights are ready. ' : zh.includes('模型权重') ? 'Download the FLUX.2 weights in Models. ' : '';
    return weights + (zh.includes('安装绘图运行时')
      ? 'Missing sd-cli. Select “Install drawing runtime” in Models.'
      : 'Missing sd-cli. Check the sdcpp-runtime directory and its dependencies.');
  }
  if (zh.includes('FLUX.2 Klein 4B Q4') && zh.includes('已就绪')) return 'FLUX.2 Klein 4B Q4 (stable-diffusion.cpp Metal) ready · 4-step fast generation';
  if (zh.includes('Z-Image-Turbo Q4') && zh.includes('已就绪')) return 'Z-Image-Turbo Q4 (stable-diffusion.cpp) ready · 8-step HD generation';
  if (zh.includes('SD 1.5') && zh.includes('已就绪')) return 'SD 1.5 + LCM ready · fast local rendering';
  if (zh.includes('未检测到') || zh.includes('未启动')) return 'Offline · click Start to launch';
  if (zh.includes('已连接')) return 'Connected';
  return zh;
}
