import type { FixtureToolbox } from "./fixture-tools";
import { fixtureFingerprint } from "./fixture-fingerprint";
import type { Input, Level } from "./s198-types";
import { error, instant, isoDay, validRef } from "./source-values";

const levels: Record<Level, number> = { company: 0, division: 1, team: 2, individual: 3 };
const ascii = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const safeId = (ref: string) => validRef(ref) && !ref.includes("@");
export const uploadDigest = (input: Input) => fixtureFingerprint({
  cycle: input.cycle, objectives: [...input.objectives].sort((a,b) => ascii(a.objectiveId, b.objectiveId)),
  keyResults: [...input.keyResults].sort((a,b) => ascii(a.krId, b.krId)),
  changeLog: input.changeLog ?? [],
});
const invalid = () => error("OKR_INPUT_INVALID");

export function resolveOkr(input: Input, tools: FixtureToolbox) {
  const start = isoDay(input.cycle.start);
  const end = isoDay(input.cycle.end);
  const at = isoDay(input.asOf);
  const cfg = input.config?.krPerObjective;
  const decimal = (number: number | undefined) => number === undefined || Number.isFinite(number) && number >= 0 && number <= 1;
  if (!Number.isFinite(start) || !(end > start) || !Number.isFinite(at) || !(at <= instant(tools.now())) || !safeId(input.cycle.name)
    || cfg && (!Number.isInteger(cfg.min) || !Number.isInteger(cfg.max) || cfg.min < 1 || cfg.max < cfg.min)
    || !decimal(input.config?.outputShareThreshold) || !decimal(input.config?.redThresholdCommitted)) return invalid();
  if (input.mode === "mid-cycle-review" && !(at >= start && at <= end)) return error("OKR_CYCLE_MISMATCH");
  const objectiveMap = new Map(input.objectives.map(row => [row.objectiveId, row]));
  const results = new Map(input.keyResults.map(row => [row.krId, row]));
  if (objectiveMap.size !== input.objectives.length || results.size !== input.keyResults.length
    || input.objectives.some(row => !safeId(row.objectiveId) || !Object.hasOwn(levels, row.level))
    || input.keyResults.some(row => !safeId(row.krId) || !safeId(row.objectiveId))) return invalid();
  const read = (ref: string | undefined) => ref && safeId(ref) && tools.has("wx_knowledge_read") ? tools.readExecutiveArtifact(ref) : undefined;
  const digest = uploadDigest(input);
  const upload = read("okr-upload/" + digest);
  if (upload?.kind !== "okr-upload" || upload.digest !== digest || upload.authorizedActor !== tools.executiveActor()
    || !(isoDay(upload.validThrough) >= at)) return invalid();
  let missingLinks = 0;
  const edges: { from: string; to: string }[] = [];
  for (const row of input.objectives) for (const to of new Set(row.alignsTo ?? [])) {
    const parent = objectiveMap.get(to);
    if (parent && levels[parent.level] >= levels[row.level]) return error("OKR_ALIGNS_TO_LOWER_LEVEL");
    if (!parent) missingLinks++;
    else edges.push({ from: row.objectiveId, to });
  }
  const visible = (id: string) => {
    const objective = objectiveMap.get(id);
    return !!objective && (objective.level !== "individual"
      || input.mode === "mid-cycle-review" && upload.personalObjectiveIds.includes(id));
  };
  const objectives = input.objectives.filter(row => visible(row.objectiveId));
  const keyResults = input.keyResults.filter(row => !objectiveMap.has(row.objectiveId) || visible(row.objectiveId));
  const metricOf = (ref: string | undefined) => {
    const item = read(ref);
    return item?.kind === "okr-metric" && item.metricRef === ref ? item : undefined;
  };
  const changes = (input.changeLog ?? []).filter(row => isoDay(row.at) >= start && isoDay(row.at) <= end && isoDay(row.at) <= at
    && safeId(row.byRef));
  return { start, end, at, objectives, keyResults, edges: edges.filter(row => visible(row.from) && visible(row.to)),
    objectiveMap, results, metricOf, upload, changes, missingLinks };
}
