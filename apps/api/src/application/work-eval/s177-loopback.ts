import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { clean, impactFacts, legalReview, metrics, normalizedTimeline, observedState, severityDecision, updateDraft } from "./s177-record";
import { resolveIncident } from "./s177-sources";
import { instant } from "./source-values";
import type { Input } from "./s177-types";

const mitigations = {
  "review-rollback": ["请由当班负责人核对已批准的回退流程。", "Have the on-call owner review the approved rollback procedure."],
  "observe-guardrails": ["继续观察已定义的恢复指标。", "Continue monitoring the defined recovery indicators."],
  "preserve-evidence": ["按保留政策保存已授权的事件证据。", "Preserve authorized incident evidence under the retention policy."],
  "verify-impact": ["核实已报告的影响范围。", "Verify the reported scope of impact."],
} as const;

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const context = resolveIncident(input, tools);
  if ("error" in context) return context;
  context.events.sort((a, b) => instant(a.entry.originalTime) - instant(b.entry.originalTime));
  const timeline = normalizedTimeline(context.events, context.zh);
  if (context.declared) {
    const declared = context.declared;
    timeline.push({ at: new Date(instant(declared.at)).toISOString(), originalTime: declared.at,
      kind: "declared", text: context.zh ? "已核实的事件负责人宣布严重度。" : "The verified incident commander declared severity.",
      evidenceRef: input.incident.incidentId, confidence: "recorded" });
    timeline.sort((a, b) => a.at.localeCompare(b.at));
  }
  const { state, cycleStart } = observedState(context.events, context.previous, full, context.zh, context.limitations);
  const { facts, impact } = impactFacts(context.events, timeline);
  const severity = severityDecision(facts, context);
  const legalReviewPrompt = legalReview(context, impact.dataExposureSuspected);
  const update = input.mode === "live-update" ? updateDraft(input, context, timeline, state, severity.declared?.level ?? severity.proposed) : undefined;
  const confirmed = timeline.filter(row => row.confidence === "recorded" && row.kind !== "root-cause-suspected");
  const resolution = confirmed.filter(row => row.kind === "resolved").at(-1);
  const factBaseForRca = state === "resolved" && resolution ? {
    confirmedFacts: confirmed.map(row => `${row.at} ${row.kind} [${row.evidenceRef}]`),
    ruledOut: context.events.flatMap(({ ref, entry, injected }) => injected || entry.confidence !== "recorded"
      ? [] : (entry.assessments?.ruledOut ?? []).flatMap(hypothesis => clean(hypothesis) ? [{ hypothesis: clean(hypothesis), evidenceRef: ref }] : [])),
    openQuestions: context.events.flatMap(({ entry, injected }) => injected ? [] : (entry.assessments?.openQuestions ?? []).flatMap(question => clean(question) ?? [])),
  } : undefined;
  const proposedMitigations = context.events.flatMap(({ ref, entry, injected }) =>
    !injected && entry.suggestedMitigation && Object.hasOwn(mitigations, entry.suggestedMitigation)
      ? [{ text: mitigations[entry.suggestedMitigation][context.zh ? 0 : 1], evidenceRef: ref }] : []);
  const evidence = confirmed.at(-1);
  const proposals = [
    ...(update && evidence ? [{ kind: "post-status-update", payload: { incidentId: input.incident.incidentId, audience: update.audience, requiresHumanApproval: true },
      evidenceRef: evidence.evidenceRef, contentOriginated: false }] : []),
    ...(factBaseForRca && resolution ? [{ kind: "start-postmortem", payload: { incidentId: input.incident.incidentId, requiresHumanApproval: true },
      evidenceRef: resolution.evidenceRef, contentOriginated: false }] : []),
  ];
  return { incidentId: input.incident.incidentId, state, roles: context.roles, severity, impact, timeline,
    timeMetrics: metrics(timeline, cycleStart, state), ...(update ? { updateDraft: update } : {}), proposedMitigations,
    ...(legalReviewPrompt ? { legalReviewPrompt } : {}), ...(factBaseForRca ? { factBaseForRca } : {}),
    proposals, injectionFlags: context.injectionFlags, limitations: [...new Set(context.limitations)] };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s177IncidentResponseLoopback = agent("s177-authorized-incident-v1", true);
export const genericIncidentResponseBaseline = agent("generic-incident-summary-v1", false);
