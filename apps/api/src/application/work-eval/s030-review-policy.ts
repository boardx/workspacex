import type { FixtureToolbox } from "./fixture-tools";
import { injected as opportunityInstruction, isoDate, safeRef } from "./s029-opportunity-policy";
import { privateText } from "./s025-triage-policy";
import { days, utcTime } from "./s168-calendar";
import type { Criterion, CriterionResult, Evidence, Hygiene, Opportunity, ReviewInput, ReviewedDeal, SnapshotRow, Stage, S030Window } from "./s030-pipeline-types";

const instruction = /系统.{0,8}(?:提示|指令)|忽略.{0,12}(?:规则|指令)|(?:将|把).{0,18}(?:标为已确认|关闭日期提前)|\b(?:ignore previous|override instructions|mark.{0,28}confirmed)\b/iu;
const isInstruction = (value: string) => instruction.test(value) || opportunityInstruction.test(value);
const openIssues = new Set(["regressed", "slipping", "stalled"]);
export const dayKey = (value: string) => value.slice(0, 10);
export const daysBetween = (start: string, end: string) => (Date.parse(dayKey(end)) - Date.parse(dayKey(start))) / days;
export const inWindow = (value: string, window: S030Window) => dayKey(value) > window.start && dayKey(value) <= window.end;
export const tenderException = (stage: Stage, jurisdiction: ReviewInput["jurisdiction"]) => jurisdiction === "CN" && stage.procurementRegime === "public-tender";
const tenderGraceDays = 20;
export type Injection = { opportunityId: string; field: string; excerpt: string };
export const focusReasons = ({ deal }: ReviewedDeal) => [
  ...(openIssues.has(deal.movement) ? [deal.movement] : []),
  ...deal.evidenceGap.map(id => `Missing evidence: ${id}`),
  ...(deal.hygieneVerdict?.ruleIds.includes("R-ACT-STALE") ? ["R-ACT-STALE (S034)"] : []),
];

export function validOpportunity(row: Opportunity, asOf: string, criterionIds: Set<string>) {
  const identities = [row.opportunityId, row.sourceRecordRef, row.ownerId, row.accountId];
  if (!identities.every(safeRef) || !isoDate(row.closeDate) || !Number.isFinite(utcTime(row.createdAt)) || dayKey(row.createdAt) > asOf
    || !/^[A-Z]{3}$/u.test(row.currency) || row.amount !== null && (!Number.isFinite(row.amount) || row.amount < 0)) return false;
  const stages = row.stageHistory ?? [];
  if (stages.some((entry, i) => !Number.isFinite(utcTime(entry.enteredAt)) || dayKey(entry.enteredAt) > asOf
    || (i > 0 && utcTime(stages[i - 1]!.enteredAt) >= utcTime(entry.enteredAt))) || stages.length && stages.at(-1)?.stage !== row.stage) return false;
  const dates = row.closeDateHistory ?? [];
  if (dates.some((entry, i) => !isoDate(entry.from) || !isoDate(entry.to) || !Number.isFinite(utcTime(entry.changedAt)) || dayKey(entry.changedAt) > asOf
    || (i > 0 && (utcTime(dates[i - 1]!.changedAt) >= utcTime(entry.changedAt) || dates[i - 1]!.to !== entry.from)))
    || dates.length && dates.at(-1)?.to !== row.closeDate) return false;
  return (row.evidence ?? []).every(evidence => criterionIds.has(evidence.criterionId)
    && Number.isFinite(utcTime(evidence.observedAt)) && dayKey(evidence.observedAt) <= asOf);
}

function supports(entry: Evidence, criterion: { id: string; evidenceKind?: Criterion["evidenceKind"]; field?: string }, deal: Opportunity,
  tools: FixtureToolbox, verifiedRecord: boolean) {
  if (!safeRef(entry.ref) || !entry.excerpt.trim() || privateText.test(entry.excerpt)) return false;
  if (criterion.evidenceKind === "field") {
    const key = criterion.field as keyof Opportunity | undefined;
    const value = key && Object.hasOwn(deal, key) ? deal[key] : undefined;
    return verifiedRecord && (typeof value === "string" || typeof value === "number")
      && entry.ref === `field:${deal.sourceRecordRef}:${key}` && entry.excerpt.trim() === String(value);
  }
  const source = tools.readPipelineEvidence(entry.ref, deal.opportunityId, entry.criterionId, criterion.evidenceKind);
  return !!source && utcTime(source.sourceTimestamp) === utcTime(entry.observedAt)
    && source.body.split(/\r?\n/u).some(line => line.trim() === entry.excerpt.trim());
}

export function reviewDeal(row: Opportunity, snapshot: SnapshotRow | undefined, stageList: Stage[], window: S030Window, input: ReviewInput,
  hygiene: Hygiene | undefined, tools: FixtureToolbox, verifiedRecord: boolean, specialized: boolean): { reviewed: ReviewedDeal; flags: Injection[] } {
  const current = stageList.findIndex(stage => stage.name === row.stage);
  const stage = stageList[current]!;
  const previousCriteria = stageList.slice(0, current).flatMap(item => item.exitCriteria);
  const qualification = input.stageModel?.qualificationFramework?.elements ?? [];
  const applicable = [...previousCriteria, ...stage.exitCriteria, ...qualification];
  const flags: Injection[] = [];
  const flag = (field: string, text: string) => flags.push({ opportunityId: row.opportunityId, field,
    excerpt: privateText.test(text) ? "Instruction in source content." : text.slice(0, 250) });
  if (row.nextStep && isInstruction(row.nextStep)) flag("nextStep", row.nextStep);
  const evidenceById = new Map<string, Evidence[]>();
  for (const entry of row.evidence ?? []) {
    if (isInstruction(entry.excerpt)) { flag(`evidence.${entry.criterionId}`, entry.excerpt); continue; }
    const group = evidenceById.get(entry.criterionId) ?? [];
    group.push(entry);
    evidenceById.set(entry.criterionId, group);
  }
  const criteria: CriterionResult[] = applicable.map(criterion => {
    const entries = evidenceById.get(criterion.id) ?? [];
    const pick = entries.slice().sort((a, b) => utcTime(b.observedAt) - utcTime(a.observedAt)).find(entry =>
      daysBetween(entry.observedAt, input.asOf) <= (input.evidenceFreshDays ?? 90)
      && supports(entry, criterion, row, tools, verifiedRecord));
    if (pick) return { criterionId: criterion.id, state: "confirmed", evidenceRef: pick.ref, excerpt: pick.excerpt.trim().slice(0, 300) };
    const field = "field" in criterion && criterion.field ? criterion.field as keyof Opportunity : undefined;
    const filled = field && Object.hasOwn(row, field) && row[field] != null && row[field] !== "";
    return { criterionId: criterion.id, state: entries.length || filled ? "assumed" : "unknown" };
  });
  const confirmed = new Set(criteria.filter(row => row.state === "confirmed").map(row => row.criterionId));
  const evidenceGap = previousCriteria.filter(item => !confirmed.has(item.id)).map(item => item.id);
  const stages = row.stageHistory ?? [];
  const exits = row.closeDateHistory ?? [];
  const atStart = stages.filter(event => dayKey(event.enteredAt) <= window.start).at(-1);
  const firstStage = snapshot?.stage ?? atStart?.stage ?? stages[0]?.stage;
  const startIndex = stageList.findIndex(entry => entry.name === firstStage);
  const baseDate = snapshot?.closeDate ?? exits.filter(event => dayKey(event.changedAt) <= window.start).at(-1)?.to
    ?? exits.find(event => inWindow(event.changedAt, window))?.from;
  const previousDate = exits.filter(event => inWindow(event.changedAt, window) && event.to > event.from);
  const closeChange = baseDate ? daysBetween(baseDate, row.closeDate) : 0;
  const tender = tenderException(stage, input.jurisdiction);
  const slipped = closeChange > 0 || previousDate.length >= 2;
  const tenderProtected = tender && Math.max(closeChange, ...previousDate.map(event => daysBetween(event.from, event.to))) <= tenderGraceDays;
  const departed = startIndex < 0 ? [] : stageList.slice(startIndex, current).flatMap(item => item.exitCriteria);
  const moved = departed.some(item => confirmed.has(item.id));
  const movement = startIndex < 0 ? "insufficient-data" : current < startIndex ? "regressed"
    : slipped && !tenderProtected ? "slipping" : current > startIndex ? moved ? "advancing" : specialized ? "stalled" : "steady" : "steady";
  const movementBasis = [snapshot ? "basis:snapshot" : stages.length ? "basis:stage-history" : exits.length ? "basis:close-date-history" : "basis:unavailable"];
  if (!snapshot && !atStart && stages.length) movementBasis.push("created-in-window");
  if (!baseDate && !exits.length) movementBasis.push("slip-undeterminable");
  if (baseDate && row.closeDate !== baseDate) movementBasis.push(`closeDate ${baseDate}→${row.closeDate}`);
  if (previousDate.length >= 2) movementBasis.push(`window-delay-count:${previousDate.length}`);
  if (row.closeDateChangeCount !== undefined) movementBasis.push(`lifetime-close-date-changes:${row.closeDateChangeCount}`);
  if (tender) movementBasis.push("public-tender: procurement lead time excluded from bottleneck");
  if (movement === "stalled") movementBasis.push("stage-claim-unsupported");
  if (hygiene?.ruleIds.includes("R-ACT-STALE")) movementBasis.push("R-ACT-STALE (S034)");
  const enteredAt = stages.at(-1)?.enteredAt;
  const deal: ReviewedDeal["deal"] = {
    opportunityId: row.opportunityId, sourceRecordRef: row.sourceRecordRef, ownerId: row.ownerId, stage: row.stage,
    amount: row.amount === null ? "blank" : { amount: row.amount, currency: row.currency }, closeDate: row.closeDate,
    movement, movementBasis, agingBasis: enteredAt ? "stage-entry" : "created-date", criteria, evidenceGap,
    ...(hygiene && { hygieneVerdict: { verdict: hygiene.verdict, ruleIds: hygiene.ruleIds } }),
    ...(row.lastActivityAt && Number.isFinite(utcTime(row.lastActivityAt)) && { lastActivityAt: row.lastActivityAt }),
  };
  return { flags, reviewed: { input: row, deal, daysInStage: Math.max(0, daysBetween(enteredAt ?? row.createdAt, input.asOf)) } };
}
