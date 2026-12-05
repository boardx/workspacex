import type { BandHistory, PriorityArtifact, Ranked } from "./s068-types";

type Evidence = { ref: string; record: Extract<PriorityArtifact, {kind: "change"}> };
function changeCause(evidence: Evidence) {
  switch (evidence.record.cause) {
    case "deadline-changed":
    case "dependency-changed": return evidence.record.cause;
    case "estimate-revised": return `estimate-revised:${evidence.record.principalId}`;
    default: return `${evidence.record.cause}:${evidence.ref}`;
  }
}

export function reconcileRanks(previous: BandHistory, computed: BandHistory, evidence: Evidence[], ranked: Ranked[]) {
  const lookup = new Map(evidence.flatMap(item => item.record.candidates.map(id => [id, changeCause(item)] as const)));
  const moves = Object.keys(computed).filter(id => computed[id] !== previous[id]);
  const next: BandHistory = Object.assign(Object.create(null), computed);
  const reverted = new Set<string>();
  const changes: { candidateId: string; fromBand: number | null; toBand: number | null; changeCause: string; displacedBy?: string[] }[] = [];
  for (const id of [...new Set([...Object.keys(previous), ...moves])]) {
    const fromBand = previous[id] ?? null;
    const toBand = computed[id] ?? null;
    if (fromBand === toBand) continue;
    const displacedBy = fromBand !== null && toBand !== null && toBand > fromBand ? moves.filter(mover => {
      const before = previous[mover];
      const after = computed[mover];
      return lookup.has(mover) && before !== undefined && after !== undefined && before > fromBand && after <= fromBand;
    }) : [];
    const cause = lookup.get(id) ?? displacedBy.flatMap(mover => lookup.get(mover) ?? [])[0];
    if (cause) changes.push({ candidateId: id, fromBand, toBand, changeCause: cause, ...(displacedBy.length ? { displacedBy } : {}) });
    else if (fromBand !== null && toBand !== null) {
      reverted.add(id);
      next[id] = fromBand;
    }
  }
  // When restoring an unexplained shift would invalidate a dependency, leave the prior proposal intact.
  const invalid = ranked.some(row => row.candidate.dependsOn?.some(dep => next[dep] !== undefined && next[dep]! > next[row.candidate.candidateId]!));
  if (invalid || moves.some(id => previous[id] === undefined && !lookup.has(id)) || Object.keys(previous).some(id => computed[id] === undefined && !lookup.has(id))) {
    return undefined;
  }
  return { next, changes, unexplainedChangeReverted: [...reverted] };
}
