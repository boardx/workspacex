import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { containsSolution, contextFor, genericActor, intakeFor, isChinese, safeText, solutionTerms, stripNoise } from "./s064-context";
import { assertionCeilings, type Ceiling, type FrameSnapshot, type Input, type Question, type Status, type Struggle, type SynthesisFinding } from "./s064-types";

const error = (code: string) => ({ error: { code } });
type Located = { sourceId: string; finding: SynthesisFinding; ref: string };
const weakest = (...ceilings: Ceiling[]) => assertionCeilings[Math.min(...ceilings.map(ceiling => assertionCeilings.indexOf(ceiling)))] ?? "hypothesis-only";
const groundingIsEvidence = (row: Struggle): row is Struggle & { grounding: Extract<Struggle["grounding"], { kind: "evidence" }> } => row.grounding.kind === "evidence";

function readSources(input: Input, tools: FixtureToolbox) {
  let prior: FrameSnapshot | undefined;
  if (input.previousFrameId) {
    if (!tools.has("wx_knowledge_read")) return error("PREVIOUS_FRAME_NOT_FOUND");
    const artifact = tools.readProblemFramingArtifact(input.previousFrameId);
    if (artifact?.kind !== "frame" || artifact.value.frameId !== input.previousFrameId) return error("PREVIOUS_FRAME_NOT_FOUND");
    prior = artifact.value;
  }
  const located: { sourceId: string; finding: SynthesisFinding }[] = [];
  for (const id of new Set(input.synthesisRefs?.map(row => row.synthesisId))) {
    if (!tools.has("wx_knowledge_read")) return error("SYNTHESIS_REF_NOT_FOUND");
    const artifact = tools.readProblemFramingArtifact(id);
    if (artifact?.kind !== "synthesis" || artifact.value.synthesisId !== id) return error("SYNTHESIS_REF_NOT_FOUND");
    for (const finding of artifact.value.findings) located.push({ sourceId: id, finding });
  }
  const counts = new Map<string, number>();
  for (const { finding } of located) counts.set(finding.findingId, (counts.get(finding.findingId) ?? 0) + 1);
  const findings: Located[] = located.flatMap(row => {
    const { finding } = row;
    if (!["claim", "theme"].includes(finding.kind) || !safeText(finding.claim) || !assertionCeilings.includes(finding.assertionCeiling)) return [];
    if (located.filter(entry => entry.sourceId === row.sourceId && entry.finding.findingId === finding.findingId).length > 1) return [];
    return [{ ...row, ref: counts.get(finding.findingId) === 1 ? finding.findingId : `${row.sourceId}#${finding.findingId}` }];
  });
  return { prior, findings };
}

function claimText(text: string, ceiling: Ceiling, zh: boolean) {
  const trimmed = stripNoise(text).replace(/[。！!?？.]+$/u, "").trim();
  if (ceiling === "state") return trimmed;
  const weakened = trimmed.replace(/普遍|大多数|全部|必然|已经证实|确定无疑|\b(?:universally|proven|certainly|all|most)\b/giu, zh ? "部分" : "some")
    .replace(/(?:因此证明|已经证明|clearly proves|proves that)/giu, zh ? "可能提示" : "may suggest");
  const prefix = zh ? { "hypothesis-only": "有待验证的假设是", preliminary: "初步资料提示", likely: "现有证据显示可能" }[ceiling]
    : { "hypothesis-only": "A hypothesis to verify is that ", preliminary: "Preliminary evidence suggests that ", likely: "The evidence suggests that " }[ceiling];
  return prefix + weakened;
}

function signalText(signal: string) {
  return signal.replace(/(?:目标|达到|至少|至多|minimum|target|at least|reach)\s*[零一二三四五六七八九十百千万亿两\d.,%％\s]*/giu, "")
    .replace(/[\p{N}%％]/gu, "").trim();
}

function build(input: Input, tools: FixtureToolbox, specialized: boolean) {
  if (!input.rawInput.trim() || !safeText(input.rawInput)) return error("INPUT_INVALID");
  const result = readSources(input, tools);
  if ("error" in result) return result;
  const { prior, findings } = result;
  if (input.chosenProblemIndex !== undefined && (!prior || prior.status !== "needs-choice"
    || !prior.strippedSolution?.impliedProblems[input.chosenProblemIndex])) return error("REENTRY_STATE_INVALID");
  const zh = isChinese(input);
  const sourceInput = prior?.strippedSolution && input.chosenProblemIndex !== undefined
    ? { ...input, rawInput: prior.strippedSolution.original } : input;
  const intake = intakeFor(sourceInput);
  const context = contextFor(sourceInput, intake, findings.map(row => row.finding.claim).join(" "));
  const featureRequest = intake === "feature-request";
  const terms = featureRequest ? solutionTerms(sourceInput.rawInput) : [];
  const cached = prior?.strippedSolution?.original === sourceInput.rawInput ? prior.strippedSolution : undefined;
  const candidates = featureRequest ? cached?.impliedProblems ?? context.candidates ?? [] : [];
  const matching = candidates.map((_, i) => {
    const hint = context.hints[i];
    return hint ? findings.filter(({ finding }) => hint.test(finding.claim)) : [];
  });
  const established = matching.flatMap((rows, i) => rows.some(row => row.finding.assertionCeiling !== "hypothesis-only") ? [i] : []);
  const chosen = input.chosenProblemIndex ?? (established.length === 1 ? established[0] : undefined);
  const alternative = context.alternative;
  const alternatives = [alternative];
  const selected = chosen !== undefined ? candidates[chosen] : undefined;
  const problem = selected ?? (featureRequest ? zh ? "仍需识别谁在处理任务时遇到了可观察的困难" : "The affected participant and the concrete workflow difficulty still need to be established" : context.problem);
  const useFindings = featureRequest ? chosen === undefined ? [] : matching[chosen] ?? [] : findings;
  const usable = useFindings.filter(({ finding }) => !specialized
    || !containsSolution(finding.claim, terms) && (!context.focus || context.focus.test(finding.claim)));
  const ceiling = specialized ? weakest(...usable.map(row => row.finding.assertionCeiling)) : "state";
  const struggle: Struggle[] = usable.length ? usable.map(row => ({
    text: claimText(row.finding.claim, ceiling, zh),
    grounding: { kind: "evidence", findingIds: [row.ref], ceiling: row.finding.assertionCeiling },
  })) : [{ text: problem, grounding: { kind: "assumption" } }];
  const inherited = input.chosenProblemIndex !== undefined ? prior?.actor : undefined;
  const initialActor = inherited ?? context.actor;
  const priorNeedsReviewer = featureRequest && chosen === 1 && /审批|approval/iu.test(sourceInput.rawInput);
  const actor = priorNeedsReviewer
    ? (zh ? { role: "须处理待决申请的审批人", situation: "检查分配给自己的审批事项时", scale: "近期收到待决申请的审批人" }
      : { role: "Assigned internal approval reviewers", situation: "Checking requests awaiting their decision", scale: "Reviewers with recently assigned requests" })
    : initialActor;
  const unresolvedActor = genericActor(actor) || actor.role === "待识别的任务发起者" || actor.role === "Task initiators to be identified";
  const reported = struggle.filter(groundingIsEvidence);
  const cannotDistinguish = featureRequest && selected === undefined && candidates.length > 1;
  const noSeparation = featureRequest && terms.length === 0 || featureRequest && candidates.length === 0;
  const evidFalsifier = usable.map(row => row.finding.falsifier).filter(text => !!text && safeText(text) && !containsSolution(text, terms));
  const reviewFalsifier = priorNeedsReviewer ? zh ? "如果审批人在当次工作中能及时识别待决申请，漏看事项的假设便不成立。"
    : "If reviewers consistently notice pending requests in their usual workflow, the overlooked request hypothesis is absent." : context.falsifier;
  const falsifiers = [...new Set([reviewFalsifier, ...evidFalsifier].filter(Boolean))];
  let status: Status = noSeparation ? "solution-in-disguise" : cannotDistinguish && specialized ? "needs-choice"
    : unresolvedActor || !falsifiers.length ? "too-broad" : "draft";
  if (featureRequest && !specialized && status === "draft" && !selected) {
    struggle[0] = { text: sourceInput.rawInput, grounding: { kind: "assumption" } };
  }
  const costOfInaction = { user: context.userCost ?? "unknown", business: "unknown", trust: "unknown" };
  const sentence = (text: string) => `${text.replace(/[。.!?？！]+$/u, "")}${zh ? "。" : "."}`;
  const observation = reported.length ? reported[0]?.text ?? problem : zh ? `待验证的假设是${struggle[0]?.text ?? problem}` : `A hypothesis to verify is that ${struggle[0]?.text ?? problem}`;
  const effect = costOfInaction.user === "unknown" ? (zh ? "持续发生时对参与者的代价仍需核实" : "The participant cost of this difficulty remains unverified")
    : costOfInaction.user;
  const subject = zh ? `当前范围是${actor.role}在${actor.situation}的实际经历`
    : `This framing covers ${actor.role.toLowerCase()} in this situation: ${actor.situation.toLowerCase()}`;
  let statement = [sentence(observation), sentence(effect), sentence(subject)].join(zh ? "" : " ");
  if (specialized && (containsSolution(statement, terms) || /痛点|赋能|抓手|\b(?:seamless|delight)\b/iu.test(statement))) {
    status = "solution-in-disguise";
    statement = zh ? "待验证的任务困难仍需与功能请求分开描述。当前证据不足以判断代价。" : "The workflow difficulty still needs a solution-independent description. Its cost remains unverified.";
  }
  const openQuestions: Question[] = [];
  const add = (text: string, suggestTo: Question["suggestTo"] = "S062") => openQuestions.push({ text, suggestTo });
  if (unresolvedActor || intake === "metric-signal" && !reported.length) add(zh ? "谁的什么行为变了，发生在哪个任务环节？" : "Whose behavior changed, and at which step?");
  if (cannotDistinguish) add(zh ? "哪一个候选问题对应最近的具体案例？" : "Which candidate problem fits a recent specific example?");
  if (!reported.length) add(zh ? "最近一次相关任务中，受影响者具体遇到了什么？" : "What actually happened to the affected person in the last relevant task?");
  for (const [key, value] of Object.entries(costOfInaction)) {
    if (value !== "unknown") continue;
    const label: Record<string, string> = { user: "使用者", business: "业务", trust: "信任或合规" };
    add(zh ? `${label[key] ?? key}侧的实际代价是什么？` : `What cost arises for ${key} if the problem continues?`, key === "business" ? "S009" : "S062");
  }
  if (input.market && input.market !== "US") add(zh ? "是否需要核实个人信息处理的告知同意、关闭推荐选项或未成年人模式？"
    : "Should research verify notice and consent for personal information, recommendation controls, or protections for children?", "S009");
  if (input.market && input.market !== "CN") add(zh ? "是否需要后续核查 COPPA、隐私要求和诱导式设计？"
    : "Should the team review COPPA, applicable privacy rules, and potentially misleading design patterns?", "S009");
  for (const frame of alternatives) add(frame.discriminatingQuestion);
  const inScope = [actor.situation];
  const outOfScope = zh ? [
    { text: "无相同任务经历的人群", reason: "当前研究仅针对实际执行这项任务的角色。" },
    { text: "界面、实现与 KPI 数值", reason: "先确认所述困难及其影响，再由下游工作确定方案和指标口径。" },
  ] : [
    { text: "Groups without experience of the task", reason: "This framing covers people with direct experience of the relevant task." },
    { text: "Interface implementation and numeric KPI targets", reason: "Downstream work defines solutions and measurement after confirming the difficulty." },
  ];
  for (const constraint of input.constraints ?? []) {
    const text = stripNoise(constraint.text);
    if (!text || !safeText(text) || containsSolution(text, terms)) continue;
    if (constraint.kind === "hard") inScope.push(text);
    else outOfScope.push({ text, reason: zh ? "软性条件延后验证，当前先确认核心困难。" : "This soft condition can be checked after the core problem is verified." });
  }
  const version = (prior?.version ?? 0) + 1;
  const frameId = `frame-${fingerprint([sourceInput.rawInput, input.locale, input.market, prior?.frameId, input.chosenProblemIndex, input.constraints, input.synthesisRefs, input.metricContext]).slice(0, 20)}`;
  const handoff = status === "draft" ? { S065: { rootProblem: statement }, S066: { problemStatement: statement }, S067: { problemSection: statement } } : {};
  return { frameId, version, ...(prior ? { previousFrameId: prior.frameId } : {}), status, locale: input.locale, intake: { kind: intake },
    ...(featureRequest ? { strippedSolution: { original: sourceInput.rawInput, impliedProblems: candidates } } : {}), actor, struggle, costOfInaction, inScope, outOfScope,
    outcomeSignals: [signalText(context.signal)], falsifiers: status === "draft" ? falsifiers : [],
    parentProblem: context.parent, alternativeFrames: alternatives, statement, openQuestions, handoff };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return build(input as unknown as Input, tools, specialized); } };
}
export const s064ProblemFramingLoopback = agent("s064-evidence-framing-v1", true);
export const genericProblemFramingBaseline = agent("generic-problem-description-v1", false);
