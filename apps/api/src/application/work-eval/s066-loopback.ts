import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { safeText } from "./s064-context";
import { challenge, converge } from "./s066-convergence";
import { chinese, error, framingFor, makeHmw, readFrame, readGrounding, sharedUnknown } from "./s066-framing";
import { createIdeas, divergenceFor } from "./s066-ideas";
import type { Input, ResearchQuestion } from "./s066-types";

function brainstorm(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const mode = input.mode ?? "full";
  const seeds = input.seedIdeas ?? [];
  const zh = chinese(input);
  if (mode === "stress-test" && !seeds.some(value => value.trim())) return error("STRESS_TEST_NO_SEED");
  if (!input.problemFramingRef && (!input.problemStatement.trim() || !safeText(input.problemStatement))) return error("INPUT_INVALID");
  const source = readFrame(input, tools);
  if ("error" in source) return source;
  const { statement, verifiedActor, divergenceNote } = source;
  const { focus, framing } = framingFor(input, statement, verifiedActor, divergenceNote);
  const grounding = readGrounding(input, tools, statement);
  if ("error" in grounding) return grounding;
  const userId = tools.brainstormContext()?.actorId;
  if (seeds.length && !userId) return error("INPUT_INVALID");
  const sessionId = `brainstorm-${fingerprint([statement, mode, input.locale, input.market, input.constraints,
    input.groundingRefs, input.problemFramingRef, input.minIdeas ?? 8, seeds, userId]).slice(0, 20)}`;
  const common = { sessionId, mode, locale: input.locale, framing };
  const unknown = sharedUnknown(statement, seeds, zh);
  const researchQuestions: ResearchQuestion[] = unknown ? [{ text: unknown, suggestTo: "S062" }] : [];
  if (framing.status !== "ok" || !focus) {
    if (!unknown) researchQuestions.push({ text: zh ? "最近一次任务是谁遇到了什么具体阻碍？请用可观察行为补齐问题框定。"
      : "Who experienced a concrete setback in a recent task? Use observed behavior to complete the frame.", suggestTo: "S062" });
    return { ...common, hmw: [], ideas: [], divergence: divergenceFor([]), provocations: [], shortlist: [], parked: [], researchQuestions };
  }
  const hmw = mode === "stress-test" ? [] : makeHmw(focus, zh);
  const goodHmw = new Set(hmw.filter(row => row.check.hasActor && row.check.hasOutcome && row.check.notSolution).map(row => row.hmwId));
  const target = input.minIdeas ?? 8;
  const { drafts, favorites } = createIdeas(focus, { seeds, userId, findings: grounding.findings, target,
    full: mode === "full", stress: mode === "stress-test", zh, hard: framing.hardConstraints, goodHmw });
  const ideas = drafts.map(row => row.idea);
  if (mode === "stress-test" && ideas.length === 0) return error("STRESS_TEST_NO_SEED");
  const divergence = divergenceFor(ideas, mode === "stress-test" ? undefined : target);
  const violatesMix = !divergence.hasSubtract || !divergence.hasInvert || Object.values(divergence.techniqueShare).some(value => value > 0.5);
  if (mode === "full" && violatesMix) return error("DIVERGENCE_INCOMPLETE");
  if (divergence.shortfall) researchQuestions.push({ text: zh ? "现有任务和约束不足以继续产生不同机制，请补充来自不同场景的真实案例。"
    : "More firsthand examples from different settings are needed to produce additional distinct mechanisms.", suggestTo: "S009" });
  if (mode === "diverge-only") return { ...common, hmw, ideas, divergence, provocations: [], shortlist: [],
    parked: ideas.filter(row => row.hardConstraintConflict).map(row => ({ ideaId: row.ideaId, reason: "hard-constraint" })), researchQuestions };

  const provocations = challenge(drafts, focus, zh);
  if (mode === "full" && unknown && specialized) {
    return { ...common, hmw, ideas, divergence, provocations, shortlist: [],
      parked: ideas.map(row => ({ ideaId: row.ideaId, reason: row.hardConstraintConflict ? "hard-constraint" : "user-deferred" })), researchQuestions };
  }
  const { shortlist, parked, tooManyChampions } = converge(drafts, focus, specialized ? favorites : new Set(), framing.softConstraints, zh, !!unknown);
  if (tooManyChampions) researchQuestions.push({ text: zh ? "偏好的方向超过三个，请确认先验证哪些方向。" : "Choose which of the championed directions to investigate first.", suggestTo: "S062" });
  return { ...common, hmw, ideas, divergence, provocations, shortlist, parked, researchQuestions };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return brainstorm(input as unknown as Input, tools, specialized); } };
}
export const s066ProductBrainstormingLoopback = agent("s066-disciplined-brainstorm-v1", true);
export const genericProductBrainstormingBaseline = agent("generic-idea-workshop-v1", false);
