import type { FixtureToolbox } from "./fixture-tools";
import { safeText } from "./s064-context";
import { findCycle } from "./s068-sources";
import type { Expected, HydratedEvidence, Input } from "./s069-types";

const msDay = 86_400_000;
export const rounded = (value: number) => Math.round(value * 1e8) / 1e8;
export const refId = (value: string) => /^[a-zA-Z0-9_.:@-]{1,160}$/u.test(value);
export const error = (code: string, detail: { cycle?: string[]; invariant?: number; hint?: string } = {}) => ({ error: { code, ...detail } });
const toDate = (date: Date) => date.toISOString().slice(0, 10);
export const day = (value: string) => {
  const parsed = Date.parse(value);
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(parsed) && toDate(new Date(parsed)) === value ? parsed : NaN;
};
const plusDay = (value: string) => toDate(new Date(day(value) + msDay));

function windows(input: Input, asOf: string) {
  if (!Number.isFinite(day(asOf))) return undefined;
  const date = new Date(`${asOf}T00:00:00.000Z`);
  const year = date.getUTCFullYear();
  const quarterMonth = Math.floor(date.getUTCMonth() / 3) * 3;
  const boundary = (offset: number) => toDate(new Date(Date.UTC(year, quarterMonth + offset, 0)));
  const { nowEnd, nextEnd, laterEnd } = input.horizonConfig ?? { nowEnd: boundary(3), nextEnd: boundary(6), laterEnd: boundary(12) };
  if (![nowEnd, nextEnd, laterEnd].every(value => Number.isFinite(day(value))) || asOf > nowEnd || nowEnd >= nextEnd || nextEnd >= laterEnd) return undefined;
  const nowStart = input.horizonConfig ? asOf : toDate(new Date(Date.UTC(year, quarterMonth, 1)));
  return { now: { start: nowStart, end: nowEnd }, next: { start: plusDay(nowEnd), end: nextEnd }, later: { start: plusDay(nextEnd) }, laterEnd };
}

function capacity(input: Input, start: string, end: string, tools: FixtureToolbox) {
  const ratio = input.capacity.plannedWorkRatio ?? .65;
  const allocation = input.capacity.allocation ?? { feature: .7, health: .2, buffer: .1 };
  const ids = new Set(input.capacity.teams.map(team => team.teamId));
  if (ratio < .4 || ratio > .9 || !Number.isFinite(ratio) || allocation.buffer < .05
    || Object.values(allocation).some(value => !Number.isFinite(value) || value < 0 || value > 1)
    || Math.abs(Object.values(allocation).reduce((sum, value) => sum + value, 0) - 1) > 1e-9
    || !ids.size || ids.size !== input.capacity.teams.length || input.capacity.teams.some(team => !Number.isSafeInteger(team.headcount)
      || team.headcount <= 0 || ![team.ptoDays ?? 0, team.knownOverheadDays ?? 0].every(value => Number.isFinite(value) && value >= 0))) return error("CAPACITY_INVALID");
  const calendar = tools.has("calendar.read") ? tools.workCalendar(`roadmap:${input.calendar}`) : null;
  if (!calendar || calendar.startDate > start || calendar.endDate < end || !calendar.workingDates.every(value => Number.isFinite(day(value)))) return error("CALENDAR_UNRESOLVED");
  const workingDays = new Set(calendar.workingDates.filter(value => start <= value && value <= end)).size;
  const adjusted = input.capacity.teams.reduce((sum, team) => sum + Math.max(0,
    team.headcount * workingDays - (team.knownOverheadDays ?? 0) - (team.ptoDays ?? 0)), 0) * ratio / 5;
  return { netCapacityPersonWeeks: rounded(adjusted), plannedWorkRatio: ratio, source: "caller-declared", workingDays,
    buckets: { feature: rounded(adjusted * allocation.feature), health: rounded(adjusted * allocation.health), buffer: rounded(adjusted * allocation.buffer) } };
}

function validTarget(target: Expected | undefined, metricRef: string, targetValue?: number) {
  return !!target && target.metricRef === metricRef && !!target.definitionVersion.trim()
    && Number.isFinite(target.targetValue) && (targetValue === undefined || targetValue === target.targetValue)
    && /^(?:\d{4}-\d{2}-\d{2})T/u.test(target.targetSetAt) && Number.isFinite(Date.parse(target.targetSetAt))
    && Number.isFinite(day(target.reviewAfter)) && ["up", "down"].includes(target.direction);
}

export function loadRoadmap(input: Input, tools: FixtureToolbox) {
  const ids = new Set(input.initiatives.map(row => row.initiativeId));
  const outcomes = new Map(input.outcomes.map(row => [row.outcomeId, row]));
  if (!refId(input.productScopeId) || ids.size !== input.initiatives.length || outcomes.size !== input.outcomes.length
    || input.initiatives.some(row => {
      const effort = "personWeeks" in row.estimate ? row.estimate.personWeeks : row.estimate.appetiteWeeks;
      return !refId(row.initiativeId) || !row.title.trim() || !safeText(row.title) || !Number.isFinite(effort) || effort <= 0
        || row.outcomeId && !refId(row.outcomeId) || row.hardDeadline && !Number.isFinite(day(row.hardDeadline.date));
    }) || input.outcomes.some(row => !refId(row.outcomeId) || !refId(row.metricRef))
    || input.dependencies?.some(row => !ids.has(row.from) || !ids.has(row.to))) return error("INPUT_INVALID");
  const cycle = findCycle(input.initiatives.map(row => ({
    candidateId: row.initiativeId,
    dependsOn: (input.dependencies ?? []).filter(dep => dep.from === row.initiativeId).map(dep => dep.to),
  })));
  if (cycle) return error("DEPENDENCY_CYCLE", { cycle });

  const read = (ref: string, version?: number) => refId(ref) && tools.has("wx_knowledge_read") ? tools.readRoadmapArtifact(ref, version) : undefined;
  const previous = input.previousPlanRef;
  if (input.mode === "revise" && !previous) return error("PREVIOUS_PLAN_REQUIRED");
  const prior = previous ? read(previous.planId, previous.version) : undefined;
  if (previous && (prior?.kind !== "prior" || prior.scopeId !== input.productScopeId || prior.version !== previous.version)) return error("PREVIOUS_PLAN_NOT_FOUND");
  if (input.purpose === "plan" && !input.rankingRef) return error("RANKING_MISSING", { hint: input.locale === "zh-CN" ? "先运行 S068 获取已授权排序。" : "Run S068 to obtain an authorized ranking." });
  const ranking = input.rankingRef ? read(input.rankingRef.rankingId) : undefined;
  if (input.rankingRef && (ranking?.kind !== "ranking" || ranking.scopeId !== input.productScopeId)) return error("RANKING_NOT_FOUND");
  const ranks = new Map<string, number | null>();
  if (ranking?.kind === "ranking") {
    for (const id of ranking.pinned ?? []) ranks.set(id, null);
    for (const [i, band] of ranking.bands.entries()) {
      for (const id of band) {
        if (ranks.has(id)) return error("INPUT_INVALID");
        ranks.set(id, i + 1);
      }
    }
    if (input.purpose === "plan" && [...ids].some(id => !ranks.has(id))) return error("RANKING_MISSING");
  }

  const asOf = tools.now().slice(0, 10);
  const periods = windows(input, asOf);
  if (!periods) return error("HORIZON_CONFIG_INVALID");
  const ledger = capacity(input, asOf, periods.now.end, tools);
  if ("error" in ledger) return ledger;
  const evidence: HydratedEvidence[] = [];
  const omittedEvidence: string[] = [];
  for (const ref of input.evidenceRefs ?? []) {
    const record = read(ref.artifactId);
    if (record?.kind === "evidence" && record.scopeId === input.productScopeId && record.skill === ref.skill && record.itemId === ref.itemId) evidence.push({ ref, record });
    else omittedEvidence.push(ref.artifactId);
  }
  const targetRecord = input.purpose === "plan" ? read(input.productScopeId) : undefined;
  const targets = new Map<string, Expected>();
  if (targetRecord?.kind === "targets") for (const [id, outcome] of outcomes) {
    const target = Object.hasOwn(targetRecord.targets, id) ? targetRecord.targets[id] : undefined;
    if (target && validTarget(target, outcome.metricRef, outcome.targetValue)) targets.set(id, target);
  }
  const principal = tools.roadmapContext()?.humanPrincipalId;
  return { asOf, periods, ledger, evidence, omittedEvidence, outcomes, targets, ranks, prior: prior?.kind === "prior" ? prior : undefined,
    principal: principal && refId(principal) ? principal : undefined };
}
