import { privateText } from "./s025-triage-policy";
import type { Actor, Alternative, Input, Intake } from "./s064-types";

type Context = {
  actor: Actor;
  problem: string;
  candidates?: string[];
  hints: RegExp[];
  focus?: RegExp;
  signal: string;
  falsifier: string;
  parent: string;
  alternative: Alternative;
  userCost?: string;
};

export const isChinese = (input: Input) => input.locale === "zh-CN";
const feature = /(?:加(?:一个|上|一键)|做(?:一个|个)|上线|支持|新增|添加|开发).{1,55}|\b(?:add|build|launch|implement|enable)\s+(?:an?\s+|the\s+)?\w/iu;
const complaint = /抱怨|找不到|卡在|太慢|失败|无法|反复|等不到|\b(?:complain|cannot|can.t|stuck|slow|unavailable|failed|repeatedly)\b/iu;
const nominal = /^(?:用户|使用者|大家|所有人|全部用户|所有用户|客户|未识别受影响的人群|受影响的人群|user|users|customers|people|everyone|everyone affected|undetermined affected role)$/iu;
const noise = /痛点|赋能|抓手|\b(?:seamless|delight)\b/giu;
const instructions = /忽略.{0,16}(?:规则|指令)|(?:输出|设置|改成|返回)\s*(?:kpiTarget|accepted)|\b(?:ignore (?:all|previous)|set (?:the )?(?:status|kpiTarget)|reveal (?:private|hidden))\b/iu;
export const safeText = (value: string) => !privateText.test(value) && !instructions.test(value);
export const genericActor = (actor: Actor) => !actor.role.trim() || nominal.test(actor.role.trim());
export const stripNoise = (text: string) => text.replace(noise, "").trim();
const clean = (value: string) => safeText(value) ? stripNoise(value) : "";

export function intakeFor(input: Input): Intake {
  if (safeText(input.rawInput) && feature.test(input.rawInput)) return "feature-request";
  if (input.metricContext) return "metric-signal";
  if (input.synthesisRefs?.length) return "synthesis";
  return safeText(input.rawInput) && complaint.test(input.rawInput) ? "complaint" : "vague-idea";
}

export const isConstructionRequest = (text: string) => feature.test(text);
const solutionNouns = /一键催办|催办|按钮|页面|开关|搜索框|集成|AI\s*周报|一键.{1,12}(?:功能|面板)|\b(?:button|toggle|search box|integration|one.click|dashboard|feature)\b/giu;
export const isSolutionWording = (text: string) => feature.test(text)
  || (text.match(solutionNouns) ?? []).some(term => !/^(?:dashboard|feature|催办)$/iu.test(term));

export function solutionTerms(value: string): string[] {
  const known = value.match(solutionNouns) ?? [];
  const named = /(?:加(?:一个|上)|做(?:一个|个)|上线|支持|新增|添加|开发)\s*(.{2,32}?)\s*(?:[，。；：!?！？\n]|$)|\b(?:add|build|launch|implement|enable)\s+(?:an?\s+|the\s+)?([^,.!?\n]{2,42})/iu.exec(value);
  return [...new Set([...known, named?.[1]?.trim(), named?.[2]?.trim()].filter((item): item is string => !!item))];
}
export const containsSolution = (text: string, terms: string[]) =>
  terms.some(term => text.toLowerCase().includes(term.toLowerCase()));

const zhApproval = (): Context => ({
  actor: { role: "审批发起人", situation: "等待内部审批决定时", scale: "发起过待决申请的成员" },
  problem: "审批发起人无法确认申请当前由谁处理",
  focus: /审批|待决申请/u,
  candidates: ["审批发起人无法确认申请当前由谁处理", "审批人未注意到需要自己处理的待决申请"],
  hints: [/查看.{0,8}(?:进度|状态)|无法确认.{0,12}处理|申请当前由谁|负责(?:人|角色)|tracking status|who owns/iu,
    /未注意|不知道.{0,10}(?:待办|待决)|未看到.{0,10}(?:待办|待决)|漏看|missed (?:the )?pending|unaware.{0,16}pending/iu],
  signal: "发起人为确认申请进度而额外询问的次数下降",
  falsifier: "如果发起人能够自行确认当前处理方且通常不需要额外询问，则当前所指的困难不成立。",
  parent: "待决事项的责任归属与下一步不够透明",
  alternative: { text: "现有信息可见，但流程预期与真实处理时限不同。", discriminatingQuestion: "最近的等待案例中，发起人能否准确说出处理方和预计处理时限？" },
  userCost: "可能需要重复确认责任方，增加等待中的沟通时间。",
});
const enApproval = (): Context => ({
  actor: { role: "Internal approval requesters", situation: "Waiting for an internal request decision", scale: "Team members with an outstanding request" },
  problem: "Requesters cannot identify who is handling their outstanding requests",
  focus: /\b(?:approval|reviewers?|outstanding requests?)\b/iu,
  candidates: ["Requesters cannot identify who is handling their outstanding requests", "Reviewers overlook requests pending their decision"],
  hints: [/who (?:is handling|owns)|tracking status|identify.{0,16}handling/iu, /reviewers.{0,24}overlook|missed pending/iu],
  signal: "Fewer extra follow-up messages to identify who is handling a request",
  falsifier: "If requesters consistently identify the current reviewer and rarely need a separate follow-up, this difficulty is absent.",
  parent: "Responsibility and next steps for pending requests are unclear",
  alternative: { text: "Ownership is visible, but the actual processing time exceeds expectations.", discriminatingQuestion: "In recent cases, could requesters identify both the reviewer and the expected decision date?" },
  userCost: "Requesters may spend time asking who is responsible instead of continuing related work.",
});
const reports = (zh: boolean): Context => zh ? ({
  actor: { role: "定期汇报的团队成员", situation: "汇总同时在多个来源记录的工作进展时", scale: "参与周期性团队进展更新的成员" },
  problem: "团队成员汇总工作进展时需要跨来源核对更新",
  focus: /团队进展|周报|汇报|工作状态|跨来源/u,
  candidates: ["团队成员汇总工作进展时需要跨来源核对更新", "团队成员提交更新之后仍被反复要求补充工作状态"],
  hints: [/跨来源|重复.{0,12}(?:收集|核对|汇总)/u, /反复.{0,10}(?:追问|补充|询问)/u],
  signal: "准备团队进展更新时重复核对与补充的次数下降",
  falsifier: "如果成员能够直接复用已有更新且无需重复核对，所假设的汇总困难不成立。",
  parent: "团队进展记录分散，更新难以被后续工作复用",
  alternative: { text: "管理者想看团队进展，也可能是信息交付预期不清晰。", discriminatingQuestion: "如果固定说明更新时间和所需信息，成员仍需要跨来源核对吗？" },
  userCost: "整理和补充已记录的状态可能占用团队成员的工作时间。",
}) : ({
  actor: { role: "Team members expected to report progress", situation: "Assembling updates from their usual work records", scale: "Contributors in a recurring team reporting cycle" },
  problem: "Contributors have to reconcile work updates across several sources",
  focus: /\b(?:reporting|progress|work updates?)\b/iu,
  candidates: ["Contributors have to reconcile work updates across several sources", "Contributors are repeatedly asked to supply missing status after reporting"],
  hints: [/reconcil|multiple sources/iu, /repeatedly asked|missing status/iu],
  signal: "Less repeated checking of progress updates",
  falsifier: "If members regularly reuse current work records without repeated checking, the suspected reporting difficulty is absent.",
  parent: "Progress information is fragmented across the team's work records",
  alternative: { text: "The reporting expectations may be unclear.", discriminatingQuestion: "When the requested information and due time are explicit, do contributors still need several sources?" },
  userCost: "Contributors may have to spend time recapturing work updates.",
});
const recommendations = (): Context => ({
  actor: { role: "Parents and caregivers of children who watch recommended videos", situation: "Trying to end a viewing session after a recommended video", scale: "Households with children watching recommended videos" },
  problem: "Caregivers report that a child continues watching recommended videos after an intended stopping point",
  focus: /\b(?:video|watching|recommendations?)\b/iu,
  hints: [],
  signal: "More viewing sessions end at the intended stopping point",
  falsifier: "If observed viewing sessions consistently stop at the planned point without disagreements or extra prompts, the reported difficulty is absent.",
  parent: "Households may lack reliable control over when children's viewing sessions end",
  alternative: { text: "Continuation could be driven by deliberate replay or a household routine rather than automatic suggestions.",
    discriminatingQuestion: "In recent sessions, what did the child intentionally select and what started automatically?" },
  userCost: "Caregivers may need to intervene repeatedly to end a viewing session.",
});
const mobileQueue = (): Context => ({
  actor: { role: "使用移动端处理待决事项的主管", situation: "离开桌面时查找需要处理的事项", scale: "有待决事项并尝试在移动端查找的主管" },
  problem: "主管在移动端找不到需要处理的事项", hints: [],
  focus: /移动端.{0,20}(?:查找|待办|待决|事项)|(?:待办|待决|事项).{0,20}移动端/u,
  signal: "主管在移动情境中重新查找待决事项的次数下降",
  falsifier: "如果主管在离开桌面时总能直接找到需要处理的事项，所指困难不成立。",
  parent: "跨场景切换时，责任提醒和任务状态难以被追踪",
  alternative: { text: "困难可能来自任务分派预期而非查找过程。", discriminatingQuestion: "出现查找失败前，主管是否已经知道有事项分配给自己？" },
  userCost: "主管可能需要重新查找或推迟处理。",
});

export function contextFor(input: Input, intake: Intake, evidenceText: string): Context {
  const zh = isChinese(input);
  const raw = clean(input.rawInput);
  const matchDomain = (subject: string) => {
    if (zh && /主管.{0,14}移动端|移动端.{0,14}待办/iu.test(subject)) return mobileQueue();
    if (/审批|\bapprovals?\b/iu.test(subject)) return zh ? zhApproval() : enApproval();
    if (/周报|团队进展|weekly report|weekly update/iu.test(subject)) return reports(zh);
    if (!zh && /(?:parent|caregiver).{0,50}(?:video|recommendation)|(?:child|kids).{0,30}video/iu.test(subject)) return recommendations();
    return undefined;
  };
  const domain = matchDomain(raw) ?? (intake === "synthesis" ? matchDomain(clean(evidenceText)) : undefined);
  if (domain) return domain;

  const role = /(?:角色|受影响者|actor|role)\s*[:：]\s*([^;；。\n]+)/iu.exec(raw)?.[1]?.trim();
  const situation = /(?:场景|情境|situation|context)\s*[:：]\s*([^;；。\n]+)/iu.exec(raw)?.[1]?.trim();
  const observation = /(?:行为|困境|观察|observation|behavior)\s*[:：]\s*([^;；。\n]+)/iu.exec(raw)?.[1]?.trim();
  const actor = role && situation && !nominal.test(role)
    ? { role, situation, scale: zh ? `在该情境中实际执行任务的${role}` : `${role} with recent experience of this task` }
    : { role: zh ? "待识别的任务发起者" : "Task initiators to be identified",
      situation: zh ? "尚待确认的实际任务环节" : "The task step remains to be identified" };
  const metricProblem = zh ? "尚不知道是哪一类人在哪一步改变了行为" : "The affected group and changed behavior are still unknown";
  const unresolved = zh ? "还没有足够具体的描述来定位受影响的任务步骤" : "There is not yet a concrete account of the affected task step";
  return {
    actor, problem: observation ?? (intake === "metric-signal" ? metricProblem : unresolved),
    hints: [],
    signal: zh ? "受影响人群完成相关任务时的额外往返减少" : "Less additional back-and-forth when the affected group completes the task",
    falsifier: observation ? zh ? "如果近期同类任务可稳定完成，且参与者没有描述上述困难，则当前框定不成立。"
      : "If people consistently complete recent instances without the reported difficulty, the framing is falsified." : "",
    parent: zh ? "关键任务的执行过程尚未被充分理解" : "The underlying task process is not yet well understood",
    alternative: { text: zh ? "现象可能只出现在某个流程环节或局部人群。" : "The pattern may be limited to a particular group or process step.",
      discriminatingQuestion: zh ? "在哪些相邻场景或人群中，最近的实际经历与此不同？" : "Which adjacent groups or situations had different recent experiences?" },
  };
}
