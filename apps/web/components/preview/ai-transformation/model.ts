// Preview fixtures and transitions. These are not production permissions or API DTOs.
export const people = {
  fde: { name: "沈知远", title: "FDE", duty: "驻场跟岗、结对构建、交客户复验" },
  advisor: { name: "周岑", title: "项目顾问", duty: "组织试验、发起评审" },
  business: { name: "林夏", title: "客户业务", duty: "范围、业务签认与验收" },
  it: { name: "陈越", title: "客户 IT", duty: "技术签认、灰度与回退" },
  ops: { name: "方晴", title: "客户运营", duty: "岗位演练、接管与复盘" },
} as const;
export type Role = keyof typeof people;
export const roles = Object.keys(people) as Role[];
export function roleFor(input?: string): Role {
  return roles.find(r => r === input) ?? "fde";
}
const states = ["default", "loading", "empty", "invalid", "unavailable", "forbidden", "success"] as const;
export type PreviewState = typeof states[number];
export const previewState = (raw?: string) => states.find(s => s === raw) ?? "default";

export const steps = ["发现", "设计", "试验", "评审", "上线", "运营"] as const;
export type Scene = {
  id: string; name: string; owner: string; problem: string; boundary: string; step: number;
  next: string; source: string; hold?: boolean;
};
export const liveScene: Scene = {
  id: "search", name: "维修知识检索", owner: "方晴", step: 5, next: "复盘 30 天使用情况",
  problem: "维修工程师要跨三个目录查找机型和故障处理方法。", boundary: "只检索已核准的手册，未匹配机型转交值班主管。",
  source: "运营月报 v1 · 独立运行 30 天",
};
export const discovery: Scene[] = [
  { id: "dispatch", name: "工单智能分派", owner: "徐宁", step: 2, next: "复核 6 条错分样本",
    problem: "跨部门工单需要重复转派。", boundary: "只在影子环境给出队列建议，不自动转派。",
    source: "历史工单回放 v2 · 94 / 100 条匹配" },
  { id: "refund", name: "退款例外判断", owner: "林夏", step: 1, next: "补充争议处理规则", hold: true,
    problem: "不同地区存在退款例外，一线查证耗时。", boundary: "禁止 AI 裁定金额，继续由主管逐笔审批。",
    source: "流程走查纪要 v1 · 缺少争议样本" },
];
export type Review = {
  revision: number; limit: number; change: string;
  votes: Partial<Record<"business" | "it", "approved" | "returned">>;
  reason: string;
};
export type Phase = "ready" | "waiting" | "returned" | "authorized" | "started" | "paused" | "reverted" | "taken" | "accepted";
export type Action = "submit" | "approve" | "return" | "start" | "pause" | "rollback" | "takeover" | "accept";
export type TimelineEntry = { actor: Role; message: string };
export type Pilot = { phase: Phase; history: Review[]; log: TimelineEntry[] };
export const initialPilot: Pilot = {
  phase: "ready", history: [],
  log: [{ actor: "business", message: "确认试点报告 v2，建议进入限定放行评审。" },
    { actor: "ops", message: "已复核 20 件工单，4 件例外均由人工结清。" }],
};
export const verbs: Record<Action, string> = {
  submit: "发起放行评审", approve: "同意放行", return: "退回修改", start: "登记灰度启动",
  pause: "暂停灰度", rollback: "回退至人工", takeover: "确认接管", accept: "验收该场景",
};
export const phaseLabel: Record<Phase,string> = {
  ready: "待发起评审", waiting: "等待联合签认", returned: "已退回", authorized: "已授权，待执行",
  started: "灰度运行中", paused: "灰度已暂停", reverted: "已回退人工", taken: "已接管，待验收", accepted: "已验收运营",
};
export function responsible(p: Pilot): Role[] {
  switch (p.phase) {
    case "ready": case "returned": return ["advisor"];
    case "waiting": {
      const review = p.history.at(-1);
      return (["business", "it"] as const).filter(r => !review?.votes[r]);
    }
    case "authorized": case "paused": return ["it"];
    case "started": case "accepted": return ["ops"];
    case "taken": return ["business"];
    case "reverted": return [];
  }
}
export function permitted(p: Pilot, role: Role): Action[] {
  if (role === "it" && (p.phase === "started" || p.phase === "taken")) return ["pause"];
  if (!responsible(p).includes(role)) return [];
  switch (p.phase) {
    case "ready": case "returned": return ["submit"];
    case "waiting": return ["approve", "return"];
    case "authorized": return ["start"];
    case "started": return ["takeover"];
    case "paused": return ["rollback"];
    case "taken": return ["accept"];
    default: return [];
  }
}
export function transition(p: Pilot, role: Role, action: Action, input: string, limit: number): Pilot {
  if (!permitted(p, role).includes(action)) return p;
  const history = [...p.history];
  const note = input.trim();
  let phase: Phase;
  if (action === "submit") {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (p.phase === "returned" && !note)) return p;
    history.push({ revision: history.length + 1, limit, change: note, votes: {}, reason: "" });
    phase = "waiting";
  } else if (action === "approve" || action === "return") {
    const current = history.at(-1);
    if (!current || (role !== "it" && role !== "business") || (action === "return" && !note)) return p;
    const votes: Review["votes"] = { ...current.votes, [role]: action === "approve" ? "approved" : "returned" };
    history[history.length - 1] = { ...current, votes, reason: action === "return" ? note : "" };
    phase = action === "return" ? "returned" : votes.it && votes.business ? "authorized" : "waiting";
  } else {
    if (!note) return p;
    phase = ({ start: "started", pause: "paused", rollback: "reverted", takeover: "taken", accept: "accepted" } as const)[action];
  }
  const version = history.at(-1)?.revision;
  const message = verbs[action] + " · v" + version + (note ? " ｜ " + note : "");
  return { phase, history, log: [{ actor: role, message }, ...p.log] };
}
export function pilotScene(p: Pilot): Scene {
  const stage = p.phase === "accepted" ? 5 : ["started", "paused", "taken", "reverted"].includes(p.phase) ? 4 : 3;
  return {
    id: "reply", name: "售后回复草拟", owner: people.business.name, step: stage, next: phaseLabel[p.phase],
    problem: "客服反复查政策、写回复。目标是把单件处理中位时长从 12 分钟降至 9 分钟以内。",
    boundary: "AI 检索政策并草拟，人工逐单审核和发送。退款、缺政策一律转人工。",
    source: "试点报告 v2 · 工单样本 20 件", hold: ["paused", "reverted", "returned"].includes(p.phase),
  };
}
export const mainProject = {
  client: "海岚精工", title: "售后服务 AI 转型", plan: "客户体验提升计划", goal: "缩短工单处理时间，保留人工复核与发送权。",
};
export type Charter = typeof mainProject & {
  id: string; state: "draft" | "invited" | "active"; scope: string; scenes: Scene[];
};
export const operational = { eligible: 1200, used: 900, minutes: 3, rate: 100, model: 600, service: 900, setup: 1200 };
export function estimate(uses: number, minutes: number) {
  const hours = uses * minutes / 60;
  const costs = operational.model + operational.service + operational.setup;
  return { hours, costs, net: hours * operational.rate - costs };
}
