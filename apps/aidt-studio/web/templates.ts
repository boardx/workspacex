import type { Workshop } from './types';
import { personaPhoto } from './personaCards';
import { isEn, t, tArtifactTitle, tField } from './i18n';
import { resolveMediaUrl } from './runtimeConfig';

export const LOGO_HORIZONTAL = './assets/logo-horizontal.png';
export const LOGO_WORKSPACEX = './assets/logo-workspacex.png';

function cardBrandHtml(): string {
  return `<div class="brand-pair"><img class="brand-logo" src="${LOGO_HORIZONTAL}" alt="${t('中国传媒大学 设计思维学院', 'CUC Design Thinking Academy')}"><span class="brand-x">×</span><div class="partner-wrap"><img class="partner-logo" src="${LOGO_WORKSPACEX}" alt="WorkspaceX"><span class="partner-tag">Powered by WorkspaceX</span></div></div>`;
}

function cardFooterHtml(code: string): string {
  return `<footer><span>${t(`中国传媒大学 · 设计思维学院 · AIDT · ${code} · Powered by WorkspaceX`, `CUC Design Thinking Academy · AIDT · ${code} · Powered by WorkspaceX`)}</span><span contenteditable="true" aria-label="${t('小组、轮次和版本', 'Team, Round & Version')}"></span></footer>`;
}

export const CARD_TITLES = [
  '问题方向卡',
  '访谈提纲',
  '人物发现卡',
  '用户画像卡',
  'HMW 问题定义卡',
  '点子描述单',
  '原型展示板',
  '测试问题清单',
  '四格反馈表',
  '迭代记录卡',
];

export function getCardTitle(cardIndex: number): string {
  return tArtifactTitle(CARD_TITLES[cardIndex] || '');
}
export const STEP_META: Array<{
  title: string;
  subtitle: string;
  prompt: string;
  tableAction: string;
  spokenIntro: string;
  spokenIntroEn: string;
  cardIndexes: number[];
  required: string[];
}> = [
  {
    title: '理解与提出问题',
    subtitle: '从三个候选命题中选定可以实地研究的方向。',
    prompt: '请依次分享小组讨论的「目标用户」「具体场景」和「遇到的问题」。你也可以直接对着电脑说出来，引导师会自动记录。',
    tableAction: '📌 桌面白板动作：每人拿 3 张便利贴，分别写下「目标用户」「具体场景」「遇到的问题」，贴到白板左侧归类讨论后，对着电脑说给引导师听！',
    spokenIntro: '大家好，欢迎来到第一步，理解与提出问题。请每人拿起桌上的便利贴，先写下你们想研究的目标用户、具体场景和遇到的问题，贴到大白板上讨论一下。准备好了就直接告诉我目标用户是谁吧！',
    spokenIntroEn: 'Welcome to Step 1: Understand and Frame the Problem. Grab three sticky notes each and write down the target user, the specific context, and the core problem. Cluster them on the board, discuss briefly, and tell me who your target user is!',
    cardIndexes: [0],
    required: ['目标用户', '具体场景', '遇到的问题'],
  },
  {
    title: '共情用户',
    subtitle: '拟定两栏访谈提纲，整理受访者原话与现场情境。',
    prompt: '请先提交「访谈对象」和「想了解什么」（可附加「学生拟题：……」）。确认提纲并完成访谈后，再提交原话与情境。',
    tableAction: '📌 桌面白板动作：把访谈提纲抄在白板或打印出来带去采访；访谈回来后，把最打动你的一句原话写在红色便利贴上贴白板，再念给引导师听。',
    spokenIntro: '现在进入第二步，共情用户。我们先一起把访谈提纲定下来。请大家在白板上讨论一下，你们打算采访哪位对象，最想了解他哪方面的真实经历？直接说给我听就好。',
    spokenIntroEn: 'Welcome to Step 2: Empathize with Users. Let us craft your two-column interview guide first. Discuss who you plan to interview and what real experiences you want to uncover, then share them with me.',
    cardIndexes: [1, 2],
    required: ['访谈对象', '想了解什么'],
  },
  {
    title: '综合与定义',
    subtitle: '从访谈证据提炼 A1 横版用户画像与开放式 HMW。',
    prompt: '请先提交「画像名称」与「核心需求」并选择画像侧重点，再核对用户、场景、阻碍与期望结果，并写一条 HMW 原稿。',
    tableAction: '📌 桌面白板动作：把所有访谈发现便利贴在白板上聚类分组，给典型用户起个名字，再用便签拼出「我们如何能够……」的 HMW 句式。',
    spokenIntro: '欢迎来到第三步，综合与定义。请大家站到白板前，把刚才的访谈便利贴归类一下，看看哪些行为和痛点反复出现。先给这位典型用户起个名字，并告诉我他的核心需求吧！',
    spokenIntroEn: 'Welcome to Step 3: Synthesize and Define. Cluster your interview sticky notes on the whiteboard to spot recurring behaviors and pain points. Give your typical user persona a name and tell me their core need!',
    cardIndexes: [3, 4],
    required: ['画像名称', '核心需求', '目标用户', '具体场景', '核心阻碍', '期望结果'],
  },
  {
    title: '创意发散',
    subtitle: '小组讨论后投票选出前三名，记录成 3 张点子卡，挑 1 个进入原型制作。',
    prompt: '① Crazy 8s（A4 折 8 格：8 分钟静默速写 + 10 分钟分享贴白板）→ ② 30 分钟白板便利贴风暴（IDEO 原则，全新录音）→ ③ SCAMPER 深化（可选）→ ④ 按投票排名填写 3 条点子，可附合照。生成卡片后选定 1 个即完成本步！',
    tableAction: '📌 第 1 轮 Crazy 8s：每人拿 A4 纸对折 3 次成 8 格，前 8 分钟静默速写（1 分钟 1 格），后 10 分钟轮流分享并贴上白板。',
    spokenIntro: '欢迎来到第四步，创意发散！本步共分三轮：第一轮 Crazy 8s，每人拿一张 A4 纸对折三次成八格，前八分钟静默速写，后十分钟轮流分享并贴上白板；第二轮三十分钟白板便利贴集体风暴；第三轮可选 SCAMPER 深化；最后投票选出三个最佳点子，按排名记录下来，挑一个进入原型制作！',
    spokenIntroEn: 'Welcome to Step 4: Ideate Solutions! Start with Crazy 8s — fold an A4 sheet into eight panels for 8 minutes of solo sketching and 10 minutes of team sharing, followed by whiteboard brainstorming, optional SCAMPER, and dot-voting on your Top 3 ideas!',
    cardIndexes: [5],
    required: ['一句话点子', '使用过程', '最想验证什么'],
  },
  {
    title: '制作原型',
    subtitle: '把选定的点子做成可测试的静态展示图或九宫格故事板。',
    prompt: '请选择下方 Storyboard 故事板、UI 界面或 3D 实体原型，一键生成可验证原型并同步至右侧展示板。',
    tableAction: '📌 桌面白板动作：用桌面卡纸、便利贴或白板快速画出界面草图或九宫格故事板，拍张照片上传，或直接口述画面让引导师帮你生成展示板。',
    spokenIntro: '进入第五步，制作原型！请大家利用桌上的纸笔、便利贴或白板，把刚才投票选出的点子画成别人一眼能看懂的草图。先告诉我这个原型准备给谁看、希望对方理解什么？',
    spokenIntroEn: 'Welcome to Step 5: Prototype! Turn your winning idea into a clear, testable sketch, storyboard, UI screen, or 3D model. Tell me who will test this prototype and what you want them to understand.',
    cardIndexes: [6],
    required: ['原型用途', '展示图说明'],
  },
  {
    title: '测试与迭代',
    subtitle: '带一个明确目标去测试，用现场反馈决定本轮优先改进项。',
    prompt: '请先写下本轮测试目标，核对测试问题清单，再开始现场测试。',
    tableAction: '📌 桌面白板动作：在白板上画一个大「田」字（＋有效 / −不顺 / ？疑问 / ✦新点子），测试时边听边把反馈写便利贴贴进四格，最后口述给引导师汇总！',
    spokenIntro: '欢迎来到第六步，测试与迭代。请先写下本轮最想验证的一个问题，核对测试问题清单，再邀请用户试用原型。',
    spokenIntroEn: 'Welcome to Step 6: Test and Iterate. Write one question to test, review the checklist, and invite a participant to try the prototype.',
    cardIndexes: [7, 8, 9],
    required: ['测试目标', '现场反馈', '本轮改进'],
  },
];

export const SCAMPER_METHODS = [
  'S · 替换',
  'C · 组合',
  'A · 借鉴',
  'M · 调整',
  'P · 转作他用',
  'E · 去除',
  'R · 反转或重排',
];

function buildCardTemplates(): string[] {
  const brand = cardBrandHtml();
  const notSet = t('未设定', 'Not set');
  const noteCells = (zhSection: string) =>
    [1, 2, 3, 4, 5, 6]
      .map(
        (n) =>
          `<div contenteditable="true" role="textbox" data-field="${zhSection} ${n}" aria-label="${tField(zhSection)} ${n}"></div>`
      )
      .join('');

  return [
    `<article id="card1" data-title="${t('问题方向卡', 'Problem Direction Card')}"><header>${brand}<div><h1>${t('问题方向卡', 'Problem Direction Card')}</h1><p>Problem Direction</p></div></header><div class="rule"></div><main class="problem"><label class="field hero"><span>${tField('目标用户')}</span><div contenteditable="true" role="textbox" data-field="目标用户" aria-label="${tField('目标用户')}" aria-multiline="true"></div></label><label class="field hero"><span>${tField('具体场景')}</span><div contenteditable="true" role="textbox" data-field="具体场景" aria-label="${tField('具体场景')}" aria-multiline="true"></div></label><label class="field hero"><span>${tField('遇到的问题')}</span><div contenteditable="true" role="textbox" data-field="遇到的问题" aria-label="${tField('遇到的问题')}" aria-multiline="true"></div></label><label class="field note"><span>${tField('为什么值得研究')}</span><div contenteditable="true" role="textbox" data-field="为什么值得研究" aria-label="${tField('为什么值得研究')}" aria-multiline="true">${t('围绕本轮选定命题，探索可落地的用户价值与体验改善。', 'Explore actionable user value and experience improvements around the chosen proposition.')}</div></label><label class="field note"><span>${tField('仍需了解什么')}</span><div contenteditable="true" role="textbox" data-field="仍需了解什么" aria-label="${tField('仍需了解什么')}" aria-multiline="true">${t('真实用户现场经历、关键决策依据与制约条件（待访谈核实）。', 'Real user field experiences, key decision criteria, and constraints (to be verified in interviews).')}</div></label></main>${cardFooterHtml('1-1')}</article>`,

    `<article id="card2" data-title="${t('访谈提纲', 'Interview Guide')}"><header>${brand}<div><h1>${t('访谈提纲', 'Interview Guide')}</h1><p>Interview Guide</p></div></header><div class="rule"></div><main class="guide guide-columns"><label class="field primary"><span>${tField('主要问题')}</span><div contenteditable="true" role="textbox" data-field="主要问题" aria-label="${tField('主要问题')}"></div></label><label class="field secondary"><span>${tField('扩展问题')}</span><div contenteditable="true" role="textbox" data-field="扩展问题" aria-label="${tField('扩展问题')}"></div></label></main>${cardFooterHtml('2-1')}</article>`,

    `<article id="card3" data-title="${t('人物发现卡', 'Participant Discovery Card')}"><header>${brand}<div><h1>${t('人物发现卡', 'Participant Discovery Card')}</h1><p>Participant Discovery</p></div></header><div class="rule"></div><main class="discovery"><label class="field photo"><span>${tField('现场照片或情境图')}</span><div contenteditable="true" role="textbox" data-field="现场照片或情境图" aria-label="${tField('现场照片或情境图')}" aria-multiline="true"></div></label><label class="field quote"><span>${tField('学生选出的一句原话')}</span><div contenteditable="true" role="textbox" data-field="学生选出的一句原话" aria-label="${tField('学生选出的一句原话')}" aria-multiline="true"></div></label><label class="field behavior"><span>${tField('观察到的行为')}</span><div contenteditable="true" role="textbox" data-field="观察到的行为" aria-label="${tField('观察到的行为')}" aria-multiline="true">${t('结合现场访谈补充受访者的关键行为与情绪细节。', 'Add key observed behaviors and emotional cues from the field interview.')}</div></label></main>${cardFooterHtml('2-2')}</article>`,

    `<article id="card4" data-title="${t('用户画像卡', 'User Persona Card')}"><header>${brand}<div><h1>${t('用户画像卡', 'User Persona Card')}</h1><p>Persona · A1 Landscape</p></div></header><div class="rule"></div><main class="persona-wall"><div class="persona-hero"><div class="persona-portrait-box" data-persona-portrait><div class="persona-portrait-empty">👤 ${t('用户肖像（AI 自动生成 / 支持上传替换）', 'User Portrait (AI / Upload)')}</div></div><div class="identity-grid"><label class="field"><span>${tField('姓名')}</span><div contenteditable="true" role="textbox" data-field="姓名" aria-label="${tField('姓名')}"></div></label><label class="field"><span>${tField('性别')}</span><div contenteditable="true" role="textbox" data-field="性别" aria-label="${tField('性别')}">${notSet}</div></label><label class="field"><span>${tField('年龄')}</span><div contenteditable="true" role="textbox" data-field="年龄" aria-label="${tField('年龄')}">${notSet}</div></label><label class="field"><span>${tField('职位')}</span><div contenteditable="true" role="textbox" data-field="职位" aria-label="${tField('职位')}"></div></label><label class="field"><span>${tField('行业')}</span><div contenteditable="true" role="textbox" data-field="行业" aria-label="${tField('行业')}"></div></label><label class="field"><span>${tField('区域')}</span><div contenteditable="true" role="textbox" data-field="区域" aria-label="${tField('区域')}"></div></label><label class="field"><span>${tField('教育水平')}</span><div contenteditable="true" role="textbox" data-field="教育水平" aria-label="${tField('教育水平')}">${notSet}</div></label><label class="field"><span>${tField('家庭情况')}</span><div contenteditable="true" role="textbox" data-field="家庭情况" aria-label="${tField('家庭情况')}">${notSet}</div></label><label class="field"><span>${tField('收入水平')}</span><div contenteditable="true" role="textbox" data-field="收入水平" aria-label="${tField('收入水平')}">${notSet}</div></label></div></div><section><h2>${tField('用户描述')}</h2><div class="notes-grid">${noteCells('用户描述')}</div></section><section><h2>${tField('目标和需求')}</h2><div class="notes-grid">${noteCells('目标和需求')}</div></section><section><h2>${tField('行为与偏好')}</h2><div class="notes-grid">${noteCells('行为与偏好')}</div></section><section><h2>${tField('痛点和挑战')}</h2><div class="notes-grid">${noteCells('痛点和挑战')}</div></section><section><h2>${tField('动机')}</h2><div class="notes-grid">${noteCells('动机')}</div></section><section><h2>${tField('影响因素')}</h2><div class="notes-grid">${noteCells('影响因素')}</div></section></main>${cardFooterHtml('3-1')}</article>`,

    `<article id="card5" data-title="${t('HMW 问题定义卡', 'HMW Question Card')}"><header>${brand}<div><h1>${t('HMW 问题定义卡', 'HMW Question Card')}</h1><p>How Might We Question Card</p></div></header><div class="rule"></div><main class="hmw"><div class="sentence"><strong>${t('我们如何能够帮助', 'How might we help')}</strong><label class="field"><span>${tField('目标用户 / 对象')}</span><div contenteditable="true" role="textbox" data-field="目标用户 / 对象" aria-label="${tField('目标用户 / 对象')}" aria-multiline="true"></div></label></div><div class="sentence"><strong>${t('在', 'when')}</strong><label class="field"><span>${tField('具体场景 / 关键时刻')}</span><div contenteditable="true" role="textbox" data-field="具体场景 / 关键时刻" aria-label="${tField('具体场景 / 关键时刻')}" aria-multiline="true"></div></label><strong>${t('时，', ',')}</strong></div><div class="sentence"><strong>${t('克服', 'overcome')}</strong><label class="field"><span>${tField('核心痛点 / 阻碍')}</span><div contenteditable="true" role="textbox" data-field="核心痛点 / 阻碍" aria-label="${tField('核心痛点 / 阻碍')}" aria-multiline="true"></div></label><strong>${t('，', ',')}</strong></div><div class="sentence"><strong>${t('从而', 'so that')}</strong><label class="field"><span>${tField('期望结果 / 创造价值')}</span><div contenteditable="true" role="textbox" data-field="期望结果 / 创造价值" aria-label="${tField('期望结果 / 创造价值')}" aria-multiline="true"></div></label><strong>${t('？', '?')}</strong></div></main>${cardFooterHtml('3-2')}</article>`,

    `<article id="card6" data-title="${t('点子描述单', 'Idea Concept Card')}"><header>${brand}<div><h1>${t('点子描述单', 'Idea Concept Card')}</h1><p>Idea Concept Card</p></div></header><div class="rule"></div><main class="idea"><label class="field sketch"><span>${tField('贴纸照片或草图')}</span><div contenteditable="true" role="textbox" data-field="贴纸照片或草图" aria-label="${tField('贴纸照片或草图')}" aria-multiline="true"></div></label><label class="field pitch"><span>${tField('一句话点子')}</span><div contenteditable="true" role="textbox" data-field="一句话点子" aria-label="${tField('一句话点子')}" aria-multiline="true"></div></label><label class="field journey"><span>${tField('用户会怎样使用')}</span><div contenteditable="true" role="textbox" data-field="用户会怎样使用" aria-label="${tField('用户会怎样使用')}" aria-multiline="true"></div></label><label class="field fit"><span>${tField('如何回应本轮 HMW')}</span><div contenteditable="true" role="textbox" data-field="如何回应本轮 HMW" aria-label="${tField('如何回应本轮 HMW')}" aria-multiline="true"></div></label><label class="field experiment"><span>${tField('最想验证什么')}</span><div contenteditable="true" role="textbox" data-field="最想验证什么" aria-label="${tField('最想验证什么')}" aria-multiline="true"></div></label></main>${cardFooterHtml('4-1')}</article>`,

    `<article id="card7" data-title="${t('原型展示板', 'Prototype Board')}"><header>${brand}<div><h1>${t('原型展示板', 'Prototype Board')}</h1><p>Prototype Board</p></div></header><div class="rule"></div><main class="gallery"><div class="gallery-purpose" role="textbox" contenteditable="true" data-field="原型用途" aria-label="${tField('原型用途')}" data-placeholder="${t('用一句话说明这个原型是做什么的', 'Describe in one sentence what this prototype does')}"></div><div class="gallery-images"></div></main>${cardFooterHtml('5-1')}</article>`,

    `<article id="card8" data-title="${t('测试问题清单', 'Test Checklist')}"><header>${brand}<div><h1>${t('测试问题清单', 'Test Checklist')}</h1><p>Test Checklist</p></div></header><div class="rule"></div><main class="checklist"><label class="field context"><span>${tField('本轮唯一测试目标')}</span><div contenteditable="true" role="textbox" data-field="本轮唯一测试目标" aria-label="${tField('本轮唯一测试目标')}" aria-multiline="true"></div></label><label class="field source"><span>${tField('使用的原型版本')}</span><div contenteditable="true" role="textbox" data-field="使用的原型版本" aria-label="${tField('使用的原型版本')}" aria-multiline="true"></div></label><label class="field tasks"><span>${tField('要请参与者做什么')}</span><div contenteditable="true" role="textbox" data-field="要请参与者做什么" aria-label="${tField('要请参与者做什么')}" aria-multiline="true"></div></label><label class="field questions"><span>${tField('要问的问题')}</span><div contenteditable="true" role="textbox" data-field="要问的问题" aria-label="${tField('要问的问题')}" aria-multiline="true"></div></label><label class="field observation"><span>${tField('现场观察重点')}</span><div contenteditable="true" role="textbox" data-field="现场观察重点" aria-label="${tField('现场观察重点')}" aria-multiline="true"></div></label></main>${cardFooterHtml('6-1')}</article>`,

    `<article id="card9" data-title="${t('四格反馈表', 'Feedback Capture Grid')}"><header>${brand}<div><h1>${t('四格反馈表', 'Feedback Capture Grid')}</h1><p>Feedback Capture Grid</p></div></header><div class="rule"></div><main class="feedback"><label class="field positive"><span>${tField('＋ 有效的地方')}</span><div contenteditable="true" role="textbox" data-field="＋ 有效的地方" aria-label="${tField('＋ 有效的地方')}" aria-multiline="true"></div></label><label class="field negative"><span>${tField('− 不顺的地方')}</span><div contenteditable="true" role="textbox" data-field="− 不顺的地方" aria-label="${tField('− 不顺的地方')}" aria-multiline="true"></div></label><label class="field question"><span>${tField('？ 疑问')}</span><div contenteditable="true" role="textbox" data-field="？ 疑问" aria-label="${tField('？ 疑问')}" aria-multiline="true"></div></label><label class="field new"><span>${tField('✦ 新点子')}</span><div contenteditable="true" role="textbox" data-field="✦ 新点子" aria-label="${tField('✦ 新点子')}" aria-multiline="true"></div></label></main>${cardFooterHtml('6-2')}</article>`,

    `<article id="card10" data-title="${t('迭代记录卡', 'Iteration Record Card')}"><header>${brand}<div><h1>${t('迭代记录卡', 'Iteration Record Card')}</h1><p>Iteration Record</p></div></header><div class="rule"></div><main class="iteration"><label class="field evidence"><span>${tField('测试发现与证据')}</span><div contenteditable="true" role="textbox" data-field="测试发现与证据" aria-label="${tField('测试发现与证据')}" aria-multiline="true"></div></label><label class="field now"><span>${tField('当前要改进的列表')}</span><div contenteditable="true" role="textbox" data-field="当前要改进的列表" aria-label="${tField('当前要改进的列表')}" aria-multiline="true"></div></label></main>${cardFooterHtml('6-3')}</article>`,
  ];
}

export const TEMPLATE_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#eeece9;color:#1b1d1f;font:15px/1.55 "PingFang SC",system-ui,sans-serif}
article{width:min(1080px,96vw);min-height:620px;height:auto;margin:20px auto;background:#fff;padding:3.6%;display:flex;flex-direction:column;gap:16px}
header{display:flex;align-items:center;justify-content:space-between;gap:22px}
.brand-pair{display:flex;align-items:center;gap:12px;flex:none}
.brand-logo{height:48px;width:auto;object-fit:contain;flex:none}
.brand-x{color:#9a958d;font-size:18px;font-weight:500}
.partner-wrap{display:flex;flex-direction:column;align-items:flex-start;gap:2px}
.partner-logo{height:30px;width:auto;object-fit:contain;display:block}
.partner-tag{font-size:10px;color:#7a756e;letter-spacing:.06em;line-height:1}
h1{font:700 clamp(22px,3.2vw,36px) "Songti SC","Noto Serif SC",serif;margin:0 0 2px;color:#191919}
header p{margin:0;color:#666;font-size:13px;letter-spacing:.04em}
.rule{height:3px;background:linear-gradient(90deg,#b83a3a 0%,#1f1f1f 65%,#d8d4cc 100%)}
main{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;border:0;padding:0;min-height:0}
.field{border:1px solid #e4e0d8;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px;background:#faf9f7;min-width:0}
.field span{color:#5a5550;font-weight:650;font-size:13px;letter-spacing:.02em}
.field div{flex:1;min-height:30px;white-space:pre-wrap;overflow-wrap:anywhere}
.field div[data-empty]:empty::before{content:attr(data-empty);color:#b5afa6;font-weight:400;font-style:normal;pointer-events:none}
.field div:not([data-empty]):empty::before{content:"…";color:#b5afa6;font-weight:400;font-style:normal;pointer-events:none}
.field div:focus{outline:2px solid #b83a3a;outline-offset:3px;border-radius:4px}
.hmw{display:flex;flex-direction:column;justify-content:space-evenly;border:1px solid #dcd7d0;border-radius:16px;padding:22px;background:#fff}
.sentence{display:flex;align-items:end;gap:12px}
.sentence strong{font:700 clamp(16px,2.2vw,26px) "Songti SC",serif;white-space:nowrap}
.sentence .field{flex:1;border:0;border-radius:0;border-bottom:1.5px solid #4e5a66;padding:4px;background:transparent}
.sentence .field div{min-height:24px}
footer{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#5a5550;border-top:1px solid #eceae4;padding-top:8px}
main.problem{grid-template-columns:repeat(3,1fr);grid-template-rows:2fr 1fr}
.problem .hero{background:#f3f5f8;border-top:4px solid #222629}
.problem .note:last-child{grid-column:span 2}
main.guide-columns{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) minmax(0,1fr);gap:16px;min-height:0}
.guide .field{background:#ffffff;border:1px solid #dfd9cf;border-left:4px solid #b83a3a;border-radius:10px;padding:16px 20px;min-height:0;overflow:hidden}
.guide .field:nth-of-type(2){border-left-color:#2e6b52}
.guide .field span{font-size:14.5px;font-weight:700;color:#1f2225;padding-bottom:6px;border-bottom:1px solid #ece8df}
.guide .field div{background:#ffffff;color:#1f2225;font-size:14.5px;line-height:1.95;white-space:pre-wrap;min-height:0}
main.discovery{grid-template-columns:2fr 3fr;grid-template-rows:1fr 1.2fr}
.discovery .photo{grid-row:1/3;border:1px dashed #98928d;background:#f4f2ed}
.discovery .quote{border-left:5px solid #b83a3a;background:#fdf3f3}
.discovery .quote div{font:700 22px "Songti SC",serif}
main.persona-wall{grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:auto 1fr 1fr}
.persona-hero{grid-column:1/-1;display:grid;grid-template-columns:168px minmax(0,1fr);gap:12px;align-items:stretch}
.persona-portrait-box{border:1px solid #d8d3ca;border-radius:10px;background:linear-gradient(160deg,#fbf9f4 0%,#f2eee6 100%);overflow:hidden;display:flex;flex-direction:column;align-items:stretch;justify-content:center;height:196px;max-height:196px;position:relative}
.persona-portrait-box img{width:100%;height:100%;max-height:196px;object-fit:cover;object-position:center 20%;display:block}
.persona-portrait-cap{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.68));color:#fff;font-size:11.5px;font-weight:600;padding:14px 8px 6px;text-align:center}
.persona-portrait-empty{padding:12px;text-align:center;font-size:11.5px;color:#8a847b;line-height:1.4}
.identity-grid{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}
.identity-grid .field{padding:8px}
.persona-wall section{display:flex;flex-direction:column;border:1px solid #d8d3ca;border-radius:10px;padding:10px;min-height:0;background:#fff}
.persona-wall h2{margin:0 0 8px;font-size:15px;color:#242220}
.notes-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;flex:1;align-content:start}
.notes-grid div{background:#fff2b2;border-radius:7px;padding:7px 8px;min-height:42px;font-size:11.5px;line-height:1.45;word-break:keep-all;overflow-wrap:anywhere;box-shadow:0 1px 2px rgba(0,0,0,0.06);print-color-adjust:exact;-webkit-print-color-adjust:exact}
.notes-grid div:empty::before{content:"—";color:rgba(90,85,80,0.35);pointer-events:none}
.persona-wall section:nth-of-type(1) .notes-grid div{background:#fff2b2}
.persona-wall section:nth-of-type(2) .notes-grid div{background:#dff5ea}
.persona-wall section:nth-of-type(3) .notes-grid div{background:#e2f0fb}
.persona-wall section:nth-of-type(4) .notes-grid div{background:#fde6e6}
.persona-wall section:nth-of-type(5) .notes-grid div{background:#eee8fc}
.persona-wall section:nth-of-type(6) .notes-grid div{background:#f7ecdc}
main.idea{grid-template-columns:1fr 1fr 1fr;grid-template-rows:1fr 2fr 1fr}
.idea .sketch{grid-row:1/3;grid-column:1/3;border:1px dashed #98928d;background:#f4f2ed}
.idea .experiment{grid-column:2/4}
main.gallery{display:flex;flex-direction:column;gap:10px}
.gallery-purpose{font-size:18px;font-weight:650;min-height:1.4em}
.gallery-purpose[data-placeholder]:empty::before{content:attr(data-placeholder);color:#a39d94;font-weight:500;pointer-events:none}
.gallery-images{flex:1;display:flex;flex-direction:column;gap:8px;align-items:center}
main.checklist{grid-template-columns:2fr 3fr;grid-template-rows:auto 1fr 2fr 1fr}
.checklist .context{grid-column:1/-1;background:#eef3f7}
.checklist .questions{grid-column:2;grid-row:2/5}
main.feedback{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.feedback .field{border-top:4px solid #1f6b5c}
.feedback .negative{border-top-color:#b83a3a}
.feedback .question{border-top-color:#7450a6}
.feedback .new{border-top-color:#b07a28}
main.iteration{grid-template-columns:minmax(0,1fr);grid-template-rows:1fr 1.6fr}
.iteration .now{background:#eef5ef;border-top:4px solid #2e6b52}
.iteration .now>div{flex:none}
.iteration .now>div:not([data-field]){margin-top:auto;white-space:normal;padding-top:10px;border-top:1px dashed #c8ddd4}
.clean-grid{width:min(100%,680px);aspect-ratio:1;display:grid;grid-template:repeat(3,minmax(0,1fr))/repeat(3,minmax(0,1fr));gap:5px;container-type:inline-size}
.clean-grid figure{position:relative;min-width:0;min-height:0;margin:0;overflow:hidden;border:1px solid #dce3e8;border-radius:6px;background:#1f2428}
.clean-grid .panel-image{height:100%;background-image:var(--board);background-size:300% 300%}
.clean-grid figcaption{position:absolute;inset:0 0 auto;padding:6px 6px 12px;background:linear-gradient(to bottom,rgba(0,0,0,0.72) 0%,rgba(0,0,0,0.35) 68%,transparent 100%);color:#fff;text-align:center;font:500 clamp(8px,1.9cqw,14px)/1.25 "PingFang SC",sans-serif;text-shadow:0 1px 3px rgba(0,0,0,0.85);print-color-adjust:exact;-webkit-print-color-adjust:exact}
.clean-grid figcaption b{display:block;font-weight:700}
.clean-grid figcaption span{display:block;font:inherit;opacity:.94}
.storyboard-frames-grid{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.storyboard-frame-card{margin:0;border:1px solid #dfd9cf;border-radius:10px;overflow:hidden;background:#faf9f6;display:flex;flex-direction:column;break-inside:avoid;page-break-inside:avoid}
.storyboard-frame-media{position:relative;width:100%;min-height:96px;background:#f1eee8;display:flex;align-items:center;justify-content:center;overflow:hidden}
.storyboard-frame-media img{width:100%;height:auto;max-height:260px;object-fit:contain;display:block}
.storyboard-frame-placeholder{font-size:12px;color:#8a847b;padding:12px;text-align:center}
.storyboard-frame-badge{position:absolute;top:6px;left:6px;background:rgba(24,24,27,0.82);color:#fff;font:700 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px;letter-spacing:.04em;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.storyboard-frame-cap{padding:7px 10px;border-top:1px solid #ece7df;background:#fff;display:flex;flex-direction:column;gap:2px}
.storyboard-frame-cap b{font-size:12.5px;color:#1b1d1f;line-height:1.3}
.storyboard-frame-cap span{font-size:11.5px;color:#5a5550;line-height:1.35}
.proto-board-filter-bar{width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:#f7f5f0;border:1px solid #e6e1d8;margin-bottom:6px}
.proto-board-filter-chips{display:flex;gap:5px;flex-wrap:wrap}
.proto-filter-chip{appearance:none;border:1px solid #d6d0c5;background:#fff;color:#3f3b36;font:600 11.5px/1.2 system-ui,"PingFang SC",sans-serif;padding:4px 8px;border-radius:999px;cursor:pointer;white-space:nowrap;transition:all .15s ease}
.proto-filter-chip.is-active{background:#1b1d1f;color:#fff;border-color:#1b1d1f}
.proto-ver-pill-list{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}
.proto-ver-pill{display:inline-flex;align-items:center;padding:3px 8px;border-radius:999px;background:#f3f0ea;border:1px solid #e0dad0;font-size:12px;font-weight:600;color:#2c2925;white-space:nowrap}
#card4 h1{font-size:clamp(18px,2.1vw,23px);line-height:1.25}
.proto-section{width:100%;border:1px solid #e5e0d7;border-radius:12px;background:#fff;padding:12px;display:flex;flex-direction:column;gap:10px;break-inside:avoid}
.proto-section.is-hidden{display:none!important}
.proto-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-bottom:1px solid #efeae2;padding-bottom:8px}
.proto-section-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.proto-type-pill{font:700 11px/1 system-ui,"PingFang SC",sans-serif;padding:4px 9px;border-radius:999px;letter-spacing:.02em;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.proto-type-pill.is-storyboard{background:#fef3c7;color:#92400e}
.proto-type-pill.is-ppt{background:#ede9fe;color:#5b21b6}
.proto-type-pill.is-ui{background:#e0f2fe;color:#075985}
.proto-type-pill.is-3d{background:#dcfce7;color:#166534}
.proto-section-head h3{margin:0;font-size:14px;color:#1b1d1f;font-weight:700}
.proto-section-sub{font-size:12px;color:#6b655e}
.ppt-slides-grid{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.ppt-slide-card{margin:0;border:1px solid #dfd9cf;border-radius:10px;overflow:hidden;background:#fff;display:flex;flex-direction:column;box-shadow:0 2px 6px rgba(0,0,0,.04);break-inside:avoid;page-break-inside:avoid}
.ppt-slide-top{background:linear-gradient(135deg,#18181b 0%,#2e2a38 100%);color:#fff;padding:8px 11px;display:flex;align-items:center;justify-content:space-between;gap:8px;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.ppt-slide-top b{font-size:12.5px;line-height:1.3;font-weight:700}
.ppt-slide-page{font:700 10.5px/1 system-ui,sans-serif;background:rgba(255,255,255,.16);padding:3px 7px;border-radius:999px;white-space:nowrap}
.ppt-slide-media{width:100%;aspect-ratio:16/9;background:#f3f1eb;display:flex;align-items:center;justify-content:center;overflow:hidden;border-bottom:1px solid #ece7df}
.ppt-slide-media img{width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in}
.ppt-slide-body{padding:9px 11px;display:flex;flex-direction:column;gap:5px;flex:1}
.ppt-slide-bullets{margin:0;padding-left:16px;font-size:11.8px;line-height:1.48;color:#272420;display:flex;flex-direction:column;gap:3px}
.ppt-slide-notes{margin-top:auto;padding-top:6px;border-top:1px dashed #ebe6dd;font-size:11px;color:#6b655e;line-height:1.4}
.proto-multi-grid{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.proto-multi-card{margin:0;border:1px solid #dfd9cf;border-radius:10px;overflow:hidden;background:#faf9f6;display:flex;flex-direction:column;break-inside:avoid}
.proto-multi-card img{width:100%;height:auto;max-height:260px;object-fit:contain;display:block;background:#f4f1ea;cursor:zoom-in}
.proto-multi-meta{padding:7px 10px;border-top:1px solid #ece7df;background:#fff;display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11.5px;color:#4a4640}
@page{size:A4 landscape;margin:0}
@page persona-sheet{size:841mm 594mm;margin:0}
@media print{
  body{background:#fff}
  article{margin:0;width:297mm;height:208mm;aspect-ratio:auto;padding:12mm;break-inside:avoid;break-after:page;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  article:last-child{break-after:auto}
  .brand-pair{gap:3.5mm}
  .brand-logo{height:12.5mm}
  .brand-x{font-size:4.5mm}
  .partner-wrap{gap:0.6mm}
  .partner-logo{height:8mm}
  .partner-tag{font-size:2.4mm;letter-spacing:.05em}
  .field{border-color:#d4cfc6}
  .field div:empty::before,.notes-grid div:empty::before,.gallery-purpose[data-placeholder]:empty::before{content:""}
  .proto-board-filter-bar{display:none!important}
  .proto-section.is-hidden{display:flex!important}
  article[id^="card4"]{page:persona-sheet;width:841mm;height:592mm;padding:28mm;gap:12mm;font-size:8mm;break-inside:avoid;break-after:page;page-break-after:always}
  article[id^="card4"]:last-child{break-after:auto;page-break-after:auto}
  article[id^="card4"] .brand-pair{gap:8mm}
  article[id^="card4"] .brand-logo{height:24mm}
  article[id^="card4"] .brand-x{font-size:9mm}
  article[id^="card4"] .partner-wrap{gap:1.5mm}
  article[id^="card4"] .partner-logo{height:15mm}
  article[id^="card4"] .partner-tag{font-size:4.2mm;letter-spacing:.06em}
  article[id^="card4"] h1{font-size:18mm}
  article[id^="card4"] footer{font-size:5mm}
  .clean-grid{width:min(100%,135mm)}
  .storyboard-frames-grid{width:min(100%,220mm);gap:3mm}
}
`;

export function numberQuestions(text: string): string {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\d+[.、．)）]\s*/, ''))
    .filter(Boolean)
    .map((line, i) => `${i + 1}. ${line}`)
    .join('\n\n');
}

// A saved 2-1 can contain edits absent from the generator's structured draft.
// Remember an exact legacy match across a response that updates guideDraft
// but still returns the old saved HTML. Any edit invalidates the match.
let generatedLegacyCard: { workshopId: string; html: string } | undefined;
export function editedGuideCard(ws: Workshop): string | null {
  const saved = ws.artifacts.saved[1];
  if (!saved) return null;
  if (generatedLegacyCard?.workshopId === ws.id && generatedLegacyCard.html === saved) return null;
  const card = new DOMParser().parseFromString(saved, 'text/html');
  if (card.querySelector('article.generated-guide')) return null;
  const guide = ws.steps[1].guideDraft;
  const matches = guide && (['主要问题', '扩展问题'] as const).every(key =>
    card.querySelector(`[data-field="${key}"]`)?.textContent?.trim() === numberQuestions(guide[key]));
  if (!matches) return saved;
  generatedLegacyCard = { workshopId: ws.id, html: saved };
  return null;
}

export function previewInterviewGuide(ws: Workshop) {
  const step = ws.steps[1];
  const previous = ws.artifacts.saved[1] || ws.artifacts.drafts[1];
  if (!step.guideDraft || ((step.ready || step.confirmed) && previous)) return previous;
  return editedGuideCard(ws) || materializeCard(ws, 1, 1);
}

function drawIdeaSketch(fields: Record<string, string>): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 620;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const wrap = (value: string, x: number, y: number, width: number, size: number, maxLines: number) => {
    ctx.font = `600 ${size}px "PingFang SC", system-ui, sans-serif`;
    const lines: string[] = [];
    let line = '';
    for (const ch of value) {
      if (ctx.measureText(line + ch).width > width) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
    if (line) lines.push(line);
    lines.slice(0, maxLines).forEach((l, i) => {
      const text = i === maxLines - 1 && lines.length > maxLines ? l.slice(0, -1) + '…' : l;
      ctx.fillText(text, x, y + i * (size + 10));
    });
  };

  ctx.fillStyle = '#f4f2ee';
  ctx.fillRect(0, 0, 1000, 620);
  ctx.fillStyle = '#b83a3a';
  wrap(t('AIDT · 点子概念草图', 'AIDT · Idea Concept Sketch'), 42, 58, 910, 24, 1);
  ctx.fillStyle = '#191919';
  wrap(fields['一句话点子'] || t('入选概念方案', 'Selected Concept'), 42, 118, 910, 38, 3);

  const usage = fields['使用过程'] || '';
  const actions = usage
    .split(/\r?\n|→|[；;]/)
    .map((x) => x.trim().replace(/^\d+[.、．)）]\s*/, ''))
    .filter(Boolean)
    .slice(0, 3);
  const items = actions.length ? actions : [usage || t('用户操作流程', 'User Flow')];
  const boxW = (916 - (items.length - 1) * 34) / items.length;
  items.forEach((item, i) => {
    const x = 42 + i * (boxW + 34);
    ctx.fillStyle = i % 2 ? '#e6eef2' : '#e8f1ec';
    ctx.fillRect(x, 265, boxW, 200);
    ctx.fillStyle = '#b83a3a';
    wrap(String(i + 1).padStart(2, '0'), x + 18, 310, boxW - 36, 26, 1);
    ctx.fillStyle = '#1b1d1f';
    wrap(item, x + 18, 362, boxW - 36, 24, 3);
    if (i < items.length - 1) {
      ctx.fillStyle = '#666';
      wrap('→', x + boxW + 6, 378, 28, 24, 1);
    }
  });

  const valGoal = fields['最想验证什么'] || fields['怎么测试'] || fields['解决什么问题'] || '';
  if (valGoal) {
    ctx.fillStyle = '#3a3d40';
    wrap(t('验证目标 · ', 'Validation Goal · ') + valGoal, 42, 535, 910, 24, 2);
  }
  return canvas.toDataURL('image/png');
}

const ALIASES: Record<string, string> = {
  姓名: '画像名称',
  '用户描述 1': '目标用户',
  '痛点和挑战 1': '核心阻碍',
  '目标和需求 1': '核心需求',
  学生选出的一句原话: '一句原话',
  当时发生了什么: '当时情境',
  '具体场景 / 关键时刻': '具体场景',
  '目标用户 / 对象': '目标用户',
  '核心痛点 / 阻碍': '核心阻碍',
  '期望结果 / 创造价值': '期望结果',
  用户会怎样使用: '使用过程',
  本轮唯一测试目标: '测试目标',
  当前要改进的列表: '本轮改进',
  最想验证什么: '怎么测试',
  测试发现与证据: '现场反馈',
};

export function materializeCard(ws: Workshop, stepIndex: number, cardIndex: number): string {
  const st = ws.steps[stepIndex];
  const templates = buildCardTemplates();
  const doc = new DOMParser().parseFromString(templates[cardIndex], 'text/html');
  const footerMeta = doc.querySelector('footer span:last-child');
  if (footerMeta) {
    const team = ws.teamName?.trim();
    const members = ws.members?.trim();
    footerMeta.textContent = `${team ? team + ' · ' : ''}${ws.title}${members ? ' · ' + members : ''}`;
  }

  const getFieldEl = (fieldKey: string) =>
    doc.querySelector(`[data-field="${fieldKey}"]`) || doc.querySelector(`[aria-label="${fieldKey}"]`);

  const emptyHint = t('待补充…', 'To be filled…');

  // Standard field filling
  doc.querySelectorAll('[role=textbox]').forEach((el) => {
    if (el.closest('.field')) {
      el.setAttribute('data-empty', emptyHint);
    }
    const label = el.getAttribute('data-field') || el.getAttribute('aria-label') || '';
    const mapped = ALIASES[label] || label;
    if (st.fields[mapped] && st.fields[mapped].trim()) {
      el.textContent = st.fields[mapped];
    }
    if (cardIndex === 1 && (label === '主要问题' || label === '扩展问题')) {
      el.textContent = numberQuestions(st.guideDraft?.[label] || el.textContent || '');
    }
    if (cardIndex === 9 && label === '当前要改进的列表' && !el.textContent?.trim()) {
      el.textContent = st.fields['优先改进项'] ?? st.fields['结论与下一步'] ?? '';
    }
  });

  // Card 2-1: Add interviewee & goal context strip + Design Thinking Interview Best Practices (replace old blank notes area!)
  if (cardIndex === 1) {
    if (st.guideDraft) doc.querySelector('article')?.classList.add('generated-guide');
    const interviewee = st.fields['访谈对象'] || '';
    const goal = st.fields['想了解什么'] || '';
    if (interviewee || goal) {
      const meta = doc.createElement('div');
      meta.className = 'interview-meta-bar';
      meta.style.cssText = 'display:grid;grid-template-columns:1fr 1.4fr;gap:12px;padding:8px 12px;background:#faf8f4;border:1px solid #e6e2da;border-radius:8px;font-size:12.5px;line-height:1.45';
      meta.innerHTML = `<div><strong style="color:#b83a3a;font-size:11px;display:block;margin-bottom:2px">${t('访谈对象', 'Interviewee')}</strong><span>${escapeHtml(interviewee || '—')}</span></div><div><strong style="color:#0a7a61;font-size:11px;display:block;margin-bottom:2px">${t('访谈目标', 'Interview Goal')}</strong><span>${escapeHtml(goal || '—')}</span></div>`;
      doc.querySelector('.rule')?.after(meta);
    }
    const tips = doc.createElement('section');
    tips.className = 'interview-best-practices';
    tips.style.cssText = 'margin-top:4px;padding:10px 12px;background:#fcfbf8;border:1px solid #e4dfd5;border-radius:10px;font-size:11px;line-height:1.45;color:#2c2a27';
    tips.innerHTML = `
      <div style="display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;margin-bottom:6px;padding-bottom:5px;border-bottom:1px solid #ece7de">
        <strong style="font-size:12px;color:#b83a3a;white-space:nowrap;flex-shrink:0">💡 ${t('设计思维访谈最佳实践指南', 'Design Thinking Interview Best Practices')}</strong>
        <span style="font-size:11px;color:#555;font-weight:600">${t('核心原则：理解用户的真实行为、痛点和需求，而不是验证自己的想法。', 'Goal: Understand real user behaviors, pain points & needs — not validate your own idea.')}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
        <div style="background:#fff;border:1px solid #ece7de;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#1b1d1f;margin-bottom:3px">① ${t('用户是谁？', 'Who is the user?')}</strong>
          <ul style="margin:0;padding-left:14px;color:#4a4742">
            <li>${t('请简单介绍一下自己。', 'Tell me briefly about yourself.')}</li>
            <li>${t('您的角色和职责是什么？', 'What are your role and responsibilities?')}</li>
            <li>${t('您平时是如何完成这项工作的？', 'How do you normally do this task?')}</li>
          </ul>
        </div>
        <div style="background:#fff;border:1px solid #ece7de;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#1b1d1f;margin-bottom:3px">② ${t('发生了什么？', 'What happened?')}</strong>
          <ul style="margin:0;padding-left:14px;color:#4a4742">
            <li>${t('请分享最近一次相关经历。', 'Share a recent relevant experience.')}</li>
            <li>${t('当时发生了什么？', 'What happened at that moment?')}</li>
            <li>${t('您是如何处理的？整个过程是怎样的？', 'How did you handle it? Walk me through it.')}</li>
          </ul>
        </div>
        <div style="background:#fff;border:1px solid #ece7de;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#1b1d1f;margin-bottom:3px">③ ${t('最大的痛点是什么？', 'Biggest pain points?')}</strong>
          <ul style="margin:0;padding-left:14px;color:#4a4742">
            <li>${t('哪个环节最困难 / 最耗时？', 'Which part is hardest / most time-consuming?')}</li>
            <li>${t('哪个环节最容易出错？', 'Which step is most error-prone?')}</li>
            <li>${t('为什么这是个问题？', 'Why is this a problem for you?')}</li>
          </ul>
        </div>
        <div style="background:#fff;border:1px solid #ece7de;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#1b1d1f;margin-bottom:3px">④ ${t('目前如何解决？', 'Current workarounds?')}</strong>
          <ul style="margin:0;padding-left:14px;color:#4a4742">
            <li>${t('您现在使用什么方法或工具？', 'What tools or methods do you use now?')}</li>
            <li>${t('哪些地方做得不错？', 'What works well today?')}</li>
            <li>${t('哪些地方仍然不满意？', 'What still frustrates you?')}</li>
          </ul>
        </div>
        <div style="background:#fff;border:1px solid #ece7de;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#1b1d1f;margin-bottom:3px">⑤ ${t('最希望改善什么？', 'What to improve most?')}</strong>
          <ul style="margin:0;padding-left:14px;color:#4a4742">
            <li>${t('如果问题被解决，最理想的结果是什么？', 'What would the ideal outcome look like?')}</li>
            <li>${t('您最希望改善什么？', 'What do you most want improved?')}</li>
            <li>${t('对您来说最重要的价值是什么？', 'What value matters most to you?')}</li>
          </ul>
        </div>
        <div style="background:#fff8ec;border:1px solid #f0d7a8;border-radius:7px;padding:6px 8px">
          <strong style="display:block;font-size:11.5px;color:#92400e;margin-bottom:3px">🔍 ${t('深度追问（持续使用）', 'Deep Probing (Use Continuously)')}</strong>
          <ul style="margin:0;padding-left:14px;color:#78350f">
            <li>${t('为什么？ / 为什么这样做？', 'Why? / Why did you do it that way?')}</li>
            <li>${t('能举个例子吗？最近一次是什么时候？', 'Can you give an example? When was the last time?')}</li>
            <li>${t('当时您是怎么想的？', 'What were you thinking at that moment?')}</li>
          </ul>
        </div>
      </div>
    `;
    doc.querySelector('main')?.after(tips);
  }

  // Card 1-1: Highlight chosen proposition
  if (cardIndex === 0 && (st.chosen || st.fields['本轮命题'])) {
    const p = doc.createElement('p');
    p.style.cssText = 'margin:0;font-weight:700;font-size:17px;color:#191919';
    p.textContent = t('本轮选定命题：', 'Chosen Proposition: ') + (st.chosen || st.fields['本轮命题']);
    doc.querySelector('.rule')?.after(p);
  }

  // Card 2-2: Discovery photo or sample — supports MULTIPLE interviews (1 full Discovery Card per interviewee!)
  if (cardIndex === 2) {
    const interviews = (st.interviews || []).filter(
      (r) => r && (r.selectedQuote || r.context || r.photoDataUrl || r.transcript || r.interviewee)
    );
    const activeInterview =
      interviews.find((r) => r.id === st.activeInterviewId) || interviews[0] || null;
    const renderOnePhotoSlot = (slotEl: Element, photoSrc: string | null | undefined, whoLabel: string) => {
      const img = doc.createElement('img');
      img.src = photoSrc || resolveMediaUrl('/assets/samples/discovery.jpg');
      img.alt = photoSrc
        ? t('访谈现场照片', 'Interview Field Photo')
        : t('访谈情境示意图', 'Interview Context Illustration');
      img.style.cssText = 'display:block;width:100%;height:auto;max-height:240px;object-fit:contain;border-radius:6px;margin-bottom:6px';
      const cap = doc.createElement('small');
      cap.style.cssText = 'display:block;color:#555;font-size:12px';
      cap.textContent = `${t('受访者', 'Interviewee')} · ${whoLabel || t('受访用户', 'Participant')}${photoSrc ? t('（现场照片）', ' (Field Photo)') : t('（情境示意）', ' (Illustration)')}`;
      slotEl.replaceChildren(img, cap);
    };

    const slot = doc.querySelector('.photo [role=textbox]');
    if (slot) {
      const firstRec = interviews[0];
      const who0 = firstRec?.interviewee || activeInterview?.interviewee || st.fields['访谈对象'] || t('受访用户', 'Participant');
      const photo0 = firstRec ? firstRec.photoDataUrl : st.discoveryPhoto;
      renderOnePhotoSlot(slot, photo0, who0);
      if (firstRec) {
        const qEl = getFieldEl('学生选出的一句原话');
        if (qEl && firstRec.selectedQuote) qEl.textContent = firstRec.selectedQuote;
        const bEl = getFieldEl('观察到的行为');
        if (bEl && firstRec.behavior) bEl.textContent = firstRec.behavior;
        const h1 = doc.querySelector('header h1');
        if (h1 && interviews.length > 1) {
          h1.textContent = `${t('人物发现卡', 'Participant Discovery Card')} #1 · ${who0}`;
        }
      }
    }

    // If there are 2+ interviews, append an independent full Discovery Card for EVERY additional interviewee!
    if (interviews.length > 1) {
      const baseArticle = doc.querySelector('article');
      if (baseArticle) {
        interviews.slice(1).forEach((rec, extraIdx) => {
          const cardNum = extraIdx + 2;
          const clone = baseArticle.cloneNode(true) as HTMLElement;
          clone.id = `card3-${cardNum}`;
          clone.style.marginTop = '18px';
          clone.style.pageBreakBefore = 'always';
          clone.style.breakBefore = 'page';
          const who = rec.interviewee || `${t('受访者', 'Participant')} ${cardNum}`;
          const h1 = clone.querySelector('header h1');
          if (h1) h1.textContent = `${t('人物发现卡', 'Participant Discovery Card')} #${cardNum} · ${who}`;
          const pSlot = clone.querySelector('.photo [role=textbox]');
          if (pSlot) renderOnePhotoSlot(pSlot, rec.photoDataUrl, who);
          const qEl = clone.querySelector('[data-field="学生选出的一句原话"]');
          if (qEl) qEl.textContent = rec.selectedQuote || t('（待选定该受访者原话）', '(Quote pending)');
          const bEl = clone.querySelector('[data-field="观察到的行为"]');
          if (bEl) bEl.textContent = rec.behavior || t('结合现场访谈补充受访者的关键行为与情绪细节。', 'Add key observed behaviors and emotional cues.');
          const foot = clone.querySelector('footer span:last-child');
          if (foot) foot.textContent = `2-2 · #${cardNum}`;
          baseArticle.parentElement?.append(clone);
        });
      }
    }
  }

  // Card 3-1: Persona Wall(s) — renders EVERY synthesized user persona with its own portrait + 9 fields + 6x6 sticky notes!
  if (cardIndex === 3) {
    const fillOnePersonaArticle = (
      art: HTMLElement,
      idxNum: number,
      totalCount: number,
      titleLabel: string,
      portraitSrc: string,
      details: Record<string, string | string[]> | null | undefined,
      fallbackRole?: string
    ) => {
      const findField = (key: string) =>
        art.querySelector(`[data-field="${key}"]`) || art.querySelector(`[aria-label="${key}"]`);
      const h1 = art.querySelector('header h1');
      if (h1 && totalCount > 1) {
        h1.textContent = `${t('用户画像卡', 'User Persona Card')} #${idxNum} · ${titleLabel}`;
      }
      const pName =
        (details && typeof details['姓名'] === 'string' && details['姓名'].trim()) ||
        titleLabel ||
        t('典型用户', 'User Persona');
      const portraitBox = art.querySelector('[data-persona-portrait]');
      if (portraitBox) {
        if (portraitSrc) {
          portraitBox.innerHTML = `<img src="${escapeHtml(portraitSrc)}" alt="${escapeHtml(pName)}" /><div class="persona-portrait-cap">${escapeHtml(pName)}</div>`;
        } else {
          portraitBox.innerHTML = `<div class="persona-portrait-empty">👤 ${escapeHtml(pName)}<br/>${t('（待生成或上传照片）', '(Portrait pending)')}</div>`;
        }
      }
      art.querySelectorAll('.persona-focus-cap').forEach((el) => el.remove());
      if (titleLabel) {
        const cap = doc.createElement('p');
        cap.className = 'persona-focus-cap';
        cap.style.cssText = 'margin:0;font-weight:600;color:#b83a3a;font-size:14px';
        cap.textContent = `${t('典型用户画像', 'User Persona')} · ${titleLabel}`;
        art.querySelector('.rule')?.after(cap);
      }
      if (details) {
        for (const k of ['姓名', '性别', '年龄', '职位', '行业', '区域', '教育水平', '家庭情况', '收入水平']) {
          const el = findField(k);
          if (el && typeof details[k] === 'string' && (details[k] as string).trim()) {
            el.textContent = details[k] as string;
          }
        }
        const sections = ['用户描述', '目标和需求', '行为与偏好', '痛点和挑战', '动机', '影响因素'];
        for (const sec of sections) {
          const arr = details[sec];
          if (Array.isArray(arr)) {
            arr.slice(0, 6).forEach((text, i) => {
              const el = findField(`${sec} ${i + 1}`);
              if (el) el.textContent = text;
            });
          }
        }
      } else if (fallbackRole) {
        const nameEl = findField('姓名');
        if (nameEl) nameEl.textContent = pName;
        const jobEl = findField('职位');
        if (jobEl) jobEl.textContent = fallbackRole;
      }
      if (totalCount > 1) {
        const foot = art.querySelector('footer span:last-child');
        if (foot) foot.textContent = `3-1 · #${idxNum}`;
      }
    };

    const cands = st.personaCandidates || [];
    const baseArticle = doc.querySelector('article') as HTMLElement | null;
    if (baseArticle && cands.length > 0) {
      const templateClone = baseArticle.cloneNode(true) as HTMLElement;
      cands.forEach((cand, i) => {
        const art = i === 0 ? baseArticle : (templateClone.cloneNode(true) as HTMLElement);
        if (i > 0) {
          art.id = `card4-${i + 1}`;
          art.style.marginTop = '18px';
          art.style.pageBreakBefore = 'always';
          art.style.breakBefore = 'page';
          baseArticle.parentElement?.append(art);
        }
        const photo = personaPhoto(st, cand);
        const det =
          cand.details && Object.keys(cand.details).length > 0
            ? cand.details
            : cand.id === st.activePersonaId
              ? st.personaDetails
              : null;
        fillOnePersonaArticle(art, i + 1, cands.length, cand.name, photo, det, cand.role);
      });
    } else if (baseArticle) {
      fillOnePersonaArticle(
        baseArticle,
        1,
        1,
        st.personaChosen || st.fields['画像名称'] || '',
        st.personaPhoto || '',
        st.personaDetails,
        st.fields['目标用户']
      );
    }
  }

  // Card 3-2: HMW Card
  if (cardIndex === 4 && st.hmwChoice) {
    const q = doc.createElement('p');
    q.style.cssText = 'margin:0;font-weight:700;font-size:16px;color:#b83a3a';
    q.textContent = t('本轮确认 HMW：', 'Confirmed HMW: ') + st.hmwChoice;
    doc.querySelector('.rule')?.after(q);
  }

  // Card 4-1: Idea Concept Card + auto-drawn sketch
  if (cardIndex === 5) {
    const fitEl = getFieldEl('如何回应本轮 HMW');
    if (fitEl && !fitEl.textContent?.trim()) {
      fitEl.textContent = ws.steps[2]?.hmwChoice
        ? `${t('直接回应：', 'Directly addresses: ')}${ws.steps[2].hmwChoice}`
        : t('围绕本轮核心痛点提供可验证的新流程。', 'Addresses the core pain point with a testable new workflow.');
    }
    const slot = doc.querySelector('.sketch [role=textbox]');
    if (slot) {
      const img = doc.createElement('img');
      img.src = drawIdeaSketch(st.fields);
      img.alt = t('点子概念草图', 'Idea Concept Sketch');
      img.style.cssText = 'display:block;width:100%;height:100%;max-height:360px;object-fit:contain;border-radius:6px';
      slot.replaceChildren(img);
    }
  }

  // Card 5-1: Multi-Type Prototype Board (supports multiple Storyboards, PPTs, UIs, and 3D models simultaneously!)
  if (cardIndex === 6) {
    const purposeEl = getFieldEl('原型用途');
    if (purposeEl && !purposeEl.textContent?.trim()) {
      const s4Idea = ws.steps[3]?.fields['一句话点子']?.trim() || ws.title?.trim();
      if (s4Idea) purposeEl.textContent = t(`围绕「${s4Idea}」构建多类型可验证原型`, `Multi-type prototype validating "${s4Idea}"`);
    }
    const gallery = doc.querySelector('.gallery-images');
    if (gallery) {

      // 1. Collect all Storyboard decks
      const rawSbGallery = Array.isArray(st.storyboardGallery) ? st.storyboardGallery.filter((d) => Array.isArray(d.frames) && d.frames.length > 0) : [];
      const fallbackSbFrames = Array.isArray(st.storyboardFrames) ? st.storyboardFrames : [];
      const sbDecks =
        rawSbGallery.length > 0
          ? rawSbGallery
          : fallbackSbFrames.length > 0
            ? [{ id: 'sb-default', version: 1, title: t('故事板 V1', 'Storyboard V1'), style: st.prototypeStyle, frames: fallbackSbFrames }]
            : [];

      // 2. Collect all PPT decks
      const rawPptGallery = Array.isArray(st.pptGallery) ? st.pptGallery.filter((d) => Array.isArray(d.slides) && d.slides.length > 0) : [];
      const fallbackPptSlides = Array.isArray(st.pptSlides) ? st.pptSlides : [];
      const pptDecks =
        rawPptGallery.length > 0
          ? rawPptGallery
          : fallbackPptSlides.length > 0
            ? [{ id: 'ppt-default', version: 1, title: st.pptTitle || t('项目提案 PPT V1', 'Pitch Deck V1'), subtitle: st.pptSubtitle || '', style: st.pptStyle, slides: fallbackPptSlides }]
            : [];

      // 3. Collect all UI prototype versions
      const uiGallery = Array.isArray(st.prototypeGallery) ? st.prototypeGallery.filter((v) => Boolean(v.dataUrl)) : [];
      const formaList = Array.isArray(st.forma3dGallery) ? st.forma3dGallery.filter((v) => Boolean(v.previewDataUrl)) : [];
      const formaPreviewSet = new Set(formaList.map((f) => f.previewDataUrl));
      const uiItems =
        uiGallery.length > 0
          ? uiGallery
          : st.customPrototypeImage && !formaPreviewSet.has(st.customPrototypeImage)
            ? [{ id: 'ui-custom', version: 1, dataUrl: st.customPrototypeImage, note: t('上传/生成的原型图', 'Prototype visual') }]
            : [];

      const totalCount = sbDecks.length + pptDecks.length + uiItems.length + formaList.length;

      if (totalCount === 0) {
        const emptyBox = doc.createElement('div');
        emptyBox.style.cssText = 'padding:44px 20px;border:1.5px dashed #d6d1c7;border-radius:10px;background:#faf8f3;text-align:center;color:#78716c;font-size:13px;line-height:1.6;width:100%';
        emptyBox.textContent = t(
          '尚未生成原型展示内容，请在左侧选择模式并生成故事板、PPT 演示文稿、UI 界面或 3D 实体原型（支持同一项目同时保留多种、多版原型）。',
          'No prototypes generated yet. Create a Storyboard, PPT Pitch Deck, UI Interface, or 3D Product Prototype on the left — multiple types & versions will all appear here.'
        );
        gallery.append(emptyBox);
      } else {
        // Overview + Type Filter Bar
        const filterBar = doc.createElement('div');
        filterBar.className = 'proto-board-filter-bar';
        const chipsHtml: string[] = [
          `<button type="button" class="proto-filter-chip is-active" data-proto-filter="all">${t(`全部 (${totalCount})`, `All (${totalCount})`)}</button>`,
        ];
        if (sbDecks.length > 0) {
          chipsHtml.push(`<button type="button" class="proto-filter-chip" data-proto-filter="storyboard">🎬 ${t(`故事板 (${sbDecks.length})`, `Storyboard (${sbDecks.length})`)}</button>`);
        }
        if (pptDecks.length > 0) {
          chipsHtml.push(`<button type="button" class="proto-filter-chip" data-proto-filter="ppt">📊 ${t(`PPT (${pptDecks.length})`, `PPT (${pptDecks.length})`)}</button>`);
        }
        if (uiItems.length > 0) {
          chipsHtml.push(`<button type="button" class="proto-filter-chip" data-proto-filter="ui">📱 ${t(`UI (${uiItems.length})`, `UI (${uiItems.length})`)}</button>`);
        }
        if (formaList.length > 0) {
          chipsHtml.push(`<button type="button" class="proto-filter-chip" data-proto-filter="3d">🧊 ${t(`3D (${formaList.length})`, `3D (${formaList.length})`)}</button>`);
        }
        filterBar.innerHTML = `<div class="proto-board-filter-chips">${chipsHtml.join('')}</div><span class="proto-section-sub">${t('支持多类型、多版本同时浏览，点击图片可放大查看', 'Browse all prototype types & versions · click any image to zoom')}</span>`;
        gallery.append(filterBar);

        // Render Storyboard Decks (newest first)
        [...sbDecks].reverse().forEach((deck) => {
          const sec = doc.createElement('section');
          sec.className = 'proto-section';
          sec.dataset.protoType = 'storyboard';
          const head = doc.createElement('div');
          head.className = 'proto-section-head';
          // Legacy desktop decks embedded their initial size in the default title.
          // Show the live count only in the subtitle, preserving custom titles.
          const version = Number(deck.version) || 1;
          const defaultTitle = /^(?:故事板 V\d+（\d+ 格）|Storyboard V\d+ \(\d+ frames\))$/;
          const title = !deck.title || defaultTitle.test(deck.title)
            ? t(`故事板 V${version}`, `Storyboard V${version}`) : deck.title;
          head.innerHTML = `<div class="proto-section-title"><span class="proto-type-pill is-storyboard">🎬 Storyboard V${version}</span><h3>${escapeHtml(title)}</h3></div><span class="proto-section-sub">${t(`共 ${deck.frames.length} 格分镜`, `${deck.frames.length} frames`)}</span>`;
          sec.append(head);

          const grid = doc.createElement('div');
          grid.className = 'storyboard-frames-grid';
          deck.frames.forEach((frame, idx) => {
            const frameNum = String((typeof frame.index === 'number' ? frame.index : idx) + 1).padStart(2, '0');
            const titleText = frame.title?.trim() || `${t('场景', 'Frame')} ${frameNum}`;
            let descText = frame.desc?.trim() || '';
            const bareTitle = titleText.replace(/^\s*(?:step\s*)?\d{1,2}\s*[·.\-—、:：]?\s*/i, '').trim();
            const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const stripPatterns: RegExp[] = [];
            if (titleText) stripPatterns.push(new RegExp(`^\\s*${escRe(titleText)}\\s*[:：\\-—·.、，,]*\\s*`, 'i'));
            if (bareTitle) {
              stripPatterns.push(new RegExp(`^\\s*(?:step\\s*)?0?${Number(frameNum)}\\s*[·.\\-—、:：]?\\s*${escRe(bareTitle)}\\s*[:：\\-—·.、，,]*\\s*`, 'i'));
              stripPatterns.push(new RegExp(`^\\s*${escRe(bareTitle)}\\s*[:：\\-—·.、，,]+\\s*`, 'i'));
            }
            for (const re of stripPatterns) {
              if (re.test(descText)) {
                descText = descText.replace(re, '').trim();
                break;
              }
            }
            const fig = doc.createElement('figure');
            fig.className = 'storyboard-frame-card';
            const mediaHtml = frame.dataUrl
              ? `<img src="${escapeHtml(frame.dataUrl)}" alt="${escapeHtml(titleText)}" data-zoom-caption="${escapeHtml(titleText)}" />`
              : `<div class="storyboard-frame-placeholder">${t('分镜场景待生成', 'Storyboard scene pending')}</div>`;
            fig.innerHTML = `<div class="storyboard-frame-media"><span class="storyboard-frame-badge">${frameNum}</span>${mediaHtml}</div><figcaption class="storyboard-frame-cap"><b contenteditable="true">${escapeHtml(titleText)}</b><span contenteditable="true">${escapeHtml(descText)}</span></figcaption>`;
            grid.append(fig);
          });
          sec.append(grid);
          gallery.append(sec);
        });

        // Render PPT Decks (newest first)
        [...pptDecks].reverse().forEach((deck) => {
          const sec = doc.createElement('section');
          sec.className = 'proto-section';
          sec.dataset.protoType = 'ppt';
          const head = doc.createElement('div');
          head.className = 'proto-section-head';
          head.innerHTML = `<div class="proto-section-title"><span class="proto-type-pill is-ppt">📊 ${t(`PPT 演示文稿 V${Number(deck.version) || 1}`, `Slide Deck V${Number(deck.version) || 1}`)}</span><h3>${escapeHtml(deck.title || `PPT V${Number(deck.version) || 1}`)}</h3></div><span class="proto-section-sub">${escapeHtml(deck.subtitle || '')}${deck.subtitle ? ' · ' : ''}${t(`共 ${deck.slides.length} 页`, `${deck.slides.length} slides`)}</span>`;
          sec.append(head);

          const grid = doc.createElement('div');
          grid.className = 'ppt-slides-grid';
          deck.slides.forEach((slide, sIdx) => {
            const pageLabel = `${String(sIdx + 1).padStart(2, '0')} / ${String(deck.slides.length).padStart(2, '0')}`;
            const sTitle = slide.title?.trim() || `${t('幻灯片', 'Slide')} ${sIdx + 1}`;
            const bullets = Array.isArray(slide.bullets) ? slide.bullets.filter(Boolean) : [];
            const card = doc.createElement('figure');
            card.className = 'ppt-slide-card';
            const mediaHtml = slide.dataUrl
              ? `<img src="${escapeHtml(slide.dataUrl)}" alt="${escapeHtml(sTitle)}" data-zoom-caption="${escapeHtml(sTitle)}" />`
              : `<div class="storyboard-frame-placeholder">${t('16:9 幻灯片配图待生成', '16:9 slide visual pending')}</div>`;
            card.innerHTML = `
              <div class="ppt-slide-top"><b>${escapeHtml(sTitle)}</b><span class="ppt-slide-page">${pageLabel}</span></div>
              <div class="ppt-slide-media">${mediaHtml}</div>
              <div class="ppt-slide-body">
                ${bullets.length > 0 ? `<ul class="ppt-slide-bullets">${bullets.map((b) => `<li contenteditable="true">${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
                ${slide.speakerNotes ? `<div class="ppt-slide-notes">🎙️ ${escapeHtml(slide.speakerNotes)}</div>` : ''}
              </div>
            `;
            grid.append(card);
          });
          sec.append(grid);
          gallery.append(sec);
        });

        // Render UI Prototype Versions (newest first)
        if (uiItems.length > 0) {
          const sec = doc.createElement('section');
          sec.className = 'proto-section';
          sec.dataset.protoType = 'ui';
          const head = doc.createElement('div');
          head.className = 'proto-section-head';
          head.innerHTML = `<div class="proto-section-title"><span class="proto-type-pill is-ui">📱 ${t('UI 界面原型', 'UI Prototype')}</span><h3>${t(`共 ${uiItems.length} 版界面原型`, `${uiItems.length} UI Prototype Version(s)`)}</h3></div><span class="proto-section-sub">${t('可多次生成迭代对比', 'Multiple versions preserved')}</span>`;
          sec.append(head);

          const grid = doc.createElement('div');
          grid.className = 'proto-multi-grid';
          [...uiItems].reverse().forEach((ver) => {
            const card = doc.createElement('figure');
            card.className = 'proto-multi-card';
            const cap = `UI V${ver.version}${ver.note ? ` · ${ver.note}` : ''}`;
            const selected = ver.id === st.selectedPrototypeId ? t(' · 已选用', ' · Selected') : '';
            card.innerHTML = `
              <img src="${escapeHtml(ver.dataUrl)}" alt="${escapeHtml(cap)}" data-zoom-caption="${escapeHtml(cap)}" />
              <figcaption class="proto-multi-meta"><strong>📱 UI V${Number(ver.version) || 1}${selected}</strong><span>${escapeHtml(ver.note || ver.style || '')}</span></figcaption>
            `;
            grid.append(card);
          });
          sec.append(grid);
          gallery.append(sec);
        }

        // Render 3D Prototype Versions (newest first)
        if (formaList.length > 0) {
          const sec = doc.createElement('section');
          sec.className = 'proto-section';
          sec.dataset.protoType = '3d';
          const head = doc.createElement('div');
          head.className = 'proto-section-head';
          const webModel = formaList.some(v => 'parts' in v);
          head.innerHTML = `<div class="proto-section-title"><span class="proto-type-pill is-3d">🧊 ${t('3D 实体产品原型', '3D Product Prototype')}</span><h3>${t(`共 ${formaList.length} 版 3D 建模原型`, `${formaList.length} 3D Prototype Version(s)`)}</h3></div><span class="proto-section-sub">${webModel ? t('点击旋转预览', 'Click to rotate') : 'Forma + Sand3D'} · GLB / STL</span>`;
          sec.append(head);

          const grid = doc.createElement('div');
          grid.className = 'proto-multi-grid';
          [...formaList].reverse().forEach((ver) => {
            const card = doc.createElement('figure');
            card.className = 'proto-multi-card';
            const cap = `3D V${ver.version}${ver.note ? ` · ${ver.note}` : ''}`;
            const selected = ver.id === st.selectedForma3dId ? t(' · 已选用', ' · Selected') : '';
            card.innerHTML = `
              <img src="${escapeHtml(ver.previewDataUrl)}" alt="${escapeHtml(cap)}" data-zoom-caption="${escapeHtml(cap)}" />
              <figcaption class="proto-multi-meta"><strong>🧊 3D V${Number(ver.version) || 1}${selected}</strong><span>${escapeHtml(ver.note || ver.templateId || (webModel ? '3D' : 'Forma + Sand3D'))}</span></figcaption>
            `;
            if ('parts' in ver) card.querySelector('img')?.setAttribute('data-prototype-3d-id', ver.id);
            grid.append(card);
          });
          sec.append(grid);
          gallery.append(sec);
        }
      }
    }
  }

  // Card 6-1: Test Checklist (dynamic prototype version label across all 4 prototype types)
  if (cardIndex === 7) {
    const st5 = ws.steps[4];
    const sbDecks = Array.isArray(st5?.storyboardGallery) ? st5.storyboardGallery.length : (Array.isArray(st5?.storyboardFrames) && st5.storyboardFrames.length > 0 ? 1 : 0);
    const pptDecks = Array.isArray(st5?.pptGallery) ? st5.pptGallery.length : (Array.isArray(st5?.pptSlides) && st5.pptSlides.length > 0 ? 1 : 0);
    const uiCount = Array.isArray(st5?.prototypeGallery) ? st5.prototypeGallery.length : (st5?.customPrototypeImage ? 1 : 0);
    const formaList = Array.isArray(st5?.forma3dGallery) ? st5.forma3dGallery : [];
    const parts: string[] = [];
    if (sbDecks > 0) parts.push(t(`🎬 故事板 (${sbDecks})`, `🎬 Storyboard (${sbDecks})`));
    if (pptDecks > 0) parts.push(t(`📊 PPT (${pptDecks})`, `📊 PPT (${pptDecks})`));
    if (uiCount > 0) parts.push(t(`📱 UI (${uiCount})`, `📱 UI (${uiCount})`));
    if (formaList.length > 0) parts.push(t(`🧊 3D (${formaList.length})`, `🧊 3D (${formaList.length})`));
    const srcEl = getFieldEl('使用的原型版本');
    if (srcEl) {
      const version = st.testChecklist?.['使用的原型版本'] || st.fields['使用的原型版本'];
      if (version) {
        srcEl.textContent = version;
      } else if (parts.length > 0) {
        srcEl.innerHTML = `<div class="proto-ver-pill-list">${parts.map((p) => `<span class="proto-ver-pill">${escapeHtml(p)}</span>`).join('')}</div>`;
      } else {
        srcEl.textContent = st5?.confirmed ? t('本轮已确认原型', 'Confirmed Prototype') : '';
      }
    }
    const taskEl = getFieldEl('要请参与者做什么');
    if (taskEl)
      taskEl.textContent =
        st.testChecklist?.['要请参与者做什么'] ||
        st.fields['要请参与者做什么'] ||
        ws.steps[3]?.fields['使用过程'] ||
        t('请参与者按原型流程完成主要任务。', 'Ask the participant to walk through the primary task using the prototype.');
    const qEl = getFieldEl('要问的问题');
    if (qEl)
      qEl.textContent = st.testChecklist?.['要问的问题'] || st.fields['要问的问题'] || t(
        '1. 刚才哪一步最难判断？\n2. 你依据什么决定下一步操作？\n3. 还有哪些信息你希望提前看到？',
        '1. Which step was hardest to figure out?\n2. What guided your next action?\n3. What information did you wish to see earlier?'
      );
    const obsEl = getFieldEl('现场观察重点');
    if (obsEl) obsEl.textContent = st.testChecklist?.['现场观察重点'] || st.fields['现场观察重点'] || st.fields['测试目标'] || '';
    const qBox = getFieldEl('要问的问题')?.parentElement;
    if (qBox) {
      const tb = qBox.querySelector('[role=textbox]') as HTMLElement | null;
      if (tb) tb.style.flex = '0 0 auto';
      const tableWrap = doc.createElement('div');
      tableWrap.style.cssText = 'margin-top:auto;padding-top:12px;border-top:1px dashed #e2ded5;flex:none';
      tableWrap.innerHTML = `
        <span style="display:block;font-size:11.5px;font-weight:700;color:#555;margin-bottom:6px">${t('现场走查观察记录表（打印手写）', 'Live Observation Log')}</span>
        <table style="width:100%;border-collapse:collapse;font-size:11.5px;color:#444;background:#fff">
          <thead><tr style="background:#f4f2ec"><th style="border:1px solid #e2ded5;padding:6px 8px;text-align:left;width:28%">${t('测试环节', 'Task Step')}</th><th style="border:1px solid #e2ded5;padding:6px 8px;text-align:center;width:22%">${t('顺畅 / 卡顿', 'Smooth?')}</th><th style="border:1px solid #e2ded5;padding:6px 8px;text-align:left">${t('原话与改进观察', 'Quotes & Notes')}</th></tr></thead>
          <tbody>
            ${[1, 2, 3, 4, 5].map((n) => `<tr><td style="border:1px solid #e2ded5;padding:12px 8px;color:#777">${t(`节点 0${n}`, `Step 0${n}`)}</td><td style="border:1px solid #e2ded5;padding:12px 8px;text-align:center;color:#999">☐ / ☐</td><td style="border:1px solid #e2ded5;padding:12px 8px"></td></tr>`).join('')}
          </tbody>
        </table>
      `;
      qBox.append(tableWrap);
    }
  }

  // Card 6-3: Iteration Record — add structured action plan table so the portrait sheet is crisp & purposeful
  if (cardIndex === 9) {
    const improveBox = getFieldEl('当前要改进的列表')?.parentElement || doc.querySelectorAll('main .field')[1];
    if (improveBox) {
      const planWrap = doc.createElement('div');
      planWrap.innerHTML = `
        <span style="display:block;font-size:11.5px;font-weight:700;color:#0a7a61;margin-bottom:6px">${t('下一轮迭代行动分工表', 'Next-Sprint Action Plan')}</span>
        <table style="width:100%;border-collapse:collapse;font-size:11.5px;color:#333;background:#fff">
          <thead><tr style="background:#eef7f3"><th style="border:1px solid #cfe3da;padding:6px 8px;text-align:center;width:12%">${t('优先级', 'Pri')}</th><th style="border:1px solid #cfe3da;padding:6px 8px;text-align:left;width:48%">${t('具体改进事项', 'Action Item')}</th><th style="border:1px solid #cfe3da;padding:6px 8px;text-align:left;width:20%">${t('负责人', 'Owner')}</th><th style="border:1px solid #cfe3da;padding:6px 8px;text-align:left;width:20%">${t('验证节点', 'Check-in')}</th></tr></thead>
          <tbody>
            ${['P0', 'P1', 'P2'].map((p) => `<tr><td style="border:1px solid #cfe3da;padding:10px 8px;text-align:center;font-weight:700;color:#0a7a61">${p}</td><td style="border:1px solid #cfe3da;padding:10px 8px"></td><td style="border:1px solid #cfe3da;padding:10px 8px"></td><td style="border:1px solid #cfe3da;padding:10px 8px"></td></tr>`).join('')}
          </tbody>
        </table>
      `;
      improveBox.append(planWrap);
    }
  }

  // Card 6-2: Feedback Grid
  if (cardIndex === 8 && st.feedbackGrid) {
    const map: Record<string, string> = {
      '＋ 有效的地方': st.feedbackGrid.positive,
      '− 不顺的地方': st.feedbackGrid.negative,
      '？ 疑问': st.feedbackGrid.question,
      '✦ 新点子': st.feedbackGrid.newIdea,
    };
    for (const [label, val] of Object.entries(map)) {
      const el = getFieldEl(label);
      if (el) el.textContent = val;
    }
  }

  const articles = Array.from(doc.querySelectorAll('article'));
  return articles.length ? articles.map((a) => a.outerHTML).join('\n') : templates[cardIndex];
}

export type PdfExportFormat = 'a4-landscape' | 'a4-portrait' | 'a1-landscape';

export function getCardPdfFormat(cardIndex: number): PdfExportFormat {
  if (cardIndex === 3) return 'a1-landscape';
  if (cardIndex === 1 || cardIndex === 7 || cardIndex === 9) return 'a4-portrait';
  return 'a4-landscape';
}

export function buildCrazy8sPrintableHtml(ws: Workshop): string {
  const hmw = ws.steps[2]?.hmwChoice || ws.steps[0]?.chosen || ws.title || '';
  const titleText = t('Crazy 8s 八宫格速写纸', 'Crazy 8s Sketch Worksheet');
  const subText = t('每人独立 8 分钟 · 每格 1 分钟画 1 个创意 · 完成后拍照上传至 AIDT 自动识别', '8 Minutes Solo · 1 Idea per Minute · Snap & Upload to AIDT for Auto-Recognition');
  const cells = Array.from({ length: 8 }, (_, i) => {
    const num = String(i + 1).padStart(2, '0');
    return `
      <div class="c8-cell">
        <div class="c8-cell-head">
          <span class="c8-num">${num}</span>
          <span class="c8-title-line">${t('创意标题：________________', 'Title: ________________')}</span>
        </div>
        <div class="c8-canvas"></div>
        <div class="c8-note-line">${t('一句话说明：____________________________________', 'One-liner: ____________________________________')}</div>
      </div>
    `;
  }).join('');

  return `<!doctype html><html lang="${isEn() ? 'en' : 'zh-CN'}"><head><meta charset="utf-8"><title>${escapeHtml(titleText)}</title>
  <style>
    @page{size:A4 landscape;margin:0}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:#fff;width:1122px;font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;color:#1b1d1f}
    .c8-page{width:1122px;height:794px;padding:20px 28px 16px;display:flex;flex-direction:column;gap:10px;background:#fff;overflow:hidden}
    .c8-head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #b83a3a;padding-bottom:8px;gap:16px}
    .c8-brand{display:flex;align-items:center;gap:10px}
    .c8-brand img.cuc{height:34px;width:auto}
    .c8-brand img.wx{height:22px;width:auto}
    .c8-title-wrap{text-align:right}
    .c8-title-wrap h1{margin:0;font-size:22px;font-weight:800;color:#1b1d1f;letter-spacing:.02em}
    .c8-title-wrap p{margin:2px 0 0;font-size:11.5px;color:#666}
    .c8-meta{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:7px 12px;background:#faf8f4;border:1px solid #e6e2da;border-radius:8px;font-size:12px}
    .c8-hmw{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .c8-hmw strong{color:#b83a3a}
    .c8-grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:10px}
    .c8-cell{border:1.5px solid #cbc5ba;border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;background:#fff}
    .c8-cell-head{display:flex;align-items:center;gap:6px;margin-bottom:4px}
    .c8-num{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#b83a3a;color:#fff;font-size:11.5px;font-weight:800;flex:none}
    .c8-title-line{font-size:11px;color:#777;white-space:nowrap;overflow:hidden}
    .c8-canvas{flex:1;border:1px dashed #e5e0d6;border-radius:6px;background:#fdfcfa}
    .c8-note-line{margin-top:5px;font-size:10.5px;color:#888;white-space:nowrap;overflow:hidden}
    .c8-foot{display:flex;justify-content:space-between;font-size:11px;color:#777;border-top:1px solid #ece8e0;padding-top:6px}
  </style></head><body>
  <div class="c8-page">
    <header class="c8-head">
      <div class="c8-brand">
        <img class="cuc" src="${LOGO_HORIZONTAL}" alt="${t('中国传媒大学设计思维学院', 'CUC Design Thinking Academy')}" />
        <span style="color:#aaa;font-weight:600">×</span>
        <img class="wx" src="${LOGO_WORKSPACEX}" alt="WorkspaceX" />
      </div>
      <div class="c8-title-wrap">
        <h1>${escapeHtml(titleText)}</h1>
        <p>${escapeHtml(subText)}</p>
      </div>
    </header>
    <div class="c8-meta">
      <div class="c8-hmw"><strong>${t('本轮 HMW：', 'HMW: ')}</strong>${escapeHtml(hmw)}</div>
      <div style="white-space:nowrap;color:#555">${t('姓名：____________　小组：', 'Name: ____________  Team: ')}${escapeHtml(ws.title || '________')}</div>
    </div>
    <main class="c8-grid">${cells}</main>
    <footer class="c8-foot">
      <span>${t('中国传媒大学 · 设计思维学院 · AIDT · Step 04 Crazy 8s 标准打印模板 · Powered by WorkspaceX', 'CUC School of Design Thinking · AIDT · Step 04 Crazy 8s Template · Powered by WorkspaceX')}</span>
      <span>${t('请用深色马克笔绘制，完成后拍照上传，AI 自动识别 8 个独立创意', 'Use a dark marker, then snap & upload for AI 8-idea recognition')}</span>
    </footer>
  </div></body></html>`;
}

export function buildCardPdfHtml(opts: {
  cardIndex: number;
  cardTitle: string;
  articleHtml: string;
  isStoryboardProto?: boolean;
  storyboardCount?: number;
}): { html: string; format: PdfExportFormat } {
  const { cardIndex, cardTitle, articleHtml, isStoryboardProto = false, storyboardCount = 6 } = opts;
  const format = getCardPdfFormat(cardIndex);

  let pdfViewportCss = '';
  const oneCardPerPageCss = `
      article{break-inside:avoid!important;page-break-inside:avoid!important;break-after:page!important;page-break-after:always!important}
      article:last-child{break-after:auto!important;page-break-after:auto!important}
  `;
  if (format === 'a1-landscape') {
    pdfViewportCss = `
      ${oneCardPerPageCss}
      html,body{margin:0!important;padding:0!important;background:#fff!important;width:1684px!important}
      article{width:1684px!important;max-width:none!important;min-height:1190px!important;height:1190px!important;aspect-ratio:auto!important;margin:0!important;padding:36px 46px!important;background:#fff!important;gap:18px!important;overflow:hidden!important}
      .brand-logo{height:64px!important}.partner-logo{height:40px!important}h1{font-size:44px!important}
      .identity-grid .field{padding:12px!important}.identity-grid .field span{font-size:15px!important}.identity-grid .field div{font-size:16px!important}
      .persona-wall section{padding:14px!important}.persona-wall h2{font-size:20px!important;margin-bottom:10px!important}
      .notes-grid{gap:10px!important}.notes-grid div{font-size:15px!important;padding:10px!important;line-height:1.45!important}
      footer{font-size:15px!important;padding-top:10px!important}
      @page{size:841mm 594mm;margin:0}
    `;
  } else if (format === 'a4-portrait') {
    pdfViewportCss = `
      ${oneCardPerPageCss}
      html,body{margin:0!important;padding:0!important;background:#fff!important;width:794px!important}
      article{width:794px!important;max-width:none!important;min-height:1080px!important;height:1080px!important;aspect-ratio:auto!important;margin:0!important;padding:24px 30px!important;background:#fff!important;gap:14px!important;overflow:hidden!important}
      main{flex:1!important;min-height:0!important}
      footer{flex:none!important;margin-top:0!important}
      @page{size:A4 portrait;margin:0}
    `;
  } else if (isStoryboardProto) {
    const sbCount = Math.max(1, storyboardCount || 6);
    const cols = sbCount <= 4 ? 2 : sbCount <= 9 ? 3 : 4;
    const imgMaxH = sbCount <= 4 ? 220 : sbCount <= 6 ? 215 : 124;
    pdfViewportCss = `
      ${oneCardPerPageCss}
      html,body{margin:0!important;padding:0!important;background:#fff!important;width:1122px!important}
      article{width:1122px!important;max-width:none!important;min-height:794px!important;height:auto!important;aspect-ratio:auto!important;margin:0!important;padding:18px 24px!important;background:#fff!important;gap:8px!important}
      .brand-logo{height:36px!important}.partner-logo{height:24px!important}h1{font-size:24px!important}
      .gallery-purpose{font-size:14px!important}
      .storyboard-frames-grid{width:100%!important;grid-template-columns:repeat(${cols},minmax(0,1fr))!important;gap:10px!important}
      .storyboard-frame-media{min-height:80px!important;background:#f4f2ec!important}
      .storyboard-frame-media img{width:100%!important;height:auto!important;max-height:${imgMaxH}px!important;object-fit:contain!important}
      .storyboard-frame-cap{padding:6px 8px!important}
      .storyboard-frame-cap b{font-size:11.5px!important;line-height:1.28!important}
      .storyboard-frame-cap span{font-size:10.5px!important;line-height:1.35!important}
      footer{font-size:11px!important;padding-top:6px!important}
      @page{size:A4 landscape;margin:0}
    `;
  } else {
    pdfViewportCss = `
      ${oneCardPerPageCss}
      html,body{margin:0!important;padding:0!important;background:#fff!important;width:1122px!important}
      article{width:1122px!important;max-width:none!important;min-height:794px!important;height:794px!important;aspect-ratio:auto!important;margin:0!important;padding:24px 32px!important;background:#fff!important;overflow:hidden!important}
      .sketch{min-height:0!important;overflow:hidden!important}
      .sketch [role=textbox]{min-height:0!important;overflow:hidden!important;display:flex!important;align-items:center!important;justify-content:center!important}
      @page{size:A4 landscape;margin:0}
    `;
  }

  const html =
    `<!doctype html><html lang="${isEn() ? 'en' : 'zh-CN'}"><head><meta charset="utf-8"><title>${escapeHtml(cardTitle)} · ${t('中国传媒大学设计思维学院', 'CUC School of Design Thinking')}</title>` +
    `<style>${TEMPLATE_CSS}${pdfViewportCss}</style></head><body>` +
    articleHtml.replaceAll('contenteditable="true"', 'contenteditable="false"') +
    `</body></html>`;

  return { html, format };
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
