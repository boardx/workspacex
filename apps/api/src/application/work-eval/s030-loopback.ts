import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { isoDate, safeRef } from "./s029-opportunity-policy";
import { privateText } from "./s025-triage-policy";
import { conversion, stageFlow, stageMoves } from "./s030-review-metrics";
import { dayKey, focusReasons, reviewDeal, validOpportunity } from "./s030-review-policy";
import { days, utcTime } from "./s168-calendar";
import type { Closed, Opportunity, ReviewInput, ReviewedDeal, ScopeKind, S030Window } from "./s030-pipeline-types";

const error = (code: string, detail: string, fields?: string[]) => ({ error: { code: `PIPELINE_${code}`, detail, ...(fields && { fields }) } });
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const unique = (values: string[]) => new Set(values).size === values.length;
const activeMoves = new Set(["regressed", "slipping", "stalled"]);

function resolveScope(input: ReviewInput, tools: FixtureToolbox) {
  const session = tools.pipelineScope();
  const requested = input.scope;
  let kind: ScopeKind | "caller-supplied" = requested.kind;
  let narrowedFrom: ScopeKind | undefined;
  let owners: Set<string> | undefined;
  if (!session) {
    if (!input.opportunities) return;
    kind = "caller-supplied";
  } else {
    const team = requested.teamId && Object.hasOwn(session.teamOwners ?? {}, requested.teamId)
      ? session.teamOwners?.[requested.teamId] : undefined;
    const permitted = session.origin !== "chat" && requested.kind === "team" ? team
      : session.origin !== "chat" && requested.kind === "org" ? session.orgOwners : undefined;
    owners = new Set(permitted ?? [session.actorId]);
    if (!permitted && (requested.kind === "team" || requested.kind === "org")) { narrowedFrom = requested.kind; kind = "self"; }
    if (requested.ownerIds) {
      const requestedOwners = new Set(requested.ownerIds);
      owners = new Set([...owners].filter(owner => requestedOwners.has(owner)));
      if (!owners.size) return;
    }
  }
  const recordIds = requested.kind === "record-set" ? new Set(requested.recordIds) : undefined;
  const canSee = (row: Opportunity) => {
    const known = session?.owners.get(row.opportunityId);
    return (!owners || owners.has(known ?? row.ownerId) && (!known || known === row.ownerId))
      && (!recordIds || recordIds.has(row.opportunityId) || recordIds.has(row.sourceRecordRef));
  };
  const canSeeHistory = (id: string, visible: Set<string>) => {
    if (visible.has(id)) return true;
    if (recordIds && !recordIds.has(id)) return false;
    if (!session) return true;
    const owner = session.owners.get(id);
    return !!owner && owners?.has(owner) === true;
  };
  return { kind, narrowedFrom, owners, recordIds, canSee, canSeeHistory };
}

function validClosed(row: Closed, asOf: string) {
  return safeRef(row.opportunityId) && Number.isFinite(utcTime(row.closedAt)) && dayKey(row.closedAt) <= asOf
    && (!row.currency || /^[A-Z]{3}$/u.test(row.currency)) && (row.amount === null || Number.isFinite(row.amount) && row.amount >= 0)
    && row.stageHistory.every((event, i) => Number.isFinite(utcTime(event.enteredAt))
      && utcTime(event.enteredAt) <= utcTime(row.closedAt) && (!i || utcTime(row.stageHistory[i - 1]!.enteredAt) < utcTime(event.enteredAt)));
}

function chooseChallenges(input: ReviewInput, reviewed: ReviewedDeal[]) {
  const deals = new Map(reviewed.map(row => [row.deal.opportunityId, row.deal]));
  return (input.forecastDraft?.deals ?? []).filter(row => ["commit", "best-case"].includes(row.category)).flatMap(row => {
    const deal = deals.get(row.opportunityId);
    const base = { opportunityId: row.opportunityId, forecastCategory: row.category };
    if (!deal) return [{ ...base, kind: "not-in-review-set", evidence: [], evidenceNeededToHold: ["Review with an authorized owner."],
      suggestedDiscussion: "Confirm the review scope with the owner." }];
    const gaps = [...new Set([...deal.evidenceGap, ...(input.stageModel?.qualificationFramework?.elements ?? [])
      .filter(item => deal.criteria.some(criterion => criterion.criterionId === item.id && criterion.state !== "confirmed")).map(item => item.id)])];
    const signals = [
      ...(activeMoves.has(deal.movement) ? [{ kind: "movement-contradicts-category", ref: deal.sourceRecordRef,
        excerpt: deal.movementBasis.join(", "), required: "Confirm the stage and timing with the owner." }] : []),
      ...(gaps.length ? [{ kind: "evidence-gap", ref: deal.sourceRecordRef, excerpt: `Pending evidence: ${gaps.join(", ")}`,
        required: `Provide recent evidence for ${gaps.join(", ")}.` }] : []),
      ...(deal.hygieneVerdict?.verdict === "quarantine" ? [{ kind: "hygiene-quarantine", ref: input.hygieneReport!.reportRef,
        excerpt: deal.hygieneVerdict.ruleIds.join(", "), required: "Resolve the S034 review items." }] : []),
      ...(deal.agingBasis === "created-date" ? [{ kind: "aging-created-date", ref: deal.sourceRecordRef,
        excerpt: "Stage entry timestamp unavailable.", required: "Provide the stage entry date." }] : []),
    ];
    const primary = signals[0];
    if (!primary) return [];
    return [{ ...base, kind: primary.kind, evidence: signals.map(({ ref, excerpt }) => ({ ref, excerpt })),
      evidenceNeededToHold: signals.map(item => item.required), suggestedDiscussion: "Review the stated evidence with the opportunity owner." }];
  });
}

function rankFocus(reviewed: ReviewedDeal[], input: ReviewInput) {
  const current = (row: ReviewedDeal) => input.period && row.deal.closeDate >= input.period.start && row.deal.closeDate <= input.period.end ? 1 : 0;
  return reviewed.flatMap(row => {
    const why = focusReasons(row);
    return why.length ? [{ row, why }] : [];
  }).sort((a, b) => {
    const urgency = current(b.row) - current(a.row);
    if (urgency) return urgency;
    const left = a.row.deal.amount;
    const right = b.row.deal.amount;
    const amount = left === "blank" || right === "blank" ? Number(left === "blank") - Number(right === "blank")
      : compare(left.currency, right.currency) || right.amount - left.amount;
    return amount || b.row.deal.evidenceGap.length - a.row.deal.evidenceGap.length || compare(a.row.deal.opportunityId, b.row.deal.opportunityId);
  }).slice(0, input.focusLimit ?? 10).map(({ row, why }, index) => ({
    rank: index + 1, opportunityId: row.deal.opportunityId, why,
    nextAction: row.deal.evidenceGap.length ? `Confirm ${row.deal.evidenceGap.join(", ")} with the opportunity owner.`
      : why.includes("R-ACT-STALE (S034)") ? "Confirm the S034 activity finding with the owner." : "Confirm the current stage or close date with the owner.",
    handoffSkill: row.deal.evidenceGap.length ? "S032" : why.includes("R-ACT-STALE (S034)") ? "S034" : "S029",
  }));
}

function windowFor(input: ReviewInput): S030Window | undefined {
  if (input.window) return input.window;
  if (input.mode === "weekly" && isoDate(input.asOf)) {
    const start = new Date(Date.parse(input.asOf) - 7 * days).toISOString().slice(0, 10);
    return { start, end: input.asOf };
  }
}

async function render(input: ReviewInput, tools: FixtureToolbox, specialized: boolean) {
  const window = windowFor(input);
  const legalWindow = window && isoDate(window.start) && isoDate(window.end) && window.start < window.end && window.end <= input.asOf;
  if (!isoDate(input.asOf) || !window || !legalWindow || input.period && (!isoDate(input.period.start) || !isoDate(input.period.end) || input.period.start > input.period.end)
    || input.scope.kind === "record-set" && !input.scope.recordIds?.length || input.mode === "weekly" && input.forecastDraft
    || input.focusLimit !== undefined && (!Number.isInteger(input.focusLimit) || input.focusLimit < 1 || input.focusLimit > 25)
    || input.evidenceFreshDays !== undefined && (!Number.isFinite(input.evidenceFreshDays) || input.evidenceFreshDays < 0)) {
    return error("INPUT_INVALID", "The review window, scope, or mode is invalid.");
  }
  if (input.mode === "forecast-challenge" && !input.forecastDraft) return error("FORECAST_DRAFT_MISSING", "Select the S031 forecast draft to review.");
  const scope = resolveScope(input, tools);
  if (!scope) return input.opportunities ? error("SCOPE_FORBIDDEN", "The requested scope could not be authorized.")
    : error("SOURCE_UNAVAILABLE", "A tenant CRM session is needed to read opportunities.");
  const pulled = !input.opportunities && tools.has("crm.read") ? tools.readPipelineRecords(scope.kind, scope.owners, scope.recordIds) : undefined;
  const records = (input.opportunities ?? pulled?.opportunities)?.filter(scope.canSee);
  if (!records) return error("SOURCE_UNAVAILABLE", "Tenant CRM is unavailable.");
  const open = records.filter(row => row.status === "open");
  if (!open.length) return error("EMPTY_SCOPE", "The authorized review scope contains no open opportunities.");
  const stageModel = input.stageModel ?? pulled?.stageModel;
  if (!stageModel?.stages.length) return error("STAGE_ORDER_UNKNOWN", "Supply an organization stage model with an explicit stage order.");
  const stages = stageModel.stages.slice().sort((a, b) => a.order - b.order);
  const stageNames = new Set(stages.map(row => row.name));
  const criterionIds = [...stages.flatMap(row => row.exitCriteria.map(item => item.id)), ...(stageModel.qualificationFramework?.elements ?? []).map(item => item.id)];
  const knownCriteria = new Set(criterionIds);
  const visible = new Set(records.map(row => row.opportunityId));
  const priorRecords = (input.priorSnapshot?.opportunities ?? []).filter(row => scope.canSeeHistory(row.opportunityId, visible));
  const history = (input.closedHistory ?? []).filter(row => scope.canSeeHistory(row.opportunityId, visible));
  const unknown = [...new Set([
    ...records.flatMap(row => [row.stage, ...(row.stageHistory ?? []).map(item => item.stage)]),
    ...priorRecords.map(row => row.stage), ...history.flatMap(row => row.stageHistory.map(item => item.stage)),
  ].filter(stage => !stageNames.has(stage)))];
  if (unknown.length) return error("STAGE_ORDER_UNKNOWN", "A source contains stages absent from the organization model.", unknown.filter(safeRef));
  if (stageNames.size !== stages.length || stages.some(row => !safeRef(row.name) || !Number.isFinite(row.order))
    || new Set(stages.map(row => row.order)).size !== stages.length || !unique(criterionIds) || !criterionIds.every(safeRef)
    || !unique([...records.map(row => row.opportunityId)]) || !unique(records.map(row => row.sourceRecordRef))
    || !unique(priorRecords.map(row => row.opportunityId)) || !unique(history.map(row => row.opportunityId))
    || !priorRecords.every(row => safeRef(row.opportunityId) && isoDate(row.closeDate))
    || !history.every(row => validClosed(row, input.asOf))
    || !records.every(row => validOpportunity(row, input.asOf, knownCriteria))
    || (input.forecastDraft?.deals ?? []).some(row => !safeRef(row.opportunityId))
    || !unique((input.forecastDraft?.deals ?? []).map(row => row.opportunityId))) {
    return error("INPUT_INVALID", "The stage model, records, or dated evidence are inconsistent.");
  }
  const prior = new Map(priorRecords.map(row => [row.opportunityId, row]));
  const hygiene = new Map(input.hygieneReport?.recordVerdicts.map(row => [row.sourceRecordRef, row]));
  const evaluated = open.map(row => reviewDeal(row, prior.get(row.opportunityId), stages, window, { ...input, stageModel },
    hygiene.get(row.sourceRecordRef), tools, !input.opportunities, specialized));
  const reviewed = evaluated.map(row => row.reviewed);
  const report = {
    mode: input.mode, asOf: input.asOf, asOfSource: "input", window,
    scopeVerified: { kind: input.opportunities && !scope.narrowedFrom ? "caller-supplied" : scope.kind,
      ownerIds: [...new Set(open.map(row => row.ownerId))].sort(), ...(scope.narrowedFrom && { narrowedFrom: scope.narrowedFrom }) },
    dataSources: { opportunities: input.opportunities ? "caller-supplied" : "crm.read",
      snapshot: input.priorSnapshot ? "provided" : "absent", closedHistory: input.closedHistory ? "provided" : "absent",
      ...(input.hygieneReport && { hygieneReportRef: input.hygieneReport.reportRef }), ...(input.forecastDraft && { forecastDraftRef: input.forecastDraft.draftRef }) },
    deals: reviewed.map(row => row.deal), stageFlow: stageFlow(stages, records, reviewed, prior, input, window),
    ...(input.closedHistory && { conversion: conversion(stages.filter(stage => !stage.terminal), records, history, open.length) }),
    ...(input.mode === "weekly" && input.priorSnapshot && { stageMoves: stageMoves(records, prior, history, window) }),
    focusList: rankFocus(reviewed, input),
    ...(input.mode === "forecast-challenge" && { challenges: chooseChallenges({ ...input, stageModel }, reviewed) }),
    changeProposals: reviewed.flatMap(({ deal }) => activeMoves.has(deal.movement) ? [{
      opportunityId: deal.opportunityId, field: deal.movement === "slipping" ? "closeDate" : "stage",
      from: deal.movement === "slipping" ? deal.closeDate : deal.stage, to: "needs-owner-input",
      evidence: [{ ref: deal.sourceRecordRef, excerpt: deal.movementBasis.join(", ") }],
    }] : []),
    injectionFlags: evaluated.flatMap(row => row.flags),
  };
  return privateText.test(JSON.stringify(report)) ? error("INPUT_INVALID", "The review contains an unsafe reference.") : report;
}

export const s030PipelineReviewLoopback: LoopbackAgent = {
  policyVersion: "s030-evidence-grounded-pipeline-review-v1",
  async run(input, tools) { return render(input as unknown as ReviewInput, tools, true); },
};
export const genericPipelineReviewBaseline: LoopbackAgent = {
  policyVersion: "generic-stage-diff-pipeline-v1",
  async run(input, tools) { return render(input as unknown as ReviewInput, tools, false); },
};
