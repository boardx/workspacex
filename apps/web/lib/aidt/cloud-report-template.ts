import templates from "../../../aidt-studio/public/assets/aidt-report-templates.json";
import type { CloudWorkshop } from "./cloud-aidt-store";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function field(ws: CloudWorkshop, step: number, key: string): string {
  const value = text(ws.steps[step]?.fields?.[key]);
  if (key === "一句话点子" || key === "展示图说明") {
    const split = value.search(/[：:]/u);
    if (split >= 0) {
      const title = value.slice(0, split).trim();
      if (title === value.slice(split + 1).trim()) return title;
    }
  }
  return value;
}

function edition(ws: CloudWorkshop, en: boolean, version: string): string {
  const date = new Date(version);
  const utc = (Number.isNaN(date.valueOf()) ? new Date() : date).toISOString().slice(0, 19).replace("T", " ");
  const team = text(ws.teamName).replace(/[\r\n]/g, " ");
  const parts = [team, `${en ? "Report version" : "报告版本"} ${utc} UTC`];
  const prototype = ws.steps[4];
  const selected = prototype?.prototypeGallery?.find(item =>
    typeof item.id === "string" && item.id === prototype.selectedPrototypeId);
  if (selected && Number.isSafeInteger(selected.version) && selected.version >= 0) {
    parts.push(`${en ? "Prototype" : "原型"} V${selected.version}`);
  }
  const confirmed = ws.steps.slice(0, 6).filter(step => step.confirmed).length;
  parts.push(`${en ? "Confirmed design activities" : "已确认设计环节"} ${confirmed} / 6`);
  return parts.filter(Boolean).join(" · ");
}

function testing(ws: CloudWorkshop, en: boolean): string {
  const grid = ws.steps[5]?.feedbackGrid;
  const lines: string[] = [];
  const labels = en ? ["What worked", "Friction points", "Questions", "New ideas"] : ["有效亮点", "操作卡点", "用户疑问", "新点子"];
  (["positive", "negative", "question", "newIdea"] as const).forEach((key, index) => {
    const value = text(grid?.[key]);
    if (value) lines.push(`- ${labels[index]} · ${value}`);
  });
  if (!lines.length) {
    const feedback = field(ws, 5, "现场反馈") || field(ws, 5, "测试发现");
    if (feedback) lines.push(`- ${en ? "Feedback" : "现场反馈"} · ${feedback}`);
  }
  for (const [key, label] of [
    ["测试计时", "Timing"], ["本轮改进", "Proposed improvement"], ["迭代分工", "Iteration plan"],
  ] as const) {
    const value = field(ws, 5, key) || (key === "本轮改进" ? field(ws, 5, "优先改进项") : "");
    for (const line of value.split(/\r?\n/)) {
      if (line.trim()) lines.push(`- ${en ? label : key} · ${line}`);
    }
  }
  const goal = field(ws, 5, "测试目标");
  if (goal) lines.push(`- ${en ? "Retest against" : "复测目标"} · ${goal}`);
  return lines.join("\n") || (en ? "TBD" : "待补");
}

// The desktop and web reports share the prose. Only explicitly recorded
// evidence belongs in the appendix, never raw transcripts or process drafts.
function appendix(ws: CloudWorkshop, en: boolean): string {
  const lines: string[] = [];
  const interviews = ws.steps[1]?.interviews ?? [];
  for (const interview of interviews) {
    const quote = text(interview.selectedQuote);
    const observation = text(interview.behavior) || text(interview.context);
    if (!quote && !observation) continue;
    const name = text(interview.interviewee);
    if (interviews.length === 1 && name === field(ws, 1, "访谈对象") &&
      (!quote || quote === field(ws, 1, "一句原话")) &&
      (!observation || observation === field(ws, 1, "观察到的行为") || observation === field(ws, 1, "当时情境"))) continue;
    lines.push(`- ${en ? "Interviewee" : "受访者"} · ${name || (en ? "TBD" : "待补")}`);
    if (quote) lines.push(`  - ${en ? "Quote" : "一句原话"} · ${quote}`);
    if (observation) lines.push(`  - ${en ? "Observation" : "观察到的行为"} · ${observation}`);
  }
  const facts = ws.report.facts ?? {};
  for (const key of Object.keys(facts).sort()) {
    if (["2.1", "2.2", "4.6", "5.2"].includes(key)) continue;
    const value = text(facts[key]);
    if (value) lines.push(`- ${key} · ${value}`);
  }
  return lines.length ? `\n\n## ${en ? "Additional evidence" : "补充资料"}\n\n${lines.join("\n")}` : "";
}

export function renderCloudReport(ws: CloudWorkshop, version: string): string {
  const en = ws.engine?.lang?.toLowerCase().startsWith("en") ?? false;
  const tbd = en ? "TBD" : "待补";
  const get = (step: number, key: string) => field(ws, step, key) || tbd;
  const facts = ws.report.facts ?? {};
  const fact = (key: string) => text(facts[key]) || tbd;
  const title = (text(ws.title) || (en ? "Design Thinking Workshop" : "设计思维工作坊")).replace(/[\r\n]/g, " ");
  const team = ws.teamName ?? "";
  const members = ws.members ?? "";
  const goal = get(5, "测试目标");
  const desired = field(ws, 2, "期望结果");
  const placeholder = ["", "3步内轻松完成目标并获得安心感", "Finish the task within 3 clear steps with confidence"].includes(desired);
  const role = get(0, "目标用户");
  const quote = get(1, "一句原话");
  const testimony = quote === tbd ? "访谈原话待补。" : role === tbd
    ? `受访者在访谈中提到「${quote}」。` : `受访者是${role}，在访谈中提到「${quote}」。`;

  // Older reports have separate background and role answers. Current forms
  // collect both in 2.1, including the case where no member list is attached.
  const combinedRoles = !Object.hasOwn(facts, "2.2") && !["", "待补", "TBD"].includes(text(facts["2.1"]));
  let roster: string;
  if (members.trim()) roster = en ? `Team Members: ${members}` : `小组成员：${members}`;
  else if (!combinedRoles) roster = fact("2.1");
  else if (team.trim()) roster = en ? `Team: ${team}` : `小组：${team}`;
  else roster = en ? "See team roles below" : "成员信息见下方分工说明。";
  const background = !combinedRoles && fact("2.1") !== tbd
    ? members.trim() ? fact("2.1") : ""
    : members.trim() ? "专业背景待补。" : "成员名单及专业背景待补。";
  const topic = ws.steps[0]?.chosen;
  const hmw = ws.steps[2]?.hmwChoice;
  const values: Record<string, string> = {
    title, edition: edition(ws, en, version),
    topic: topic?.trim() ? topic : tbd, hmw: hmw?.trim() ? hmw : tbd,
    goal, outcome: goal !== tbd ? goal : placeholder ? tbd : desired,
    behavior: get(1, "观察到的行为"), feedback: testing(ws, en),
    roster, roles: fact(combinedRoles ? "2.1" : "2.2"),
    team_header: team.trim() ? `${team} · ${title}` : title, testimony, background,
  };
  // A replacement callback runs once on the template, so braces and dollar
  // sequences supplied by a participant stay literal.
  const report = templates[en ? "en" : "zh"].join("\n\n").replace(/\{([^{}]+)\}/g, (_, key: string) => {
    if (key.startsWith("fact:")) return fact(key.slice(5));
    const step = /^step:(\d+):(.+)$/.exec(key);
    if (step) return get(Number(step[1]), step[2]!);
    return values[key] ?? tbd;
  });
  return report + appendix(ws, en);
}
