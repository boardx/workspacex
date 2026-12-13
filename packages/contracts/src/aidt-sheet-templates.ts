import type { operations } from "./canvas";

type CanvasTemplate = (typeof operations.listTemplates.out)["_output"]["templates"][number];
export type AidtSheetTemplate = Pick<CanvasTemplate,
  "key" | "displayName" | "title" | "footer" | "version" | "gridCols" | "gridRows" | "sections" | "size"
>;
type Section = AidtSheetTemplate["sections"][number];

type Field = readonly [
  key: string, label: string, col: number, row: number, width: number, height: number,
  type?: Section["type"],
];

// Blank layouts transcribed from the AIDT 6-step workshop UI confirmation draft 002. Coordinates
// are on the platform designer's 1-based 12 × 8 grid. Group, revision, and field values belong to
// each generated output and are never stored in the template library.
const sheets = {
  "1-1": ["问题方向卡", "Problem Direction", [
    ["people", "目标用户", 1, 1, 4, 5], ["scene", "具体场景", 5, 1, 4, 5], ["initial", "遇到的问题", 9, 1, 4, 5],
    ["why_worth_studying", "为什么值得研究", 1, 6, 4, 3], ["source_uncertainty", "仍需了解什么", 5, 6, 8, 3],
  ]],
  "2-1": ["访谈提纲", "Interview Guide", [
    ["primary", "主要问题", 1, 1, 6, 8], ["secondary", "扩展问题", 7, 1, 6, 8],
  ]],
  "2-2": ["人物发现卡", "Participant Discovery", [
    ["photo", "现场照片或情境图", 1, 1, 5, 8], ["quote", "学生选出的一句原话", 6, 1, 7, 4],
    ["scene", "当时发生了什么", 6, 5, 7, 2], ["behavior", "观察到的行为", 6, 7, 7, 2],
  ]],
  "3-1": ["用户画像卡", "Persona", [
    ["name", "姓名", 1, 1, 2, 2, "短文本"], ["gender", "性别", 3, 1, 1, 2, "短文本"],
    ["age", "年龄", 4, 1, 1, 2, "短文本"], ["position", "职位", 5, 1, 2, 2, "短文本"],
    ["industry", "行业", 7, 1, 2, 2, "短文本"], ["region", "区域", 9, 1, 1, 2, "短文本"],
    ["education", "教育水平", 10, 1, 1, 2, "短文本"], ["family", "家庭情况", 11, 1, 1, 2, "短文本"],
    ["income", "收入水平", 12, 1, 1, 2, "短文本"],
    ["description", "用户描述", 1, 3, 4, 3, "便利贴列表"], ["goals", "目标和需求", 5, 3, 4, 3, "便利贴列表"],
    ["behaviors", "行为与偏好", 9, 3, 4, 3, "便利贴列表"], ["pains", "痛点和挑战", 1, 6, 4, 3, "便利贴列表"],
    ["motivations", "动机", 5, 6, 4, 3, "便利贴列表"], ["influences", "影响因素", 9, 6, 4, 3, "便利贴列表"],
  ]],
  "3-2": ["HMW 问题定义卡", "How Might We Question Card", [
    ["user", "目标用户 / 对象", 1, 1, 12, 2], ["scene", "具体场景 / 关键时刻", 1, 3, 12, 2],
    ["pain", "核心痛点 / 阻碍", 1, 5, 12, 2], ["outcome", "期望结果 / 创造价值", 1, 7, 12, 2],
  ]],
  "4-1": ["点子描述单", "Idea Concept Card", [
    ["sketch", "贴纸照片或草图", 1, 1, 8, 6], ["pitch", "一句话点子", 9, 1, 4, 2],
    ["journey", "用户会怎样使用", 9, 3, 4, 4], ["fit", "如何回应本轮 HMW", 1, 7, 4, 2],
    ["experiment", "最想验证什么", 5, 7, 8, 2],
  ]],
  "5-1": ["原型展示板", "Prototype Board", [
    ["purpose", "原型用途", 1, 1, 12, 2], ["images", "展示图", 1, 3, 12, 6],
  ]],
  "6-1": ["测试问题清单", "Test Checklist", [
    ["goal", "本轮唯一测试目标", 1, 1, 12, 2], ["prototype", "使用的原型版本", 1, 3, 5, 1],
    ["tasks", "要请参与者做什么", 1, 4, 5, 3], ["questions", "要问的问题", 6, 3, 7, 6],
    ["observation", "现场观察重点", 1, 7, 5, 2],
  ]],
  "6-2": ["四格反馈表", "Feedback Capture Grid", [
    ["positive", "＋ 有效的地方", 1, 1, 6, 4], ["negative", "− 不顺的地方", 7, 1, 6, 4],
    ["question", "？ 疑问", 1, 5, 6, 4], ["idea", "✦ 新点子", 7, 5, 6, 4],
  ]],
  "6-3": ["迭代记录卡", "Iteration Record", [
    ["evidence", "测试发现与证据", 1, 1, 12, 2], ["now", "这轮先改什么", 1, 3, 6, 4],
    ["later", "后续再做什么", 7, 3, 6, 4], ["next", "下一轮要验证什么", 1, 7, 12, 2],
  ]],
} as const satisfies Record<string, readonly [string, string, readonly Field[]]>;

export type AidtSheetCode = keyof typeof sheets;
export const AIDT_SHEET_CODES = Object.keys(sheets) as AidtSheetCode[];
export const AIDT_SHEET_SUBTITLES = Object.fromEntries(
  AIDT_SHEET_CODES.map(code => [code, sheets[code][1]]),
) as Record<AidtSheetCode, string>;

export function defaultAidtSheetTemplate(code: AidtSheetCode): AidtSheetTemplate {
  const [title, , fields] = sheets[code];
  const sections = (fields as readonly Field[]).map(([key, name, col, row, w, h, type = "长文本"], order): Section => ({
    sectionId: key, key, name, order, type, required: false, capacity: type === "便利贴列表" ? 6 : null,
    layout: { col, row, w, h, cols: type === "便利贴列表" ? 3 : 1, max: type === "便利贴列表" ? 6 : 1, tone: 0, overflow: "缩小字号" },
  }));
  return { key: `aidt-sheet-${code}`, title, displayName: title, version: 1, size: code === "3-1" ? "A1" : "A4",
    gridCols: 12, gridRows: 8, footer: `WorkspaceX · AIDT · ${code}`, sections };
}
