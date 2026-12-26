import { z } from "zod";

const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const label = z.string().trim().min(1).max(120);
export const uiPlanSchema = z.object({
  title: label, subtitle: z.string().max(240), accent: color, layout: z.enum(["mobile", "desktop"]),
  sections: z.array(z.object({ title: label, body: z.string().max(240) }).strict()).min(1).max(6),
  cta: label,
}).strict();
export type UiPlan = z.infer<typeof uiPlanSchema>;

function vector(min: number, max: number) {
  const value = z.number().finite().min(min).max(max);
  return z.tuple([value, value, value]);
}
const partSchema = z.object({
  shape: z.enum(["box", "cylinder", "cone", "sphere", "torus"]),
  size: vector(0.01, 50), position: vector(-50, 50), rotation: vector(-360, 360).optional(), color,
}).strict();
export const partsSchema = z.array(partSchema).min(1).max(48);
export type Part = z.infer<typeof partSchema>;

// The template route is entirely deterministic. It has no provider or network access.
function palette(prompt: string, fallback: string) {
  return prompt.match(/#[a-f0-9]{6}\b/i)?.[0] ??
    ([
      [/绿|green/i, "#148162"], [/橙|orange/i, "#de6528"], [/红|red\b/i, "#c24048"],
      [/紫|purple|violet/i, "#7554c8"], [/黄|yellow/i, "#c59320"], [/蓝|blue/i, "#2862bf"],
      [/黑|black/i, "#243040"], [/粉|pink/i, "#d05f8e"], [/白|white/i, "#e8eef5"],
      [/木|wood/i, "#bb845b"],
    ] as const).find(([pattern]) => pattern.test(prompt))?.[1] ?? fallback;
}

export function layoutTemplate(prompt: string, en: boolean, previous?: UiPlan): UiPlan {
  const layout = /桌面|网页|后台|大屏|dashboard|desktop|web/i.test(prompt) ? "desktop"
    : /手机|移动|小程序|app|mobile/i.test(prompt) ? "mobile" : previous?.layout ?? "mobile";
  const accent = palette(prompt, previous?.accent ?? "#225bc5");
  const [subject, ...details] = prompt.split(/[，,。；;、\n]/).map(x => x.trim()).filter(item =>
    item && !/^(?:#[a-f0-9]{6}|[绿橙红紫黄蓝黑粉白]色?(?:主题|风格)?|red|green|orange|purple|yellow|blue|black|pink|white|手机端?|移动端?|桌面端?|mobile|desktop)$/i.test(item));
  const title = (subject?.replace(/^(请)?(帮我)?(生成|设计|制作|画)(一个|一款|一张)?/, "") || prompt).slice(0, 48);
  const local = (zh: string, english: string) => en ? english : zh;
  const booking = /预约|预订|报名|book(ing)?|reservation/i.test(prompt);
  const study = /学习|课|教育|教研|培训|learn|course/i.test(prompt);
  const shop = /商城|购物|商店|商品|shop|store/i.test(prompt);
  const defaults = booking
    ? [local("可选日期", "Choose a date"), local("时间段", "Available times"), local("联系信息", "Contact")]
    : study ? [local("我的课程", "My courses"), local("今日任务", "Today"), local("学习进度", "Progress")]
    : shop ? [local("商品分类", "Categories"), local("热门推荐", "Featured"), local("购物车", "Cart")]
    : [local("概览", "Overview"), local("常用功能", "Shortcuts"), local("我的记录", "History")];
  const labels = details.length ? details.slice(0, 5) : defaults;
  const sections = labels.map(item => ({
    title: item.slice(0, 60),
    body: /日期|date/i.test(item) ? local("12 月 27 日", "Dec 27")
      : /时间|安排|time|schedule/i.test(item) ? "09:00 – 10:00"
      : /联系|contact/i.test(item) ? local("填写姓名和手机号", "Enter name and phone")
      : /确认|confirm/i.test(item) ? local("核对预约信息", "Review booking details")
      : /进度|progress/i.test(item) ? "3 / 7"
      : /任务|today/i.test(item) ? local("继续上次学习", "Resume course")
      : local("查看", "Explore ") + item.slice(0, 64),
  }));
  const subtitle = booking ? local("选择日期和时间，确认预约信息", "Choose a date and time to book")
    : study ? local("查看课程与学习进度", "Your courses and progress")
    : shop ? local("浏览商品与推荐", "Browse products and picks") : labels.slice(0, 3).join(" · ").slice(0, 100);
  const cta = booking ? local("确认预约", "Book now") : shop ? local("去结算", "Checkout") :
    study ? local("开始学习", "Start learning") : local("开始使用", "Get started");
  return previous
    ? { ...previous, accent, layout,
      sections: /新增|添加|增加|add\b/i.test(prompt)
        ? [...previous.sections.slice(0, 4), { title, body: details.join(" · ").slice(0, 120) }] : previous.sections }
    : { title, accent, layout, subtitle, sections, cta };
}

export function modelTemplate(prompt: string, previous?: Part[]): Part[] {
  const accent = palette(prompt, previous?.[0]?.color ?? "#3670ae");
  const dark = "#243443", light = "#e1e6ed";
  const parts: Part[] = [];
  const add = (shape: Part["shape"], size: Part["size"], position: Part["position"], tint = accent,
    rotation?: Part["rotation"]) => parts.push({ shape, size, position, color: tint, rotation });
  const rgb = (s: string) => palette(s, accent);
  if (previous && /换|改|加|增|减|更|调整|change|add|make|resize/i.test(prompt)) {
    const scale = /高|tall/i.test(prompt) ? 1.18 : /矮|short/i.test(prompt) ? 0.8 : 1;
    for (const item of previous) {
      const [w, h, d] = item.size;
      const [x, y, z] = item.position;
      add(item.shape, [w, Math.max(0.01, Math.min(50, h * scale)), d], [x, Math.min(50, Math.max(-50, y * scale)), z],
        item.color === previous[0]?.color ? accent : item.color, item.rotation);
    }
    if (/把手|手柄|handle/i.test(prompt) && parts.length < 48) add("torus", [1.2, 1.3, 0.24], [1.1, 0, 0]);
  } else if (/椅|凳|桌|chair|stool|desk|table/i.test(prompt) && !/灯|lamp/i.test(prompt)) {
    const chair = /椅|chair/i.test(prompt), width = chair ? 2.2 : 3.6;
    add("box", [width, 0.24, 2], [0, 0, 0]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) add("cylinder", [0.18, 1.8, 0.18], [x * (width / 2 - 0.2), -1, z * 0.8], dark);
    if (chair) add("box", [width, 1.85, 0.2], [0, 1, -0.94], accent, [-7, 0, 0]);
  } else if (/杯|瓶|壶|bottle|mug|cup/i.test(prompt)) {
    add("cylinder", [1.8, 2.5, 1.8], [0, 0, 0]);
    add("cylinder", [1.67, 0.06, 1.67], [0, 1.25, 0], dark);
    if (/瓶|bottle/i.test(prompt)) add("cylinder", [1.2, 0.4, 1.2], [0, 1.47, 0], light);
    else add("torus", [1.25, 1.5, 0.24], [1.02, 0, 0]);
  } else if (/灯|lamp/i.test(prompt)) {
    add("cylinder", [1.7, 0.16, 1.7], [0, -1.5, 0]);
    add("cylinder", [0.13, 2.55, 0.13], [0, -0.2, 0], dark);
    add("cone", [2.1, 1.25, 2.1], [0, 1.15, 0]);
    add("sphere", [0.63, 0.63, 0.63], [0, 0.5, 0], "#ffdf91");
  } else if (/盒|箱|柜|收纳|box|cabinet/i.test(prompt)) {
    add("box", [3, 1.85, 2], [0, 0, 0]);
    add("box", [3.15, 0.18, 2.15], [0, 1, 0], light);
    add("box", [0.85, 0.18, 0.25], [0, 0.44, 1.08], dark);
  } else if (/球|圆柱|圆锥|圆环|方块|立方|sphere|cube|torus|cylinder|cone/i.test(prompt)) {
    prompt.split(/[,，、;；+和]/).slice(0, 12).forEach((fragment, i) => {
      const shape = /球|sphere/i.test(fragment) ? "sphere" : /柱|cylinder/i.test(fragment) ? "cylinder"
        : /锥|cone/i.test(fragment) ? "cone" : /环|torus/i.test(fragment) ? "torus" : "box";
      add(shape, [1.45, 1.45, shape === "torus" ? 0.26 : 1.45], [i * 1.8, 0, 0], rgb(fragment));
    });
  } else {
    // Default physical template: a freestanding service terminal.
    add("box", [2.5, 2, 0.46], [0, 0.68, 0]);
    add("box", [2.2, 1.55, 0.05], [0, 0.75, 0.24], dark);
    add("box", [1.8, 0.15, 0.04], [0, 1.18, 0.27], light);
    add("box", [0.95, 0.36, 0.04], [0, 0.51, 0.27]);
    add("box", [0.42, 1.7, 0.35], [0, -0.85, -0.1], dark);
    add("box", [2.2, 0.16, 1.4], [0, -1.68, 0], light);
  }
  return parts;
}
