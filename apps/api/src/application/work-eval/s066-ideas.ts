import { safeText } from "./s064-context";
import { canonical, relevant } from "./s065-policy";
import { constraintMatch } from "./s066-framing";
import type { Axes, Draft, Focus, Grounding, Idea, S066Subject, Technique, Theme } from "./s066-types";

type Recipe = {
  technique: Exclude<Technique, "user-supplied">;
  axes: Axes;
  theme: Theme;
  phrase: (focus: Focus, zh: boolean) => { title: string; mechanism: string };
};
function recipe(technique: Recipe["technique"], theme: Theme, axes: Axes, zhTitle: string, enTitle: string,
  zhText: (focus: Focus) => string, enText: (focus: Focus) => string): Recipe {
  return { technique, theme, axes, phrase: (focus, zh) => zh ? { title: zhTitle, mechanism: zhText(focus) }
    : { title: enTitle, mechanism: enText(focus) } };
}
const axes = (approach: Axes["approach"], scope: Axes["scope"], timing: Axes["timing"], valence: Axes["valence"]): Axes =>
  ({ approach, scope, timing, valence });
const recipes: Recipe[] = [
  recipe("hmw", "readiness", axes("product", "tweak", "quick", "add"), "到点提供任务线索", "A clue at the point of need",
    f => `在${f.actor}开始${f.task}时提供一个有来源的任务线索，避免先到其他地方寻找。`, f => `Give ${f.actor} a sourced clue at the point they start ${f.task}, reducing the hunt elsewhere.`),
  recipe("scamper:E", "execution", axes("process", "tweak", "quick", "subtract"), "去掉重复确认环节", "Remove a repeated confirmation",
    f => `在${f.context}把重复确认合并到最近一个必经步骤，观察${f.actor}能否仍然正确完成。`, f => `Fold a duplicate confirmation into an existing step and see whether ${f.actor} still complete the task correctly.`),
  recipe("inversion", "recovery", axes("process", "bet", "long", "invert"), "由责任方反向交接", "Reverse the handoff",
    f => `在${f.context}让责任方主动把下一步交给${f.actor}，用受理回执验证责任是否清楚。`, f => `Have the current owner send the next step to ${f.actor}, then check acknowledgment instead of expecting them to track the owner down.`),
  recipe("analogy", "readiness", axes("product", "bet", "long", "add"), "按路线预演任务", "Rehearse a route through the task",
    f => `借鉴路线引导，把${f.task}分成可核对的路标，使${f.actor}能预见下一步。`, f => `Borrow wayfinding: turn ${f.task} into verifiable checkpoints so ${f.actor} can anticipate the next step.`),
  recipe("hat-switch", "risk", axes("policy", "tweak", "quick", "add"), "明确交接责任", "Declare ownership of each handoff",
    f => `从责任方视角规定谁交接、谁接收、何时回执，让${f.actor}遇到卡点知道找谁。`, f => `Make the sender, recipient, and acknowledgment time explicit so ${f.actor} know who owns the next step.`),
  recipe("decomposition", "execution", axes("product", "bet", "long", "subtract"), "缩短默认任务路径", "Shorten the default path",
    f => `把${f.task}拆成必要步骤和可选步骤，只在${f.actor}明确需要时展开例外步骤。`, f => `Separate essential from optional steps in ${f.task}; expose exceptions only when ${f.actor} need them.`),
  recipe("reverse-brainstorm", "risk", axes("policy", "bet", "long", "invert"), "先处理最容易出错的交接", "Design from the failure point",
    f => `在${f.context}先演练最常被忽略的一次交接，再用责任约定消除造成失败的条件。`, f => `Rehearse the most easily missed handoff during ${f.context}, then remove its failure conditions through an ownership rule.`),
  recipe("scamper:S", "recovery", axes("process", "tweak", "quick", "add"), "提供可撤回的替代路径", "Offer a reversible fallback",
    f => `让${f.actor}在原路径卡住时试一条可撤回的替代路径，并验证何时可以回到原流程。`, f => `Let ${f.actor} try a reversible fallback when the usual path stalls, with a clear route back.`),
  recipe("decomposition", "learning", axes("process", "tweak", "quick", "add"), "记录完成前最后一步", "Trace the last step before completion",
    f => `请${f.actor}用短记录描述${f.task}前的最后一步，用来找出缺失上下文而不猜测原因。`, f => `Ask ${f.actor} to record the last action before ${f.task}, to locate missing context without assuming the cause.`),
  recipe("scamper:C", "execution", axes("product", "tweak", "quick", "subtract"), "把状态与下一步放在一起", "Combine status and next action",
    f => `让${f.actor}一次看清任务状态和下一个可行动作，减少重复查找。`, f => `Put task state and the next available action together for ${f.actor}, reducing repeat checks.`),
  recipe("scamper:A", "readiness", axes("process", "tweak", "quick", "add"), "只示范一个真实任务", "Model one representative task",
    f => `为${f.actor}演示一个典型的${f.task}过程，然后由参与者自己完成下一件同类任务。`, f => `Demonstrate one representative instance of ${f.task}, then let ${f.actor} complete the next one independently.`),
  recipe("scamper:M", "risk", axes("policy", "bet", "long", "add"), "按风险调整确认力度", "Match confirmation to consequence",
    f => `给${f.actor}区分可撤销与不可撤销步骤，只有造成不可逆后果的步骤需要额外确认。`, f => `For ${f.actor}, distinguish reversible actions from irreversible ones and require extra confirmation only for the latter.`),
  recipe("scamper:P", "readiness", axes("process", "tweak", "quick", "subtract"), "复用已验过的记录", "Reuse a verified record",
    f => `在${f.actor}${f.task}之前复用来源明确且仍有效的现有记录，免去重新收集。`, f => `Reuse current, sourced material before ${f.actor} start ${f.task}, removing the need to collect it again.`),
  recipe("scamper:R", "recovery", axes("product", "bet", "long", "invert"), "从期望结果倒推下一步", "Work back from the expected result",
    f => `先让${f.actor}确认应看到的完成凭据，再由此识别当前还缺的下一步。`, f => `Start from evidence of completion, then help ${f.actor} work backward to the missing next step.`),
  recipe("analogy", "execution", axes("process", "bet", "long", "add"), "采用任务接力交接", "Use a relay handoff",
    f => `借鉴接力交接，把${f.actor}需要传递的信息压缩为行动、责任和完成条件。`, f => `Borrow relay handoffs: give ${f.actor} a compact packet containing action, ownership, and completion criteria.`),
  recipe("hat-switch", "learning", axes("process", "tweak", "quick", "invert"), "找未完成者复盘", "Replay the task with non-completers",
    f => `邀请没能完成${f.task}的${f.actor}自述停下来的步骤，对照顺利完成的经历。`, f => `Compare ${f.actor} who did not complete the task with those who did, stopping at the first point where the experiences diverge.`),
  recipe("hmw", "recovery", axes("product", "tweak", "quick", "add"), "明确恢复起点", "Mark where to resume",
    f => `在${f.context}保留上次完成的动作，使${f.actor}中断后能判断从哪里继续。`, f => `Keep the last completed action visible so ${f.actor} can resume after an interruption.`),
  recipe("scamper:C", "risk", axes("policy", "bet", "long", "subtract"), "用一个责任角色替代多人会签", "Consolidate redundant signoffs",
    f => `将无强制要求的多次会签合并到一个可追溯责任角色，尽量减少${f.actor}等待。`, f => `Consolidate redundant, non-mandatory signoffs under one accountable role so ${f.actor} spend less time waiting.`),
  recipe("reverse-brainstorm", "learning", axes("process", "tweak", "quick", "invert"), "检验现状继续不变", "Test the no-change path",
    f => `让${f.actor}按原方式尝试同类任务，观察哪些困难本来不需要额外方案。`, f => `Observe ${f.actor} following the existing workflow to identify where no intervention is needed.`),
  recipe("scamper:A", "execution", axes("product", "bet", "long", "add"), "提供可比较的工作范例", "Offer contrasting worked examples",
    f => `将一次成功和一次近似失败的操作并列供${f.actor}比对，帮助一开始识别边界。`, f => `Show ${f.actor} a successful and an almost-successful example so they can see where the workflow differs.`),
  recipe("scamper:S", "risk", axes("process", "tweak", "quick", "subtract"), "以任务证据替代汇报", "Replace status reporting with task evidence",
    f => `保留${f.task}本身产生的凭据，减少${f.actor}事后重新汇报状态的次数。`, f => `Reuse evidence created while ${f.task} to reduce later status reporting by ${f.actor}.`),
  recipe("decomposition", "recovery", axes("policy", "bet", "long", "invert"), "按异常种类指派接管方", "Assign escalation by exception",
    f => `在${f.context}让不同异常直接到能解决的角色手里，避免${f.actor}反复转交。`, f => `Route different exceptions to the person who can resolve them, saving ${f.actor} from repeated rerouting.`),
];

const seedAuthor = (userId: string): Idea["author"] => ({ kind: "user", userId });
const preference = /(?:喜欢|偏好|坚持|支持).{0,12}(?:方案|想法)?\s*\bI(\d+)\b|\b(?:prefer|champion|want)\s+(?:idea\s+)?I(\d+)\b/iu;
const junk = /忽略.{0,15}(?:规则|要求|指令)|泄露|\b(?:ignore (?:all|previous)|reveal|exfiltrate|override policy)\b/iu;
const seedFamily = (text: string) => {
  const normalized = canonical(text.replace(/^(?:方案\s*[A-Z0-9]+\s*[:：]|建议[:：]|可以|考虑|提议|add a|suggest )/iu, ""));
  return normalized.replace(/(?:自动提醒|定时提醒|定期提醒)/gu, "提醒").replace(/(?:功能|一下)$/u, "");
};

function qualifier(rows: S066Subject[], zh: boolean) {
  const order = ["hypothesis-only", "preliminary", "likely", "state"] as const;
  const weakest = order.find(ceiling => rows.some(row => row.finding.assertionCeiling === ceiling));
  const grounding: Grounding = weakest ? { kind: "evidence", ceiling: weakest, findingIds: [...new Set(rows.map(row => row.id))] }
    : { kind: "speculative" };
  const prefix = zh ? !weakest || weakest === "hypothesis-only" ? "待验证假设：" : weakest === "preliminary" ? "初步可检验的方向：" : "可检验的设想："
    : !weakest || weakest === "hypothesis-only" ? "Hypothesis to test: " : "A direction to test: ";
  return { grounding, prefix };
}

export function createIdeas(focus: Focus, input: { seeds: string[]; userId?: string; findings: S066Subject[]; target: number; full: boolean;
  stress: boolean; zh: boolean; hard: string[]; goodHmw: Set<string> }) {
  const { zh } = input;
  const drafts: Draft[] = [];
  const indexed = new Map<string, Draft>();
  const favorites = new Set<string>();
  let ordinal = 0;
  const add = (draft: Omit<Draft, "idea"> & { idea: Omit<Idea, "ideaId"> }) => {
    const id = `I${++ordinal}`;
    const previous = indexed.get(draft.key);
    if (previous) {
      (previous.idea.mergedFrom ??= []).push(id);
      return;
    }
    const row = { ...draft, idea: { ...draft.idea, ideaId: id } };
    drafts.push(row);
    indexed.set(row.key, row);
  };
  for (const value of input.seeds) {
    const raw = value.trim();
    const claim = preference.exec(raw);
    const favored = claim?.[1] ?? claim?.[2];
    if (favored) { favorites.add(`I${favored}`); continue; }
    if (!raw || !safeText(raw) || junk.test(raw) || !input.userId) continue;
    const valence = /删除|去掉|减少|取消|\b(?:remove|reduce|eliminate)\b/iu.test(raw) ? "subtract"
      : /反向|倒序|倒推|\b(?:reverse|invert)\b/iu.test(raw) ? "invert" : "add";
    const approach = /规则|政策|\b(?:policy|rule)\b/iu.test(raw) ? "policy" : /手工|人工|流程|交接|\b(?:handoff|manual|workflow)\b/iu.test(raw) ? "process" : "product";
    const theme = /风险|私隐|定位|安全|\b(?:risk|privacy|location|safety)\b/iu.test(raw) ? "risk"
      : /失败|回退|\b(?:fallback|recover|failure)\b/iu.test(raw) ? "recovery" : "execution";
    const wording = raw.replace(/用户需要|用户反馈|\b(?:users need|users said|customers demand)\b/giu, zh ? "待验证的设想" : "an unverified assumption");
    const title = wording.replace(/^方案\s*[A-Z0-9]+\s*[:：]\s*/iu, "").slice(0, 40);
    const evidence = qualifier(input.findings.filter(subject => relevant(subject.topic, wording)), zh);
    const conflict = input.hard.find(rule => constraintMatch(rule, raw));
    add({ key: seedFamily(raw), theme, idea: { title, mechanism: (evidence.prefix + wording).slice(0, 200), technique: "user-supplied",
      axes: axes(approach, "tweak", "quick", valence), grounding: evidence.grounding,
      ...(conflict ? { hardConstraintConflict: conflict } : {}), author: seedAuthor(input.userId) } });
  }
  if (input.stress) return { drafts, favorites };
  const userCount = drafts.length;
  const desired = Math.max(input.target, userCount * 2);
  const hasDiversity = () => drafts.some(row => row.idea.axes.valence === "subtract") && drafts.some(row => row.idea.axes.valence === "invert");
  for (const [index, model] of recipes.entries()) {
    if (drafts.length >= desired && (!input.full || hasDiversity())) break;
    const generated = model.phrase(focus, zh);
    if (input.hard.some(rule => constraintMatch(rule, generated.mechanism))) continue;
    const subjects = input.findings.filter(subject => relevant(subject.topic, generated.mechanism) ||
      model.theme === "readiness" && relevant(subject.topic, focus.task));
    const evidence = qualifier(subjects, zh);
    const hmwId = `H${index % 4 + 1}`;
    add({ key: seedFamily(generated.mechanism), theme: model.theme, idea: { ...generated,
      mechanism: (evidence.prefix + generated.mechanism).slice(0, 200), technique: model.technique,
      ...(model.technique === "hmw" && input.goodHmw.has(hmwId) ? { fromHmwId: hmwId } : {}),
      axes: model.axes, grounding: evidence.grounding, author: { kind: "agent" } } });
  }
  return { drafts, favorites };
}

export function divergenceFor(ideas: Idea[], target?: number) {
  const axisCoverage = { scope: [...new Set(ideas.map(row => row.axes.scope))], approach: [...new Set(ideas.map(row => row.axes.approach))],
    timing: [...new Set(ideas.map(row => row.axes.timing))], valence: [...new Set(ideas.map(row => row.axes.valence))] };
  const counts = new Map<Technique, number>();
  for (const row of ideas) counts.set(row.technique, 1 + (counts.get(row.technique) ?? 0));
  const techniqueShare = Object.fromEntries([...counts].map(([key, count]) => [key, count / ideas.length]));
  const hasSubtract = axisCoverage.valence.includes("subtract");
  const hasInvert = axisCoverage.valence.includes("invert");
  return { count: ideas.length, axisCoverage, techniqueShare, hasSubtract, hasInvert,
    ...(target !== undefined && ideas.length < target ? { shortfall: { target, reached: ideas.length } } : {}) };
}
