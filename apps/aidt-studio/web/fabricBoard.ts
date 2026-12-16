import { Canvas, FabricObject } from 'fabric';
import {
  markdownToCanvas,
  canvasToMarkdown,
  fitToContent,
  registerTemplate,
  STICKY_COLORS,
  FlowNode,
} from './vendor/fabric-markdown/index';
import type { Workshop } from './types';
import { isEn, t, tArtifactTitle, tField, tScamper } from './i18n';

let templatesRegistered = false;

function ensureAidtTemplates() {
  if (templatesRegistered) return;
  templatesRegistered = true;

  // 4-quadrant balanced layout (used for 1-1, 2-2, 3-2, 4-1, 6-2)
  const makeQuad = (key: string, title: string, sections: [string, string, string, string], fields: [string, string] = ['项目', '小组']) => {
    registerTemplate({
      key,
      title,
      fields,
      headerRect: { x: 560, y: 84, w: 1050, h: 48 },
      sticky: { w: 220, h: 92, perRow: 2 },
      sections: [
        { name: sections[0], x: 290, y: 270, w: 510, h: 280 },
        { name: sections[1], x: 830, y: 270, w: 510, h: 280 },
        { name: sections[2], x: 290, y: 580, w: 510, h: 280 },
        { name: sections[3], x: 830, y: 580, w: 510, h: 280 },
      ],
    });
  };

  const makeTwoCol = (key: string, title: string, sections: [string, string], fields: [string, string] = ['项目', '小组']) => {
    registerTemplate({
      key,
      title,
      fields,
      headerRect: { x: 560, y: 84, w: 1050, h: 48 },
      sticky: { w: 220, h: 96, perRow: 2 },
      sections: [
        { name: sections[0], x: 290, y: 410, w: 510, h: 520 },
        { name: sections[1], x: 830, y: 410, w: 510, h: 520 },
      ],
    });
  };

  makeQuad('aidt-1-1', '1-1 问题方向卡', ['目标用户', '具体场景', '核心问题', '选定命题']);
  makeTwoCol('aidt-2-1', '2-1 访谈提纲', ['暖场与背景问题', '痛点与深度追问']);
  makeQuad('aidt-2-2', '2-2 人物发现卡', ['访谈原话', '当时情境', '关键发现', '核心需求']);
  makeQuad('aidt-3-2', '3-2 HMW 问题定义卡', ['目标用户与场景', '核心阻碍', '期望结果', '选定 HMW 命题']);
  makeQuad('aidt-4-1', '4-1 点子描述单', ['一句话点子', '用户怎么一步步使用', '最想验证什么', 'SCAMPER 与投票亮点']);
  registerTemplate({
    key: 'aidt-5-1',
    title: '5-1 原型展示板',
    fields: ['项目', '原型模式'],
    headerRect: { x: 560, y: 84, w: 1050, h: 48 },
    sticky: { w: 215, h: 92, perRow: 2 },
    sections: [
      { name: '原型用途', x: 290, y: 265, w: 510, h: 250 },
      { name: '展示图与结构说明', x: 830, y: 265, w: 510, h: 250 },
      { name: '分镜步骤 / 核心亮点', x: 560, y: 565, w: 1050, h: 290 },
    ],
  });
  makeTwoCol('aidt-6-1', '6-1 测试问题清单', ['测试目标与对象', '现场测试问题清单']);
  makeQuad('aidt-6-2', '6-2 四格反馈表', ['做得好的地方', '需要改进的地方', '新的疑问', '新的点子']);
  makeTwoCol('aidt-6-3', '6-3 迭代记录卡', ['测试核心发现', '当前要改进的列表']);

  // English templates
  const enFields: [string, string] = ['Project', 'Team'];
  makeQuad('aidt-1-1-en', `1-1 ${tArtifactTitle('问题方向卡') || 'Problem Direction Card'}`, ['Target User', 'Specific Context', 'Core Problem', 'Chosen Proposition'], enFields);
  makeTwoCol('aidt-2-1-en', '2-1 Interview Guide', ['Warm-Up & Background', 'Pain Points & Deep Probes'], enFields);
  makeQuad('aidt-2-2-en', '2-2 Participant Discovery Card', ['User Quote', 'Context', 'Key Findings', 'Core Needs'], enFields);
  registerTemplate({
    key: 'persona-en',
    title: '3-1 User Persona',
    fields: ['Name', 'Gender', 'Age', 'Region', 'Education', 'Role', 'Industry', 'Family', 'Income'],
    headerRect: { x: 780, y: 105, w: 1440, h: 110 },
    fieldsPerRow: 5,
    titleNameFields: ['Title', 'Role'],
    sections: [
      { name: 'User Profile', x: 290, y: 360, w: 460, h: 320 },
      { name: 'Goals & Needs', x: 780, y: 360, w: 460, h: 320 },
      { name: 'Behaviors & Preferences', x: 1270, y: 360, w: 460, h: 320 },
      { name: 'Pain Points & Challenges', x: 290, y: 720, w: 460, h: 320 },
      { name: 'Motivations', x: 780, y: 720, w: 460, h: 320 },
      { name: 'Influences', x: 1270, y: 720, w: 460, h: 320 },
    ],
  });
  makeQuad('aidt-3-2-en', '3-2 HMW Question Card', ['Target User & Context', 'Core Barriers', 'Desired Outcome', 'Selected HMW'], enFields);
  makeQuad('aidt-4-1-en', '4-1 Idea Concept Card', ['One-Line Idea', 'Step-by-Step Usage', 'What to Validate', 'SCAMPER & Top Votes'], enFields);
  registerTemplate({
    key: 'aidt-5-1-en',
    title: '5-1 Prototype Board',
    fields: ['Project', 'Mode'],
    headerRect: { x: 560, y: 84, w: 1050, h: 48 },
    sticky: { w: 215, h: 92, perRow: 2 },
    sections: [
      { name: 'Prototype Purpose', x: 290, y: 265, w: 510, h: 250 },
      { name: 'Visual & Structure Notes', x: 830, y: 265, w: 510, h: 250 },
      { name: 'Storyboard / Highlights', x: 560, y: 565, w: 1050, h: 290 },
    ],
  });
  makeTwoCol('aidt-6-1-en', '6-1 Test Checklist', ['Test Goal & Participants', 'Field Test Questions'], enFields);
  makeQuad('aidt-6-2-en', '6-2 Feedback Capture Grid', ['+ What Worked', '- Needs Improvement', '? Questions', '* New Ideas'], enFields);
  makeTwoCol('aidt-6-3-en', '6-3 Iteration Record Card', ['Key Test Findings', 'Priority Improvements'], enFields);
}

function splitBullets(raw: string | undefined, fallback: string): string[] {
  const txt = (raw || '').trim();
  if (!txt) return [fallback];
  const parts = txt
    .split(/\n+|[；;]+/)
    .map((s) => s.replace(/^[-•*\d.、)\s]+/, '').trim())
    .filter(Boolean);
  return parts.length ? parts.slice(0, 6) : [fallback];
}

function fmtSection(name: string, items: string[]): string {
  const lines = items.filter(Boolean).map((s) => `- ${s.replace(/\r?\n/g, ' ')}`);
  return `## ${name}\n${lines.length ? lines.join('\n') : `- ${t('待补充', 'TBD')}`}`;
}

export function workshopCardToFabricMarkdown(ws: Workshop, cardIndex: number): string {
  ensureAidtTemplates();
  const savedMap = (ws.artifacts as unknown as { canvasMarkdown?: Record<string, string> })?.canvasMarkdown;
  const existing = savedMap?.[String(cardIndex)];
  if (existing && existing.trim()) {
    return existing;
  }

  const en = isEn();
  const tplKey = (base: string) => (en ? `${base}-en` : base);
  const tplLine = (base: string) => (en ? `Template: ${tplKey(base)}` : `模板: ${tplKey(base)}`);
  const project = ws.title || t('AIDT 设计思维工作坊', 'AIDT Design Thinking Workshop');
  const group = (ws as unknown as { groupName?: string }).groupName || t('工作坊小组', 'Workshop Team');
  const fProj = `${t('项目', 'Project')}: ${project}`;
  const fGroup = `${t('小组', 'Team')}: ${group}`;

  switch (cardIndex) {
    case 0: {
      const f = ws.steps[0]?.fields || {};
      const topic = ws.steps[0]?.chosen || ws.steps[0]?.candidates?.[0] || t('待选定命题', 'Proposition TBD');
      return [
        '```canvas',
        tplLine('aidt-1-1'),
        fProj,
        fGroup,
        '',
        fmtSection(tField('目标用户'), splitBullets(f['目标用户'], t('待补充目标用户', 'Add target user'))),
        '',
        fmtSection(tField('具体场景'), splitBullets(f['具体场景'], t('待补充具体场景', 'Add specific context'))),
        '',
        fmtSection(tField('核心问题'), splitBullets(f['遇到的问题'], t('待补充核心问题', 'Add core problem'))),
        '',
        fmtSection(t('选定命题', 'Chosen Proposition'), [topic]),
        '```',
      ].join('\n');
    }
    case 1: {
      const st = ws.steps[1];
      const gd = st?.guideDraft;
      const warm = splitBullets(gd?.['主要问题'], t('请描述您最近一次遇到该场景的经历', 'Walk me through the last time you experienced this'));
      const deep = splitBullets(gd?.['扩展问题'], t('当时最让您困扰的瞬间是什么？', 'What was the most frustrating moment for you?'));
      return [
        '```canvas',
        tplLine('aidt-2-1'),
        fProj,
        fGroup,
        '',
        fmtSection(t('暖场与背景问题', 'Warm-Up & Background'), warm),
        '',
        fmtSection(t('痛点与深度追问', 'Pain Points & Deep Probes'), deep),
        '```',
      ].join('\n');
    }
    case 2: {
      const st = ws.steps[1];
      const f = st?.fields || {};
      const quotes = st?.interviewQuotes?.length ? st.interviewQuotes : splitBullets(f['一句原话'], t('待补充访谈原话', 'Add user quote'));
      return [
        '```canvas',
        tplLine('aidt-2-2'),
        fProj,
        fGroup,
        '',
        fmtSection(t('访谈原话', 'User Quote'), quotes),
        '',
        fmtSection(t('当时情境', 'Context'), splitBullets(f['当时情境'], t('待补充当时情境', 'Add context'))),
        '',
        fmtSection(t('关键发现', 'Key Findings'), splitBullets(f['发现'], t('待补充关键发现', 'Add key findings'))),
        '',
        fmtSection(tField('核心需求'), splitBullets(f['需求'], t('待补充用户需求', 'Add core needs'))),
        '```',
      ].join('\n');
    }
    case 3: {
      const st = ws.steps[2];
      const f = st?.fields || {};
      const p = (st?.personaDetails || {}) as Record<string, unknown>;
      const toArr = (v: unknown, fb: string) =>
        Array.isArray(v) && v.length ? v.map(String) : splitBullets(typeof v === 'string' ? v : '', fb);
      const headerLines = en
        ? ['```canvas', 'Template: persona-en']
        : ['```persona'];
      return [
        ...headerLines,
        `${t('姓名', 'Name')}: ${String(p['姓名'] || p.name || f['画像名称'] || f['目标用户'] || t('典型用户', 'Typical User'))}`,
        `${t('年龄', 'Age')}: ${String(p['年龄'] || p.age || t('25-40岁', '25–40'))}`,
        `${t('职位', 'Role')}: ${String(p['职位'] || p.role || f['目标用户'] || t('目标人群', 'Target User'))}`,
        `${t('区域', 'Region')}: ${String(p['区域'] || f['具体场景'] || t('日常高频场景', 'Daily scenario'))}`,
        '',
        fmtSection(t('用户描述', 'User Profile'), toArr(p['用户描述'] || p.bio || p.profile, f['目标用户'] || t('待补充用户背景', 'Add user background'))),
        '',
        fmtSection(t('目标和需求', 'Goals & Needs'), toArr(p['目标和需求'] || p.goals || p.needs, f['期望结果'] || t('待补充核心目标', 'Add core goals'))),
        '',
        fmtSection(t('行为与偏好', 'Behaviors & Preferences'), toArr(p['行为与偏好'] || p.behaviors || p.habits, f['具体场景'] || t('待补充使用习惯', 'Add habits'))),
        '',
        fmtSection(t('痛点和挑战', 'Pain Points & Challenges'), toArr(p['痛点和挑战'] || p.pains || p.frustrations, f['核心阻碍'] || t('待补充核心痛点', 'Add pain points'))),
        '',
        fmtSection(t('动机', 'Motivations'), toArr(p['动机'] || p.motivations, t('追求省心、高效与安心体验', 'Seek effortless, efficient, and reassuring experiences'))),
        '',
        fmtSection(t('影响因素', 'Influences'), toArr(p['影响因素'] || p.influences, t('时间成本、同伴口碑与易用性', 'Time cost, peer recommendations, and ease of use'))),
        '```',
      ].join('\n');
    }
    case 4: {
      const st = ws.steps[2];
      const f = st?.fields || {};
      const hmw = st?.hmwChoice || st?.hmwOriginal || t('待选定 HMW 命题', 'HMW TBD');
      return [
        '```canvas',
        tplLine('aidt-3-2'),
        fProj,
        fGroup,
        '',
        fmtSection(t('目标用户与场景', 'Target User & Context'), [f['目标用户'] || tField('目标用户'), f['具体场景'] || t('具体场景', 'Context')]),
        '',
        fmtSection(t('核心阻碍', 'Core Barriers'), splitBullets(f['核心阻碍'], t('待补充核心阻碍', 'Add core barriers'))),
        '',
        fmtSection(tField('期望结果'), splitBullets(f['期望结果'], t('待补充期望结果', 'Add desired outcome'))),
        '',
        fmtSection(t('选定 HMW 命题', 'Selected HMW'), [hmw]),
        '```',
      ].join('\n');
    }
    case 5: {
      const st = ws.steps[3];
      const f = st?.fields || {};
      const rawScamper = ((st?.ideas as unknown as { scamper?: Array<{ method: string; detail: string }> })?.scamper) || [];
      const scamper = rawScamper.map((s) => `${tScamper(s.method)}: ${s.detail}`);
      return [
        '```canvas',
        tplLine('aidt-4-1'),
        fProj,
        fGroup,
        '',
        fmtSection(tField('一句话点子'), splitBullets(f['一句话点子'] || (st?.ideas as unknown as { votedIdea?: string })?.votedIdea, t('待补充入选点子', 'Add selected idea'))),
        '',
        fmtSection(t('用户怎么一步步使用', 'Step-by-Step Usage'), splitBullets(f['使用过程'], t('待补充使用步骤', 'Add usage steps'))),
        '',
        fmtSection(t('最想验证什么', 'What to Validate'), splitBullets(f['最想验证什么'], t('待补充验证目标', 'Add validation goal'))),
        '',
        fmtSection(t('SCAMPER 与投票亮点', 'SCAMPER & Top Votes'), scamper.length ? scamper : [t('小组投票收敛后的核心亮点', 'Key highlights from team voting')]),
        '```',
      ].join('\n');
    }
    case 6: {
      const st = ws.steps[4];
      const f = st?.fields || {};
      const mode = st?.prototypeScenario || 'storyboard';
      const frames = (st?.storyboardFrames || []).slice(0, 6).map((fr) => `${fr.title}: ${fr.desc}`);
      return [
        '```canvas',
        tplLine('aidt-5-1'),
        fProj,
        `${t('原型模式', 'Mode')}: ${mode}`,
        '',
        fmtSection(tField('原型用途'), splitBullets(f['原型用途'], t('待补充原型用途', 'Add prototype purpose'))),
        '',
        fmtSection(t('展示图与结构说明', 'Visual & Structure Notes'), splitBullets(f['展示图说明'], t('待补充展示图说明', 'Add visual/structure notes'))),
        '',
        fmtSection(t('分镜步骤 / 核心亮点', 'Storyboard / Highlights'), frames.length ? frames : [t('核心交互与原型验证亮点', 'Core interaction & validation highlights')]),
        '```',
      ].join('\n');
    }
    case 7: {
      const st = ws.steps[5];
      const f = st?.fields || {};
      const qs = splitBullets(f['测试问题'], t('您能顺利完成核心任务吗？；哪一步最让您困惑？', 'Could you complete the core task?; Which step felt most confusing?'));
      return [
        '```canvas',
        tplLine('aidt-6-1'),
        fProj,
        fGroup,
        '',
        fmtSection(t('测试目标与对象', 'Test Goal & Participants'), splitBullets(f['测试目标'], t('待补充测试目标', 'Add test goal'))),
        '',
        fmtSection(t('现场测试问题清单', 'Field Test Questions'), qs),
        '```',
      ].join('\n');
    }
    case 8: {
      const st = ws.steps[5];
      const f = st?.fields || {};
      const g = ((st as unknown as { feedbackGrid?: { good?: string[]; improve?: string[]; questions?: string[]; ideas?: string[] } })?.feedbackGrid) || {};
      return [
        '```canvas',
        tplLine('aidt-6-2'),
        fProj,
        fGroup,
        '',
        fmtSection(t('做得好的地方', '+ What Worked'), g.good?.length ? g.good : splitBullets(f['做得好的'], t('待记录用户认可的亮点', 'Record what worked well'))),
        '',
        fmtSection(t('需要改进的地方', '- Needs Improvement'), g.improve?.length ? g.improve : splitBullets(f['需要改进的'], t('待记录发现的问题', 'Record friction points'))),
        '',
        fmtSection(t('新的疑问', '? Questions'), g.questions?.length ? g.questions : splitBullets(f['新的疑问'], t('待记录用户提出的疑问', 'Record user questions'))),
        '',
        fmtSection(t('新的点子', '* New Ideas'), g.ideas?.length ? g.ideas : splitBullets(f['新的点子'], t('待记录测试中涌现的新想法', 'Record new ideas'))),
        '```',
      ].join('\n');
    }
    default: {
      const st = ws.steps[5];
      const f = st?.fields || {};
      const g = ((st as unknown as { feedbackGrid?: { improve?: string[] } })?.feedbackGrid) || {};
      const imp = g.improve || [];
      return [
        '```canvas',
        tplLine('aidt-6-3'),
        fProj,
        fGroup,
        '',
        fmtSection(t('测试核心发现', 'Key Test Findings'), splitBullets(f['测试反馈'], t('待补充测试反馈', 'Add key test findings'))),
        '',
        fmtSection(t('当前要改进的列表', 'Priority Improvements'), imp.length ? imp : splitBullets(f['下一步改进'], t('待补充改进清单', 'Add priority improvements'))),
        '```',
      ].join('\n');
    }
  }
}

export interface FabricBoardHandle {
  dispose: () => void;
  getMarkdown: () => string;
}

export async function mountFabricBoard(
  container: HTMLElement,
  opts: {
    markdown: string;
    isEn?: boolean;
    onSave: (nextMarkdown: string) => Promise<void> | void;
  }
): Promise<FabricBoardHandle> {
  ensureAidtTemplates();
  const useEn = opts.isEn ?? isEn();
  const tr = (zh: string, en: string) => (useEn ? en : zh);
  let currentMarkdown = opts.markdown;

  container.innerHTML = '';
  container.style.cssText =
    'position:relative;border:1px solid var(--border);border-radius:12px;background:#f8f7f3;overflow:hidden;display:flex;flex-direction:column';

  const toolbar = document.createElement('div');
  toolbar.style.cssText =
    'display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;background:#ffffff;border-bottom:1px solid var(--border);font-size:12px';

  const mkBtn = (label: string, cls = 'ghost') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.style.cssText = 'font-size:12px;padding:4px 9px;border-radius:7px;cursor:pointer';
    b.textContent = label;
    return b;
  };

  const addBtn = mkBtn(tr('＋ 便利贴', '+ Sticky'));
  const editBtn = mkBtn(tr('✏️ 编辑文字', '✏️ Edit'));
  const delBtn = mkBtn(tr('🗑 删除', '🗑 Delete'));
  const fitBtn = mkBtn(tr('🔍 适应画布', '🔍 Fit'));
  const saveBtn = mkBtn(tr('💾 保存画板', '💾 Save Board'), 'primary');

  const colorGroup = document.createElement('div');
  colorGroup.style.cssText =
    'display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid var(--border);border-radius:8px;background:#faf9f6';
  const colorLbl = document.createElement('span');
  colorLbl.style.cssText = 'font-size:11px;color:var(--muted);margin-right:2px';
  colorLbl.textContent = tr('颜色:', 'Color:');
  colorGroup.append(colorLbl);

  const swatches: Array<{ hex: string; btn: HTMLButtonElement }> = [];
  for (const [name, hex] of Object.entries(STICKY_COLORS)) {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.title = name;
    sw.style.cssText = `width:18px;height:18px;border-radius:999px;border:1.5px solid rgba(0,0,0,0.18);background:${hex};cursor:pointer;padding:0`;
    swatches.push({ hex, btn: sw });
    colorGroup.append(sw);
  }

  const tipSpan = document.createElement('span');
  tipSpan.style.cssText = 'margin-left:auto;font-size:11px;color:var(--muted)';
  tipSpan.textContent = tr('双击便利贴编辑内容 · 选中后点色板换色', 'Double-click sticky to edit · Pick swatch to recolor');

  toolbar.append(addBtn, colorGroup, editBtn, delBtn, fitBtn, saveBtn, tipSpan);

  const canvasWrap = document.createElement('div');
  canvasWrap.style.cssText = 'position:relative;width:100%;height:480px;overflow:hidden;background:#f4f2ec';

  const canvasEl = document.createElement('canvas');
  canvasWrap.append(canvasEl);

  const inlineEditor = document.createElement('textarea');
  inlineEditor.style.cssText =
    'display:none;position:absolute;z-index:20;padding:6px 8px;border:2px solid #b83a3a;border-radius:8px;background:#fffef8;font-size:13px;line-height:1.4;resize:none;box-shadow:0 8px 24px rgba(0,0,0,0.18);outline:none;font-family:inherit';
  canvasWrap.append(inlineEditor);

  container.append(toolbar, canvasWrap);

  const w = Math.max(container.clientWidth || 720, 480);
  const h = 480;
  canvasEl.width = w;
  canvasEl.height = h;

  const canvas = new Canvas(canvasEl, {
    width: w,
    height: h,
    backgroundColor: '#f4f2ec',
    selection: true,
    preserveObjectStacking: true,
  });

  try {
    await markdownToCanvas(currentMarkdown, canvas);
    fitToContent(canvas, { padding: 24 });
    canvas.requestRenderAll();
  } catch (err) {
    console.error('[fabricBoard] markdownToCanvas failed:', err);
  }

  let editingNode: FlowNode | null = null;
  let dirty = false;

  const markDirty = () => {
    dirty = true;
    saveBtn.textContent = tr('💾 保存画板*', '💾 Save Board*');
  };

  const closeInlineEditor = (commit: boolean) => {
    const target = editingNode;
    if (!target) return;
    editingNode = null;
    if (commit) {
      const next = inlineEditor.value.trim();
      if (next && next !== (target.label ?? '')) {
        target.setLabel(next);
        canvas.requestRenderAll();
        markDirty();
      }
    }
    inlineEditor.style.display = 'none';
  };

  const openInlineEditor = (node: FlowNode) => {
    closeInlineEditor(true);
    editingNode = node;
    const rect = node.getBoundingRect();
    const vt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const left = Math.max(8, Math.min(canvasWrap.clientWidth - 220, rect.left * vt[0] + vt[4]));
    const top = Math.max(8, Math.min(canvasWrap.clientHeight - 100, rect.top * vt[3] + vt[5]));
    const bw = Math.max(180, Math.min(300, rect.width * vt[0]));
    const bh = Math.max(72, Math.min(160, rect.height * vt[3]));
    inlineEditor.style.left = `${left}px`;
    inlineEditor.style.top = `${top}px`;
    inlineEditor.style.width = `${bw}px`;
    inlineEditor.style.height = `${bh}px`;
    inlineEditor.value = node.label ?? '';
    inlineEditor.style.display = 'block';
    inlineEditor.focus();
    inlineEditor.select();
  };

  inlineEditor.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeInlineEditor(false);
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      closeInlineEditor(true);
    }
  });
  inlineEditor.addEventListener('blur', () => closeInlineEditor(true));

  canvas.on('mouse:dblclick', (opt) => {
    const target = opt.target;
    if (target instanceof FlowNode && target.selectable !== false) {
      openInlineEditor(target);
    }
  });

  canvas.on('object:modified', () => {
    markDirty();
  });

  canvas.on('mouse:wheel', (opt) => {
    const e = opt.e as WheelEvent;
    e.preventDefault();
    e.stopPropagation();
    closeInlineEditor(true);
    let zoom = canvas.getZoom() * (0.999 ** e.deltaY);
    zoom = Math.max(0.25, Math.min(2.5, zoom));
    canvas.zoomToPoint(opt.viewportPoint, zoom);
    canvas.requestRenderAll();
  });

  swatches.forEach(({ hex, btn }) => {
    btn.addEventListener('click', () => {
      const active = canvas.getActiveObject();
      if (active instanceof FlowNode) {
        active.setColor(hex);
        canvas.requestRenderAll();
        markDirty();
      }
    });
  });

  addBtn.addEventListener('click', () => {
    closeInlineEditor(true);
    const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const cx = (canvas.getWidth() / 2 - vpt[4]) / vpt[0];
    const cy = (canvas.getHeight() / 2 - vpt[5]) / vpt[3];
    const id = `tpl-sticky-new-${Date.now()}`;
    const sticky = new FlowNode({
      nodeId: id,
      shape: 'sticky',
      label: tr('双击编辑便利贴内容', 'Double-click to edit'),
      x: cx,
      y: cy,
      width: 220,
      height: 92,
      data: { role: 'sticky', color: STICKY_COLORS.yellow },
    });
    canvas.add(sticky);
    canvas.setActiveObject(sticky);
    canvas.requestRenderAll();
    markDirty();
    openInlineEditor(sticky);
  });

  editBtn.addEventListener('click', () => {
    const active = canvas.getActiveObject();
    if (active instanceof FlowNode) {
      openInlineEditor(active);
    }
  });

  delBtn.addEventListener('click', () => {
    closeInlineEditor(false);
    const active = canvas.getActiveObject();
    if (active && active instanceof FabricObject && active.selectable !== false) {
      canvas.remove(active);
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      markDirty();
    }
  });

  fitBtn.addEventListener('click', () => {
    closeInlineEditor(true);
    fitToContent(canvas, { padding: 24 });
    canvas.requestRenderAll();
  });

  let saveLabelTimer: number | null = null;
  let disposed = false;
  saveBtn.addEventListener('click', async () => {
    closeInlineEditor(true);
    const nextMd = canvasToMarkdown(canvas, currentMarkdown);
    currentMarkdown = nextMd;
    saveBtn.disabled = true;
    saveBtn.textContent = tr('保存中…', 'Saving…');
    try {
      await opts.onSave(nextMd);
      dirty = false;
      saveBtn.textContent = tr('✓ 已保存', '✓ Saved');
      if (saveLabelTimer !== null) clearTimeout(saveLabelTimer);
      saveLabelTimer = window.setTimeout(() => {
        saveLabelTimer = null;
        if (!disposed && !dirty) saveBtn.textContent = tr('💾 保存画板', '💾 Save Board');
      }, 1600);
    } catch {
      saveBtn.textContent = tr('保存失败，重试', 'Save Failed');
    } finally {
      if (!disposed) saveBtn.disabled = false;
    }
  });

  const ro = new ResizeObserver(() => {
    if (disposed) return;
    const nw = Math.max(container.clientWidth || 720, 400);
    if (Math.abs(nw - canvas.getWidth()) > 10) {
      canvas.setDimensions({ width: nw, height: h });
      fitToContent(canvas, { padding: 24 });
      canvas.requestRenderAll();
    }
  });
  ro.observe(container);

  return {
    getMarkdown: () => canvasToMarkdown(canvas, currentMarkdown),
    dispose: () => {
      disposed = true;
      if (saveLabelTimer !== null) {
        clearTimeout(saveLabelTimer);
        saveLabelTimer = null;
      }
      closeInlineEditor(false);
      ro.disconnect();
      void canvas.dispose();
    },
  };
}
