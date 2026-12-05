import type { FixtureToolbox } from "./fixture-tools";
import { isConstructionRequest, isSolutionWording, safeText } from "./s064-context";
import { assertionCeilings } from "./s064-types";
import { canonical, relevant } from "./s065-policy";
import type { Focus, Input, S066Subject } from "./s066-types";

export const error = (code: string) => ({ error: { code } });
export const chinese = (input: Input) => input.locale === "zh-CN";

export function readFrame(input: Input, tools: FixtureToolbox) {
  if (!input.problemFramingRef) return { statement: input.problemStatement.trim() };
  if (!tools.has("wx_knowledge_read")) return error("FRAMING_REF_NOT_FOUND");
  const id = input.problemFramingRef.artifactId;
  const candidates = tools.readPlanningArtifacts(id).flatMap(row => row.kind === "frame" && row.value.frameId === id ? [row.value] : [])
    .sort((a, b) => b.version - a.version);
  const frame = candidates[0];
  if (!frame || candidates[1]?.version === frame.version) return error("FRAMING_REF_NOT_FOUND");
  const statement = frame.handoff?.S065?.rootProblem;
  if (!statement || !["draft", "accepted"].includes(frame.status) || !safeText(statement)) {
    return { statement: "", verifiedActor: frame.actor.role };
  }
  const divergenceNote = statement !== input.problemStatement.trim()
    ? chinese(input) ? "已采用授权的 S064 问题陈述。调用方输入与该陈述不同。" : "Using the authorized S064 problem statement. The caller supplied different wording."
    : undefined;
  return { statement, divergenceNote, verifiedActor: frame.actor.role };
}

export function readGrounding(input: Input, tools: FixtureToolbox, statement: string) {
  const pool: { source: string; finding: S066Subject["finding"] }[] = [];
  for (const id of new Set(input.groundingRefs?.map(ref => ref.synthesisId))) {
    if (!tools.has("wx_knowledge_read")) {
      return error(tools.brainstormContext()?.knownResourceIds?.includes(id) ? "GROUNDING_ACCESS_DENIED" : "GROUNDING_REF_NOT_FOUND");
    }
    const artifacts = tools.readPlanningArtifacts(id).filter(row => row.kind === "synthesis" && row.value.synthesisId === id);
    const artifact = artifacts[0];
    if (artifacts.length !== 1 || artifact?.kind !== "synthesis") return error("GROUNDING_REF_NOT_FOUND");
    for (const finding of artifact.value.findings) {
      if ((finding.kind === "claim" || finding.kind === "theme") && safeText(finding.claim)
        && ["low", "medium", "high"].includes(finding.confidence) && assertionCeilings.includes(finding.assertionCeiling)
        && artifact.value.findings.filter(other => other.findingId === finding.findingId).length === 1) {
        pool.push({ source: id, finding });
      }
    }
  }
  const counts = new Map<string, number>();
  for (const row of pool) counts.set(row.finding.findingId, 1 + (counts.get(row.finding.findingId) ?? 0));
  const findings: S066Subject[] = pool.filter(row => relevant(row.finding.claim, statement)).map(row => ({
    id: counts.get(row.finding.findingId) === 1 ? row.finding.findingId : `${row.source}#${row.finding.findingId}`,
    finding: row.finding, topic: row.finding.claim,
  }));
  return { findings };
}

const observed = /找不到|难以|无法|反复|经常|只能|卡住|误|耗时|偏低|等待|过多|缺失|遗漏|中断|退出|\b(?:cannot|can.t|fail|struggle|wait|miss|repeated|delay|lose|unable|abandons?|confus)\w*/iu;
const general = /^(?:用户|使用者|大家|所有用户|所有人|客户|用户群|users?|customers?|people|everyone)$/iu;

export function focusFor(statement: string, zh: boolean, verifiedActor?: string): Focus | undefined {
  const actorField = /(?:主体|角色|受影响者|actor|role)\s*[:：]\s*([^;；。\n]+)/iu.exec(statement)?.[1]?.trim();
  const knownActor = /新成员|新人|员工|团队管理员|审批人|审批发起人|主管|试用团队|试用者|家长|照护者|订阅者|读者|学生|调度员|\b(?:new hires|new members|trial teams|admins|parents|subscribers|caregivers|readers|dispatchers|reviewers|students|employees)\b/iu.exec(statement)?.[0];
  const shortActor = /^([^，,;；。:：\n]{2,40}?)(?=在|每次|每天|当|难以|无法|找不到|经常|反复|等待|\s(?:cannot|can't|wait|struggle|miss|fail|lose)\b)/iu.exec(statement)?.[1]?.trim();
  const actor = [verifiedActor, actorField, knownActor, shortActor].find(value => value && !general.test(value) && safeText(value) && !isSolutionWording(value));
  if (!actor || !observed.test(statement)) return undefined;
  if (/文档|资料|documentation|documents|team docs|onboard/iu.test(statement)) return {
    actor, task: zh ? "查找任务所需资料" : "locating task materials", objective: zh ? "完成当前任务前找到可靠资料" : "find reliable material before completing the task",
    context: zh ? "刚加入团队后的首次任务" : "the first task after joining the team",
  };
  if (/推荐|recommendations?|feeds?/iu.test(statement)) return {
    actor, task: zh ? "停止继续浏览内容" : "stopping a viewing session", objective: zh ? "在预定时点结束浏览" : "stop viewing at the intended moment",
    context: zh ? "浏览内容时" : "while viewing recommended content",
  };
  if (/审批|approval|approv/iu.test(statement)) return {
    actor, task: zh ? "确认审批进度" : "checking request progress", objective: zh ? "确认下一步处理方" : "identify who should act next",
    context: zh ? "等待审批期间" : "while a request is pending",
  };
  if (/试用|付费|trial|subscription/iu.test(statement)) return {
    actor, task: zh ? "完成试用后决定是否采购" : "deciding whether to purchase after a trial", objective: zh ? "完成有反馈的采购决定" : "complete a purchase decision with recorded reasoning",
    context: zh ? "试用结束前后" : "when the trial is ending",
  };
  const field = /(?:任务|行为|困境|task|behavior|observation)\s*[:：]\s*([^;；。\n]+)/iu.exec(statement)?.[1];
  const raw = (field ?? statement.slice(statement.indexOf(actor) + actor.length)).split(/[；;。!?！？\n]/u)[0]?.trim();
  const compact = raw && !isSolutionWording(raw) ? raw.replace(/^[，,：:\s]+/u, "").slice(0, 62) : "";
  const task = zh ? "处理陈述涉及的具体步骤" : "working on the step described in the frame";
  return { actor, task, objective: compact ? zh ? `完成任务时避免这一可观察困难：${compact}`
    : `complete the task without this observed difficulty: ${compact}` : zh ? "独立完成关键步骤" : "finish the key step independently",
    context: zh ? "处理相关任务时" : "during the affected task" };
}

export function impliedProblems(statement: string, zh: boolean) {
  if (/审批|approval|approv/iu.test(statement)) return zh
    ? ["审批等待时间长，发起人不清楚当前处理方", "审批人不知道有待办事项"]
    : ["Requesters wait without knowing who owns the next step", "Reviewers overlook pending requests"];
  return zh ? ["受影响者需要额外时间确认如何完成当前任务", "交接对象可能不了解下一步责任"]
    : ["The affected group spends extra time figuring out how to complete the task", "People may not know who owns the next step"];
}

export function makeHmw(focus: Focus, zh: boolean) {
  const forms = zh ? [
    `我们可以如何让${focus.actor}${focus.objective}？`,
    `我们可以如何让${focus.actor}在开始${focus.task}前确认所需信息？`,
    `我们可以如何让${focus.actor}在途中受阻后继续完成任务？`,
    `我们可以如何让${focus.actor}在任务结束时独立确认完成？`,
  ] : [
    `How might we help ${focus.actor} ${focus.objective}?`,
    `How might we help ${focus.actor} verify what they need before ${focus.task}?`,
    `How might we help ${focus.actor} resume and complete a task after an interruption?`,
    `How might we help ${focus.actor} confirm the result without asking someone else?`,
  ];
  return forms.map((text, i) => ({ hmwId: `H${i + 1}`, text, check: {
    hasActor: text.includes(focus.actor),
    hasOutcome: /找到|确认|完成|结束|find|finish|verify|complete|confirm|stop|resume/iu.test(text),
    notSolution: !isSolutionWording(text),
  } }));
}

export function framingFor(input: Input, statement: string, verifiedActor?: string, divergenceNote?: string) {
  const zh = chinese(input);
  const focus = focusFor(statement, zh, verifiedActor);
  const hardConstraints = (input.constraints ?? []).filter(row => row.kind === "hard" && safeText(row.text)).map(row => row.text);
  const softConstraints = (input.constraints ?? []).filter(row => row.kind === "soft" && safeText(row.text)).map(row => row.text);
  const defaultMarket = input.market ?? (zh ? "CN" : "US");
  const marketHints = hardConstraints.length || softConstraints.length ? [] : [
    ...(defaultMarket !== "US" ? [zh ? "待核实：算法推荐关闭选项、未成年人模式及个人信息出境。"
      : "Review recommendation opt-out controls, protections for minors, and transfers of personal information."] : []),
    ...(defaultMarket !== "CN" ? [zh ? "待核实：COPPA、各州隐私要求和诱导式设计。" : "Review COPPA, applicable state privacy requirements, and misleading design patterns."] : []),
  ];
  const status = isConstructionRequest(statement) ? "solution-in-disguise" : focus ? "ok" : "too-broad";
  return { focus, framing: { statement, status, hardConstraints, softConstraints,
    ...(divergenceNote ? { divergenceNote } : {}), ...(marketHints.length ? { marketHints } : {}),
    ...(status === "solution-in-disguise" ? { impliedProblems: impliedProblems(statement, zh) } : {}) } };
}

export function constraintMatch(constraint: string, text: string) {
  const location = /位置数据|位置记录|定位信息|地理位置|\b(?:location data|geolocation|gps)\b/iu;
  if (location.test(constraint) && /定位|位置|GPS|地理|location/iu.test(text)) return /不得|禁止|不允许|no |must not|forbid/iu.test(constraint);
  const denied = /^(?:不得|禁止|不允许|排除|不能|no |do not |must not |exclude )\s*(?:使用|添加|开发|采用|use |build |collect )?\s*[:：]?\s*([^。.;；]+)/iu.exec(constraint)?.[1]?.trim();
  if (!denied) return false;
  return canonical(denied).length > 1 && canonical(text).includes(canonical(denied));
}

export function sharedUnknown(statement: string, seeds: string[], zh: boolean) {
  const money = /是否.{0,20}愿意.{0,14}(?:按席位|付费)|按席位付费.{0,15}(?:未知|不确定)|\b(?:whether.{0,24}pay per seat|pay per seat.{0,20}(?:unknown|uncertain))\b/iu;
  const common = /所有.{0,12}(?:依赖|取决于)|候选.{0,8}都依赖|\b(?:every|all).{0,22}(?:depend|hinge)\b/iu;
  if (money.test(statement) || (seeds.length > 1 && seeds.every(seed => money.test(seed)))) {
    return zh ? "有实际试用经历的团队是否愿意按席位付费？需要核实具体预算动作或购买承诺。"
      : "Will teams with actual trial experience commit budget at a per-seat price? Look for a concrete purchase or budget action.";
  }
  if (common.test(statement)) return zh ? "所有方向共同依赖的未知事实是什么？请先收集独立观察。" : "Which unknown fact do all directions depend on? Gather independent observations first.";
  return undefined;
}
