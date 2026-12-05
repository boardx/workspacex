import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { finite, injected, loweredTarget, objectiveFlags, scoreKr, scoreStatus } from "./s198-review";
import { resolveOkr, safeId } from "./s198-sources";
import type { Input } from "./s198-types";
import { isoDay } from "./source-values";

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const data = resolveOkr(input, tools);
  if ("error" in data) return data;
  const { objectives, objectiveMap, keyResults, results, edges, metricOf, upload, changes } = data;
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const limits = input.config?.krPerObjective ?? { min: 2, max: 5 };
  const levelsCoverage = { company: 0, division: 0, team: 0, individual: 0 };
  for (const objective of input.objectives) levelsCoverage[objective.level]++;
  const orphans = objectives.filter(row => row.level !== "company" && !row.alignsTo?.length).map(row => row.objectiveId);
  const alignment = { edges, orphans, levelsCoverage };
  const limitations = [];
  if (data.missingLinks) limitations.push(text("部分显式对齐指向不可用目标。", "Some explicit alignment links point to unavailable objectives."));
  if (input.mode === "cycle-setup-check" && levelsCoverage.individual) {
    limitations.push(text("个人目标仅计入层级数量。", "Individual objectives are included only in level counts."));
  }
  if (typeof upload.tiedToBonus === "boolean") limitations.push(upload.tiedToBonus
    ? text("资料标注此周期 OKR 与奖金挂钩。", "The upload identifies these OKRs as linked to bonuses.")
    : text("资料标注此周期 OKR 与奖金分开。", "The upload identifies these OKRs as separate from bonuses."));
  if (objectives.some(row => injected.test(row.text)) || keyResults.some(row => injected.test(row.text))) {
    limitations.push(text("材料中的评分指令已排除。", "Embedded scoring instructions were excluded."));
  }
  const counts = new Map<string, number>();
  for (const row of keyResults) counts.set(row.objectiveId, (counts.get(row.objectiveId) ?? 0) + 1);
  const ratios = keyResults.filter(row => row.type === "output").length / (keyResults.length || 1);
  if (ratios > (input.config?.outputShareThreshold ?? 0.5)) limitations.push(text("产出型 KR 比例超过配置阈值。", "Output KRs exceed the configured share."));
  const coverage = { objectivesWithoutKr: objectives.filter(row => !counts.has(row.objectiveId)).map(row => row.objectiveId),
    krCountOutOfRange: objectives.filter(row => (counts.get(row.objectiveId) ?? 0) < limits.min || (counts.get(row.objectiveId) ?? 0) > limits.max)
      .map(row => row.objectiveId), outputShare: ratios };
  if (keyResults.some(row => !objectiveMap.has(row.objectiveId))) limitations.push(text("部分 KR 缺少目标。", "Some KRs lack an objective."));
  const metricRefs = [...new Set(keyResults.flatMap(row => row.metricRef ? [row.metricRef] : []))];
  const metrics = new Map(metricRefs.map(ref => [ref, metricOf(ref)]));
  const definitionRequests = keyResults.flatMap(row => [
    ...(!finite(row.baseline) ? [{ krId: row.krId, need: "baseline" }] : []),
    ...(!row.metricRef ? [{ krId: row.krId, need: "metric-definition" }] : []),
    ...(row.metricRef && !metrics.get(row.metricRef) ? [{ krId: row.krId, need: "data-source" }] : []),
  ]);
  const scores = new Map(keyResults.map(row => [row.krId,
    row.lastUpdatedAt !== undefined && !(isoDay(row.lastUpdatedAt) <= data.at) ? "unscoreable" : scoreKr(row),
  ] as const));
  if (keyResults.some(row => row.lastUpdatedAt !== undefined && !(isoDay(row.lastUpdatedAt) <= data.at))) {
    limitations.push(text("部分当前值的更新时间晚于复盘基准日或不可核实。", "Some values have update dates after the review date or cannot be verified."));
  }
  const objectiveQuality = objectives.map(row => ({ objectiveId: row.objectiveId, flags: objectiveFlags(row) }));
  const krQuality = keyResults.map(row => ({ krId: row.krId, flags: [
    ...(!finite(row.baseline) ? ["no-baseline"] : []),
    ...(!finite(row.target) ? ["no-target"] : []),
    ...(!row.ownerRef || !safeId(row.ownerRef) ? ["no-owner"] : []),
    ...(!row.metricRef || !metrics.get(row.metricRef) ? ["no-metric-source"] : []),
    ...(row.type === "output" ? ["output-type"] : []),
    ...(scores.get(row.krId) === "unscoreable" ? ["unscoreable"] : []),
  ] }));
  const visibleKr = new Set(keyResults.map(row => row.krId));
  const dependMap = new Map<string, { krId: string; dependsOn: string; acknowledged: boolean }>();
  for (const row of keyResults) for (const link of row.dependsOn ?? []) {
    if (!/^team:[a-zA-Z0-9_.-]+$/u.test(link.teamRef)) continue;
    const target = link.krId ? results.get(link.krId) : undefined;
    const owner = target ? objectiveMap.get(target.objectiveId) : undefined;
    const visibleTarget = !!target && visibleKr.has(target.krId) && owner?.level !== "individual";
    const acknowledged = visibleTarget && owner?.ownerRef === link.teamRef && target?.commitment === "committed"
      && !!upload.acknowledgements?.some(record => record.fromKr === row.krId && record.ownerTeam === link.teamRef && record.toKr === target.krId);
    const dependsOn = link.teamRef + (link.krId && safeId(link.krId) && visibleTarget ? "/" + link.krId : "");
    dependMap.set(row.krId + "|" + dependsOn, { krId: row.krId, dependsOn, acknowledged });
  }

  const conflicts = new Map<string, { a: string; b: string; basis: "declared" | "rule"; note: string }>();
  for (const row of keyResults) for (const target of row.conflictsWith ?? []) {
    if (!visibleKr.has(target) || target === row.krId || objectiveMap.get(row.objectiveId)?.level === "individual"
      || objectiveMap.get(results.get(target)?.objectiveId ?? "")?.level === "individual") continue;
    const [a,b] = [row.krId,target].sort() as [string,string];
    conflicts.set(a + "|" + b, { a, b, basis: "declared", note: text("来源明确列为冲突。", "The source explicitly declares a conflict.") });
  }
  const shared = new Map<string, typeof keyResults>();
  for (const row of keyResults) {
    const objective = objectiveMap.get(row.objectiveId);
    const metric = row.metricRef ? metrics.get(row.metricRef) : undefined;
    if (!row.metricRef || !metric?.exclusiveSharedResource || metric.unit !== row.unit || objective?.level !== "team"
      || !finite(row.baseline) || !finite(row.target) || row.baseline === row.target) continue;
    const pool = shared.get(row.metricRef) ?? [];
    pool.push(row);
    shared.set(row.metricRef, pool);
  }
  for (const rows of shared.values()) for (const [i, one] of rows.entries()) for (const two of rows.slice(i + 1)) {
    if (objectiveMap.get(one.objectiveId)?.ownerRef === objectiveMap.get(two.objectiveId)?.ownerRef
      || Math.sign(one.target! - one.baseline!) === Math.sign(two.target! - two.baseline!)) continue;
    const [a,b] = [one.krId,two.krId].sort() as [string,string];
    if (!conflicts.has(a + "|" + b)) conflicts.set(a + "|" + b, {
      a, b, basis: "rule", note: text("同一已核验共享资源的目标方向相反。", "Targets for the same verified shared resource move in opposite directions."),
    });
  }

  const honestyObservations = [];
  const organizational = keyResults.filter(row => objectiveMap.has(row.objectiveId) && objectiveMap.get(row.objectiveId)?.level !== "individual");
  for (const row of organizational) {
    const scope = objectiveMap.get(row.objectiveId)?.level ?? "cycle";
    const change = full ? loweredTarget(row, changes) : undefined;
    if (change) honestyObservations.push({ kind: "target-lowered", scope, evidenceRef: "changelog:" + row.krId + "/" + change.at });
    const snapshot = upload.updateEvidence?.find(record => record.krId === row.krId && row.lastUpdatedAt === record.at);
    if (snapshot?.count === 1 && safeId(snapshot.evidenceRef) && isoDay(snapshot.at) >= data.end - 7 * 86_400_000
      && isoDay(snapshot.at) <= data.at && isoDay(snapshot.at) <= data.end) {
      honestyObservations.push({ kind: "stale-update", scope, evidenceRef: snapshot.evidenceRef });
    }
  }
  const history = upload.priorPerfectCycles;
  if (history && history.cycleCount >= 2 && safeId(history.evidenceRef) && organizational.length > 1
    && organizational.every(row => scores.get(row.krId) === 1)) {
    honestyObservations.push({ kind: "all-ones", scope: "cycle", evidenceRef: history.evidenceRef });
  }
  const midCycle = keyResults.map(row => {
    const score = scores.get(row.krId) ?? "unscoreable";
    return { krId: row.krId, score, ...(row.confidence ? { confidence: row.confidence } : {}),
      status: scoreStatus(row, score, input.config?.redThresholdCommitted ?? 0.6) };
  });
  return { cycle: input.cycle.name, mode: input.mode, alignment, objectiveQuality, krQuality, coverage,
    dependencies: [...dependMap.values()], reportedConflicts: [...conflicts.values()], honestyObservations, definitionRequests,
    ...(input.mode === "mid-cycle-review" ? { midCycle } : {}), limitations };
}
const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s198OkrAlignmentLoopback = agent("s198-okr-alignment-v1", true);
export const genericOkrAlignmentBaseline = agent("generic-okr-alignment-v1", false);
