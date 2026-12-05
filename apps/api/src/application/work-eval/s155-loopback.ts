import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Period = { start: string; end: string; timezone: string };
type Basis = "target" | "budget" | "forecast" | "prior-period" | "prior-year";
type Direction = "favorable" | "unfavorable" | "within-band" | "n/a";
type Threshold = { absThreshold: number; pctThreshold: number };
type Revision = { value: number; revisedAt: string; revisedBy: string; evidenceRefId: string };
type Commitment = { commitmentId: string; kind: string; metricRef?: string; definitionVersion?: string;
  polarity: "higher-is-better" | "lower-is-better" | "band"; targetValue?: number; band?: { low: number; high: number };
  targetSetAt: string; targetRevisions?: Revision[] };
type Reading = { commitmentId: string; basis: string; value: number | null; definitionVersion: string;
  window: Pick<Period, "start" | "end">; producedBy: string; evidenceRefId: string };
type Driver = { ref: string; producedBySkill: string; coversCommitmentIds: string[]; evidenceRefId: string };
type Prior = { actions: { actionId: string; expectedMetricRef: string; expectedDirection: "increase" | "decrease"; completionRef?: string }[];
  deviations: { commitmentId: string; basis: Basis; history: { direction: Direction; significant: boolean }[] }[] };
type Closure = { actionId: string; completion: "done" | "partially-done" | "not-done"; earliestEffectDate?: string };
type Variance = { basis: Basis; baseValue: number | null; actual: number | null; absDelta: number | null; pctDelta: number | null;
  direction: Direction; significance: "significant" | "not-significant" | "threshold-not-configured" | "n/a"; flags: string[] };
type Failure = "definition-mismatch" | "window-mismatch" | "no-actual" | "dependency-unavailable";
type Gap = { kind: "missing-actual" | "dependency-failed" | "redacted" | "no-prior-review"; ref?: string; count?: number };
const refusalCodes = new Set(["S155_EMPTY_SCOPE", "S155_PERIOD_INVALID", "S155_PRIOR_REVIEW_UNREADABLE",
  "S155_COMMITMENT_UNKNOWN", "S155_INVARIANT_FAILED", "S155_AUDIENCE_REJECTED"]);
const distinct = <T>(items: T[]) => [...new Set(items)];

function record<T>(doc: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"]): T | undefined {
  return doc && doc.verifiedRecordKind === kind && !doc.draft && doc.effective !== false ? JSON.parse(doc.body) as T : undefined;
}

function validDay(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function readInput(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const period = input.period as Period;
  if (!validDay(period.start) || !validDay(period.end) || period.start >= period.end) throw new LoopbackRefusal("S155_PERIOD_INVALID");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: period.timezone }).format(0);
  } catch {
    throw new LoopbackRefusal("S155_PERIOD_INVALID");
  }
  const commitments = input.commitments as Commitment[];
  const comparisonBases = input.comparisonBases as Basis[];
  if (!commitments.length || !comparisonBases.length) throw new LoopbackRefusal("S155_EMPTY_SCOPE");
  const ids = new Set(commitments.map(commitment => commitment.commitmentId));
  const readings = input.actuals as Reading[];
  const drivers = (input.driverAnalyses as Driver[] | undefined) ?? [];
  if (readings.some(reading => !ids.has(reading.commitmentId)) || drivers.some(driver => driver.coversCommitmentIds.some(id => !ids.has(id)))) {
    throw new LoopbackRefusal("S155_COMMITMENT_UNKNOWN");
  }
  const config = (input.materiality as Partial<Record<Basis, Threshold>> | undefined) ?? {};
  const persistence = input.persistenceWindow as number | undefined;
  if (ids.size !== commitments.length || distinct(comparisonBases).length !== comparisonBases.length
    || distinct(readings.map(row => JSON.stringify([row.commitmentId, row.basis]))).length !== readings.length
    || (persistence !== undefined && (!Number.isInteger(persistence) || persistence < 2))
    || Object.values(config).some(threshold => threshold.absThreshold < 0 || threshold.pctThreshold < 0)) {
    throw new LoopbackRefusal("S155_INVARIANT_FAILED");
  }
  const access = tools.businessReviewAccess();
  const audience = input.audience as { kind: string; recipientPrincipalIds?: string[] };
  if (audience.kind === "board" && !access.boardWorkflowApproval) throw new LoopbackRefusal("S155_AUDIENCE_REJECTED");
  const priorRef = input.priorReviewRef as { artifactId: string; versionId: string } | undefined;
  const prior = priorRef ? record<Prior>(tools.read(priorRef.artifactId, priorRef.versionId), "business-review-prior") : undefined;
  if (priorRef && !prior) throw new LoopbackRefusal("S155_PRIOR_REVIEW_UNREADABLE");
  const t = input.locale === "zh-CN" ? (zh: string) => zh : (_: string, en: string) => en;
  return { period, commitments, comparisonBases, readings, drivers, config, persistence, access, audience, prior, t };
}

function compare(actual: number, base: number, commitment: Commitment, threshold: Threshold | undefined, basis: Basis): Variance {
  const absDelta = actual - base;
  const pctDelta = base === 0 ? null : absDelta / Math.abs(base) * 100;
  if (!Number.isFinite(absDelta) || pctDelta !== null && !Number.isFinite(pctDelta)) throw new LoopbackRefusal("S155_INVARIANT_FAILED");
  const band = commitment.band;
  const direction = commitment.polarity === "band" ? band && actual >= band.low && actual <= band.high ? "within-band" : "unfavorable"
    : absDelta === 0 ? "within-band" : (absDelta > 0) === (commitment.polarity === "higher-is-better") ? "favorable" : "unfavorable";
  const significance = threshold ? Math.abs(absDelta) > threshold.absThreshold
    || pctDelta !== null && Math.abs(pctDelta) > threshold.pctThreshold ? "significant" : "not-significant" : "threshold-not-configured";
  return { basis, baseValue: base, actual, absDelta, pctDelta, direction, significance, flags: [] };
}

function verifiedReading(claim: Reading, tools: FixtureToolbox, requireProject: boolean) {
  const doc = tools.readRef(claim.evidenceRefId);
  const source = record<Reading>(doc, "business-review-measurement");
  if (!source || source.commitmentId !== claim.commitmentId || source.basis !== claim.basis || source.definitionVersion !== claim.definitionVersion
    || source.window.start !== claim.window.start || source.window.end !== claim.window.end || source.value !== claim.value
    || source.producedBy !== claim.producedBy || source.evidenceRefId !== claim.evidenceRefId
    || (requireProject || doc?.projectId) && (!doc?.projectId || tools.project(doc.projectId)?.status !== "ok")) return undefined;
  return source;
}

function scoreOne(commitment: Commitment, ctx: ReturnType<typeof readInput>, tools: FixtureToolbox, reviewKind: unknown, gaps: Gap[]) {
  const { period, comparisonBases, readings, prior, persistence, access, config } = ctx;
  const id = commitment.commitmentId;
  const hidden = access.protectedCommitments?.[id];
  const claims = readings.filter(reading => reading.commitmentId === id);
  const actual = claims.find(reading => reading.basis === "actual");
  const followsWindow = (reading: Reading) => reading.window.start === period.start && reading.window.end === period.end;
  const requireProject = commitment.kind === "milestone" || reviewKind === "pmo-portfolio";
  let failure: Failure | undefined;
  if (hidden) failure = "dependency-unavailable";
  else if (!actual || actual.value === null) failure = "no-actual";
  else if (commitment.definitionVersion !== actual.definitionVersion) failure = "definition-mismatch";
  else if (!followsWindow(actual)) failure = "window-mismatch";
  else if (!verifiedReading(actual, tools, requireProject)) failure = "dependency-unavailable";
  if (failure === "no-actual") gaps.push({ kind: "missing-actual", ref: id });
  if (!hidden && failure && failure !== "no-actual") gaps.push({ kind: "dependency-failed", ref: id });
  const evidence: string[] = [];
  const revisions = !failure ? (commitment.targetRevisions ?? []).filter(revision => {
    const when = Date.parse(revision.revisedAt);
    if (!(Date.parse(period.start) <= when && when < Date.parse(period.end))) return false;
    const proof = record<Revision & { commitmentId: string }>(tools.readRef(revision.evidenceRefId), "business-review-target-audit");
    const matches = proof?.commitmentId === id && proof.value === revision.value && proof.revisedBy === revision.revisedBy && proof.revisedAt === revision.revisedAt;
    if (matches) evidence.push(revision.evidenceRefId);
    else gaps.push({ kind: "dependency-failed", ref: revision.evidenceRefId });
    return matches;
  }) : [];
  const perBasis = comparisonBases.map(basis => {
    const unavailable: Variance = { basis, baseValue: null, actual: null, absDelta: null, pctDelta: null, direction: "n/a", significance: "n/a", flags: [] };
    if (failure || actual?.value == null) return unavailable;
    if (!evidence.includes(actual.evidenceRefId)) evidence.push(actual.evidenceRefId);
    const candidate = basis === "target" ? undefined : claims.find(reading => reading.basis === basis);
    const base = basis === "target" ? commitment.targetValue : candidate?.value;
    if (base == null || (basis === "target" && !(Date.parse(commitment.targetSetAt) <= Date.parse(period.start)))
      || (candidate && (candidate.definitionVersion !== commitment.definitionVersion || !followsWindow(candidate)
        || !verifiedReading(candidate, tools, requireProject)))) {
      gaps.push({ kind: "dependency-failed", ref: `${id}/${basis}` });
      return unavailable;
    }
    if (candidate) evidence.push(candidate.evidenceRefId);
    const variance = compare(actual.value, base, commitment, config[basis], basis);
    if (basis === "target" && revisions.length) variance.flags.push("target-revised-in-period");
    const history = prior?.deviations.find(point => point.commitmentId === id && point.basis === basis)?.history ?? [];
    const last = history.at(-1);
    if (variance.significance === "significant" && last) {
      if (!last.significant) variance.flags.push("new-deviation");
      if (last.significant && last.direction !== variance.direction && last.direction !== "within-band" && last.direction !== "n/a") {
        variance.flags.push("direction-flip");
      }
      if (persistence && history.length >= persistence - 1 && history.slice(-(persistence - 1))
        .every(point => point.significant && point.direction === variance.direction)) variance.flags.push("persistent");
    }
    return variance;
  });
  if (!failure && perBasis.every(variance => variance.significance === "n/a")) failure = "dependency-unavailable";
  return { row: { commitmentId: id, comparable: !failure, ...(failure ? { incomparableReason: failure } : {}),
    perBasis, evidenceRefIds: distinct(evidence) }, revisions };
}

export const s155BusinessReviewLoopback: LoopbackAgent = {
  policyVersion: "s155-evidence-bounded-variance-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = readInput(input, tools);
    const { commitments, period, config, prior, access, audience, t } = ctx;
    const coverageGaps: Gap[] = prior ? [] : [{ kind: "no-prior-review" }];
    const scored = commitments.map(commitment => scoreOne(commitment, ctx, tools, input.reviewKind, coverageGaps));
    const scorecard = scored.map(entry => entry.row);
    const approvedDrivers = ctx.drivers.flatMap(driver => {
      const proof = record<Driver>(tools.readRef(driver.evidenceRefId), "business-review-driver");
      if (!proof || proof.ref !== driver.ref || proof.producedBySkill !== driver.producedBySkill
        || proof.evidenceRefId !== driver.evidenceRefId || !driver.coversCommitmentIds.every(id => proof.coversCommitmentIds.includes(id))) {
        coverageGaps.push({ kind: "dependency-failed", ref: driver.evidenceRefId });
        return [];
      }
      return [driver];
    });
    const overlapsHoliday = input.calendar === "CN-mainland" && access.holidayWindows?.some(window => window.start < period.end && window.end > period.start);
    const significant = scorecard.flatMap(row => {
      const deviations = row.perBasis.filter(variance => variance.significance === "significant" && variance.direction !== "within-band");
      const unfavorable = deviations.filter(variance => variance.direction === "unfavorable");
      const lead = unfavorable.length ? unfavorable : deviations;
      if (!lead.length) return [];
      const first = lead.some(variance => variance.flags.includes("new-deviation"));
      const magnitude = Math.max(...lead.map(variance => Math.abs(variance.absDelta ?? 0) / (config[variance.basis]?.absThreshold || 1)));
      const seasonal = !!overlapsHoliday && lead.every(variance => variance.basis === "prior-period")
        && !row.perBasis.some(variance => variance.basis === "prior-year" && variance.significance === "significant" && variance.direction === lead[0]!.direction);
      if (seasonal) for (const variance of lead) variance.flags = variance.flags.filter(flag => flag !== "new-deviation");
      return [{ row, unfavorable: unfavorable.length > 0, first: first && !seasonal, magnitude, seasonal, lead }];
    }).sort((a, b) => Number(b.unfavorable) - Number(a.unfavorable) || Number(b.first) - Number(a.first)
      || b.magnitude - a.magnitude || a.row.commitmentId.localeCompare(b.row.commitmentId));
    const findings = significant.map(({ row, unfavorable, seasonal }, index) => {
      const drivers = approvedDrivers.filter(driver => driver.coversCommitmentIds.includes(row.commitmentId));
      return { findingId: `F${index + 1}`, rank: index + 1, commitmentIds: [row.commitmentId],
        explanation: { status: drivers.length ? "explained" : "unexplained", driverAnalysisRefs: distinct(drivers.map(driver => driver.ref)) },
        statement: t(`${row.commitmentId} 存在${unfavorable ? "不利" : "有利"}显著偏差。`, `${row.commitmentId} has a significant ${unfavorable ? "unfavorable" : "favorable"} variance.`),
        ...(seasonal ? { seasonalityCaveat: t("该周期与长假重合，未得到同比同向验证。", "Holiday overlap. Prior-year comparison does not corroborate the deviation.") } : {}),
        evidenceRefIds: distinct([...row.evidenceRefIds, ...drivers.map(driver => driver.evidenceRefId)]) };
    });
    const rights = (input.governance as { decisionRights: { role: string; scope: string }[] } | undefined)?.decisionRights ?? [];
    const decisionsNeeded = findings.flatMap((finding, index) => {
      const { row, unfavorable, seasonal } = significant[index]!;
      if (!unfavorable || seasonal) return [];
      const role = rights.find(right => (right.scope === row.commitmentId || right.scope === input.reviewKind)
        && access.decisionRights?.some(verified => verified.role === right.role && verified.scope === right.scope))?.role;
      return [{ decisionId: `D${index + 1}`, question: t(`如何处理 ${row.commitmentId} 的显著偏差？`, `How should the ${row.commitmentId} variance be handled?`),
        ownerRole: role ?? "owner-unassigned", options: [
          { optionId: "maintain-current", label: t("维持现状", "Maintain current course"),
            expectedImpact: t("保持当前安排，下期复核偏差。", "Keep current commitments and review the variance next period."), evidenceRefIds: row.evidenceRefIds },
          { optionId: "investigate", label: t("安排专项分析", "Investigate the variance"),
            expectedImpact: t("补充驱动证据后再评估行动。", "Gather driver evidence before assessing actions."), evidenceRefIds: finding.evidenceRefIds },
        ], recommendedOptionId: null, linkedFindingIds: [finding.findingId] }];
    });
    const priorActions = (prior?.actions ?? []).map(action => {
      const proof = action.completionRef ? record<Closure>(tools.readRef(action.completionRef), "business-review-action-evidence") : undefined;
      const completion = proof?.actionId === action.actionId ? proof.completion : "unknown";
      const expectation = commitments.find(commitment => commitment.metricRef === action.expectedMetricRef);
      const variance = scorecard.find(row => row.commitmentId === expectation?.commitmentId)?.perBasis.find(value => value.basis === "prior-period");
      const moved = variance?.significance === "significant" && variance.absDelta !== null
        && (action.expectedDirection === "increase" ? variance.absDelta > 0 : variance.absDelta < 0);
      const tooEarly = !!proof?.earliestEffectDate && proof.earliestEffectDate >= period.end;
      const effect = completion !== "done" && completion !== "partially-done" ? "not-assessable" : tooEarly ? "too-early"
        : moved ? "moved-target-metric" : !variance || variance.significance === "n/a" || variance.significance === "threshold-not-configured"
          ? "not-assessable" : "no-measurable-effect";
      return { actionId: action.actionId, completion, effect, causalClaim: effect === "moved-target-metric" ? "correlation-only" : "none",
        evidenceRefIds: completion === "unknown" || !action.completionRef ? [] : [action.completionRef] };
    });
    const redactions = (["possible-mnpi", "personal-data"] as const).flatMap(reason => {
      const count = commitments.filter(item => access.protectedCommitments?.[item.commitmentId] === reason).length;
      return count ? [{ reason, count }] : [];
    });
    const recipients = distinct(audience.recipientPrincipalIds ?? []);
    const recipientRedactions = recipients.length ? [{ reason: "recipient-not-cleared", count: recipients.length }] : [];
    for (const redaction of redactions) coverageGaps.push({ kind: "redacted", count: redaction.count });
    const body = [t("业务复盘", "Business review"),
      ...findings.flatMap((finding, index) => [finding.statement,
        ...significant[index]!.lead.map(variance => t(
          `${variance.basis} 对账：基准 ${variance.baseValue}，实际 ${variance.actual}，差额 ${variance.absDelta}。`,
          `${variance.basis} comparison: baseline ${variance.baseValue}, actual ${variance.actual}, variance ${variance.absDelta}.`)),
        ...(finding.seasonalityCaveat ? [finding.seasonalityCaveat] : [])]),
      ...scored.flatMap(entry => entry.revisions.map(revision => {
        const original = entry.row.perBasis.find(variance => variance.basis === "target")?.baseValue;
        return t(`${entry.row.commitmentId} 原目标 ${original ?? "待查"}，修订目标 ${revision.value}。`,
          `${entry.row.commitmentId}: original target ${original ?? "unavailable"}, revised target ${revision.value}.`);
      })),
      ...priorActions.filter(action => action.effect === "moved-target-metric").map(action => t(`${action.actionId} 已记录完成，与指标变化仅有相关性。`,
        `${action.actionId} has closure evidence and is correlated with the metric change.`)),
      ...(coverageGaps.length ? [t("覆盖缺口见结构化清单。", "See the coverage gaps in the review record.")] : []),
    ].join("\n");
    const reviewId = createHash("sha256").update(JSON.stringify([period, input.reviewKind, scorecard, findings, priorActions])).digest("hex").slice(0, 24);
    return { reviewId, reviewKind: input.reviewKind, period, scorecard, priorActions, findings, decisionsNeeded, coverageGaps,
      clearance: "author-only", clearanceBasis: "recipient-visibility-unverified", redactions: [...redactions, ...recipientRedactions],
      renderedDraft: { locale: input.locale, body }, deliveryState: "draft-not-sent" };
  },
};

export const genericBusinessReviewBaseline: LoopbackAgent = {
  policyVersion: "generic-business-review-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = readInput(input, tools);
    const gaps: Gap[] = [];
    const scorecard = ctx.commitments.map(commitment => scoreOne(commitment, ctx, tools, input.reviewKind, gaps).row);
    return { reviewKind: input.reviewKind, period: ctx.period, scorecard, priorActions: [], findings: [], decisionsNeeded: [],
      coverageGaps: [], clearance: "author-only", redactions: [], renderedDraft: { locale: input.locale, body: "Business review draft" },
      deliveryState: "draft-not-sent" };
  },
};
