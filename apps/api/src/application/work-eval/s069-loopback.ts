import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { arrange, verifySchedule } from "./s069-plan";
import { observations, revision } from "./s069-revision";
import { error, loadRoadmap } from "./s069-sources";
import type { Input } from "./s069-types";

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const loaded = loadRoadmap(input, tools);
  if ("error" in loaded) return loaded;
  const { periods, asOf, omittedEvidence } = loaded;
  const schedule = arrange(input, loaded, full);
  const invalid = full ? verifySchedule(input, loaded, schedule) : undefined;
  if (invalid !== undefined) return error("INVARIANT_VIOLATION", { invariant: invalid });
  const revisionInfo = revision(loaded, schedule);
  const zh = input.locale === "zh-CN";
  const historical = input.purpose === "health-check" && loaded.prior ? loaded.prior.churnNow : revisionInfo.churnNow;
  const whiplashFlag = (historical ?? 0) > .3;
  const health = { capacityLedger: schedule.capacityLedger, churnNow: historical, whiplashFlag,
    healthObservations: observations(loaded, schedule, whiplashFlag, zh) };
  if (input.purpose === "health-check") return health;
  if (revisionInfo.changeLog.some(row => row.evidenceRefs.length === 0 && !row.decidedBy)) return error("INVARIANT_VIOLATION", { invariant: 8 });
  const { items, notDoing, adjustments } = schedule;
  const announced = new Set(input.initiatives.filter(row => row.announced === true).map(row => row.initiativeId));
  const internalOnly = new Set(loaded.evidence.filter(entry => entry.ref.skill === "S008" || entry.record.internalOnly)
    .flatMap(entry => entry.record.initiatives));
  const unknownCompetition = input.evidenceRefs?.some(ref => ref.skill === "S008" && omittedEvidence.includes(ref.artifactId));
  const external = unknownCompetition ? [] : items.filter(row => row.horizon !== "later" && announced.has(row.initiativeId)
    && (!full || !internalOnly.has(row.initiativeId)));
  const views = [{ audience: "internal-detailed", itemIds: items.map(row => row.itemId) },
    { audience: "external-safe", itemIds: external.map(row => row.itemId),
      disclaimer: zh ? "以下为方向性规划，不构成交付承诺。" : "This forward-looking plan indicates direction and does not promise delivery." }];
  const inputDigest = fingerprint([input, asOf, loaded.ledger.workingDays, [...loaded.ranks], loaded.prior?.version, loaded.evidence.map(row => row.ref), omittedEvidence]);
  return { planId: loaded.prior && input.mode === "revise" ? input.previousPlanRef?.planId : `roadmap-${inputDigest.slice(0, 20)}`,
    version: loaded.prior?.version !== undefined && input.mode === "revise" ? loaded.prior.version + 1 : 1, productScopeId: input.productScopeId,
    asOf, calendar: input.calendar, horizons: { now: periods.now, next: periods.next, later: periods.later },
    ...health, items, notDoing, adjustments, changeLog: revisionInfo.changeLog, views, inputDigest, status: "draft" };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s069RoadmapLoopback = agent("s069-evidence-roadmap-v1", true);
export const genericRoadmapBaseline = agent("generic-roadmap-planning-v1", false);
