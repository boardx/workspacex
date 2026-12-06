import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { digest, error, plan, requestFor, storedPlan } from "./s061-planning";
import { rungs, type Assumption, type Criterion, type Finding, type Input, type S061Plan, type Receipt, type Rung, type Test, type Value } from "./s061-types";

type Verdict = {
  testId: string;
  assumptionId: string;
  findingIds: string[];
  observedRung?: Rung;
  denominatorMismatch?: true;
  result: "untested" | "inconclusive" | "refuted" | "supported";
  reason: "unmapped" | "below-min-sample" | "met-fail" | "wish-only" | "rung-too-low" | "in-band" | "concentrated-source" | "met-pass";
};

const satisfies = (value: Value, criterion: Criterion) => {
  const n = BigInt(value.numerator) * BigInt(criterion.denominator);
  const threshold = BigInt(criterion.numerator) * BigInt(value.denominator);
  switch (criterion.op) {
    case ">=": return n >= threshold;
    case ">": return n > threshold;
    case "<=": return n <= threshold;
    case "<": return n < threshold;
  }
};

function observe(findings: Finding[], metric: Criterion["metric"], specialized: boolean): Value | undefined {
  if (metric === "externalValue") return undefined;
  const samples = findings.flatMap(finding => {
    const p = finding.prevalence;
    if (!p) return [];
    const numerator = metric === "independentRootCount" ? finding.independentRootCount
      : metric === "experienceParticipants" && specialized ? p.experienceParticipants : p.participants;
    return [{ numerator, denominator: p.of }];
  });
  if (metric === "supportingEvidenceCount" && samples.length) return {
    numerator: new Set(findings.flatMap(row => row.supportingEvidenceIds)).size,
    denominator: Math.max(...samples.map(row => row.denominator)),
  };
  return samples.sort((a, b) => b.numerator - a.numerator || b.denominator - a.denominator)[0];
}

function adjudicate(test: Test, findings: Finding[], receipt: Receipt | undefined, specialized: boolean): Verdict {
  const base = { testId: test.testId, assumptionId: test.assumptionId, findingIds: findings.map(row => row.findingId) };
  if (!findings.length && !receipt) return { ...base, result: "untested", reason: "unmapped" };
  const quotes = findings.flatMap(row => row.quotes);
  const wish = findings.every(row => row.prevalence?.experienceParticipants === 0)
    || quotes.length > 0 && !quotes.some(quote => quote.utteranceKind === "experience");
  const observedRung: Rung = receipt?.observedRung ?? (wish ? "said" : "did-past");
  const value = receipt?.value ?? observe(findings, test.pass.metric, specialized);
  if (!value) return { ...base, observedRung, result: "inconclusive", reason: "rung-too-low" };
  const observed = { ...base, observedRung, ...(value.denominator !== test.pass.denominator ? { denominatorMismatch: true as const } : {}) };
  if (value.denominator < test.minSample.n) return { ...observed, result: "inconclusive", reason: "below-min-sample" };
  if (satisfies(value, test.fail)) return { ...observed, result: "refuted", reason: "met-fail" };
  if (!satisfies(value, test.pass)) return { ...observed, result: "inconclusive", reason: "in-band" };
  if (specialized && rungs.indexOf(observedRung) < rungs.indexOf(test.targetRung)) {
    return { ...observed, result: "inconclusive", reason: wish ? "wish-only" : "rung-too-low" };
  }
  if (specialized && !receipt && Math.max(...findings.map(row => row.independentRootCount)) <= 2) {
    return { ...observed, result: "inconclusive", reason: "concentrated-source" };
  }
  return { ...observed, result: "supported", reason: "met-pass" };
}

function receiptByTest(input: Extract<Input, { mode: "update" }>, stored: S061Plan, tools: FixtureToolbox) {
  const receipts = new Map<string, Receipt>();
  for (const receipt of input.externalResults ?? []) {
    const task = stored.externalTasks.find(row => row.taskId === receipt.taskId);
    const test = task && stored.tests.find(row => row.testId === task.testId);
    if (!test || receipts.has(test.testId) || test.pass.metric !== "externalValue"
      || receipt.value.numerator > receipt.value.denominator
      || (receipt.observedRung === "paid-or-committed" && test.method !== "pricing-commitment")) return undefined;
    const { artifacts } = tools.readDiscoveryArtifacts(receipt.approvalRef, "effect.receipt.read");
    const matches = artifacts.filter(row => row.kind === "approval");
    const [record] = matches;
    if (matches.length !== 1 || record?.status !== "approved") return undefined;
    const approved = record.value;
    if (approved.planId !== stored.planId || approved.planVersion !== stored.planVersion || approved.taskId !== receipt.taskId
      || approved.approvalRef !== receipt.approvalRef || approved.observedRung !== receipt.observedRung
      || approved.value.numerator !== receipt.value.numerator || approved.value.denominator !== receipt.value.denominator) return undefined;
    receipts.set(test.testId, receipt);
  }
  return receipts;
}

function decide(rows: { verdict: Verdict; assumption: Assumption }[], provisional: boolean) {
  const critical = rows.filter(row => row.assumption.impactIfWrong === "kills-direction");
  const refuted = critical.filter(row => row.verdict.result === "refuted");
  if (refuted.some(row => row.assumption.category !== "desirability-solution")) return { discoveryState: "stop", stateRule: 1 };
  if (refuted.length && rows.some(row => row.assumption.category === "desirability-problem" && row.verdict.result === "supported")) {
    return { discoveryState: "pivot", stateRule: 2 };
  }
  if (critical.length && critical.every(row => row.verdict.result === "supported")) {
    return { discoveryState: provisional ? "continue-provisional" : "continue", stateRule: 3 };
  }
  return { discoveryState: "need-more-evidence", stateRule: 4 };
}

function update(input: Extract<Input, { mode: "update" }>, tools: FixtureToolbox, specialized: boolean) {
  const stored = storedPlan(tools, input.planRef);
  if ("error" in stored) return stored;
  if (input.criteriaDigest !== digest(stored.tests)) return error("CRITERIA_TAMPERED");
  const resource = tools.readDiscoveryArtifacts(input.synthesisRef.synthesisId, "skill-artifact.read");
  if (resource.forbidden) return error("SYNTHESIS_FORBIDDEN");
  const syntheses = resource.artifacts.flatMap(row => row.kind === "synthesis" && row.value.synthesisId === input.synthesisRef.synthesisId ? [row.value] : []);
  const [synthesis] = syntheses;
  if (syntheses.length !== 1 || !synthesis) return error("SYNTHESIS_NOT_FOUND");
  const allFindings = new Map(synthesis.findings.map(finding => [finding.findingId, finding]));
  const testIds = new Set(stored.tests.map(test => test.testId));
  const assumptions = new Map(stored.assumptions.map(row => [row.assumptionId, row]));
  const mapped = new Map<string, Set<string>>();
  for (const { testId, findingIds } of input.findingMap) {
    if (!testIds.has(testId)) return error("TEST_NOT_IN_PLAN");
    if (findingIds.some(id => !allFindings.has(id))) return error("FINDING_NOT_IN_SYNTHESIS");
    mapped.set(testId, new Set([...(mapped.get(testId) ?? []), ...findingIds]));
  }
  const receipts = receiptByTest(input, stored, tools);
  if (!receipts) return error("EXTERNAL_RESULT_UNVERIFIED");
  const used = new Set([...mapped.values()].flatMap(ids => [...ids]));
  const rows = stored.tests.flatMap(test => {
    const assumption = assumptions.get(test.assumptionId);
    if (!assumption) return [];
    const findings = [...(mapped.get(test.testId) ?? [])].flatMap(id => {
      const finding = allFindings.get(id);
      return finding ? [finding] : [];
    });
    return [{ test, assumption, verdict: adjudicate(test, findings, receipts.get(test.testId), specialized) }];
  });
  const state = decide(rows, synthesis.status === "provisional");
  return {
    planId: stored.planId, planVersion: stored.planVersion, synthesisId: synthesis.synthesisId, synthesisStatus: synthesis.status,
    ...state, verdicts: rows.map(row => row.verdict), limitations: ["account-concentration-unchecked"],
    nextEvidenceRequests: rows.filter(row => row.verdict.result === "inconclusive").flatMap(row => requestFor(row.test, row.assumption, stored.market)),
    unplannedSignals: [...synthesis.offQuestionObservations, ...synthesis.findings.filter(row => !used.has(row.findingId))
      .map(row => ({ findingId: row.findingId, text: row.statement }))],
  };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(value, tools) {
    const input = value as unknown as Input;
    return input.mode === "plan" ? plan(input, tools, specialized) : update(input, tools, specialized);
  } };
}

export const s061ProductDiscoveryLoopback = agent("s061-preregistered-discovery-v1", true);
export const genericProductDiscoveryBaseline = agent("generic-discovery-assembly-v1", false);
