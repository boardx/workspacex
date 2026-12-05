import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { confirmedActor, containsSecret, opaque, resolveLedger, safeLabel } from "./s197-sources";
import type { S197Candidate, Entry, Input, ReviewTrigger } from "./s197-types";
import { isoDay } from "./source-values";

const keyOf = (item: Pick<S197Candidate, "scope" | "topic">) => JSON.stringify([item.scope, item.topic]);
const keyForChoice = (item: Pick<S197Candidate, "scope" | "topic" | "choice">) => JSON.stringify([item.scope, item.topic, item.choice]);
const deferred = ["proposed", "conditional", "deferred"] as const;
const tentative = (value: S197Candidate["state"]): value is typeof deferred[number] => deferred.some(state => state === value);
const triggerValid = (trigger: ReviewTrigger | undefined) => trigger && (trigger.kind === "date" ? Number.isFinite(isoDay(trigger.value)) : opaque(trigger.value));

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const ledger = resolveLedger(input, tools);
  if ("error" in ledger) return ledger;
  const { read, day, from, through, text, materials, existing, limitations } = ledger;
  const newEntries = [];
  const statusChangeProposals = [];
  const conflicts = [];
  const lookLikeDecisions = [];
  const unattributed = [];
  const reviewDue = [];
  const duplicates = [];
  const proposals = [];
  const active = new Map<string, Entry[]>();
  for (const item of existing) {
    if (item.status !== "active") continue;
    const matches = active.get(keyOf(item)) ?? [];
    matches.push(item);
    active.set(keyOf(item), matches);
    const trigger = item.reviewTrigger;
    if (!trigger || !triggerValid(trigger)) continue;
    if (trigger.kind === "date" && isoDay(trigger.value) <= day) {
      reviewDue.push({ entryId: item.entryId, dueBecause: "date-passed", since: trigger.value });
    } else if (trigger.kind === "event") {
      const record = read(trigger.value);
      if (record?.kind === "decision-event" && record.eventId === trigger.value && record.scope === item.scope
        && isoDay(record.occurredOn) >= isoDay(item.decidedAt) && isoDay(record.occurredOn) <= day) {
        reviewDue.push({ entryId: item.entryId, dueBecause: "event-occurred", since: record.occurredOn });
      }
    }
  }
  const all = input.mode === "review-due" ? [] : materials.flatMap(material => material.record.segments.flatMap(candidate => {
    const date = isoDay(candidate.decidedAt);
    return opaque(candidate.id) && opaque(candidate.anchor) && material.record.anchors.includes(candidate.anchor)
      && opaque(candidate.scope) && date >= from && date <= through && date <= isoDay(material.record.asOf)
      ? [{ candidate, material, date, quoteRef: material.ref + "#" + candidate.anchor }] : [];
  })).sort((a,b) => a.date - b.date || a.quoteRef.localeCompare(b.quoteRef));
  const checkedActors = new Map(all.map(row => [row.quoteRef, confirmedActor(row.candidate, row.material.record)]));
  const possible = all.filter(row => checkedActors.get(row.quoteRef) && !tentative(row.candidate.state));
  const confidential = new Set(all.filter(row => row.material.restricted || containsSecret(row.candidate)).map(row => keyForChoice(row.candidate)));
  const parallelChoices = new Map<string, Set<string>>();
  for (const { candidate } of possible) {
    const choices = parallelChoices.get(keyOf(candidate)) ?? new Set<string>();
    choices.add(candidate.state === "rejected" || candidate.state === "reversed" ? "state:reversed" : candidate.choice);
    parallelChoices.set(keyOf(candidate), choices);
  }
  const seenCandidates = new Set<string>();
  const staged = new Set<string>();
  const pendingChanges = new Set<string>();
  for (const { candidate, material, date, quoteRef } of all) {
    if (seenCandidates.has(candidate.id)) {
      limitations.push(text("重复候选标识待复核。", "A repeated candidate identifier requires review."));
      continue;
    }
    seenCandidates.add(candidate.id);
    if (tentative(candidate.state)) {
      lookLikeDecisions.push({ quoteRef, currentState: candidate.state, missingEvidence: text("缺少最终确认记录。", "The final confirmation record is missing.") });
      continue;
    }
    const actor = checkedActors.get(quoteRef);
    if (!actor) {
      unattributed.push({ quoteRef, reason: candidate.decider?.kind === "agent" || candidate.decider?.kind === "user"
        && /^(?:agent|bot|ai)(?:[:_-]|$)/iu.test(candidate.decider.userId) ? "decider-is-agent" : "no-decider-identifiable" });
      continue;
    }
    const matching = active.get(keyOf(candidate)) ?? [];
    const verifiedTransition = new Map((candidate.transition ?? []).flatMap(change =>
      matching.some(item => item.entryId === change.entryId && isoDay(item.decidedAt) <= date)
        && opaque(change.anchor) && material.record.anchors.includes(change.anchor)
        && (candidate.state === "reversed" || candidate.state === "rejected" ? change.change === "reversed" : true)
        ? [[change.entryId, { change: change.change, evidenceRef: material.ref + "#" + change.anchor }] as const] : []));
    const conflicting = matching.filter(item => item.choice !== candidate.choice && !verifiedTransition.has(item.entryId));
    if (conflicting.length) {
      conflicts.push(...conflicting.map(item => ({ candidateId: candidate.id, existingEntryId: item.entryId,
        note: text("现行条目与候选决定冲突，待人工判断。", "The active entry conflicts with the candidate and requires human review.") })));
      continue;
    }
    if ((parallelChoices.get(keyOf(candidate))?.size ?? 0) > 1) {
      limitations.push(text("同一范围的未入账候选相互冲突，未创建写入提议。", "Conflicting unlogged candidates were withheld for review."));
      continue;
    }
    if (!full && verifiedTransition.size) continue;
    for (const [entryId, change] of verifiedTransition) {
      if (pendingChanges.has(entryId)) continue;
      pendingChanges.add(entryId);
      statusChangeProposals.push({ entryId, ...change, byCandidateId: candidate.id });
      proposals.push({ kind: "update-entry-status", candidateId: candidate.id, entryId,
        payload: { entryId, change: change.change, requiresHumanConfirmation: true }, evidenceRef: change.evidenceRef });
    }
    if (candidate.state === "reversed" || candidate.state === "rejected") continue;
    const existingDuplicate = matching.find(item => item.choice === candidate.choice && !verifiedTransition.has(item.entryId));
    if (existingDuplicate) {
      duplicates.push({ candidateId: candidate.id, existingEntryId: existingDuplicate.entryId });
      continue;
    }
    const semanticId = keyForChoice(candidate);
    if (staged.has(semanticId)) continue;
    staged.add(semanticId);
    const masked = confidential.has(semanticId);
    const options = masked ? [] : (candidate.options ?? []).flatMap(row => {
      const option = safeLabel(row.option);
      return option && opaque(row.anchor) && material.record.anchors.includes(row.anchor) ? [{ option, anchor: row.anchor }] : [];
    });
    const anchor = candidate.rationaleAnchor && opaque(candidate.rationaleAnchor) && material.record.anchors.includes(candidate.rationaleAnchor)
      ? candidate.rationaleAnchor : candidate.anchor;
    const brief = masked ? undefined : read(candidate.relatedBriefRef);
    const trigger = !masked && triggerValid(candidate.reviewTrigger) ? candidate.reviewTrigger : undefined;
    const gaps = [
      ...(!options.length ? ["options-not-recorded"] : []), ...(!trigger ? ["review-trigger-not-recorded"] : []),
      ...(!candidate.reversibility ? ["reversibility-not-recorded"] : []),
    ];
    const subject = masked ? text("保密事项（内容见授权原件）", "Confidential decision (see authorized source)")
      : safeLabel(candidate.subject) || text("已确认事项（见原始记录）", "Confirmed decision (see source)");
    newEntries.push({ candidateId: candidate.id, subject, decidedAt: candidate.decidedAt, scope: candidate.scope, decider: actor,
      optionsConsidered: options.length ? options : "not-recorded", rationale: { anchor, quoteRef: material.ref + "#" + anchor },
      reversibility: candidate.reversibility ?? "unknown", ...(trigger ? { reviewTrigger: trigger } : {}),
      ...(brief?.kind === "decision-brief" && brief.scope === candidate.scope && brief.approvedForLedger ? { relatedBriefRef: candidate.relatedBriefRef } : {}),
      evidenceRefs: [...new Set([quoteRef, material.ref + "#" + anchor])], visibility: masked ? "restricted" : "normal", gaps,
      confirmationState: "awaiting-human-confirmation" });
    const fact = masked || !candidate.scope.startsWith("project:") ? undefined : read(candidate.projectDecisionFactRef);
    const project = fact?.kind === "decision-project-fact" && fact.scope === candidate.scope && fact.eligible;
    proposals.push({ kind: project ? "adopt-as-project-decision" : "create-decision-entry", candidateId: candidate.id,
      payload: { candidateId: candidate.id, requiresHumanConfirmation: true, ...(project ? { factRef: candidate.projectDecisionFactRef } : {}) },
      evidenceRef: quoteRef });
  }
  if (input.mode === "log-decision" && input.userStatement
    && !newEntries.some(entry => entry.subject === input.userStatement?.text.trim())) {
    lookLikeDecisions.push({ quoteRef: "caller-statement", currentState: "proposed",
      missingEvidence: text("转述需要可核实的决定来源。", "A reported statement needs a verifiable decision source.") });
  }
  return { mode: input.mode, newEntries, statusChangeProposals, conflicts, lookLikeDecisions, unattributed, reviewDue, duplicates,
    proposals, limitations: [...new Set(limitations)] };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s197DecisionLoggingLoopback = agent("s197-decision-logging-v1", true);
export const genericDecisionLoggingBaseline = agent("generic-decision-logging-v1", false);
