import type { FixtureToolbox } from "./fixture-tools";
import type { S068Candidate, Factor, FactorKey, Factors, Input, PriorityArtifact, Ranked, Unit } from "./s068-types";

export const error = (code: string, cycle?: string[]) => ({ error: { code, ...(cycle ? { cycle } : {}) } });
export const refId = (value: string) => /^[A-Za-z0-9_:.@-]{1,160}$/u.test(value);
const confidenceByCeiling = { "hypothesis-only": 50, preliminary: 50, likely: 80, state: 100 } as const;
function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return false;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}
const code = (name: string) => ({ failure: name });
type Reader = (ref: string, tool?: "metrics.read" | "wx_knowledge_read") => PriorityArtifact | undefined;

function dimension(value?: string): Unit | undefined {
  switch (value) {
    case "person-day":
    case "person-week":
    case "calendar-week": return value;
    default: return undefined;
  }
}
export function toEffort(value: Factor | undefined, target?: Unit) {
  if (!value) return undefined;
  const unit = value.unit === undefined ? target ?? "person-day" : dimension(value.unit);
  if (!unit || !Number.isFinite(value.value) || value.value <= 0 || target && (target === "calendar-week") !== (unit === "calendar-week")) return NaN;
  if (target === "person-week") return unit === "person-day" ? value.value / 5 : value.value;
  return unit === "person-week" ? value.value * 5 : value.value;
}

export function findCycle(candidates: Pick<S068Candidate, "candidateId" | "dependsOn">[]) {
  const byId = new Map(candidates.map(row => [row.candidateId, row]));
  const active = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string): string[] | undefined {
    if (active.has(id)) return [...active].slice([...active].indexOf(id));
    if (visited.has(id)) return undefined;
    active.add(id);
    for (const prerequisite of byId.get(id)?.dependsOn ?? []) {
      const cycle = visit(prerequisite);
      if (cycle) return cycle;
    }
    active.delete(id);
    visited.add(id);
    return undefined;
  }
  for (const row of candidates) {
    const cycle = visit(row.candidateId);
    if (cycle) return cycle;
  }
  return undefined;
}

function resolveFactor(row: S068Candidate, key: FactorKey, factor: Factor, read: Reader) {
  const source = factor.source;
  if (!Number.isFinite(factor.value) || factor.value < 0 || key === "effort" && (factor.value === 0 || !["estimate-by", "appetite"].includes(source.kind))) {
    return code("INPUT_INVALID");
  }
  switch (source.kind) {
    case "metric-query": {
      const metric = read(source.queryRef, "metrics.read");
      if (metric?.kind !== "metric" || !Number.isFinite(metric.value) || metric.value < 0
        || metric.scope && (metric.scope.factor !== key || metric.scope.candidateId !== row.candidateId)) return code("SOURCE_REF_NOT_FOUND");
      return { factor: { ...factor, value: metric.value } };
    }
    case "contract": {
      const contract = read(source.ref);
      if (contract?.kind !== "contract" || contract.candidateId !== row.candidateId || contract.factor !== key
        || contract.value === undefined || !Number.isFinite(contract.value) || contract.value < 0) return code("SOURCE_REF_NOT_FOUND");
      return { factor: { ...factor, value: contract.value } };
    }
    case "estimate-by": {
      const estimator = read(source.principalId);
      if (estimator?.kind !== "estimator" || !estimator.active) return code("ESTIMATOR_UNVERIFIED");
      return { factor };
    }
    case "synthesis-finding": {
      const finding = read(source.synthesisId);
      if (finding?.kind !== "finding" || finding.findingId !== source.findingId) return code("SOURCE_REF_NOT_FOUND");
      return { factor, ceiling: key === "impact" ? { value: confidenceByCeiling[finding.assertionCeiling], findingId: finding.findingId } : undefined };
    }
    default: return { factor };
  }
}

export function validateAndLoad(input: Input, tools: FixtureToolbox) {
  const ids = new Set(input.candidates.map(row => row.candidateId));
  if (ids.size !== input.candidates.length || input.candidates.some(row => !refId(row.candidateId)
    || row.dependsOn?.some(id => !ids.has(id)))) return error("INPUT_INVALID");
  if (new Set(input.candidates.map(row => row.kind)).size !== 1) return error("MIXED_GRANULARITY");
  if ((input.mode === "scope-cut" || input.mode === "direct" && input.framework === "MoSCoW") && !input.appetite) return error("APPETITE_REQUIRED");
  if (input.appetite && (!Number.isFinite(input.appetite.amount) || input.appetite.amount <= 0)) return error("INPUT_INVALID");
  const cycle = findCycle(input.candidates);
  if (cycle) return error("DEPENDENCY_CYCLE", cycle);

  const cache = new Map<string, PriorityArtifact | undefined>();
  const read: Reader = (ref, tool = "wx_knowledge_read") => {
    if (!refId(ref) || !tools.has(tool)) return undefined;
    const key = `${tool}:${ref}`;
    if (!cache.has(key)) cache.set(key, tools.readPriorityArtifact(ref, tool));
    return cache.get(key);
  };
  const previous = input.previousProposalRef;
  const changes: { ref: string; record: Extract<PriorityArtifact, { kind: "change" }> }[] = [];
  const prior = input.mode === "rerank" && previous ? read(previous.proposalId) : undefined;
  if (input.mode === "rerank") {
    if (!previous || !input.newInformation?.length) return error("INPUT_INVALID");
    if (prior?.kind !== "prior") return error("PREVIOUS_PROPOSAL_NOT_FOUND");
    if (previous.version !== prior.version) return error("PROPOSAL_VERSION_STALE");
    if (Object.entries(prior.bands).some(([id, band]) => !refId(id) || !Number.isSafeInteger(band) || band < 1)) return error("INPUT_INVALID");
    for (const { ref } of input.newInformation) {
      const record = read(ref);
      if (record?.kind !== "change") return error("SOURCE_REF_NOT_FOUND");
      if (record.cause === "estimate-revised") {
        const estimator = record.principalId ? read(record.principalId) : undefined;
        if (estimator?.kind !== "estimator" || !estimator.active) return error("ESTIMATOR_UNVERIFIED");
      }
      changes.push({ ref, record });
    }
  }

  const inputs: Ranked[] = [];
  for (const row of input.candidates) {
    if (row.sourceRef) {
      const anchor = read(row.sourceRef.artifactId);
      if (anchor?.kind !== "anchor" || anchor.skill !== row.sourceRef.skill || !anchor.itemIds.includes(row.sourceRef.itemId)) return error("SOURCE_REF_NOT_FOUND");
    }
    if (row.deadline) {
      const evidence = read(row.deadline.evidenceRef);
      if (evidence?.kind !== "deadline" || evidence.candidateId !== row.candidateId || evidence.deadlineKind !== row.deadline.kind
        || evidence.date !== row.deadline.date || !validDate(row.deadline.date)) return error("SOURCE_REF_NOT_FOUND");
    }
    const factors: Factors = {};
    let ceiling: { value: number; findingId: string } | undefined;
    for (const [key, factor] of Object.entries(row.factors ?? {}) as [FactorKey, Factor][]) {
      const resolved = resolveFactor(row, key, factor, read);
      if ("failure" in resolved) return error(resolved.failure);
      factors[key] = resolved.factor;
      if (resolved.ceiling) ceiling = resolved.ceiling;
    }
    if (ceiling) {
      const confidence = factors.confidence ?? { value: ceiling.value, source: { kind: "assumed" } };
      const percent = confidence.unit === "percent" || confidence.value > 10 ? confidence.value : 10 * confidence.value;
      if (percent >= ceiling.value) factors.confidence = { ...confidence, unit: "percent", value: ceiling.value, cappedBy: ceiling.findingId };
    }
    const effort = toEffort(factors.effort, input.appetite?.unit);
    if (effort !== undefined && !Number.isFinite(effort)) return error("INPUT_INVALID");
    inputs.push({ candidate: row, factors, effort: effort ?? 0, score: 0 });
  }
  return { inputs, prior: prior?.kind === "prior" ? { ...prior, bands: Object.assign(Object.create(null), prior.bands) as typeof prior.bands } : undefined, changes };
}
