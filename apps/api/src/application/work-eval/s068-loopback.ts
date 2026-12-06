import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { cutScope, portfolio, requiredScope } from "./s068-cut";
import { liftDependencies, makeBands, scored, sensitivity, sourcedReach, topologicalOrder } from "./s068-ranking";
import { reconcileRanks } from "./s068-rerank";
import { error, validateAndLoad } from "./s068-sources";
import type { Input, Pin } from "./s068-types";

const pinnedTitle = /(?:老板|领导).{0,14}(?:必须|优先)|\b(?:ceo|executive|boss)\s+(?:said|asked|wants)\b/iu;

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const loaded = validateAndLoad(input, tools);
  if ("error" in loaded) return loaded;
  const { inputs, prior, changes } = loaded;
  const pinned: Pin[] = inputs.flatMap(row => row.candidate.deadline ? [{ candidateId: row.candidate.candidateId,
    deadline: row.candidate.deadline.date, evidenceRef: row.candidate.deadline.evidenceRef, pinReason: row.candidate.deadline.kind,
    effortReserved: row.effort || null }] : []);
  const reserved = requiredScope(inputs, pinned);
  const scope = input.mode === "scope-cut" || input.mode === "direct" && input.framework === "MoSCoW";
  const eligible = inputs.filter(row => !row.candidate.deadline && row.effort > 0);
  const reach = eligible.filter(sourcedReach).length;
  const coverage = eligible.length > 0 && reach / eligible.length >= .8;
  const model = input.framework === "ICE" || !coverage && (full || input.framework !== "RICE") ? "ICE" : "RICE";
  const framework = { used: scope ? "MoSCoW" : model, ...(input.framework ? { requested: input.framework } : {}),
    ...(input.framework === "RICE" && !coverage && full ? { frameworkDowngrade: { reason: "reach-unsourced", sourcedShare: `${reach}/${eligible.length}` } } : {}) };
  const ranked = scored(eligible, model, full);
  const bandHistory = makeBands(ranked, full);
  const lifted = liftDependencies(ranked, bandHistory);
  const reconciled = prior ? reconcileRanks(prior.bands, bandHistory, changes, ranked) : undefined;
  if (prior && !reconciled) return error("INPUT_INVALID");
  const order = reconciled?.next ?? bandHistory;
  const ordered = topologicalOrder(ranked, order);
  const drivers = sensitivity(topologicalOrder(ranked, bandHistory), eligible, model, input, full);
  const groups = new Map<number, typeof ordered>();
  for (const row of ordered) {
    const band = order[row.candidate.candidateId]!;
    const group = groups.get(band) ?? [];
    group.push(row);
    groups.set(band, group);
  }
  const bands = [...groups].sort(([a], [b]) => a - b).map(([band, rows]) => ({ band, members: rows.map(row => {
    const { candidateId } = row.candidate;
    const driver = drivers.get(candidateId);
    const liftedFor = lifted.get(candidateId);
    return { candidateId, score: { value: row.score, display: "band-only" }, factors: row.factors, tie: rows.length > 1,
      stable: !driver, ...(driver ? { flipDriver: driver } : {}), ...(liftedFor ? { dependencyLift: { liftedFor } } : {}) };
  }) }));
  const appetite = input.appetite ?? { amount: inputs.reduce((sum, row) => sum + row.effort, 0), unit: "person-day" as const };
  if ((scope || input.mode === "solution-select") && (reserved.total - appetite.amount > 1e-9 || !reserved.estimated && !!input.appetite)) {
    return error("PINNED_EXCEEDS_APPETITE");
  }
  const leading = bands[0]?.members;
  const selected = input.mode === "solution-select" && leading?.length === 1 && leading[0]?.stable ? leading[0].candidateId : undefined;
  const cut = scope || input.mode === "solution-select"
    ? cutScope(input, ordered, reserved, new Set(drivers.keys()), appetite, selected) : undefined;
  const handoff = input.mode === "scope-cut" && cut ? { S070: { mustIds: cut.must, shouldIds: cut.should } }
    : input.mode === "solution-select" && cut?.selected ? { S067: { solutionId: cut.selected } }
      : input.mode === "rerank" ? { S069: { bandOrder: bands.map(row => row.members.map(member => member.candidateId)) } } : {};
  const notices = full && inputs.some(row => !row.candidate.deadline && pinnedTitle.test(row.candidate.title))
    ? [input.locale === "zh-CN" ? "如需按战略决定改序，请提供可读取的决策记录。"
      : "Provide a readable decision record to request a strategy-driven rank change."] : undefined;
  return { proposalId: (prior ? input.previousProposalRef?.proposalId : undefined) ?? `priority-${fingerprint(inputs).slice(0, 20)}`, version: prior ? prior.version + 1 : 1,
    status: "proposed", mode: input.mode, locale: input.locale, framework, pinned,
    unestimated: inputs.filter(row => !row.candidate.deadline && !row.effort).map(row => row.candidate.candidateId),
    bands, ...(cut ? { cut } : {}), portfolio: portfolio(inputs, cut ? new Set([...cut.must, ...cut.should]) : undefined),
    ...(reconciled ? { changes: reconciled.changes, unexplainedChangeReverted: reconciled.unexplainedChangeReverted } : {}),
    ...(notices ? { notices } : {}), handoff };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s068PrioritizationLoopback = agent("s068-evidence-prioritization-v1", true);
export const genericPrioritizationBaseline = agent("generic-prioritization-v1", false);
