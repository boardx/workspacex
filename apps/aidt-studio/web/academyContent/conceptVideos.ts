// Generates one ~45–60s animated short video per concept (same MicroVideoItem format the
// existing player uses: scenes of animated SVG/HTML + narration + subtitles).
// Every concept video follows the same 5-beat grammar so novices always know where they are:
//   ① 是什么 What  ② 何时用 When  ③ 怎么做 How  ④ 学生案例 Example  ⑤ 避坑 + 时间盒 Pitfalls

import type { BiText, MicroVideoItem, MicroVideoScene } from '../academyData';
import { ACADEMY_CONCEPTS, ACADEMY_STEPS, type AcademyConcept } from './concepts';

const b = (zh: string, en: string): BiText => ({ zh, en });

function x(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const FONT = `font-family:'PingFang SC','Noto Sans SC',system-ui,-apple-system,sans-serif`;
const svgOpen = `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="${FONT}">`;

/** English labels for the (Chinese) hero diagrams — rendered side by side and toggled by stage language. */
const EN_LABELS: Record<string, string> = {
  "下课看表": "Checks clock",
  "4 分钟提示": "“4 min” alert",
  "去二号窗口": "To window 2",
  "绿灯": "Green light",
  "12:02 吃上": "Eating at 12:02",
  "从容上课": "Calm in class",
  "#1 灯看不清": "#1 Light unreadable",
  "#2 预计不准": "#2 Estimate off",
  "#3 找不到返回": "#3 No back button",
  "1 格 ≈ 1 分钟": "1 panel ≈ 1 min",
  "11:30 才下课": "Class ends 11:30",
  "12:20 前吃完赶去上课": "Eat before 12:20 class",
  "30 分钟": "30 min",
  "8 个点子": "8 ideas",
  "8 分钟": "8 min",
  "A 活动": "A Activities",
  "E 环境": "E Environment",
  "I 互动": "I Interactions",
  "O 物品": "O Objects",
  "U 用户": "U Users",
  "E 消除：取消排队 → 课前预约到点取": "E Eliminate: no queue → pre-order, pick up on time",
  "R 反转：不是人找饭，而是餐车找人": "R Reverse: food comes to people",
  "“我排队时一直看表，比饿还难受。”": "“Checking the time hurts more than hunger.”",
  "“排队无所谓”": "“I don’t mind queuing”",
  "“改善校园食堂体验”": "“Improve the canteen”",
  "“是的，而且……”": "“Yes, and…”",
  "“能讲讲最近一次……的经过吗？”": "“Tell me about the last time you…”",
  "⏰ 下课看表": "⏰ Checks clock",
  "①3分 ②4分 ③9分": "①3m ②4m ③9m",
  "✏️ 纸 + 笔": "✏️ Paper + pen",
  "✓ 事实   ? 假设": "✓ fact   ? assumption",
  "✕ “你会用这个吗？”  ✓ “上次是怎么发生的？”": "✕ “Would you use it?”  ✓ “What happened last time?”",
  "✨ 精美成品": "✨ Polished",
  "一人一卡 · 原话一字不改": "One card per person · verbatim quote",
  "一次一人": "One voice",
  "一眼知道去哪": "Know where to go",
  "下午四节课": "4 classes after",
  "不知道哪个窗口快": "Which window is fastest?",
  "不确定能否准时吃完": "Unsure to finish on time",
  "为什么": "", // 5W1H sub-label (hidden in English)
  "为什么?": "Why?",
  "二号窗口": "Window 2",
  "什么": "", // 5W1H sub-label (hidden in English)
  "今日菜品 ▸": "Today’s dishes ▸",
  "他用": "Put",
  "代取码": "Pickup code",
  "价值 ↑": "Value ↑",
  "会不会迟到？": "Will I be late?",
  "何地": "", // 5W1H sub-label (hidden in English)
  "何时": "", // 5W1H sub-label (hidden in English)
  "保真度 →": "Fidelity →",
  "修改": "Modify",
  "倒计时屏": "Countdown",
  "借用": "Adapt",
  "借题发挥": "Build on",
  "做 Do": "Do",
  "分工排两个窗口": "Split two queues",
  "刚好：我们如何能够让赶课学生确信能准时吃完？": "Just right: HMW help rushed students feel sure they’ll finish on time?",
  "午高峰食堂排队": "Lunch-rush queue",
  "反复看手机时间": "Keeps checking the time",
  "反转": "Reverse",
  "反馈最真实 ✓": "Most honest feedback ✓",
  "受访者 · 大二学生": "Interviewee · sophomore",
  "可行性 →": "Feasibility →",
  "各窗口等待": "Window waits",
  "合并": "Combine",
  "后勤处": "Logistics",
  "和室友分工排队": "Splits queues with roommates",
  "喜欢": "Like",
  "因为": "because",
  "图像表达": "Be visual",
  "场景 Context": "Context",
  "外卖骑手": "Delivery riders",
  "太宽：我们如何能够改善食堂？": "Too broad: HMW improve the canteen?",
  "太窄：我们如何能够做一块排队屏？": "Too narrow: HMW build a queue screen?",
  "小林 · 20 岁": "Xiao Lin · 20",
  "小林": "Lin",
  "尺寸?": "Size?",
  "已提醒": "Reminder set",
  "影响 × 频率": "Impact × frequency",
  "快餐专线": "Express lane",
  "怎样": "", // 5W1H sub-label (hidden in English)
  "怕好菜卖完": "Good dishes sell out",
  "想 Think": "Think",
  "感受 Feel": "Feel",
  "我不错峰吃饭": "I eat at peak time",
  "我们 · 如何 · 能够": "We · How · Might",
  "我去这里 ✓": "Go here ✓",
  "打饭师傅": "Servers",
  "找不到返回": "No back button",
  "担心下午没精力": "Worried about energy",
  "排队>10分钟": "queue >10 min",
  "提前确认能按时吃完": "to know she’ll finish on time",
  "摆放?": "Placement?",
  "收尾": "Wrap-up",
  "收银员": "Cashier",
  "改进": "Improve",
  "数周": "Weeks",
  "新想法": "Idea",
  "新闻系大二 · 12:20 有课": "Journalism sophomore · 12:20 class",
  "显示剩余菜品": "Show dishes left",
  "暂缓评判": "Defer judgment",
  "暖场": "Warm-up",
  "替代": "Substitute",
  "校医": "Campus doctor",
  "核心 → 直接 → 间接": "Core → direct → indirect",
  "根因 ✓": "Root ✓",
  "消除": "Eliminate",
  "深挖": "Dig deep",
  "灯太远看不清": "Light too far",
  "灯看不清": "Light unreadable",
  "点击": "Tap",
  "焦虑 😟": "Anxious 😟",
  "独立 · 安静": "Solo · silent",
  "用户 + 场景 + 问题 = 一句不含方案的命题": "User + context + problem = one line, no solution",
  "用户 Who": "Who",
  "用户": "User",
  "用户不敢批评 ✕": "Users won’t criticize ✕",
  "疑问": "Question",
  "矛盾!": "Tension!",
  "移动餐车": "Food cart",
  "而是“不知道要等多久”": "it’s not knowing how long",
  "聚焦主题": "Stay on topic",
  "自取柜": "Lockers",
  "视线高度?": "Eye level?",
  "让人焦虑的不是排队": "The stress isn’t the queue",
  "让她焦虑的是“不确定”": "uncertainty is what stresses her",
  "记录来源 + 日期 → 提炼 3 个发现": "Log source + date → 3 findings",
  "讲故事": "Stories",
  "说 Say": "Say",
  "说不在乎排队": "Says queues are fine",
  "说不赶时间，5 分钟看了 4 次表": "“Not in a hurry” · checked time 4× in 5 min",
  "说的 ≠ 做的 · 只看不打扰": "Say ≠ do · watch, don’t interrupt",
  "谁": "", // 5W1H sub-label (hidden in English)
  "调课表": "Shift class",
  "赶课学生": "Rushed students",
  "赶课的大二学生": "Rushed sophomores",
  "赶课的大二学生小林": "Xiao Lin, rushed sophomore",
  "迭代 · 转向 · 继续": "Iterate · pivot · proceed",
  "追求数量": "Go for quantity",
  "速度灯": "Speed light",
  "问题 Problem": "Problem",
  "问题": "Problem",
  "需要": "needs",
  "预约取餐": "Pre-order",
  "预计不准": "Estimate off",
  "预计时间准吗？": "Is the estimate right?",
  "频繁看时间": "Checks the time",
  "食堂经理": "Manager",
  "餐车 🚀": "Cart 🚀",
  "餐车": "Cart",
  "鼓励疯狂": "Wild ideas",
  "🍱 12:02 吃上": "🍱 Eating 12:02",
  "🎭 主持 · 观察 · 记录": "🎭 Host · observer · notes",
  "🎯 假设": "🎯 Hypothesis",
  "🎯 目标": "🎯 Goal",
  "👀 学生观察": "👀 Observation",
  "👥 3–5 位真实用户": "👥 3–5 real users",
  "💡 洞察": "💡 Insight",
  "💬 “排队时一直看表，比饿还难受”": "💬 “Checking the time hurts more than hunger”",
  "💬 用户引言": "💬 User quote",
  "📊 数据": "📊 Data",
  "📏 完成率 · 犹豫点 · 用时": "📏 Completion · hesitation · time",
  "📚 论文": "📚 Papers",
  "📦 纸板": "📦 Cardboard",
  "📰 新闻": "📰 News",
  "📱 竞品": "📱 Rivals",
  "📲 4 分钟提示": "📲 “4 min” alert",
  "🔁 行为": "🔁 Behavior",
  "🖨️ 3D 模型": "🖨️ 3D model",
  "😌 从容上课": "😌 Calm in class",
  "😣 痛点": "😣 Pain",
  "🚦 绿灯": "🚦 Green light",
  "🚶 去二号窗口": "🚶 To window 2",
  "🧩 任务（不是“喜欢吗”）": "🧩 Tasks (not “like it?”)",
  "🧱 积木": "🧱 Blocks",
  "🧱 简单模型": "🧱 Simple model",
};

function T(xp: number, y: number, s: string, size = 14, weight = 700, fill = '#fff', anchor = 'middle', extra = ''): string {
  const en = EN_LABELS[s];
  const base = `x="${xp}" y="${y}" text-anchor="${anchor}" font-weight="${weight}" fill="${fill}" ${extra}`;
  if (en === undefined) return `<text ${base} font-size="${size}">${x(s)}</text>`;
  if (en === '') return `<text ${base} font-size="${size}" data-l="zh">${x(s)}</text>`;
  // English runs longer than Chinese: shrink a little when it is much wider.
  const enSize = en.length > s.length * 1.6 ? Math.max(10, Math.round(size * 0.82)) : size;
  return `<text ${base} font-size="${size}" data-l="zh">${x(s)}</text><text ${base} font-size="${enSize}" data-l="en">${x(en)}</text>`;
}

/** fade/slide-in animation for SVG groups (SMIL; works in all modern browsers) */
function appear(delay: number): string {
  return `<animate attributeName="opacity" from="0" to="1" begin="${delay}s" dur="0.5s" fill="freeze"/>`;
}

function G(delay: number, inner: string): string {
  return `<g opacity="0">${appear(delay)}${inner}</g>`;
}

// ---------------------------------------------------------------------------
// Hero visuals: one bespoke diagram per concept (scene ① "What is it")
// ---------------------------------------------------------------------------
function heroSvg(c: AcademyConcept, accent: string): string {
  const A = accent;
  switch (c.id) {
    case 'problem-statement': {
      const parts = [
        { l: '用户 Who', v: '赶课的大二学生', c: '#93c5fd' },
        { l: '场景 Context', v: '午高峰食堂排队', c: '#a5b4fc' },
        { l: '问题 Problem', v: '不确定能否准时吃完', c: '#fca5a5' },
      ];
      return `${svgOpen}
        ${G(0, `<rect x="170" y="22" width="300" height="44" rx="22" fill="#fff" fill-opacity=".12" stroke="#fff" stroke-opacity=".5"/>${T(320, 50, '“改善校园食堂体验”', 16, 800)}`)}
        ${G(0.6, `<path d="M320 70 L320 96" stroke="#fff" stroke-width="2" stroke-dasharray="4 4"/>`)}
        ${parts
          .map(
            (p, i) =>
              G(1 + i * 0.6, `<rect x="${40 + i * 196}" y="104" width="180" height="96" rx="16" fill="${p.c}" fill-opacity=".18" stroke="${p.c}" stroke-width="2"/>${T(130 + i * 196, 136, p.l, 13, 800, p.c)}${T(130 + i * 196, 168, p.v, 15, 800)}`)
          )
          .join('')}
        ${G(3, `<rect x="60" y="226" width="520" height="56" rx="14" fill="#fff" fill-opacity=".95"/>${T(320, 260, '用户 + 场景 + 问题 = 一句不含方案的命题', 15, 800, A)}`)}
      </svg>`;
    }
    case 'stakeholder-map': {
      const ring = (r: number, o: number) => `<circle cx="320" cy="164" r="${r}" fill="#fff" fill-opacity="${o}" stroke="#fff" stroke-opacity=".45" stroke-width="1.5"/>`;
      const dot = (cx: number, cy: number, s: string, d: number, col = '#fff') =>
        G(d, `<circle cx="${cx}" cy="${cy}" r="6" fill="${col}"/>${T(cx, cy - 12, s, 12, 700)}`);
      return `${svgOpen}
        ${G(0, ring(140, 0.05))}${G(0.3, ring(92, 0.08))}${G(0.6, ring(42, 0.18))}
        ${G(0.9, T(320, 169, '赶课学生', 14, 800))}
        ${dot(250, 132, '打饭师傅', 1.4, '#fde68a')}${dot(392, 128, '食堂经理', 1.6, '#fde68a')}${dot(320, 232, '收银员', 1.8, '#fde68a')}
        ${dot(196, 72, '后勤处', 2.2, '#c4b5fd')}${dot(462, 84, '外卖骑手', 2.4, '#c4b5fd')}${dot(470, 260, '校医', 2.6, '#c4b5fd')}
        ${G(3, `<path d="M256 136 Q 320 110 386 132" stroke="#fde047" stroke-width="2" fill="none" stroke-dasharray="5 4"><animate attributeName="stroke-dashoffset" from="18" to="0" dur="1.2s" repeatCount="indefinite"/></path>`)}
        ${T(84, 300, '核心 → 直接 → 间接', 12, 700, '#e2e8f0', 'start')}
      </svg>`;
    }
    case '5w1h': {
      const qs = [
        ['Who', '谁'],
        ['What', '什么'],
        ['When', '何时'],
        ['Where', '何地'],
        ['Why', '为什么'],
        ['How', '怎样'],
      ];
      return `${svgOpen}
        ${qs
          .map(([e, z], i) => {
            const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
            const cx = 320 + Math.cos(a) * 118;
            const cy = 160 + Math.sin(a) * 112;
            return G(0.3 + i * 0.4, `<line x1="320" y1="160" x2="${cx}" y2="${cy}" stroke="#fff" stroke-opacity=".3"/><circle cx="${cx}" cy="${cy}" r="34" fill="#fff" fill-opacity="${e === 'Why' ? 0.9 : 0.14}" stroke="#fff" stroke-width="1.5"/>${T(cx, cy - 2, e, 14, 800, e === 'Why' ? A : '#fff')}${T(cx, cy + 15, z, 11, 700, e === 'Why' ? A : '#e2e8f0')}`);
          })
          .join('')}
        ${G(0, `<circle cx="320" cy="160" r="30" fill="${A}" stroke="#fff" stroke-width="2"/>${T(320, 166, '问题', 15, 800)}`)}
        ${G(3, T(560, 300, '✓ 事实   ? 假设', 12, 700, '#e2e8f0'))}
      </svg>`;
    }
    case 'desk-research': {
      const docs = ['📰 新闻', '📊 数据', '📚 论文', '📱 竞品'];
      return `${svgOpen}
        ${docs
          .map((d, i) => G(0.3 + i * 0.4, `<rect x="${60 + i * 92}" y="${70 + (i % 2) * 24}" width="80" height="104" rx="10" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-opacity=".6"/>${T(100 + i * 92, 128 + (i % 2) * 24, d, 13, 700)}`))
          .join('')}
        ${G(2, `<circle cx="470" cy="140" r="54" fill="none" stroke="#fff" stroke-width="7"/><line x1="508" y1="180" x2="560" y2="232" stroke="#fff" stroke-width="12" stroke-linecap="round"/>${T(470, 136, '68%', 22, 800)}${T(470, 158, '排队>10分钟', 11, 700, '#e2e8f0')}`)}
        ${G(2.8, `<rect x="60" y="232" width="380" height="48" rx="12" fill="#fff" fill-opacity=".95"/>${T(250, 262, '记录来源 + 日期 → 提炼 3 个发现', 14, 800, A)}`)}
      </svg>`;
    }
    case 'interview-guide': {
      const st = ['暖场', '讲故事', '深挖', '收尾'];
      return `${svgOpen}
        ${st
          .map((s, i) => G(0.3 + i * 0.5, `<rect x="${44 + i * 142}" y="96" width="128" height="72" rx="14" fill="#fff" fill-opacity="${i === 1 || i === 2 ? 0.9 : 0.14}" stroke="#fff" stroke-width="1.5"/>${T(108 + i * 142, 128, `0${i + 1}`, 12, 800, i === 1 || i === 2 ? A : '#fde68a')}${T(108 + i * 142, 152, s, 16, 800, i === 1 || i === 2 ? A : '#fff')}${i < 3 ? `<path d="M${174 + i * 142} 132 l14 0" stroke="#fff" stroke-width="2"/>` : ''}`))
          .join('')}
        ${G(2.6, `<rect x="84" y="200" width="472" height="52" rx="26" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-opacity=".6"/>${T(320, 232, '“能讲讲最近一次……的经过吗？”', 16, 800)}`)}
        ${G(3.2, T(320, 290, '✕ “你会用这个吗？”  ✓ “上次是怎么发生的？”', 13, 700, '#fecaca'))}
      </svg>`;
    }
    case 'five-whys': {
      const rungs = ['我不错峰吃饭', '11:30 才下课', '怕好菜卖完', '下午四节课', '担心下午没精力'];
      return `${svgOpen}
        ${rungs
          .map((r, i) =>
            G(0.3 + i * 0.6, `<rect x="${120 + i * 40}" y="${24 + i * 56}" width="260" height="42" rx="12" fill="#fff" fill-opacity="${i === 4 ? 0.95 : 0.14}" stroke="#fff" stroke-opacity=".6"/>${T(250 + i * 40, 50 + i * 56, r, 14, 800, i === 4 ? A : '#fff')}${i > 0 ? T(96 + i * 40, 50 + i * 56, '为什么?', 12, 800, '#fde68a') : ''}`)
          )
          .join('')}
        ${G(3.4, T(560, 300, '根因 ✓', 14, 800, '#fde68a'))}
      </svg>`;
    }
    case 'observation': {
      const ae = ['A 活动', 'E 环境', 'I 互动', 'O 物品', 'U 用户'];
      return `${svgOpen}
        ${G(0, `<ellipse cx="320" cy="118" rx="120" ry="58" fill="#fff" fill-opacity=".12" stroke="#fff" stroke-width="2"/><circle cx="320" cy="118" r="30" fill="#fff"/><circle cx="320" cy="118" r="14" fill="${A}"><animate attributeName="cx" values="306;334;306" dur="3s" repeatCount="indefinite"/></circle>`)}
        ${ae.map((s, i) => G(1 + i * 0.4, `<rect x="${40 + i * 116}" y="214" width="100" height="40" rx="20" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-opacity=".6"/>${T(90 + i * 116, 239, s, 13, 800)}`)).join('')}
        ${G(3.2, T(320, 292, '说的 ≠ 做的 · 只看不打扰', 14, 800, '#fde68a'))}
      </svg>`;
    }
    case 'discovery-card': {
      return `${svgOpen}
        ${G(0, `<rect x="150" y="26" width="340" height="250" rx="18" fill="#fff"/><rect x="150" y="26" width="340" height="8" rx="4" fill="${A}"/>`)}
        ${G(0.6, `<rect x="170" y="50" width="96" height="76" rx="10" fill="${A}" fill-opacity=".14"/>${T(218, 96, '📷', 26, 700, A)}${T(280, 72, '受访者 · 大二学生', 12, 700, '#64748b', 'start')}`)}
        ${G(1.2, `${T(170, 154, '💬 用户引言', 12, 800, A, 'start')}${T(170, 178, '“我排队时一直看表，比饿还难受。”', 14, 800, '#0f172a', 'start')}`)}
        ${G(2, `${T(170, 214, '👀 学生观察', 12, 800, A, 'start')}${T(170, 238, '说不赶时间，5 分钟看了 4 次表', 13, 700, '#334155', 'start')}`)}
        ${G(2.8, T(320, 304, '一人一卡 · 原话一字不改', 13, 700, '#e2e8f0'))}
      </svg>`;
    }
    case 'empathy-map': {
      const q = [
        { l: '说 Say', v: '“排队无所谓”', xx: 70, yy: 30 },
        { l: '想 Think', v: '会不会迟到？', xx: 330, yy: 30 },
        { l: '做 Do', v: '反复看手机时间', xx: 70, yy: 170 },
        { l: '感受 Feel', v: '焦虑 😟', xx: 330, yy: 170 },
      ];
      return `${svgOpen}
        ${q.map((p, i) => G(0.3 + i * 0.5, `<rect x="${p.xx}" y="${p.yy}" width="240" height="120" rx="14" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-opacity=".55"/>${T(p.xx + 16, p.yy + 30, p.l, 14, 800, '#fde68a', 'start')}${T(p.xx + 120, p.yy + 78, p.v, 16, 800)}`)).join('')}
        ${G(0, `<circle cx="320" cy="160" r="30" fill="#fff"/>${T(320, 166, '小林', 14, 800, A)}`)}
        ${G(2.8, `<path d="M190 104 C 220 150, 220 170, 190 210" stroke="#fde047" stroke-width="3" fill="none" stroke-dasharray="6 4"/>${T(150, 160, '矛盾!', 14, 800, '#fde047')}`)}
      </svg>`;
    }
    case 'persona': {
      return `${svgOpen}
        ${G(0, `<rect x="110" y="30" width="420" height="250" rx="18" fill="#fff"/><circle cx="182" cy="104" r="44" fill="${A}" fill-opacity=".18"/>${T(182, 116, '🧑‍🎓', 38, 700)}`)}
        ${G(0.6, `${T(250, 86, '小林 · 20 岁', 20, 800, '#0f172a', 'start')}${T(250, 112, '新闻系大二 · 12:20 有课', 13, 700, '#64748b', 'start')}`)}
        ${G(1.2, `${T(140, 176, '🎯 目标', 12, 800, A, 'start')}${T(212, 176, '12:20 前吃完赶去上课', 13, 700, '#0f172a', 'start')}`)}
        ${G(1.8, `${T(140, 206, '😣 痛点', 12, 800, A, 'start')}${T(212, 206, '不知道哪个窗口快', 13, 700, '#0f172a', 'start')}`)}
        ${G(2.4, `${T(140, 236, '🔁 行为', 12, 800, A, 'start')}${T(212, 236, '和室友分工排队', 13, 700, '#0f172a', 'start')}`)}
        ${G(3, `${T(140, 264, '💬 “排队时一直看表，比饿还难受”', 12, 700, '#475569', 'start')}`)}
      </svg>`;
    }
    case 'insight': {
      return `${svgOpen}
        ${['说不在乎排队', '频繁看时间', '分工排两个窗口']
          .map((s, i) => G(0.3 + i * 0.4, `<rect x="40" y="${50 + i * 66}" width="190" height="48" rx="10" fill="#fef3c7" transform="rotate(${i - 1} 135 ${74 + i * 66})"/>${T(135, 80 + i * 66, s, 14, 800, '#78350f')}`))
          .join('')}
        ${G(1.8, `<path d="M244 160 L 330 160" stroke="#fff" stroke-width="3"/><polygon points="330,152 346,160 330,168" fill="#fff"/>${T(292, 148, '为什么?', 12, 800, '#fde68a')}`)}
        ${G(2.4, `<circle cx="470" cy="160" r="104" fill="#fff" fill-opacity=".95"/>${T(470, 128, '💡 洞察', 14, 800, A)}${T(470, 158, '让人焦虑的不是排队', 15, 800, '#0f172a')}${T(470, 182, '而是“不知道要等多久”', 15, 800, '#0f172a')}`)}
      </svg>`;
    }
    case 'hmw': {
      const rows = [
        { s: '太宽：我们如何能够改善食堂？', c: '#fecaca', ok: false },
        { s: '太窄：我们如何能够做一块排队屏？', c: '#fecaca', ok: false },
        { s: '刚好：我们如何能够让赶课学生确信能准时吃完？', c: '#bbf7d0', ok: true },
      ];
      return `${svgOpen}
        ${G(0, `${T(320, 52, 'How Might We…', 26, 800)}${T(320, 78, '我们 · 如何 · 能够', 14, 700, '#fde68a')}`)}
        ${rows.map((r, i) => G(0.8 + i * 0.7, `<rect x="56" y="${102 + i * 64}" width="528" height="48" rx="12" fill="#fff" fill-opacity="${r.ok ? 0.95 : 0.12}" stroke="${r.c}" stroke-width="2"/>${T(80, 132 + i * 64, r.ok ? '✓' : '✕', 18, 800, r.ok ? '#16a34a' : '#fca5a5', 'start')}${T(108, 132 + i * 64, r.s, 15, 800, r.ok ? '#0f172a' : '#fff', 'start')}`)).join('')}
      </svg>`;
    }
    case 'pov': {
      const segs = [
        { l: '用户', v: '赶课的大二学生小林', c: '#93c5fd' },
        { l: '需要', v: '提前确认能按时吃完', c: '#fde68a' },
        { l: '因为', v: '让她焦虑的是“不确定”', c: '#fca5a5' },
      ];
      return `${svgOpen}
        ${segs.map((p, i) => G(0.4 + i * 0.8, `<rect x="40" y="${42 + i * 84}" width="96" height="60" rx="14" fill="${p.c}"/>${T(88, 79 + i * 84, p.l, 18, 800, '#0f172a')}<rect x="150" y="${42 + i * 84}" width="450" height="60" rx="14" fill="#fff" fill-opacity=".14" stroke="${p.c}" stroke-width="2"/>${T(375, 79 + i * 84, p.v, 17, 800)}`)).join('')}
      </svg>`;
    }
    case 'crazy-8s': {
      const cells = Array.from({ length: 8 }, (_, i) => i);
      const ideas = ['倒计时屏', '速度灯', '预约取餐', '快餐专线', '自取柜', '调课表', '代取码', '移动餐车'];
      return `${svgOpen}
        <rect x="60" y="30" width="400" height="260" rx="8" fill="#fff"/>
        ${cells
          .map((i) => {
            const cx = 60 + (i % 4) * 100;
            const cy = 30 + Math.floor(i / 4) * 130;
            return `<rect x="${cx}" y="${cy}" width="100" height="130" fill="none" stroke="#cbd5e1" stroke-dasharray="4 3"/>${G(0.4 + i * 0.45, `${T(cx + 50, cy + 60, ['📺', '🚦', '📲', '⚡', '🗄️', '🗓️', '🔑', '🚚'][i], 28, 700, A)}${T(cx + 50, cy + 100, ideas[i], 12, 800, '#0f172a')}`)}`;
          })
          .join('')}
        <circle cx="550" cy="120" r="56" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="10"/>
        <circle cx="550" cy="120" r="56" fill="none" stroke="#fde047" stroke-width="10" stroke-dasharray="352" stroke-dashoffset="352" transform="rotate(-90 550 120)"><animate attributeName="stroke-dashoffset" from="352" to="0" dur="4s" fill="freeze"/></circle>
        ${T(550, 116, '8 分钟', 18, 800)}${T(550, 138, '8 个点子', 12, 700, '#e2e8f0')}
        ${T(550, 228, '1 格 ≈ 1 分钟', 13, 800, '#fde68a')}${T(550, 252, '独立 · 安静', 12, 700, '#e2e8f0')}
      </svg>`;
    }
    case 'brainstorm-rules': {
      const rules = ['暂缓评判', '鼓励疯狂', '借题发挥', '聚焦主题', '一次一人', '图像表达', '追求数量'];
      const cols = ['#fde68a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#fed7aa', '#ddd6fe', '#fecaca'];
      return `${svgOpen}
        ${rules.map((r, i) => {
          const cx = 52 + (i % 4) * 140;
          const cy = 40 + Math.floor(i / 4) * 122;
          return G(0.3 + i * 0.4, `<rect x="${cx}" y="${cy}" width="120" height="96" rx="6" fill="${cols[i]}" transform="rotate(${(i % 3) - 1} ${cx + 60} ${cy + 48})"/>${T(cx + 60, cy + 40, `${i + 1}`, 20, 800, '#0f172a')}${T(cx + 60, cy + 70, r, 15, 800, '#0f172a')}`);
        }).join('')}
        ${G(3.2, T(530, 230, '“是的，而且……”', 16, 800, '#fff'))}
      </svg>`;
    }
    case 'scamper': {
      const L = [
        ['S', '替代'],
        ['C', '合并'],
        ['A', '借用'],
        ['M', '修改'],
        ['P', '他用'],
        ['E', '消除'],
        ['R', '反转'],
      ];
      return `${svgOpen}
        ${L.map(([l, z], i) => G(0.3 + i * 0.45, `<rect x="${28 + i * 84}" y="70" width="72" height="104" rx="14" fill="#fff" fill-opacity="${l === 'E' || l === 'R' ? 0.95 : 0.14}" stroke="#fff" stroke-width="1.5"/>${T(64 + i * 84, 124, l, 34, 800, l === 'E' || l === 'R' ? A : '#fff')}${T(64 + i * 84, 156, z, 13, 800, l === 'E' || l === 'R' ? A : '#e2e8f0')}`)).join('')}
        ${G(3.4, T(320, 232, 'E 消除：取消排队 → 课前预约到点取', 15, 800, '#fff'))}
        ${G(3.9, T(320, 264, 'R 反转：不是人找饭，而是餐车找人', 15, 800, '#fde68a'))}
      </svg>`;
    }
    case 'idea-voting': {
      return `${svgOpen}
        ${G(0, `<line x1="300" y1="270" x2="600" y2="270" stroke="#fff" stroke-width="2"/><line x1="300" y1="270" x2="300" y2="40" stroke="#fff" stroke-width="2"/>${T(450, 300, '可行性 →', 12, 800, '#e2e8f0')}${T(286, 40, '价值 ↑', 12, 800, '#e2e8f0', 'end')}<rect x="450" y="40" width="150" height="115" fill="#fff" fill-opacity=".1"/>`)}
        ${['预约取餐', '速度灯', '餐车'].map((s, i) => G(0.4 + i * 0.4, `<rect x="40" y="${50 + i * 70}" width="150" height="50" rx="8" fill="#fef3c7"/>${T(115, 81 + i * 70, s, 14, 800, '#78350f')}${[0, 1, 2].slice(0, 3 - i).map((k) => `<circle cx="${206 + k * 18}" cy="${75 + i * 70}" r="7" fill="#f43f5e"/>`).join('')}`)).join('')}
        ${G(2.2, `<circle cx="540" cy="80" r="9" fill="#fde047"/>${T(540, 104, '速度灯', 12, 800)}`)}
        ${G(2.6, `<circle cx="470" cy="120" r="9" fill="#fde047"/>${T(470, 144, '预约取餐', 12, 800)}`)}
        ${G(3, `<circle cx="350" cy="70" r="9" fill="#fde047"/>${T(350, 94, '餐车 🚀', 12, 800)}`)}
      </svg>`;
    }
    case 'storyboard': {
      const f = ['⏰ 下课看表', '📲 4 分钟提示', '🚶 去二号窗口', '🚦 绿灯', '🍱 12:02 吃上', '😌 从容上课'];
      return `${svgOpen}
        ${f.map((s, i) => {
          const cx = 46 + (i % 3) * 190;
          const cy = 30 + Math.floor(i / 3) * 140;
          const [em, ...rest] = s.split(' ');
          return G(0.3 + i * 0.5, `<rect x="${cx}" y="${cy}" width="168" height="100" rx="8" fill="#fff"/>${T(cx + 84, cy + 58, em, 32, 700, A)}${T(cx + 14, cy + 20, `${i + 1}`, 12, 800, A, 'start')}${T(cx + 84, cy + 122, rest.join(' '), 13, 800)}`);
        }).join('')}
      </svg>`;
    }
    case 'paper-prototype': {
      const scr = [
        ['各窗口等待', '①3分 ②4分 ③9分'],
        ['二号窗口', '今日菜品 ▸'],
        ['我去这里 ✓', '已提醒'],
      ];
      return `${svgOpen}
        ${scr.map(([h, s], i) => G(0.4 + i * 0.7, `<rect x="${70 + i * 180}" y="36" width="140" height="240" rx="18" fill="#fff" transform="rotate(${i - 1} ${140 + i * 180} 156)"/><rect x="${86 + i * 180}" y="64" width="108" height="26" rx="4" fill="none" stroke="#334155" stroke-width="1.5"/>${T(140 + i * 180, 82, h, 12, 800, '#0f172a')}<rect x="${86 + i * 180}" y="104" width="108" height="80" fill="none" stroke="#94a3b8" stroke-dasharray="4 3"/>${T(140 + i * 180, 148, s, 11, 700, '#475569')}<rect x="${98 + i * 180}" y="212" width="84" height="32" rx="16" fill="${A}"/>${T(140 + i * 180, 233, '点击', 12, 800)}${i < 2 ? `<path d="M${214 + i * 180} 228 l30 0" stroke="#fff" stroke-width="2.5"/><polygon points="${244 + i * 180},222 ${254 + i * 180},228 ${244 + i * 180},234" fill="#fff"/>` : ''}`)).join('')}
        ${G(2.8, `<circle cx="572" cy="220" r="16" fill="#fde047"><animate attributeName="r" values="12;18;12" dur="1.4s" repeatCount="indefinite"/></circle>${T(572, 268, '👆', 22, 700)}`)}
      </svg>`;
    }
    case 'physical-prototype': {
      return `${svgOpen}
        ${G(0, `<polygon points="200,110 320,60 440,110 320,160" fill="#fff" fill-opacity=".85"/><polygon points="200,110 320,160 320,270 200,220" fill="#fff" fill-opacity=".55"/><polygon points="440,110 320,160 320,270 440,220" fill="#fff" fill-opacity=".35"/>`)}
        ${G(1, `<circle cx="320" cy="110" r="22" fill="#22c55e"><animate attributeName="fill" values="#22c55e;#eab308;#22c55e" dur="2.4s" repeatCount="indefinite"/></circle>${T(320, 116, '4′', 14, 800)}`)}
        ${G(1.8, `${T(100, 120, '📦 纸板', 15, 800)}${T(100, 160, '🧱 积木', 15, 800)}${T(100, 200, '🖨️ 3D 模型', 15, 800)}`)}
        ${G(2.6, `<line x1="520" y1="60" x2="520" y2="270" stroke="#fde047" stroke-width="2"/>${T(540, 120, '视线高度?', 14, 800, '#fde68a', 'start')}${T(540, 150, '尺寸?', 14, 800, '#fde68a', 'start')}${T(540, 180, '摆放?', 14, 800, '#fde68a', 'start')}`)}
      </svg>`;
    }
    case 'lofi-principle': {
      return `${svgOpen}
        ${G(0, `<line x1="60" y1="250" x2="580" y2="250" stroke="#fff" stroke-width="2"/>${T(320, 290, '保真度 →', 13, 800, '#e2e8f0')}`)}
        ${G(0.6, `<rect x="80" y="150" width="120" height="90" rx="6" fill="#fef3c7" transform="rotate(-3 140 195)"/>${T(140, 190, '✏️ 纸 + 笔', 14, 800, '#78350f')}${T(140, 214, '30 分钟', 12, 700, '#78350f')}`)}
        ${G(1.2, `<rect x="250" y="120" width="140" height="120" rx="10" fill="#fff" fill-opacity=".6"/>${T(320, 180, '🧱 简单模型', 14, 800, '#0f172a')}`)}
        ${G(1.8, `<rect x="440" y="80" width="140" height="160" rx="14" fill="#fff" fill-opacity=".3" stroke="#fff" stroke-dasharray="5 4"/>${T(510, 160, '✨ 精美成品', 14, 800)}${T(510, 184, '数周', 12, 700, '#e2e8f0')}`)}
        ${G(2.6, `<path d="M140 120 L140 70" stroke="#fde047" stroke-width="3"/>${T(140, 56, '反馈最真实 ✓', 14, 800, '#fde047')}${T(510, 60, '用户不敢批评 ✕', 13, 800, '#fecaca')}`)}
      </svg>`;
    }
    case 'test-plan': {
      const rows = ['🎯 假设', '👥 3–5 位真实用户', '🧩 任务（不是“喜欢吗”）', '🎭 主持 · 观察 · 记录', '📏 完成率 · 犹豫点 · 用时'];
      return `${svgOpen}
        ${G(0, `<rect x="150" y="18" width="340" height="284" rx="16" fill="#fff"/><rect x="270" y="8" width="100" height="24" rx="8" fill="${A}"/>`)}
        ${rows.map((r, i) => G(0.5 + i * 0.5, `<rect x="176" y="${52 + i * 48}" width="22" height="22" rx="5" fill="none" stroke="${A}" stroke-width="2"/><path d="M181 ${63 + i * 48} l5 5 l9 -10" stroke="${A}" stroke-width="2.5" fill="none"/>${T(212, 69 + i * 48, r, 14, 800, '#0f172a', 'start')}`)).join('')}
      </svg>`;
    }
    case 'feedback-grid': {
      const q = [
        { s: '+', l: '喜欢', v: '一眼知道去哪', c: '#bbf7d0' },
        { s: '△', l: '改进', v: '灯太远看不清', c: '#fde68a' },
        { s: '?', l: '疑问', v: '预计时间准吗？', c: '#bfdbfe' },
        { s: '💡', l: '新想法', v: '显示剩余菜品', c: '#fbcfe8' },
      ];
      return `${svgOpen}
        ${G(0, `<line x1="320" y1="20" x2="320" y2="300" stroke="#fff" stroke-width="2"/><line x1="80" y1="160" x2="560" y2="160" stroke="#fff" stroke-width="2"/>`)}
        ${q.map((p, i) => {
          const cx = i % 2 === 0 ? 200 : 440;
          const cy = i < 2 ? 88 : 228;
          return G(0.5 + i * 0.6, `${T(cx - 96, cy - 36, p.s, 22, 800, p.c, 'start')}${T(cx - 64, cy - 38, p.l, 14, 800, p.c, 'start')}<rect x="${cx - 80}" y="${cy - 16}" width="160" height="50" rx="6" fill="${p.c}"/>${T(cx, cy + 15, p.v, 13, 800, '#0f172a')}`);
        }).join('')}
      </svg>`;
    }
    case 'iteration-priority': {
      const items = [
        { s: '灯看不清', sc: 9, w: 270 },
        { s: '预计不准', sc: 6, w: 180 },
        { s: '找不到返回', sc: 3, w: 90 },
      ];
      return `${svgOpen}
        ${G(0, T(80, 40, '影响 × 频率', 13, 800, '#e2e8f0', 'start'))}
        ${items.map((it, i) => G(0.5 + i * 0.6, `${T(80, 92 + i * 64, `#${i + 1} ${it.s}`, 14, 800, '#fff', 'start')}<rect x="220" y="${72 + i * 64}" width="${it.w}" height="30" rx="8" fill="${i === 0 ? '#fde047' : '#fff'}" fill-opacity="${i === 0 ? 1 : 0.5}"><animate attributeName="width" from="0" to="${it.w}" begin="${0.5 + i * 0.6}s" dur="0.8s" fill="freeze"/></rect>${T(230 + it.w, 94 + i * 64, `${it.sc}`, 15, 800, '#fff', 'start')}`)).join('')}
        ${G(2.8, `<path d="M520 260 A 40 40 0 1 1 560 220" stroke="#fde047" stroke-width="4" fill="none"/><polygon points="552,214 568,220 556,232" fill="#fde047"/>${T(420, 270, '迭代 · 转向 · 继续', 14, 800, '#fde68a')}`)}
      </svg>`;
    }
    default:
      return `${svgOpen}${T(320, 170, c.icon, 80, 700)}</svg>`;
  }
}

// ---------------------------------------------------------------------------
// Generic HTML scenes (② When ③ How ④ Example ⑤ Pitfalls) — styled by academy.ts CSS
// ---------------------------------------------------------------------------
type L = 'zh' | 'en';

function stepBadge(c: AcademyConcept, l: L): string {
  const s = ACADEMY_STEPS[c.stepIndex];
  return l === 'zh' ? `第 ${s.num} 步 · ${s.name.zh}` : `Step ${s.num} · ${s.name.en}`;
}

function sceneWhenHtml(c: AcademyConcept): string {
  return `<div class="acx-sc acx-sc-when">
    <div class="acx-sc-kicker"><span data-l="zh">🕐 什么时候用</span><span data-l="en">🕐 When to use</span></div>
    <div class="acx-sc-big"><span data-l="zh">${x(c.whenToUse.zh)}</span><span data-l="en">${x(c.whenToUse.en)}</span></div>
    <div class="acx-sc-pillrow">
      <span class="acx-sc-pill"><span data-l="zh">${x(stepBadge(c, 'zh'))}</span><span data-l="en">${x(stepBadge(c, 'en'))}</span></span>
      <span class="acx-sc-pill">⏱ <span data-l="zh">${x(c.timeBox.zh)}</span><span data-l="en">${x(c.timeBox.en)}</span></span>
    </div>
  </div>`;
}

function sceneHowHtml(c: AcademyConcept): string {
  const many = c.steps.length > 4;
  return `<div class="acx-sc acx-sc-how ${many ? 'is-grid' : ''}">
    <div class="acx-sc-kicker"><span data-l="zh">🛠 怎么做 · ${c.steps.length} 步</span><span data-l="en">🛠 How · ${c.steps.length} steps</span></div>
    <ol class="acx-sc-steps">
      ${c.steps
        .map(
          (s, i) => `<li style="animation-delay:${0.25 + i * 0.55}s"><b>${i + 1}</b><div><strong><span data-l="zh">${x(s.t.zh)}</span><span data-l="en">${x(s.t.en)}</span></strong><small><span data-l="zh">${x(s.d.zh)}</span><span data-l="en">${x(s.d.en)}</span></small></div></li>`
        )
        .join('')}
    </ol>
  </div>`;
}

function sceneExampleHtml(c: AcademyConcept): string {
  return `<div class="acx-sc acx-sc-example">
    <div class="acx-sc-kicker"><span data-l="zh">🍱 学生案例 · 午高峰食堂</span><span data-l="en">🍱 Student case · Lunch-rush canteen</span></div>
    <div class="acx-sc-note"><span data-l="zh">${x(c.example.zh)}</span><span data-l="en">${x(c.example.en)}</span></div>
  </div>`;
}

function scenePitfallHtml(c: AcademyConcept): string {
  return `<div class="acx-sc acx-sc-pit">
    <div class="acx-sc-kicker"><span data-l="zh">⚠️ 新手最容易踩的坑</span><span data-l="en">⚠️ Common beginner mistakes</span></div>
    <ul class="acx-sc-mis">
      ${c.mistakes
        .slice(0, 2)
        .map((m, i) => `<li style="animation-delay:${0.3 + i * 0.7}s"><i>✕</i><span><span data-l="zh">${x(m.zh)}</span><span data-l="en">${x(m.en)}</span></span></li>`)
        .join('')}
    </ul>
    <div class="acx-sc-timebox">⏱ <span data-l="zh">建议时间盒：${x(c.timeBox.zh)}</span><span data-l="en">Time box: ${x(c.timeBox.en)}</span></div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Narration & timing
// ---------------------------------------------------------------------------
const ZH_ORD = ['第一', '第二', '第三', '第四', '第五', '第六'];
const EN_ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];

function stripEnd(s: string): string {
  return s.replace(/[。.!！？?]+$/u, '');
}

/** Seconds needed to speak a scene (calibrated to browser TTS: zh ≈ 4.8 chars/s, en ≈ 2.7 words/s) + a breath. */
export function estimateSceneSeconds(n: BiText): number {
  const zhChars = n.zh.replace(/[\s，。、；：“”‘’！？（）()…—·]/gu, '').length;
  const enWords = n.en.split(/\s+/).filter(Boolean).length;
  return Math.max(6, Math.ceil(Math.max(zhChars / 4.8, enWords / 2.7) + 0.8));
}

function scene(headline: BiText, subtitle: BiText, narration: BiText, visual: string, bg: string): MicroVideoScene {
  return { durationSec: estimateSceneSeconds(narration), headline, subtitle, narration, visualSvg: visual, bg };
}

export function buildConceptVideo(c: AcademyConcept): MicroVideoItem {
  const step = ACADEMY_STEPS[c.stepIndex];
  const bg = `linear-gradient(135deg, ${step.accentDark} 0%, ${step.accent} 100%)`;
  const bgSoft = `linear-gradient(135deg, #0f172a 0%, ${step.accentDark} 100%)`;
  const stepsZh = c.steps.map((s, i) => `${ZH_ORD[i]}，${stripEnd(s.t.zh)}`).join('；');
  const stepsEn = c.steps.map((s, i) => `${EN_ORD[i]}, ${stripEnd(s.t.en).toLowerCase()}`).join('. ');
  const m0 = c.mistakes[0];

  const scenes: MicroVideoScene[] = [
    scene(
      b(`是什么 · ${c.short.zh}`, `What is ${c.short.en}?`),
      c.summary,
      b(`${c.hook.zh}${c.short.zh}，就是${c.summary.zh}`, `${c.hook.en} ${c.short.en}: ${c.summary.en}`),
      heroSvg(c, step.accent),
      bg
    ),
    scene(
      b('什么时候用', 'When to use it'),
      c.whenToUse,
      b(`什么时候用？${c.whenToUse.zh}`, `When do you use it? ${c.whenToUse.en}`),
      sceneWhenHtml(c),
      bgSoft
    ),
    scene(
      b(`怎么做 · ${c.steps.length} 步`, `How · ${c.steps.length} steps`),
      b(c.steps.map((s) => stripEnd(s.t.zh)).join(' → '), c.steps.map((s) => stripEnd(s.t.en)).join(' → ')),
      b(`具体分 ${c.steps.length} 步：${stepsZh}。`, `${c.steps.length} steps. ${stepsEn}.`),
      sceneHowHtml(c),
      bg
    ),
    scene(
      b('学生案例', 'Student example'),
      b('贯穿案例 · 午高峰食堂', 'Running case · Lunch-rush canteen'),
      b(`看一个例子。${c.example.zh}`, `Here’s an example. ${c.example.en}`),
      sceneExampleHtml(c),
      bgSoft
    ),
    scene(
      b('避坑 · 时间盒', 'Pitfalls · Time box'),
      m0,
      b(
        `最常见的坑：${stripEnd(m0.zh)}。时间盒：${c.timeBox.zh}。去试试吧！`,
        `Common trap: ${stripEnd(m0.en)}. Time box: ${c.timeBox.en}. Go try it!`
      ),
      scenePitfallHtml(c),
      bg
    ),
  ];
  const total = scenes.reduce((s, sc) => s + sc.durationSec, 0);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  const female = c.stepIndex % 2 === 1;

  return {
    id: conceptVideoId(c.id),
    title: b(`${c.short.zh}：${stripEnd(c.hook.zh)}`, `${c.short.en}: ${stripEnd(c.hook.en)}`),
    durationLabel: b(`${mm}:${ss} · 5 幕动画`, `${mm}:${ss} · 5 scenes`),
    category: b(`${step.num} ${step.name.zh} · ${c.short.zh}`, `${step.num} ${step.name.en} · ${c.short.en}`),
    recordedAudio: ['zh', 'en'],
    voice: female ? 'Cherry' : 'Ethan',
    voiceLabel: female ? b('Cherry · 百炼高清女声', 'Cherry · Bailian HD Female') : b('Ethan · 百炼高清男声', 'Ethan · Bailian HD Male'),
    stepIndex: c.stepIndex,
    conceptId: c.id,
    coverBg: bg,
    coverSvg: staticCover(heroSvg(c, step.accent)),
    scenes,
  };
}

/** Thumbnail / poster = final frame of the hero animation (no SMIL, everything visible). */
export function staticCover(svg: string): string {
  return svg
    .replace(/<g opacity="0">/g, '<g>')
    .replace(/<animate\b[^>]*\/>/g, '')
    .replace(/<animateTransform\b[^>]*\/>/g, '')
    .replace(/stroke-dashoffset="352"/g, 'stroke-dashoffset="0"');
}

export function conceptVideoId(conceptId: string): string {
  return `vid-c-${conceptId}`;
}

export const CONCEPT_VIDEOS: MicroVideoItem[] = ACADEMY_CONCEPTS.map(buildConceptVideo);
