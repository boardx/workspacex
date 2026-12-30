import { people, rooms } from "./home-model";

export type Mode = "team" | "personal";
export type Layout = { preset: number; quiet: boolean; lowPower: boolean; signals: boolean; showGame: boolean };
export const defaults: Record<Mode, Layout> = {
  team: { preset: 0, quiet: false, lowPower: false, signals: true, showGame: true },
  personal: { preset: 1, quiet: true, lowPower: false, signals: true, showGame: true },
};
export const blueprints = [
  { name: "创新工坊", use: "共创与评审", detail: "共用长桌与白板，适合多人对比方案。" },
  { name: "森林书屋", use: "专注与阅读", detail: "围合的阅读角让你安静核对证据。" },
  { name: "海岸实验室", use: "试验与展示", detail: "在开放的试验台上验证假设，带到露台复盘。" },
] as const;
export function applyLayout(settings: Record<Mode, Layout>, mode: Mode, next: Layout) {
  return { ...settings, [mode]: { ...next } };
}
export type Mission = {
  messages: string[];
  evidence: string;
  decision: string;
  analysis: "" | "single" | "pair" | "human";
  assignee: string;
};
export function emptyMission(): Mission {
  return { messages: [], evidence: "", decision: "", analysis: "", assignee: "" };
}
export function flags(m: Mission) {
  return [!!m.evidence, !!m.decision, !!m.analysis, !!m.assignee];
}
export function level(m: Mission) {
  return flags(m).filter(Boolean).length;
}
export const milestones = ["找到证据", "选定方案", "核对风险", "交接验证"] as const;
export const awards = ["待播种", "破土", "舒展", "含苞", "开花"] as const;
export const missions = [
  {
    title: "让白板轻松过弯",
    note: "同一人直行时没有停顿，转角在哪里卡住？",
    verify: "比较转角净宽和轮架进深，先排除几何干涉。",
    counter: "直行不停不能证明推力合适。试推时仍要单独测量起推力。",
    next: "在真实转角试推样板，记录推力和稳定性。",
  },
  {
    title: "划清客服试点范围",
    note: "哪些工单属于第一批试点？",
    verify: "把范围与会议承诺逐条对齐，明确两周试点的分母。",
    counter: "若同时纳入所有客服渠道，来件结构的差异会影响前后比较。",
    next: "核对工单基线和两周后的重复分派率。",
  },
  {
    title: "找回被打断的工作",
    note: "访谈里谁提到了找不到上次的决定？",
    verify: "把访谈原话和行为观察分开，找出恢复工作的第一个动作。",
    counter: "六份访谈只代表这组受访者。还缺少一次实际中断后的行为观察。",
    next: "跟踪下次任务中断，记录找回最后决定所需的操作。",
  },
] as const;
export const initialBudget = 6;
export function costOf(kind: Mission["analysis"]) {
  return kind === "pair" ? 2 : kind === "single" ? 1 : 0;
}
export function prepareReview(m: Mission, kind: Mission["analysis"], left: number) {
  const cost = costOf(kind);
  if (!m.evidence || !m.decision || !kind || cost > left || m.analysis) return null;
  return { mission: { ...m, analysis: kind }, left: left - cost };
}
export function recordContribution(m: Mission, key: "decision" | "evidence", text: string) {
  if (!text.trim() || text === m[key]) return m;
  return { ...m, [key]: text, analysis: "" as const, assignee: "" };
}
export function handOver(m: Mission, name: string) {
  return m.evidence && m.decision && m.analysis && name.trim() ? { ...m, assignee: name } : m;
}
export function brief(i: number, m: Mission) {
  const project = missions[i]!;
  return [
    rooms[i]!.name + " · " + project.title,
    "证据　" + m.evidence,
    "方案　" + m.decision,
    ...(m.analysis === "human" ? [] : ["整理 AI　" + project.verify]),
    ...(m.analysis === "pair" ? ["复核 AI　" + project.counter] : ["人工复核　" + project.counter]),
    "负责人　" + m.assignee,
    "下一步　" + project.next,
    "WorkSpaceX · 本地演示记录，未发送给他人。",
  ].join("\n\n");
}
export const choices = (zone: number) => rooms[zone]!.members.map((id) => people[id]![0]);
export type Tool = "spaces" | "chat" | "meet" | "notifications" | "quest" | "ai" | "assign" | "complete";
export const stages: Tool[] = ["chat", "meet", "ai", "assign"];
export function nextAction(m: Mission): Tool {
  return stages[flags(m).indexOf(false)] ?? "complete";
}
export const regionUpdates = [
  { name: "苏晴", action: "对比两条访谈线索", target: "chat" },
  { name: "周宁", action: "邀请你参加试点评审", target: "meet" },
  { name: "研究 AI", action: "请核对研究样本", target: "quest" },
] as const;
