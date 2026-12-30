export const stages = ["共情", "定义", "构思", "原型", "测试"] as const;
export const stagesForStep = [0, 0, 1, 1, 1, 2, 3, 4, 4, 4, 4] as const;
export const startOf = [0, 2, 5, 6, 7] as const;
export const spaces = ["访谈角", "洞察墙", "共创桌", "试验区"] as const;
export const zoneStep = [0, 1, 2, 3, 3] as const;
export const team = [
  {
    name: "林夏",
    job: "设计师 · 你",
    image: "/avatars/digital-humans/dh-46-customer-support-operations-specialist.webp",
  },
  { name: "陈默", job: "产品工程师", image: "/avatars/digital-humans/dh-12-lean-kaizen-expert.webp" },
  { name: "苏晴", job: "用户研究员", image: "/avatars/digital-humans/dh-06-customer-success-specialist.webp" },
  { name: "Alex", job: "受访教师", image: "/avatars/digital-humans/dh-05-sales-representative.webp" },
] as const;
export const signals = ["一个人推时感觉很重", "白板在拐角处停住了", "需要第二个人来帮忙"];
export const questions = ["怎样让一人顺利通过转角？", "怎样减轻推行时的负担？"];
export const ideas = ["扩大转角净宽", "缩短轮架进深", "减轻板体重量"] as const;
export const inputs = [
  { key: "width", name: "转角净宽", min: 135, max: 185, unit: "cm", step: 5, proposed: 165 },
  { key: "depth", name: "轮架进深", min: 30, max: 60, unit: "cm", step: 5, proposed: 35 },
  { key: "mass", name: "板体重量", min: 12, max: 26, unit: "kg", step: 1, proposed: 16 },
] as const;
export type Geometry = { width: number; depth: number; mass: number };
export const base: Geometry = { width: 145, depth: 55, mass: 22 };
export function testTurn(d: Geometry) {
  // Only a centred, in-place quarter turn in a square with 5 cm clearance each side.
  const need = Math.hypot(130, d.depth) + 10;
  const gap = d.width - need;
  // At the first contact, 130 cos(theta) + depth sin(theta) = width - 10.
  const critical = Math.atan2(d.depth, 130);
  const stop = gap >= 0 ? Math.PI / 2 : Math.max(0, critical - Math.acos((d.width - 10) / (need - 10)));
  return { need, gap, ok: gap >= 0, stop };
}
export type Session = {
  step: number;
  signal: number;
  note: string;
  shareExtra: boolean;
  question: number;
  idea: number;
  spec: Geometry;
  owner: number;
  attempts: Geometry[];
};
export function initialSession(): Session {
  return {
    step: 0,
    signal: 1,
    note: "",
    shareExtra: true,
    question: 0,
    idea: 0,
    spec: { ...base, width: 165 },
    owner: 1,
    attempts: [],
  };
}
export function observation(s: Session) {
  return s.note.trim() || signals[s.signal]!;
}
export const nextActions = [
  "邀请队友核对",
  "带到洞察墙",
  "请 AI 整理证据",
  "交给复核 AI",
  "进入共创桌",
  "制作模型",
  "带到试验区",
  "试推一次",
  "整理交接单",
  "确认交给队友",
  "导出工作记录",
];
export const heads = [
  "怎样让一个人轻松移动白板？",
  "队友看到了什么？",
  "我们要解决什么问题？",
  "哪些证据支持这个问题？",
  "换一个 AI 检查反例",
  "先试哪个想法？",
  "做一个可比较的模型",
  "它能通过转角吗？",
  "对照两次试推",
  "谁来复核这个方案？",
  "工作已交接",
];
export const atWork = [
  "人与人",
  "人与人",
  "人与 AI",
  "人与 AI",
  "AI 与 AI",
  "人与人",
  "人与 AI",
  "人与 AI",
  "人与 AI",
  "人与人",
  "人与人",
];
export const sourceIds = (s: Session) => (s.shareExtra ? "E02 · E04" : "E02");
export const testResult = (d: Geometry) => {
  const t = testTurn(d);
  return t.ok ? "余量 " + t.gap.toFixed(1) + " cm" : "还差 " + Math.abs(t.gap).toFixed(1) + " cm";
};
export function agentSummary(s: Session) {
  if (s.question === 1) return "E02 记下了一次停顿，没有测量推力。不能从停顿推断白板太重。";
  return "E02 把停顿定位在转角。可以先比较两种转角宽度，保持板体不变。";
}
export function review(s: Session) {
  if (!s.shareExtra) return "没有直行对照，无法排除轮组阻力。建议补充直行观察 E04。";
  if (s.question === 1) return "E04 中直行没有停顿。仍可能费力，需要另外测推力。几何试推无法验证人的用力感。";
  return "E04 显示同一人推同一块板直行时没有停顿。转弯空间值得先测，重量的影响仍未排除。";
}
export function selectIdea(s: Session, idea: number): Session {
  const item = inputs[idea]!;
  return { ...s, idea, spec: { ...base, [item.key]: item.proposed } };
}
export function next(s: Session): Session {
  if (s.step >= 10) return s;
  return { ...s, step: s.step + 1, attempts: s.step === 7 ? [...s.attempts, { ...s.spec }] : s.attempts };
}
export function describe(s: Session) {
  const i = inputs[s.idea]!;
  return ideas[s.idea] + " · " + s.spec[i.key] + " " + i.unit;
}
export function handoff(s: Session) {
  const t = testTurn(s.spec);
  return [
    "07 号移动白板 · 模拟交接单",
    "问题　" + questions[s.question],
    "证据　" + sourceIds(s) + " · " + review(s),
    "模型　" + describe(s),
    "对照　原方案" + testResult(base) + "，当前方案" + testResult(s.spec) + "。",
    "结论　" + (t.ok ? "模型有足够的原地转向空间，等待实物复核。" : "模型转向空间不足，退回修改并复测。"),
    "复核人　" + team[s.owner]!.name + " · 下次工作坊前",
    "下一步　" +
      (s.question === 1
        ? "先测起推力和持续推力，再比较转角差异。"
        : s.idea === 1
          ? "另行检查轮架稳定性，再做受控实物试验。"
          : "用实体样板验证净宽、推力和现场安全。"),
    "边界　虚构观察，板宽 130 cm，按矩形原地旋转、两侧各 5 cm 估算。不能用于现场放行。",
  ];
}
export function flow(s: Session, index: number) {
  const human = team[s.owner]!.name;
  const rows = [
    ["Alex → 你", "访谈角", "E03 · 个人访谈", "未介入"],
    ["你 → 苏晴、陈默", "访谈角", "观察 · " + observation(s), "等待授权"],
    ["苏晴 → 你", "访谈角 → 洞察墙", "待核问题 · " + questions[s.question], "等待授权"],
    ["你 → 整理 AI", "洞察墙", sourceIds(s) + " · 脱敏记录", "生成证据摘要"],
    ["整理 AI → 复核 AI", "洞察墙", sourceIds(s) + " · 独立复核", "核对反例，交人判断"],
    ["你、陈默、苏晴", "洞察墙 → 共创桌", ideas[s.idea], "只提供建议"],
    ["你 → 模型助手", "共创桌 → 试验区", describe(s), "仅检查几何条件"],
    ["你 → 模型助手", "试验区", "同一白板 · 两组条件", "等待试推"],
    ["模型助手 → 你", "试验区", testResult(s.spec), "报告差异，停止执行"],
    ["你 → " + human, "试验区", "限团队的交接单草稿", "无执行权限"],
    [human + " → 你", "试验区 → 项目记录", "接收试验 · " + describe(s), "已结束"],
  ];
  return rows[index]!;
}
