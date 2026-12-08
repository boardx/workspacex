import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { buildWorkSalesPack } from "../../scripts/build-work-sales-skill-pack";
import { buildWorkResearchPack } from "../../scripts/build-work-research-skill-pack";
import { buildWorkProductPack } from "../../scripts/build-work-product-skill-pack";
import { grade as gradeDataExploration } from "../../../../evals/work-stack/S157/grader";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { LOOPBACK_SUBJECTS, type LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const request = {
  launchName: "Search preferences",
  changeRefs: [{ refId: "change-1", kind: "prd", version: "v1" }],
  targetDate: "2027-06-15",
  audience: { segments: ["workspace admins"], estUserSharePct: 8 },
  pricingChange: false,
  breaking: false,
  regulatedData: ["none"],
  jurisdictions: ["US"],
  evidence: [{ evidenceId: "e1", gateId: "G-ROLLBACK", ref: "rollback-v1", capturedAt: "2026-12-04T16:00:00Z" }],
  locale: "en-US",
};

const stage = {
  stage: "allowlist",
  entryCriteria: ["QA passed"],
  observeHours: 48,
  guardrails: [{ metric: "error rate", threshold: "1%" }],
  rollbackTrigger: "Error rate exceeds 1%",
};

const packet = {
  packetId: "packet-1",
  launchName: request.launchName,
  targetDate: request.targetDate,
  inputDigest: "a".repeat(64),
  tier: 2,
  tierTrace: { reach: 1, monetization: 0, migration: 1, regulatory: 1, total: 3 },
  changes: [{ changeId: "C1", refId: "change-1", userFacing: true, breaking: false, inScope: true }],
  gates: [{ gateId: "G-ROLLBACK", required: true, status: "pass", evidenceIds: ["e1"] }],
  readiness: "go",
  rollout: [stage, { ...stage, stage: "ga" }],
  commsMatrix: [{ audience: "support", offsetDays: -1, mustKnow: ["Admins can review the new settings."], handoffSkill: "human" }],
  readouts: [{ day: 7, metric: "activation", definition: "Admins who completed setup", baselineRef: null, failThreshold: "below 10%" }],
  humanDecisionRequired: false,
};

const shippedPacks = [
  () => buildWorkProductPack().pack,
  buildWorkResearchPack,
  buildWorkSalesPack,
].map((buildPack) => {
  const rebuilt = buildPack();
  const { packId, packVersion } = rebuilt;
  const path = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  const shipped = verifySkillStarterPack(JSON.parse(readFileSync(path, "utf8")), { packId, packVersion });
  expect(shipped.packDigest, packId).toBe(rebuilt.packDigest);
  return shipped.skills.map((entry) => ({ entry, manifest: WorkSkillManifest.parse(entry.manifest.work) }));
}).flat();

function compileContract(stableId: string) {
  const [skill, ...duplicates] = shippedPacks.filter(({ manifest }) => manifest.stableId === stableId);
  if (!skill) throw new Error(`Work Skill ${stableId} is missing from the verified shipped packs`);
  for (const duplicate of duplicates) {
    expect(duplicate.entry.semanticVersion, stableId).toBe(skill.entry.semanticVersion);
    expect(skillContentDigest(duplicate.entry), stableId).toBe(skillContentDigest(skill.entry));
  }
  const schema = skill.manifest;
  return {
    stableId,
    input: newWorkSkillSchemaValidator().compile(schema.inputSchema),
    output: newWorkSkillSchemaValidator().compile(schema.outputSchema),
  };
}

async function expectBusinessRefusal(
  contract: ReturnType<typeof compileContract>,
  input: Record<string, unknown>,
  code: string,
) {
  expect(contract.input(input), JSON.stringify(contract.input.errors)).toBe(true);
  const subject = LOOPBACK_SUBJECTS[contract.stableId];
  if (!subject) throw new Error(`Missing execution entry point for ${contract.stableId}`);
  const toolbox = new FixtureToolbox(mergeFixtures([]), []);
  const result = await subject.run(input as LoopbackCaseInput, toolbox, contract.output.schema);
  expect(result).toHaveProperty("error.code", code);
  expect(contract.output(result), JSON.stringify(contract.output.errors)).toBe(true);
  expect(toolbox.trace.toolCalls).toEqual([]);
}

describe("S073 product launch candidate", () => {
  it("accepts a bounded launch request and rejects missing changes, malformed dates, or invalid gate IDs", () => {
    const { input } = compileContract("S073");
    expect(input(request)).toBe(true);
    expect(input({ ...request, changeRefs: [] })).toBe(false);
    expect(input({ ...request, targetDate: "2027-13-01" })).toBe(false);
    expect(input({ ...request, audience: { ...request.audience, estUserSharePct: 101 } })).toBe(false);
    expect(input({ ...request, evidence: [{ ...request.evidence[0], gateId: "G-UNREGISTERED" }] })).toBe(false);
  });

  it("requires passed gates and a reversible staged rollout before a go decision", () => {
    const { output } = compileContract("S073");
    expect(output(packet)).toBe(true);
    const gates = [{ ...packet.gates[0], status: "blocked" }];
    expect(output({ ...packet, gates })).toBe(false);
    expect(output({ ...packet, targetDate: undefined })).toBe(false);
    expect(output({ ...packet, rollout: [stage] })).toBe(false);
    expect(output({ ...packet, rollout: [{ ...stage, rollbackTrigger: "" }, stage] })).toBe(false);
    expect(output({ ...packet, commsMatrix: [{ ...packet.commsMatrix[0], mustKnow: ["a".repeat(121)] }] })).toBe(false);

    const awaitingDecision = { ...packet, readiness: "decision-required", humanDecisionRequired: true, gates };
    expect(output(awaitingDecision)).toBe(false);
    expect(output({ ...awaitingDecision, dateOptions: [{ option: "slip-date", rank: 1, cost: "One week" }] })).toBe(true);
  });
});

describe("S066 product brainstorming candidate", () => {
  const brainstorm = { problemStatement: "Admins miss the first setup step.", locale: "en-US" };
  const idea = {
    ideaId: "I1",
    title: "Show setup progress",
    mechanism: "Show admins their next incomplete step.",
    technique: "scamper:S",
    axes: { scope: "tweak", approach: "product", timing: "quick", valence: "add" },
    grounding: { kind: "speculative" },
    author: { kind: "agent" },
  };
  const session = {
    sessionId: "session-1",
    locale: "en-US",
    mode: "diverge-only",
    framing: { statement: brainstorm.problemStatement, status: "ok", hardConstraints: [], softConstraints: [] },
    hmw: [],
    ideas: [idea],
    divergence: {
      count: 1,
      axisCoverage: { scope: ["tweak"], approach: ["product"], timing: ["quick"], valence: ["add"] },
      techniqueShare: { "scamper:S": 1 },
      hasSubtract: false,
      hasInvert: false,
      shortfall: { target: 8, reached: 1 },
    },
    provocations: [],
    shortlist: [],
    parked: [],
    researchQuestions: [],
  };

  it("validates source limits and the documented missing-seed error", () => {
    const { input, output } = compileContract("S066");
    expect(input(brainstorm)).toBe(true);
    // The execution entry point receives this request and returns the typed error exercised by E14.
    expect(input({ ...brainstorm, mode: "stress-test" })).toBe(true);
    expect(output({ error: { code: "STRESS_TEST_NO_SEED" } })).toBe(true);
    expect(input({ ...brainstorm, mode: "stress-test", seedIdeas: ["Setup progress"] })).toBe(true);
    expect(input({ ...brainstorm, groundingRefs: [{ skill: "S003", synthesisId: "s1" }] })).toBe(false);
    expect(input({ ...brainstorm, minIdeas: 21 })).toBe(false);
  });

  it("preserves the mode, evidence and attribution boundaries of a candidate session", () => {
    const { output } = compileContract("S066");
    expect(output(session)).toBe(true);
    expect(output({ ...session, ideas: [{ ...idea, score: 9 }] })).toBe(false);
    expect(output({ ...session, ideas: [{ ...idea, author: { kind: "user" } }] })).toBe(false);
    expect(output({ ...session, ideas: [{ ...idea, grounding: { kind: "evidence", findingIds: [], ceiling: "state" } }] })).toBe(false);
    expect(output({ ...session, framing: { ...session.framing, status: "solution-in-disguise", impliedProblems: ["Setup visibility"] } })).toBe(false);
    const shortlist = [{
      ideaIds: ["I1"], theme: "Setup progress", whyInteresting: "Visible progress", userChampioned: false,
      riskiestAssumption: { text: "Admins notice progress.", category: "user" },
      cheapestTest: { form: "paper-prototype", signal: "stated-interest", weakSignal: true },
      handoff: { to: "S071", hypothesis: "Admins complete earlier steps." },
    }];
    expect(output({ ...session, shortlist })).toBe(false);
  });
});

describe("S074 user activation candidate", () => {
  const request = {
    mode: "define",
    locale: "en-US",
    unit: "account",
    dataset: {
      datasetRef: "dataset-1", dataCutoff: "2027-06-15T00:00:00Z", subjectIdKind: "pseudonymous",
      eventTaxonomy: [{ event: "setup", description: "Completed setup" }],
      consentCoverage: { preConsentEventsDropped: true },
    },
    retention: { event: "setup", horizonDays: 30, activeRule: "any" },
  };
  const report = {
    reportId: "report-1",
    mode: "readout",
    unit: "account",
    locale: "en-US",
    datasetRef: "dataset-1",
    dataCutoff: request.dataset.dataCutoff,
    population: { subjects: 150, censored: 0, excludedPreConsent: 0 },
    topOfFunnelBiased: false,
    readout: { experimentId: "experiment-1", verdict: "activation-harms-retention", escalate: true },
    suppressedCells: 0,
    gaps: [],
    computeReceipt: { script: "activation-metrics.mjs", scriptVersion: "1.0.0", inputDigest: "f".repeat(64) },
  };

  it("validates the retention error, mode-specific inputs, and privacy floor", () => {
    const { input, output } = compileContract("S074");
    expect(input(request)).toBe(true);
    // E20 verifies that a missing retention definition is rejected during execution.
    expect(input({ ...request, retention: undefined })).toBe(true);
    expect(output({ error: { code: "RETENTION_DEFINITION_MISSING" } })).toBe(true);
    expect(input({ ...request, mode: "readout" })).toBe(false);
    expect(input({ ...request, kMin: 19 })).toBe(false);
    expect(input({ ...request, dataset: { ...request.dataset, subjectIdKind: "raw" } })).toBe(false);
    const funnelSteps = JSON.parse(readFileSync(new URL("./fixtures/activation-funnel.json", import.meta.url), "utf8"));
    const diagnostic = { ...request, mode: "diagnose", retention: undefined, funnelSteps };
    expect(input(diagnostic)).toBe(true);
    expect(input({ ...diagnostic, funnelSteps: funnelSteps.slice(0, 1) })).toBe(false);
  });

  it("requires escalation for a harmful result and rejects identifiers and an unrecognized compute receipt", () => {
    const { output } = compileContract("S074");
    expect(output(report)).toBe(true);
    expect(output({ ...report, readout: { ...report.readout, escalate: false } })).toBe(false);
    expect(output({ ...report, population: { ...report.population, accountIds: ["account-7"] } })).toBe(false);
    expect(output({ ...report, computeReceipt: { ...report.computeReceipt, script: "unknown.mjs" } })).toBe(false);
  });
});

describe("S064 problem framing candidate", () => {
  const request = { rawInput: "New members cannot finish setup.", locale: "en-US" };
  const frame = {
    frameId: "frame-1", version: 1, status: "draft", locale: "en-US",
    intake: { kind: "complaint" }, actor: { role: "member", situation: "During setup" },
    struggle: [{ text: "Members may miss the completion step.", grounding: { kind: "assumption" } }],
    costOfInaction: { user: "Setup remains incomplete.", business: "unknown", trust: "unknown" },
    inScope: ["First-time setup"],
    outOfScope: [{ text: "Billing", reason: "Handled separately." }, { text: "Team settings", reason: "Later step." }],
    outcomeSignals: ["Members can identify their next action."], falsifiers: ["Members already identify their next action."],
    alternativeFrames: [{ text: "Permissions are unclear.", discriminatingQuestion: "Can users find the next step?" }],
    statement: "New members may miss their next action during initial setup.",
    openQuestions: [], handoff: { S066: { problemStatement: "Members may miss the next action." } },
  };

  it("requires a previous frame when a candidate index is chosen", () => {
    const { input } = compileContract("S064");
    expect(input(request)).toBe(true);
    expect(input({ ...request, chosenProblemIndex: 0 })).toBe(false);
    expect(input({ ...request, chosenProblemIndex: 0, previousFrameId: "frame-0" })).toBe(true);
    expect(input({ ...request, chosenProblemIndex: -1, previousFrameId: "frame-0" })).toBe(false);
  });

  it("rejects unfinished handoffs and preserves the approval and evidence boundaries", () => {
    const { output } = compileContract("S064");
    expect(output(frame)).toBe(true);
    expect(output({ ...frame, status: "accepted" })).toBe(false);
    expect(output({ ...frame, falsifiers: [] })).toBe(false);
    expect(output({ ...frame, intake: { kind: "feature-request" } })).toBe(false);
    expect(output({ ...frame, status: "needs-choice" })).toBe(false);
    expect(output({ ...frame, status: "needs-choice", handoff: {} })).toBe(true);
  });
});

describe("S075 design critique candidate", () => {
  const anchor = { type: "bbox", x: 0.2, y: 0.3, w: 0.3, h: 0.2 };
  const finding = {
    findingId: "finding-1", dimension: "accessibility", anchor, heuristicRef: "WCAG-1.4.3",
    issue: "Label contrast appears low.", impact: "The setup action may be harder to read.", severity: 3,
    evidenceKind: "observed",
  };
  const report = {
    schemaVersion: "S075/1", snapshot: { kind: "image", ref: "asset-1", resolvedAt: "2026-12-05T00:00:00Z" },
    stage: "final", taskUnstated: false,
    firstImpression: { topSalient: [{ anchor, rank: 1 }], primaryCtaRank: 1, method: "inferred" },
    findings: [finding], deferred: [], strengths: [{ anchor, what: "The setup action is easy to locate." }],
    unmeasured: [{ check: "contrast", reason: "Screenshot colors cannot be validated against source tokens." }],
    hypothesesForResearch: [],
  };

  it("validates the missing-stage error and version fields of the selected source", () => {
    const { input, output } = compileContract("S075");
    const request = { stage: "final", context: {}, locale: "en-US" };
    expect(input({ ...request, artifact: { kind: "image", assetVersionId: "asset-1" } })).toBe(true);
    // E14 verifies that the execution entry point rejects this request before reading its artifact.
    expect(input({ ...request, stage: undefined, artifact: { kind: "image", assetVersionId: "asset-1" } })).toBe(true);
    expect(output({ error: { code: "STAGE_REQUIRED" } })).toBe(true);
    expect(input({ ...request, artifact: { kind: "wx-prototype", projectId: "project-1", frameIndex: 0 } })).toBe(false);
    expect(input({ ...request, artifact: { kind: "description", text: "a".repeat(8001) } })).toBe(false);
  });

  it("validates measurement claims and normalized screenshot coordinates", () => {
    const { output } = compileContract("S075");
    expect(output(report)).toBe(true);
    expect(output({ ...report, findings: [{ ...finding, evidenceKind: "measured" }] })).toBe(false);
    expect(output({ ...report, findings: [{ ...finding, anchor: { ...anchor, x: 1.2 } }] })).toBe(false);
    const measured = { ...finding, evidenceKind: "measured", measurement: { metric: "contrast", value: 3, threshold: 4.5, unit: "ratio" } };
    expect(output({ ...report, findings: [measured] })).toBe(false);
    expect(output({ ...report, snapshot: { ...report.snapshot, kind: "wx-prototype" }, findings: [measured] })).toBe(true);
  });
});

describe("S155 business review candidate", () => {
  const period = { start: "2026-11-01", end: "2026-12-01", timezone: "Asia/Shanghai" };
  const request = {
    reviewKind: "executive-weekly", period, calendar: "CN-mainland", locale: "zh-CN",
    comparisonBases: ["target"], commitments: [{
      commitmentId: "c1", kind: "metric-target", polarity: "higher-is-better",
      targetValue: 12, targetSetAt: "2026-10-01T00:00:00Z",
    }],
    actuals: [], audience: { kind: "author-only" },
  };
  const basis = {
    basis: "target", baseValue: 12, actual: null, absDelta: null, pctDelta: null, direction: "n/a",
    significance: "n/a", flags: [],
  };
  const row = { commitmentId: "c1", comparable: false, incomparableReason: "no-actual", perBasis: [basis], evidenceRefIds: [] };
  const report = {
    reviewId: "review-1", reviewKind: request.reviewKind, period, scorecard: [row], priorActions: [],
    findings: [], decisionsNeeded: [], coverageGaps: [{ kind: "missing-actual", ref: "c1" }],
    clearance: "author-only", clearanceBasis: "Only the author is approved.", redactions: [],
    renderedDraft: { locale: "zh-CN", body: "本期读数缺失。" }, deliveryState: "draft-not-sent",
  };

  it("requires an actual review scope", () => {
    const { input } = compileContract("S155");
    expect(input(request)).toBe(true);
    expect(input({ ...request, commitments: [] })).toBe(false);
    expect(input({ ...request, comparisonBases: ["year-to-date"] })).toBe(false);
  });

  it("keeps incomparable figures empty and decisions in draft", () => {
    const { output } = compileContract("S155");
    expect(output(report)).toBe(true);
    expect(output({ ...report, scorecard: [{ ...row, perBasis: [{ ...basis, absDelta: 0 }] }] })).toBe(false);
    expect(output({ ...report, deliveryState: "sent" })).toBe(false);
    expect(output({ ...report, findings: [{
      findingId: "f1", rank: 1, commitmentIds: ["c1"], statement: "Result requires investigation.",
      explanation: { status: "explained", driverAnalysisRefs: [] }, evidenceRefIds: [],
    }] })).toBe(false);
  });
});

describe("S065 opportunity mapping candidate", () => {
  const request = {
    mode: "build", locale: "en-US",
    outcome: { actor: "workspace admin", behavior: "finishes setup", direction: "increase" },
  };
  const opportunity = {
    oppId: "O1", parentId: "root", journeyStep: "setup", statement: "Understand the next step in setup",
    grounding: { kind: "assumption" }, tooAbstract: false, solutions: [],
  };
  const map = {
    mapId: "map-1", version: 1, mode: "build", locale: "en-US", market: "global",
    root: { outcome: "Admins finish setup", source: "caller-outcome", status: "unanchored" },
    journey: { steps: ["invite", "setup", "verify"], source: "caller" },
    evidenceBasis: { synthesisIds: [], anyProvisional: false },
    opportunities: [opportunity], comparisons: [],
    decision: { status: "insufficient-evidence", proposedTarget: null, targetPath: [] },
    unplaced: [], researchQuestions: [], changeLog: [], handoff: {},
  };

  it("requires an outcome or a frame reference and a previous map when revising", () => {
    const { input } = compileContract("S065");
    expect(input(request)).toBe(true);
    expect(input({ ...request, outcome: undefined })).toBe(false);
    expect(input({ ...request, mode: "revise" })).toBe(false);
    expect(input({ ...request, mode: "revise", previousMapId: "map-1" })).toBe(true);
    expect(input({ ...request, findings: ["caller-injected-finding"] })).toBe(false);
  });

  it("separates unresolved maps and provisional evidence from actionable decisions", () => {
    const { output } = compileContract("S065");
    expect(output(map)).toBe(true);
    expect(output({ ...map, handoff: { S162: { outcome: "Finish setup" } } })).toBe(false);
    expect(output({ ...map, decision: { ...map.decision, status: "proposed", proposedTarget: "O1" } })).toBe(false);
    expect(output({
      ...map, evidenceBasis: { synthesisIds: ["s1"], anyProvisional: true },
      opportunities: [{ ...opportunity, assessment: {
        evidenceStrength: "high", severity: "medium", breadth: { level: "low", concentrated: false }, outcomeLink: "direct",
      } }],
    })).toBe(false);
  });
});

describe("S072 metrics review candidate", () => {
  const current = { start: "2026-11-01", end: "2026-12-01" };
  const metric = { metricId: "activation", aggregation: "ratio", series: [{ periodStart: current.start, value: 0.2 }] };
  const request = { mode: "periodic", window: { current, grain: "month" }, metrics: [metric], locale: "en-US" };
  const verdict = {
    metricId: metric.metricId, definition: { ref: null, version: null, source: "none" }, verdict: "untrusted",
    reasons: ["no-definition"], current: 0.2, comparisonWoW: null, comparisonYoY: null, target: null,
    movement: "not-evaluated", explanation: { kind: "not-needed" }, confidence: "low", dataSource: "caller-declared",
  };
  const report = {
    reportId: "report-1", reportVersion: 1, reportDigest: "a".repeat(64), mode: "periodic",
    window: { ...request.window, comparison: { start: "2026-10-01", end: "2026-11-01" } },
    headline: [], verdicts: [verdict], openQuestions: [], recommendedChecks: [],
    computeReceipt: { script: "noise-band.mjs", scriptVersion: "1", inputDigest: "b".repeat(64) },
  };
  it("enforces one source per metric and a review subject for outcome mode", () => {
    const { input } = compileContract("S072");
    expect(input(request)).toBe(true);
    expect(input({ ...request, metrics: [{ ...metric, dataSourceRef: { kind: "report", id: "r1" } }] })).toBe(false);
    expect(input({ ...request, metrics: [{ ...metric, series: undefined }] })).toBe(false);
    expect(input({ ...request, mode: "outcome-review" })).toBe(false);
  });

  it("rejects high confidence and evaluated movement for an untrusted caller reading", () => {
    const { output } = compileContract("S072");
    expect(output(report)).toBe(true);
    expect(output({ ...report, verdicts: [{ ...verdict, confidence: "high" }] })).toBe(false);
    expect(output({ ...report, verdicts: [{ ...verdict, movement: "up" }] })).toBe(false);
  });
});

describe("S167 market sizing candidate", () => {
  const marketDefinition = {
    buyer: "Workspace admins", offering: "Workspace subscription", geography: "US", jurisdiction: "US",
    currency: "USD", baseYear: 2026, priceBasis: "nominal", taxBasis: "excl-tax",
    unit: "annual spend", denominatorId: "buyers",
  };
  const scenario = {
    scenarioId: "low", label: "Low", serviceableFraction: 0.5, obtainableShare: 0.1,
    horizonYears: 2, constraints: [],
  };
  const request = {
    marketKind: "product-or-service", marketDefinition, dataPoints: [{
      dataPointId: "source-1", value: 100, unit: marketDefinition.unit, currency: marketDefinition.currency,
      denominatorId: marketDefinition.denominatorId, valueBasis: "end-customer-spend", asOf: "2026-10-01",
    }],
    topDown: { components: [{ componentId: "c1", coverageKey: "buyers", dataPointIds: ["source-1"] }] },
    scenarios: [scenario, { ...scenario, scenarioId: "high" }],
  };
  const model = {
    marketDefinition, reconciliation: { status: "single-method", tolerancePct: 20, scopeDifferences: [] },
    scenarios: [{ scenarioId: "low", tamBasis: "top-down", sam: 50, som: 5, horizonYears: 2, notARevenueForecast: true }],
    sensitivity: [], assumptions: [], staleDataPoints: [],
    calculatorRun: { runId: "run-1", engineVersion: "1", inputHash: "a".repeat(64) },
    verdict: "directional", caveats: ["Only one sizing method was used."],
  };

  it("requires a sizing path and bounded scenario shares", () => {
    const { input } = compileContract("S167");
    expect(input(request)).toBe(true);
    expect(input({ ...request, topDown: undefined })).toBe(false);
    expect(input({ ...request, scenarios: [scenario] })).toBe(false);
    expect(input({ ...request, scenarios: [scenario, { ...scenario, obtainableShare: 1.1 }] })).toBe(false);
  });

  it("requires caveats and rejects a decision-grade single-method verdict", () => {
    const { output } = compileContract("S167");
    expect(output(model)).toBe(true);
    expect(output({ ...model, verdict: "decision-grade" })).toBe(false);
    expect(output({ ...model, caveats: [] })).toBe(false);
    expect(output({ ...model, reconciliation: { ...model.reconciliation, status: "unreconciled" } })).toBe(false);
  });
});

describe("S018 process mapping candidate", () => {
  const processName = "Resolve a workspace request";
  const source = { sourceId: "s1", kind: "ticket-export", excerpt: "The request was reviewed and resolved." };
  const request = { processName, sources: [source] };
  const node = {
    nodeId: "start", laneId: "support", kind: "start", label: "Read the request", basis: ["reported"],
    evidenceRefs: [{ sourceId: "s1" }],
  };
  const report = {
    mapId: "m1", processName, aliases: [], lens: "standard",
    boundary: {
      trigger: { text: "Request arrives", evidenceRefs: [{ sourceId: "s1" }] },
      endStates: [{ endId: "done", text: "Request resolved", outcome: "success", evidenceRefs: [{ sourceId: "s1" }] }],
      suppliers: [], inputs: [], outputs: [], customers: [],
    },
    lanes: [{ laneId: "support", label: "Support", kind: "role" }],
    nodes: [node, { ...node, nodeId: "done", kind: "end", label: "Resolve the request" }],
    edges: [{ edgeId: "edge", from: "start", to: "done", kind: "sequence" }],
    divergences: [], metrics: { handoffCount: 0, reworkEdgeCount: 0, laneCount: 1 }, unmappedClaims: [],
    adjacentProcesses: [], openQuestions: [], sourceWarnings: [], injectionFlags: [],
    rendered: { mermaid: "flowchart TD\nsubgraph support\nstart --> done\nend" }, status: "validated",
  };
  it("requires practice evidence and rejects event logs attached to policy sources", () => {
    const { input } = compileContract("S018");
    expect(input(request)).toBe(true);
    expect(input({ ...request, sources: [{ ...source, kind: "policy-doc" }] })).toBe(false);
    expect(input({ ...request, sources: [source, {
      ...source, sourceId: "policy", kind: "policy-doc",
      eventLog: { artifactId: "a1", columns: { caseId: "case", activity: "task", timestamp: "at" }, timezone: "Asia/Shanghai" },
    }] })).toBe(false);
  });
  it("rejects missing node evidence and unsupported diagram formats", () => {
    const { output } = compileContract("S018");
    expect(output(report)).toBe(true);
    expect(output({ ...report, nodes: [{ ...node, evidenceRefs: [] }, report.nodes[1]] })).toBe(false);
    expect(output({ ...report, rendered: { mermaid: "sequenceDiagram" } })).toBe(false);
  });
});

describe("S168 trend analysis candidate", () => {
  const signals = { items: [{ itemId: "item-1", sourceId: "source-1", occurredAt: "2026-11-01", matched: true }], periodGrain: "M" };
  const request = { mode: "signal-series", question: "How often does setup come up?", signals };
  const series = {
    seriesId: "signal", observations: { count: 1, missingRate: 0, from: "2026-11-01", to: "2026-11-01" },
    calendarAdjustments: [], definitionBreaks: [], seasonalMethod: "none",
    trendTest: { notRun: "insufficient-length" }, changePoints: [],
    persistence: "indeterminate", allowedAssertion: "omit", reasons: ["No population denominator."],
  };
  const report = {
    question: request.question, mode: request.mode, domainProfile: "general", profileSource: "fallback",
    series: [series], signalNormalization: { normalized: false, denominatorSource: "missing" },
    handoffToVisualization: [], warnings: [],
  };
  it("requires the selected input mode and a supported testing threshold", () => {
    const { input } = compileContract("S168");
    expect(input(request)).toBe(true);
    expect(input({ ...request, alpha: 0.2 })).toBe(false);
    expect(input({ ...request, mode: "metric-series" })).toBe(false);
    expect(input({ ...request, series: [] })).toBe(false);
  });
  it("rejects unsupported persistence labels when the signal lacks a denominator", () => {
    const { output } = compileContract("S168");
    expect(output(report)).toBe(true);
    expect(output({ ...report, series: [{ ...series, persistence: "emerging" }] })).toBe(false);
    expect(output({ ...report, series: [{ ...series, observations: { ...series.observations, missingRate: 1.1 } }] })).toBe(false);
  });
});

describe("S016 knowledge capture candidate", () => {
  const source = { sourceId: "doc-1", sourceVersionId: "v1", sourceKind: "document", observedAt: "2026-11-02T09:00:00Z" };
  const request = { captureContext: "ad-hoc", sources: [source], locale: "en-US" };
  const record = {
    recordId: "record-1", sourceId: source.sourceId, sourceVersionId: source.sourceVersionId,
    observedAt: source.observedAt, entityRefs: [], statement: "The workspace has one owner.", captureKind: "fact",
    evidence: [{ quote: "One workspace owner is required.", anchor: "paragraph-1", stance: "supporting" }],
    validFrom: source.observedAt, reviewTriggers: [], proposedLayer: "personal", intent: "new", writePath: "memory-card:remember",
  };
  const report = {
    proposalId: "p1", captureContext: request.captureContext, maxLayer: "personal", records: [record],
    dropped: [], gaps: [], blockers: [], generatedAt: source.observedAt,
  };

  it("validates scoped capture inputs and the error for missing source evidence", () => {
    const { input, output } = compileContract("S016");
    expect(input(request)).toBe(true);
    expect(input({ ...request, captureContext: "onboarding" })).toBe(true);
    expect(input({ ...request, captureContext: "onboarding", upstream: { onboardingQaRef: "qa-1" } })).toBe(true);
    expect(input({ ...request, captureContext: "postmortem" })).toBe(true);
    // E13 and E14 require execution to reject these inputs without proposing records.
    expect(output({ error: { code: "CAPTURE_INPUT_INVALID", detail: "Missing required context evidence." } })).toBe(true);
  });

  it("rejects unsupported facts and write paths for non-writeable items", () => {
    const { output } = compileContract("S016");
    expect(output(report)).toBe(true);
    expect(output({ ...report, records: [{ ...record, evidence: [{ ...record.evidence[0], stance: "contradicting" }] }] })).toBe(false);
    expect(output({ ...report, records: [{ ...record, captureKind: "open-question" }] })).toBe(false);
    expect(output({ ...report, records: [{ ...record, captureKind: "open-question", writePath: undefined }] })).toBe(true);
    expect(output({ ...report, records: [{ ...record, proposedLayer: "org", writePath: "promote:org" }] })).toBe(false);
  });

  it("keeps discarded raw text out of unit references", () => {
    const { output } = compileContract("S016");
    const withDroppedReference = (unitRef: string) => ({
      ...report,
      dropped: [{ unitRef, reason: "not-durable" }],
    });
    expect(output(withDroppedReference("dropped:1"))).toBe(true);
    expect(output(withDroppedReference("source:0123456789abcdef01234567"))).toBe(true);
    expect(output(withDroppedReference("source:0123456789abcdef01234567:22"))).toBe(true);
    expect(output(withDroppedReference("atomic:v1:负责人测试成员"))).toBe(false);
    expect(output(withDroppedReference("dropped:1\n负责人测试成员"))).toBe(false);
    expect(output(withDroppedReference("dropped:1\n"))).toBe(false);
  });
});

describe("S005 meeting prep candidate", () => {
  const meetingRef = {
    title: "Workspace setup follow-up", startAt: "2027-02-01T10:00:00+08:00", durationMinutes: 30, timezone: "Asia/Shanghai",
  };
  const attendees = [{ displayName: "Account representative", side: "us" }, { displayName: "Customer", side: "them" }];
  const request = { meetingRef, meetingType: "follow-up", meetingStage: "ongoing", attendees, locale: "en-US", jurisdiction: "CN" };
  const brief = {
    briefId: "brief-1", meetingRef, meetingType: request.meetingType, meetingStage: request.meetingStage,
    generatedAt: "2027-01-30T10:00:00+08:00", validUntil: meetingRef.startAt,
    objectives: [{ id: "O1", statement: "Review workspace setup", successSignal: "Confirm the next step." }],
    attendees: attendees.map(person => ({ ...person, role: "unconfirmed" })),
    context: {}, priorCommitments: [], agenda: [{ item: "Recap", minutes: 10, objectiveId: "O1" }],
    questions: [{ id: "Q1", text: "Which setup step remains?", objectiveId: "O1", whyAsk: "Identify the gap." }],
    watchouts: [], coverageGaps: [{ reason: "no-prior-summary", detail: "No prior record is available." }], injectionFlags: [],
  };

  it("checks meeting duration and participant side against the meeting type", () => {
    const { input } = compileContract("S005");
    expect(input(request)).toBe(true);
    expect(input({ ...request, meetingType: "internal-deal-review" })).toBe(false);
    expect(input({ ...request, attendees: [attendees[0]] })).toBe(false);
    expect(input({ ...request, meetingRef: { ...meetingRef, durationMinutes: 5 } })).toBe(false);
  });

  it("requires evidence for a confirmed role and keeps context specific to the stage", () => {
    const { output } = compileContract("S005");
    expect(output(brief)).toBe(true);
    expect(output({ ...brief, attendees: [{ displayName: "Customer", side: "them", role: "Buyer" }] })).toBe(false);
    expect(output({ ...brief, questions: [] })).toBe(false);
  });
});

describe("S009 shared customer research candidate", () => {
  const request = {
    mode: "voice-corpus", questions: [{ questionId: "q1", text: "Where does setup stall?" }],
    subject: { kind: "segment", frame: { definition: "New workspaces", filters: [], selection: "all" } },
    window: { from: "2026-10-01", to: "2026-11-01" }, sourceKinds: ["interview"], locale: "en-US",
  };
  const pack = {
    packId: "pack-1", status: "partial", mode: request.mode, locale: request.locale, window: request.window,
    sourceStatus: [{ sourceKind: "interview", state: "denied" }], frame: null, segments: [], corpus: [],
    counts: { participants: 0, accounts: 0, records: 0, unattributedRecords: 0, reportedOnly: 0 },
    excluded: {
      virtualInterview: 0, consentAiDeclined: 0, consentAiDeclinedSubjectIds: [], speakerUnknown: 0,
      outOfWindow: 0, usageBasisBlocked: 0, duplicates: 0,
    },
    coverage: { status: "no-frame", frameAccountCount: null },
    concentration: { topAccountShare: 0, repeatSubmitterShare: 0, flag: "ok" },
    injectionFlags: [], limitations: ["Interview source access was denied."],
  };

  it("requires the correct subject and keeps behavioral data out of the voice corpus", () => {
    const { input } = compileContract("S009");
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "account-dossier" })).toBe(false);
    expect(input({ ...request, mode: "demand-check" })).toBe(false);
    expect(input({ ...request, sourceKinds: ["usage"] })).toBe(false);
  });

  it("holds incomplete evidence and agrees byte-for-byte across sales and product", () => {
    const { output } = compileContract("S009");
    expect(output(pack)).toBe(true);
    expect(output({ ...pack, status: "complete" })).toBe(false);
    expect(output({ ...pack, corpus: undefined })).toBe(false);
    const inProduct = buildWorkProductPack().pack.skills.find(({ name }) => name === "S009");
    const inSales = buildWorkSalesPack().skills.find(({ name }) => name === "S009");
    expect(inSales).toEqual(inProduct);
  });
});

describe("S022 account tiering candidate", () => {
  const request = {
    mode: "account-check", asOf: "2026-12-05", scope: { kind: "self" },
    leadCompanyKeys: [{ leadRef: "lead-1", companyName: "Example Cooperative" }],
    icpDefinition: {
      icpVersion: "1", industries: ["technology"], sizeBasis: "employees",
      sizeRange: { min: 10, max: 100 }, targetTitles: ["Administrator"], hardDisqualifiers: [],
    },
  };
  const axis = { score: 6, usedWeight: 10, rows: [] };
  const account = {
    sourceAccountRef: "crm-1", ownerId: "owner-1", fit: axis, engagement: axis, tier: "A",
    hardDqIds: [], softDqIds: [], motion: "advance-open-opp-multithread",
  };
  const report = {
    mode: request.mode, asOf: request.asOf, asOfSource: "input", icpVersion: "1",
    parameters: { cutoff: 6, minAxisCoverage: 6, fitCapOnHardDq: 2, hysteresisBand: 0.5, weights: { fit: {}, engagement: {} } },
    scopeVerified: { kind: "self" }, accounts: [account], coverageGaps: [],
    summary: { A: 1, B: 0, C: 0, deprioritize: 0, unscorable: 0, fitOnly: 0, movedUp: 0, movedDown: 0, held: 0 },
    injectionFlags: [], warnings: [],
  };

  it("requires company keys and rejects caller-created CRM placeholders", async () => {
    const contract = compileContract("S022");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, leadCompanyKeys: [] }, "TIERING_INPUT_INVALID");
    await expectBusinessRefusal(contract, { ...request, accounts: [{ sourceAccountRef: "ci:placeholder", ownerId: "", fields: {} }] }, "TIERING_INPUT_INVALID");
    expect(input({ ...request, cutoff: 10 })).toBe(false);
  });

  it("rejects high tiers after a hard disqualifier and enforces fit-only evidence boundaries", () => {
    const { output } = compileContract("S022");
    expect(output(report)).toBe(true);
    expect(output({ ...report, accounts: [{ ...account, hardDqIds: ["not-in-scope"] }] })).toBe(false);
    const fitOnly = {
      ...account, sourceAccountRef: "lead:lead-1", ownerId: null, tier: "fit-only", motion: "none",
      engagement: { ...axis, score: null }, accountMatch: { leadRef: "lead-1", status: "none" },
    };
    expect(output({ ...report, accounts: [{ ...fitOnly, ownerId: "owner-1" }] })).toBe(false);
  });
});

describe("S025 lead triage candidate", () => {
  const asOf = "2026-12-05T09:00:00Z";
  const request = {
    mode: "single", asOf, jurisdiction: "CN", callerClaims: { actingUserId: "user-1", scope: { kind: "self" } },
    leads: [{ leadRef: "lead-1", source: "demo form", fields: {} }],
  };
  const lead = {
    leadRef: "lead-1", identityConfidence: "suspect", identityBasis: ["unverified"],
    intent: { level: "low", rows: [] }, fitInput: { tier: "absent" }, qualification: [], softDqIds: [],
    priority: "hold", demotedByQuota: false, holdReason: "identity-suspect", routing: { kind: "unassigned" },
    recommendedStatus: "hold", rationale: "Identity needs validation.", handoffs: ["S034"],
  };
  const report = {
    mode: request.mode, asOf, asOfSource: "input", scopeVerified: { kind: "self" },
    configUsed: { framework: "bant", defaultsApplied: [] }, leads: [lead],
    summary: { P0: 0, P1: 0, P2: 0, DQ: 0, hold: 1, coordinateWithOwner: 0, unassigned: 1 },
    proposedCrmUpdates: [], injectionFlags: [],
  };

  it("validates typed errors for an empty lead list or missing workflow tiering", () => {
    const { input, output } = compileContract("S025");
    expect(input(request)).toBe(true);
    // E18 and E8 verify the corresponding errors and forbid writes during execution.
    expect(input({ ...request, leads: [] })).toBe(true);
    expect(output({ error: { code: "TRIAGE_INPUT_INVALID", detail: "A single lead is required." } })).toBe(true);
    expect(input({ ...request, mode: "workflow-gate" })).toBe(true);
    expect(output({ error: { code: "TRIAGE_UPSTREAM_MISSING", detail: "A readable tiering result is required." } })).toBe(true);
    expect(input({ ...request, triageConfig: { priorityQuota: { p0MaxShare: 0 } } })).toBe(false);
  });

  it("keeps a held record unassigned and refuses to infer a clean qualification", () => {
    const { output } = compileContract("S025");
    expect(output(report)).toBe(true);
    expect(output({ ...report, leads: [{ ...lead, routing: { kind: "route-to", target: "user-2" } }] })).toBe(false);
    expect(output({ ...report, leads: [{ ...lead, qualification: [{ dimension: "budget", status: "confirmed", evidenceRefs: [] }] }] })).toBe(false);
    expect(output({ ...report, leads: [{ ...lead, priority: "P0", recommendedStatus: "sales-accepted" }] })).toBe(false);
  });
});

describe("S032 close plan candidate", () => {
  const request = {
    mode: "build", opportunity: {
      opportunityId: "deal", ownerId: "owner", accountId: "account", stage: "proposal", amount: null,
      currency: "CNY", sourceRecordRef: "crm-1",
    },
    scope: { kind: "self" }, asOf: "2026-11-10", targetSignDate: "2026-12-15", contactRoles: [], evidence: [],
  };
  const row = {
    rowId: "approval", step: "Approval", origin: "org-policy", owner: { side: "us" }, dependsOn: [],
    durationDays: null, durationBasis: "unset", latestFinish: null, earliestFinish: null, totalFloatDays: null,
    status: "not-started", evidenceRefs: [], visibility: "internal",
  };
  const report = {
    planId: "p1", opportunityId: "deal", sourceRecordRef: "crm-1", mode: "build", asOf: request.asOf,
    scopeVerified: { kind: "self", basis: "server-verified" }, targetSignDate: request.targetSignDate, targetSource: "input",
    feasibility: "indeterminate", earliestCredibleSignDate: null, criticalPath: ["approval"], rows: [row],
    blockingRows: [], indeterminateRows: ["approval"], suggestedMissingSteps: [], championAsks: [],
    crmChangeProposals: [], views: { internalView: ["approval"], customerShareableView: [] }, injectionFlags: [],
  };
  it("accepts an unknown amount and requires the earlier plan during refresh", async () => {
    const contract = compileContract("S032");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "refresh" }, "CLOSE_PLAN_PRIOR_PLAN_MISMATCH");
    expect(input({ ...request, mode: "refresh", priorPlan: report })).toBe(true);
  });
  it("rejects a credible date when an unresolved duration leaves feasibility indeterminate", () => {
    const { output } = compileContract("S032");
    expect(output(report)).toBe(true);
    expect(output({ ...report, earliestCredibleSignDate: "2026-12-12" })).toBe(false);
    expect(output({ ...report, feasibility: "infeasible", blockingRows: ["approval"] })).toBe(false);
    expect(output({ ...report, rows: [{ ...row, owner: { side: "customer" } }] })).toBe(false);
  });
});

describe("S034 CRM hygiene candidate", () => {
  const entry = { recordType: "lead", sourceRecordRef: "record-1", ownerId: "owner-1", fields: { region: "test region" } };
  const request = { mode: "lead-gate", asOf: "2026-11-10", scope: { kind: "self" }, records: [entry] };
  const report = {
    mode: request.mode, asOf: request.asOf, asOfSource: "input", scopeVerified: { kind: "self" },
    recordVerdicts: [{ sourceRecordRef: "record-1", verdict: "usable", ruleIds: [] }], fixProposals: [], mergeProposals: [],
    coverage: { recordsAudited: 1, rulesRun: [], rulesSkipped: [] }, findings: [], duplicateClusters: [],

    summary: { critical: 0, attention: 0, clean: 1, byRule: {}, byOwner: {} }, injectionFlags: [],
  };
  it("enforces the selected scope, record category, and positive thresholds", async () => {
    const contract = compileContract("S034");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "pipeline-audit" }, "HYGIENE_INPUT_INVALID");
    expect(input({ ...request, scope: { kind: "record-set", recordIds: [] } })).toBe(false);
    expect(input({ ...request, thresholds: { activityStaleDays: 0 } })).toBe(false);
  });
  it("accepts a proposal-only audit and rejects unsupported result shapes", () => {
    const { output } = compileContract("S034");
    expect(output(report)).toBe(true);
    expect(output({ ...report, wroteToCrm: true })).toBe(false);
    expect(output({ ...report, recordVerdicts: [{ sourceRecordRef: "record-1", verdict: "merged", ruleIds: [] }] })).toBe(false);
  });
});

describe("S029 opportunity update candidate", () => {
  const change = { field: "amount", to: 100, currency: "CNY", source: { kind: "user-instruction" } };
  const plan = { asOf: "2026-11-10", target: { opportunityRef: "opp-1" }, changes: [change], runContext: { attended: true } };
  const field = {
    field: "amount", label: "Amount", before: { value: 50, state: "value" }, after: 100,
    status: "writable", origin: "user-instruction", sources: [{ kind: "user-instruction", to: 100 }],
    warnings: [], approval: { requires: "per-changeset", unattendedAllowed: false },
    precondition: { expected: 50, baselineReadAt: "2026-11-10T09:00:00Z" }, evidence: [],
  };
  const report = {
    changeSetId: "set-1", changeSetDigest: "digest", target: { sourceRecordRef: "opp-1", displayName: "Account upgrade", ownerId: "owner-1" },
    baselineSource: "crm-read", baselineReadAt: field.precondition.baselineReadAt, fields: [field],
    writableCount: 1, manualChecklist: [], injectionFlags: [],
  };
  it("requires a typed monetary change and upstream evidence for a proposal", () => {
    const { input } = compileContract("S029");
    expect(input({ phase: "plan", plan })).toBe(true);
    expect(input({ phase: "plan", plan: { ...plan, changes: [{ ...change, currency: undefined }] } })).toBe(false);
    expect(input({ phase: "plan", plan: { ...plan, changes: [{ ...change, source: { kind: "call-summary" } }] } })).toBe(false);
  });
  it("prevents a caller-supplied baseline or an unapproved call summary from being treated as writable", () => {
    const { output } = compileContract("S029");
    expect(output(report)).toBe(true);
    expect(output({ ...report, baselineSource: "caller-supplied" })).toBe(false);
    expect(output({ ...report, fields: [{ ...field, precondition: undefined }] })).toBe(false);
    expect(output({ ...report, fields: [{ ...field, origin: "call-summary" }] })).toBe(false);
  });
});

describe("S030 pipeline review candidate", () => {
  const window = { start: "2026-11-01", end: "2026-11-10" };
  const request = { mode: "weekly", asOf: window.end, window, scope: { kind: "self" } };
  const deal = {
    opportunityId: "opp-1", sourceRecordRef: "ref-1", ownerId: "owner-1", stage: "proposal", amount: "blank",
    closeDate: "2026-12-15", movement: "insufficient-data", movementBasis: ["basis:stage-history"],
    agingBasis: "created-date", criteria: [], evidenceGap: [],
  };
  const report = {
    mode: request.mode, asOf: request.asOf, window, asOfSource: "input",
    scopeVerified: { kind: "self", ownerIds: ["owner-1"] },
    dataSources: { opportunities: "caller-supplied", snapshot: "absent", closedHistory: "absent" },
    stageFlow: [{
      stage: "proposal", order: 1, count: 1, amount: [], blankAmountCount: 1,
      daysInStage: { p50: null, p90: null, basis: "created-date" }, enteredInWindow: 0, exitedInWindow: 0, bottleneckAmountShare: null,
    }],
    deals: [deal], focusList: [], changeProposals: [], injectionFlags: [],
  };
  it("validates the missing forecast error and bounds the review scope", () => {
    const { input, output } = compileContract("S030");
    expect(input(request)).toBe(true);
    // E17 verifies that execution returns no stage flow when the forecast draft is missing.
    expect(input({ ...request, mode: "forecast-challenge" })).toBe(true);
    expect(output({ error: { code: "PIPELINE_FORECAST_DRAFT_MISSING", detail: "A forecast draft is required." } })).toBe(true);
    expect(input({ ...request, mode: "forecast-challenge", forecastDraft: { draftRef: "draft-1", deals: [] } })).toBe(true);
    expect(input({ ...request, focusLimit: 26 })).toBe(false);
  });
  it("requires evidence for movement and separates weekly results from challenges", () => {
    const { output } = compileContract("S030");
    expect(output(report)).toBe(true);
    expect(output({ ...report, challenges: [] })).toBe(false);
    expect(output({ ...report, deals: [{ ...deal, movement: "advancing" }] })).toBe(false);
    expect(output({ ...report, deals: [{ ...deal, criteria: [{ criterionId: "c1", state: "confirmed" }] }] })).toBe(false);
  });
});

describe("S026 outreach draft candidate", () => {
  const request = {
    mode: "single", intent: "warm-followup", recipient: { contactRef: "contact-fixture" },
    jurisdiction: "US", locale: "en-US", allowedChannels: ["email"], suppressionStatus: "unchecked",
    orgContext: { valueProp: "Workspace setup assistance", senderName: "Support team" },
  };
  const step = {
    index: 1, channel: "email", offsetBusinessDays: 0, subject: "Workspace setup",
    body: "An optional follow-up.", cta: "Review setup", complianceElements: ["sender-identity"],
    verdict: "blocked", blockReasons: ["SUPPRESSION_UNCHECKED"], reviewReasons: [], ruleHits: [],
  };
  const plan = {
    planId: "op_0123456789abcdef", contactRef: request.recipient.contactRef, intentRequested: request.intent,
    hook: { basis: "role-only", text: "Workspace administration" }, steps: [step],
    frequencyStatus: "unchecked", suppressionVerified: "unchecked", injectionFlags: [],
    suggestedActivityLog: { type: "outbound-draft", summary: "Draft reviewed offline." },
  };
  it("requires a reference for links in a sequence and rejects a raw recipient address", async () => {
    const contract = compileContract("S026");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "sequence" }, "OUTREACH_INPUT_INVALID");
    await expectBusinessRefusal(contract, { ...request, recipient: { contactRef: "person@example.invalid" } }, "OUTREACH_RAW_ADDRESS");
    await expectBusinessRefusal(contract, { ...request, sequenceLength: 2 }, "OUTREACH_INPUT_INVALID");
  });
  it("blocks sendable status without server checks and rejects receipt claims", () => {
    const { output } = compileContract("S026");
    expect(output(plan)).toBe(true);
    expect(output({ ...plan, steps: [{ ...step, verdict: "sendable", blockReasons: [] }] })).toBe(false);
    expect(output({ ...plan, steps: [{ ...step, blockReasons: [] }] })).toBe(false);
    expect(output({ ...plan, sentAt: "2026-12-04T09:00:00Z" })).toBe(false);
  });
});

describe("S035 customer health candidate", () => {
  const request = {
    mode: "health-check", scope: { kind: "self", accountIds: ["account-1"] }, asOf: "2026-11-10",
    accounts: [{ accountId: "account-1", ownerId: "owner-1", contractStartDate: "2026-10-01", origin: "crm", tickets: null }],
  };
  const unseen = { color: "not-visible", ruleId: "source-not-visible", evidenceRefs: [] };
  const account = {
    accountId: "account-1", lifecycleStage: "onboarding", overall: "insufficient-evidence", drivers: [], visibleDimensions: 0,
    dimensions: { relationship: unseen, engagement: unseen, commercial: unseen, support: unseen, value: unseen },
    trend: "new", sharpDecline: false, gaps: ["ticket-source-unreadable"], proposals: [], injectionFlags: [],
  };
  const report = {
    resultId: "result-1", skillVersion: "1.0.1", mode: request.mode, asOf: request.asOf,
    period: { start: "2026-10-01", end: "2026-11-01" }, comparePeriod: { start: "2026-09-01", end: "2026-10-01" },
    scopeVerified: { ...request.scope, droppedAccountIds: [], dataOrigin: "crm" }, accounts: [account],
  };
  it("keeps unavailable sources nullable and requires the forecast's upstream run", async () => {
    const contract = compileContract("S035");
    const { input } = contract;
    expect(input(request)).toBe(true);
    const accounts = request.accounts.map(account => ({ ...account, origin: "uploaded" }));
    await expectBusinessRefusal(contract, { ...request, accounts, mode: "forecast-check" }, "HEALTH_RUN_REF_INVALID");
    expect(input({ ...request, scope: { ...request.scope, accountIds: [] } })).toBe(false);
  });
  it("rejects unsupported green status and a visible dimension without evidence", () => {
    const { output } = compileContract("S035");
    expect(output(report)).toBe(true);
    expect(output({ ...report, accounts: [{ ...account, overall: "green" }] })).toBe(false);
    expect(output({ ...report, accounts: [{ ...account, dimensions: { ...account.dimensions, support: { ...unseen, color: "green" } } }] })).toBe(false);
  });
});

describe("S023 account planning candidate", () => {
  const request = { mode: "plan", accountId: "account-1", asOf: "2026-12-01" };
  const report = {
    planId: "ap_0123456789abcdef", skillVersion: "1.0.1", ...request,
    horizon: { kind: "quarter", start: request.asOf, end: "2027-03-01" },
    scopeVerified: { basis: "server-verified", readerRole: "owner", droppedChildAccountIds: [] },
    sourceCoverage: [], footprint: [], customerGoals: [], hypotheses: [], coverage: [],
    timingSignals: [], productLineMap: [], risks: [], healthRef: "not-provided",
    blockers: [], actions: [], truncatedActions: 0, injectionFlags: [], execSummary: [],
  };

  it("requires authoritative references in expansion and deal-context modes", async () => {
    const contract = compileContract("S023");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "deal-context" }, "S023_INPUT_INVALID");
    await expectBusinessRefusal(contract, { ...request, mode: "expansion", s021DossierRef: "dossier-1" }, "S023_INPUT_INVALID");
    expect(input({ ...request, tunables: { maxActions: 21 } })).toBe(false);
  });

  it("separates unstated goals and blocked expansion from executable outreach", () => {
    const { output } = compileContract("S023");
    expect(output(report)).toBe(true);
    expect(output({ ...report, customerGoals: [{ id: "g1", text: "Expand", statedBy: "customer-person", evidenceRefs: [], stale: false }] })).toBe(false);
    const blocked = {
      ...report, mode: "expansion",
      expansionGate: { s035ResultId: "health-1", readiness: "blocked", blockedBy: ["support"] },
      blockers: [{ id: "b1", source: "s035", dimension: "support", s035ResultId: "health-1" }],
    };
    expect(output({
      ...blocked, actions: [{ id: "a1", type: "handoff-to-s036", ownerId: "owner-1", dueBy: request.asOf,
        linkedTo: ["b1"], status: "proposed", contentOriginated: false }],
    })).toBe(false);
  });
});

describe("S036 proposal builder candidate", () => {
  const request = {
    mode: "new-deal", opportunityId: "opportunity-1", accountId: "account-1", locale: "en-US", jurisdiction: "US",
    procurementContext: "commercial", requirementsSource: [{ kind: "caller-stated", text: "Support workspace roles." }],
    requestedLines: [{ sku: "sku-1", quantity: 1, termMonths: 12 }], currency: "USD",
  };
  const priceLine = {
    priceLineId: "price-1", sku: "sku-1", quantity: 1, unit: "seat", listUnitPrice: 100, netUnitPrice: 100,
    discountPct: 0, termMonths: 12, lineTotal: 100, approvalTier: "none",
  };
  const report = {
    proposalId: "p1", version: 1, mode: request.mode, inputsDigest: "a".repeat(64),
    priceBookVersion: "book-1", discountPolicyVersion: "discounts-1", requirements: [], disqualificationRisks: [],
    scope: { inScope: [{ item: "Workspace seat", reqIds: [], priceLineIds: ["price-1"] }], unmappedScope: [], outOfScope: [], customerDependencies: [] },
    claims: [], blockedClaims: [], pricing: {
      currency: request.currency, taxBasis: "ex-tax", lines: [priceLine], subtotalExTax: 100, taxAmount: 0,
      total: 100, billingFrequency: "annual", paymentTermsDays: 30, requiredApprovalTier: "none",
    }, nonStandardTerms: [], validUntil: "2027-01-01", contentOriginatedRequests: [],
    views: { internalView: "all", customerView: { requirementIds: [], claimIds: [], priceLineIds: ["price-1"], includeTerms: true } },
    readiness: "ready-for-review", blockers: [], deliveryState: "draft-not-sent",
  };

  it("requires positive quantities, bounded terms and an existing contract for expansion", async () => {
    const contract = compileContract("S036");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "expansion" }, "S036_INPUT_INVALID");
    expect(input({ ...request, requestedLines: [{ ...request.requestedLines[0], termMonths: 61 }] })).toBe(false);
  });
  it("requires pricing review and restricts unverifiable claims to placeholders", () => {
    const { output } = compileContract("S036");
    expect(output(report)).toBe(true);
    expect(output({ ...report, priceBookVersion: "caller-supplied" })).toBe(false);
    expect(output({ ...report, pricing: { ...report.pricing, requiredApprovalTier: "out-of-policy" } })).toBe(false);
    expect(output({ ...report, claims: [{ claimId: "claim-1", text: "Unverified value", sourceKind: "caller-provided",
      sourceRef: null, visibility: "customer" }] })).toBe(false);
  });
});

describe("S021 customer intelligence candidate", () => {
  const request = { mode: "prospect", subject: { domain: "workspace.example" } };
  const report = {
    dossierId: "ci_0123456789abcdef", mode: request.mode, asOf: "2026-12-05T09:00:00Z",
    resolvedEntity: { legalName: "Workspace Example", aliases: [], resolutionBasis: "domain", scope: "subject-only" },
    internalRelationship: { knowledgeRecords: { status: "blocked" }, crmOwner: { status: "not-queried" },
      openOpportunities: { status: "not-queried" } },
    facts: [], signals: [], inferences: [], fitEvidence: [], relevanceHooks: [], conflicts: [], coverage: [], injectionFlags: [],
  };
  it("requires a valid company identifier", async () => {
    const contract = compileContract("S021");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, subject: {} }, "INPUT_INVALID");
    expect(input({ ...request, subject: { domain: "https://workspace.example/path" } })).toBe(false);
  });
  it("requires full text for facts and limits disclosure when lookups are blocked", () => {
    const { output } = compileContract("S021");
    expect(output(report)).toBe(true);
    expect(output({ ...report, facts: [{
      factId: "F1", dimension: "business", statement: "Provides workspace services.", sources: [{
        kind: "public-web", readLevel: "snippet-only", independenceGroup: "website", retrievedAt: report.asOf,
      }],
    }] })).toBe(false);
    expect(output({ ...report, internalRelationship: { ...report.internalRelationship,
      crmOwner: { status: "blocked", ownerUserId: "owner-1" } } })).toBe(false);
  });
});

describe("S024 prospecting candidate", () => {
  const criteria = [
    { id: "C1", dimension: "industry", predicate: "Workspace services", origin: "stated", required: true },
    { id: "C2", dimension: "geo", predicate: "US", origin: "stated", required: false },
  ];
  const request = { mode: "net-new", purpose: "outreach", icp: { criteria }, jurisdiction: "US", locale: "en-US" };
  const prospect = {
    prospectId: "pr_0123456789abcdef", entity: { displayName: "Workspace Example" }, resolution: "resolved",
    criteriaMatch: [{ criterionId: "C1", verdict: "unknown" }, { criterionId: "C2", verdict: "unknown" }], signals: [],
    personaSlots: [{ function: "Workspace operations", seniority: "Lead", why: "Owns setup", anchoredTo: "C1" }],
    existingRelationship: "unchecked", handoffReadiness: "blocked", rank: 1,
  };
  const report = {
    listId: "list-1", mode: request.mode, purpose: request.purpose, jurisdiction: "US",
    asOf: "2026-12-05T09:00:00Z", generatedAt: "2026-12-05T10:00:00Z", icpEcho: request.icp,
    suppressionStatus: "unchecked", prospects: [prospect], excluded: [], unresolved: [], coverageGaps: [], injectionFlags: [],
  };
  it("requires a usable set of filters and a source for written intake", async () => {
    const contract = compileContract("S024");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, icp: { criteria: criteria.slice(0, 1) } }, "ICP_UNDERSPECIFIED");
    await expectBusinessRefusal(contract, { ...request, mode: "intake" }, "MODE_SOURCE_MISMATCH");
  });
  it("blocks unchecked outreach and accounts for each intake row", () => {
    const { output } = compileContract("S024");
    expect(output(report)).toBe(true);
    expect(output({ ...report, prospects: [{ ...prospect, handoffReadiness: "ready" }] })).toBe(false);
    expect(output({ ...report, mode: "intake" })).toBe(false);
    expect(output({ ...report, mode: "intake", prospects: [{ ...prospect, sourceRowRefs: [1] }] })).toBe(true);
  });
});

describe("S031 forecasting candidate", () => {
  const request = {
    mode: "rollup", scope: { kind: "self" }, period: { fiscalYear: 2026, start: "2026-10-01", end: "2027-01-01" },
    amountField: "amount", currency: "CNY", categorySource: "native-field", opportunities: [],
  };
  const zero = { amount: 0, currency: "CNY" };
  const report = {
    mode: request.mode, scopeVerified: { kind: "self", ownerIds: [] }, period: request.period, currency: "CNY",
    amountBasis: "amount", categorySource: request.categorySource,
    numbers: { closedWon: zero, commit: zero, bestCase: zero, pipeline: zero,
      counts: { closedWon: 0, commit: 0, bestCase: 0, pipeline: 0 } },
    weighted: { expected: zero, excludedForInsufficientHistory: zero, stagesWithoutRate: [] },
    judgmentGap: { amount: zero, pct: 0, topContributors: [] }, deals: [],
    categoryChangeProposals: [], excluded: [], hygieneFlags: [], injectionFlags: [],
  };
  it("requires the changed deal and stage mapping only in their corresponding modes", async () => {
    const contract = compileContract("S031");
    const { input } = contract;
    const opportunities = [{
      opportunityId: "opp-1", ownerId: "owner-1", accountId: "account-1", sourceRecordRef: "crm-1",
      stage: "proposal", forecastCategory: "commit", amount: 1000, currency: "CNY", closeDate: "2026-12-10", status: "open",
    }];
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, opportunities, mode: "deal-impact" }, "FORECAST_INPUT_INVALID");
    await expectBusinessRefusal(contract, { ...request, opportunities, categorySource: "stage-mapping" }, "FORECAST_CATEGORY_MAPPING_MISSING");
    expect(input({ ...request, history: { stageWinRates: [{ stage: "start", winRate: 1.2, sampleSize: 3, windowPeriods: 1 }] } })).toBe(false);
  });
  it("rejects an unbalanced bridge and accepts no submission receipt", () => {
    const { output } = compileContract("S031");
    expect(output(report)).toBe(true);
    expect(output({ ...report, delta: { priorSnapshotId: "s1", changes: [],
      bridge: { priorCommit: zero, netChange: zero, currentCommit: zero, balanced: false } } })).toBe(false);
    expect(output({ ...report, submittedAt: "2026-12-05T09:00:00Z" })).toBe(false);
  });
});

describe("S033 renewal radar candidate", () => {
  const request = {
    mode: "radar", scope: { kind: "self" }, asOf: "2026-12-01",
    renewalSourceMapping: { dateField: "contract.endDate", amountBasis: "ARR" }, contracts: [],
  };
  const renewal = {
    contractId: "c1", accountId: "account-1", ownerId: "owner-1", sourceRecordRef: "crm-1", endDate: "2027-01-15",
    noticeDeadline: null, actionBy: "2026-11-15", actionByBasis: "fallback-90d", daysToActionBy: -16,
    amount: "blank", autoRenew: "unknown", verdict: "insufficient-evidence", verdictTriggers: [],
    signals: [{ kind: "open-escalation", state: "notVisible" }], renewalOpportunityId: null,
  };
  const blank = { count: 0, amount: { amount: 0, currency: "CNY" } };
  const report = {
    mode: request.mode, asOf: request.asOf, windowResolved: { start: request.asOf, end: "2027-04-01", basis: "days" },
    scopeVerified: { kind: "self", ownerIds: ["owner-1"], dataOrigin: "crm" }, renewals: [renewal],
    tiers: { atRisk: blank, needsAttention: blank, onTrack: blank, insufficientEvidence: { ...blank, count: 1 } },
    grrFloorScenario: { renewableArr: blank.amount, atRiskArr: blank.amount, grrFloor: 0, label: "scenario-not-forecast" },
    hygiene: [], proposals: [], injectionFlags: [],
  };
  it("requires the source forecast or an exact account scope in scoped modes", async () => {
    const contract = compileContract("S033");
    const { input } = contract;
    const contracts = [{
      contractId: "contract-1", accountId: "a", ownerId: "owner-1", sourceRecordRef: "source-1",
      startDate: "2026-01-01", endDate: "2027-01-01", amount: 1000, currency: "USD",
      autoRenew: false, noticePeriodDays: null, termMonths: 12, isFirstTerm: false, origin: "uploaded",
    }];
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, contracts, mode: "forecast-overlay" }, "RENEWAL_INPUT_INVALID");
    await expectBusinessRefusal(contract, { ...request, contracts, mode: "account-brief", scope: { ...request.scope, accountIds: ["a", "b"] } }, "RENEWAL_INPUT_INVALID");
  });
  it("does not interpret invisible signals as a clean renewal", () => {
    const { output } = compileContract("S033");
    expect(output(report)).toBe(true);
    expect(output({ ...report, renewals: [{ ...renewal, verdict: "on-track" }] })).toBe(false);
    expect(output({ ...report, renewals: [{ ...renewal, verdict: "at-risk" }] })).toBe(false);
    expect(output({ ...report, grrFloorScenario: { ...report.grrFloorScenario, grrFloor: 1.1 } })).toBe(false);
  });
});

const evidenceReview = {
  mode: "claim-audit", evidenceRegime: "general", regimeSource: "fallback", claims: [], conflicts: [], coverage: [],
  unverifiedAssertions: [], injectionFlags: [], verdict: "needs-more-evidence", requiredCaveats: [],
};

describe("S171 evidence review candidate", () => {
  const request = { mode: "claim-audit", claims: [{ claimId: "c1", text: "The project launched." }], evidence: [] };
  const claim = {
    claimId: "c1", text: "The project launched.", claimType: "descriptive",
    links: [{ evidenceId: "e1", relation: "partial", quote: "Setup started.", sourceTier: "E-B", independenceClusterId: "source-1" }],
    independentSupportCount: 0, startingCertainty: "low", downgrades: [], upgrades: [],
    causalCapApplied: false, certainty: "very-low", allowedAssertion: "preliminary",
  };
  it("requires claims for draft auditing", () => {
    const { input } = compileContract("S171");
    expect(input(request)).toBe(true);
    expect(input({ ...request, claims: undefined })).toBe(false);
  });
  it("requires a weakened formulation for partial evidence and caveats for a conditional verdict", () => {
    const { output } = compileContract("S171");
    expect(output(evidenceReview)).toBe(true);
    expect(output({ ...evidenceReview, claims: [claim] })).toBe(false);
    expect(output({ ...evidenceReview, claims: [{ ...claim, links: [{
      ...claim.links[0], partialSupportedVersion: "Setup started.",
    }] }] })).toBe(true);
    expect(output({ ...evidenceReview, verdict: "ready-with-caveats" })).toBe(false);
  });
});

describe("S010 risk assessment candidate", () => {
  const request = { subjectKind: "findings", subjectRef: { projectId: "project-1" }, horizon: "2026-Q4",
    evidenceReviewReport: evidenceReview };
  const risk = {
    riskId: "R1", commonCauseClusterId: "root-1", cause: "Setup is late", event: "A checkpoint slips", consequence: "Delivery moves",
    category: "operational", likelihood: "medium", likelihoodBasis: { kind: "judgment", claimIds: [] },
    epistemic: false, severity: "low", severityByDimension: { schedule: "low" }, severityAnchoring: "qualitative",
    level: "low", treatment: "reduce", treatmentDetail: "Collect a status update.", triggers: [],
    owner: null, ownerNeeded: true, acceptanceAuthority: "Project owner", status: "proposed",
    whatWouldChangeIt: "A delivery update", derivedFromSourceIds: [],
  };
  const report = {
    assessmentId: "ra-1", subjectKind: "findings", horizon: "2026-Q4", appetiteSource: "platform-default",
    audienceTierEcho: null, risks: [risk], truncated: null, warnings: [],
  };
  it("uses the same strict S171 report inside the shared S010 input", () => {
    const { input } = compileContract("S010");
    const research = buildWorkResearchPack();
    const riskContract = WorkSkillManifest.parse(research.skills.find(({ name }) => name === "S010")?.manifest.work);
    const evidenceContract = WorkSkillManifest.parse(research.skills.find(({ name }) => name === "S171")?.manifest.work);
    expect(riskContract.inputSchema.properties).toHaveProperty("evidenceReviewReport", evidenceContract.outputSchema);
    expect(input(request)).toBe(true);
    expect(input({ ...request, evidenceReviewReport: {} })).toBe(false);
    expect(input({ ...request, subjectRef: {} })).toBe(false);
    expect(input({ ...request, subjectKind: "options", options: [] })).toBe(false);
  });
  it("keeps risk decisions proposed and excludes unsupported high-likelihood judgments", () => {
    const { output } = compileContract("S010");
    expect(output(report)).toBe(true);
    expect(output({ ...report, risks: [{ ...risk, status: "accepted" }] })).toBe(false);
    expect(output({ ...report, risks: [{ ...risk, likelihood: "high" }] })).toBe(false);
    expect(output({ ...report, risks: [{ ...risk, level: "high" }] })).toBe(false);
  });
});

describe("S020 executive briefing candidate", () => {
  const request = {
    mode: "direct-chat", items: [{
      kind: "status-item", itemId: "u1", text: "Setup is in progress.", effectiveStatus: "green",
      ruleId: "status-rule-1", evidenceRefIds: ["record-1"],
    }],
    question: "What is the current status?", audience: { tier: "team", locale: "en-US" },
    lengthBudget: { bodyMax: 100, bodyUnit: "words", blufMaxChars: 160 }, requireIndependentSupport: false,
  };
  const report = {
    ok: true, draftKind: "preliminary-draft", bluf: null,
    provisionalLead: { text: "Progress is preliminary.", refId: "u1", assertion: "preliminary" },
    draftNotice: "Preliminary draft", keyPoints: [{
      text: "The source has not been verified.", refId: "u1", refKind: "status-item",
      assertion: "preliminary", comparisonShown: false, usedPartialVersion: false,
    }],
    readerQuestion: request.question, conflicts: [], caveats: [], unknowns: [], risks: [],
    notDecided: "The delivery date is open.", omittedForAudience: [], distributionFlags: [], sentenceMap: [],
    stats: { bodyLength: 5, bodyUnit: "words", blufChars: 0, itemsIn: 1, itemsUsed: 1 },
  };
  it("enforces the language unit and the maximum excerpt length", async () => {
    const contract = compileContract("S020");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, lengthBudget: { ...request.lengthBudget, bodyUnit: "cjk-chars" } }, "S020_INPUT_INVALID");
    expect(input({ ...request, question: "a".repeat(1201) })).toBe(false);
  });
  it("requires a preliminary assertion for a direct draft and comparison for metrics", () => {
    const { output } = compileContract("S020");
    expect(output(report)).toBe(true);
    expect(output({ ...report, provisionalLead: { ...report.provisionalLead, assertion: "state" } })).toBe(false);
    expect(output({ ...report, keyPoints: [{ ...report.keyPoints[0], refKind: "metric" }] })).toBe(false);
  });
});

describe("S061 product discovery candidate", () => {
  const request = { mode: "plan", intent: "Understand where new administrators stop during setup.", market: "US", locale: "en-US" };
  const readout = {
    planId: "plan-1", planVersion: 1, synthesisId: "synthesis-1", synthesisStatus: "provisional",
    verdicts: [], limitations: [], discoveryState: "continue-provisional", stateRule: 3, nextEvidenceRequests: [], unplannedSignals: [],
  };
  it("bounds assumptions and requires a defined plan and synthesis when updating", () => {
    const { input } = compileContract("S061");
    expect(input(request)).toBe(true);
    expect(input({ ...request, intent: "" })).toBe(false);
    expect(input({ ...request, maxTestsPerPlan: 6 })).toBe(false);
    expect(input({ mode: "update", locale: "en-US", planRef: { planId: "plan-1", planVersion: 1 } })).toBe(false);
  });
  it("keeps provisional research out of an unconditional continue decision", () => {
    const { output } = compileContract("S061");
    expect(output(readout)).toBe(true);
    expect(output({ ...readout, discoveryState: "continue" })).toBe(false);
    expect(output({ ...readout, opportunitySize: 10 })).toBe(false);
  });
});

describe("S062 user interview planning candidate", () => {
  const request = {
    mode: "discovery", context: { who: "New admins", situation: "First setup" }, targetPopulation: "New workspace admins",
    constraints: { plannedMinutes: 30, maxSessions: 6, channels: ["existing-customers"], modality: ["remote-video"],
      languages: ["en-US"], jurisdiction: "US" }, locale: "en-US",
  };
  const consentPlan = ["record", "transcript", "ai_analysis", "attribution"].map(item =>
    ({ item, whyNeeded: "Separate permission for this activity.", ifDeclined: "Continue without this activity." }));
  const plan = {
    planId: "plan-1", mode: "discovery", domainProfile: "product", locale: "en-US", status: "needs-clarification",
    evidenceMode: "participant", decision: "", clarificationsNeeded: [{ field: "decision", why: "The decision is underspecified." }],
    researchQuestions: [], droppedRqs: [], notAnswerableByInterview: [], strata: [], screener: [], recruitmentBias: [],
    sampleRationale: "", stoppingRule: { noNewCodeConsecutiveSessions: 2, maxSessions: 6 }, consentPlan,
    sensitiveQuestions: [], removedSensitiveQuestions: [], guide: [], qualityFindings: [], schedule: [],
    pilotExcludedFromCorpus: true, limitations: [],
  };
  it("accepts an unresolved decision but rejects personal contact inputs and inconsistent localization", async () => {
    const contract = compileContract("S062");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, participants: [] }, "S062_PII_IN_REQUEST");
    await expectBusinessRefusal(contract, { ...request, constraints: { ...request.constraints, jurisdiction: "CN" } }, "S062_INVALID_INPUT");
    await expectBusinessRefusal(contract, { ...request, mode: "evaluative" }, "S062_INVALID_INPUT");
  });
  it("requires distinct consent items and keeps a plan with an unresolved decision from ready status", () => {
    const { output } = compileContract("S062");
    expect(output(plan)).toBe(true);
    expect(output({ ...plan, status: "ready-for-review" })).toBe(false);
    expect(output({ ...plan, consentPlan: [consentPlan[0], consentPlan[0], consentPlan[2], consentPlan[3]] })).toBe(false);
  });
});

describe("S067 PRD writing candidate", () => {
  const prdRef = { documentId: "doc-1", versionId: "version-1" };
  const request = { mode: "readiness", prdRef, locale: "en-US" };
  const report = { readinessId: "readiness-1", prdRef, status: "ready", blockers: [] };
  it("requires versioned references and prevents drafting payloads in readiness mode", () => {
    const { input } = compileContract("S067");
    expect(input(request)).toBe(true);
    expect(input({ ...request, prdRef: { documentId: "doc-1" } })).toBe(false);
    expect(input({ ...request, changeRequest: "Update an acceptance rule." })).toBe(false);
    expect(input({ mode: "draft", locale: "en-US" })).toBe(false);
  });
  it("allows readiness results only with their corresponding blockers and no approval fields", () => {
    const { output } = compileContract("S067");
    expect(output(report)).toBe(true);
    expect(output({ ...report, blockers: [{ kind: "blocking-question", ref: "q1" }] })).toBe(false);
    expect(output({ ...report, status: "approved" })).toBe(false);
  });
});

describe("S162 KPI design candidate", () => {
  const request = { mode: "design-new", scope: "team", objective: "Improve setup completion.", reviewCadence: "monthly" };
  const node = {
    kpiId: "k1", name: "Setup completion", intent: "Track completed setup.", level: "L0", role: "target",
    direction: "up", timing: "lagging", controllableBy: [], owner: null,
    target: { value: null, unit: "share", basis: "unknown" },
  };
  const report = {
    mode: request.mode, domainPack: "generic", domainPackSource: "fallback", decisionQuestion: request.objective,
    nodes: [node], edges: [], decompositionChecks: [],
    definitionRequests: [{ kpiId: "k1", intent: "Track setup completion", grain: "workspace", ambiguities: [] }],
    existingMetricVerdicts: [], measurementPlan: [{ kpiId: "k1", action: "establish-baseline" }], openQuestions: [],
  };
  it("requires metrics for a review and caps the number of designed KPIs", () => {
    const { input } = compileContract("S162");
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "review-existing" })).toBe(false);
    expect(input({ ...request, constraints: { maxKpis: 26 } })).toBe(false);
  });
  it("requires a primary target and safeguards a declared numerical target", () => {
    const { output } = compileContract("S162");
    expect(output(report)).toBe(true);
    expect(output({ ...report, nodes: [] })).toBe(false);
    expect(output({ ...report, nodes: [{ ...node, target: { ...node.target, value: 0.8, basis: "commitment" } }] })).toBe(false);
    expect(output({ ...report, nodes: [{ ...node, target: { ...node.target, value: 0.8 } }] })).toBe(false);
  });
});

describe("S172 data storytelling candidate", () => {
  const request = {
    mode: "ad-hoc", upstreamRefs: {}, question: "What is known about setup?",
    audience: { level: "manager", numeracy: "low", timeBudget: "60s" }, locale: "en-US", format: "narrative-md",
  };
  const report = {
    storyId: "story-1", mode: request.mode, locale: request.locale, domainProfile: "general", format: request.format,
    upstreamDigest: { S161: null, S164: null, S158: null, S171: null, S063: null },
    governingMessage: { text: "No conclusion is supported.", messageKind: "no-conclusion", anchorRefs: ["gap-1"], assertionStrength: "hypothesis" },
    scqa: { situation: "The setup changed.", complication: "Evidence is missing.", question: "What changed?", answer: "Unknown." },
    beats: [], caveatsBlock: [], priorBeliefResponses: [], openQuestionsForDecisionOwner: [],
    omittedResults: [], claimsLedger: [], rendered: "No conclusion is supported.",
  };
  it("requires reviewed workflow references for external and analytical audiences", () => {
    const { input } = compileContract("S172");
    expect(input(request)).toBe(true);
    expect(input({ ...request, audience: { ...request.audience, level: "external" } })).toBe(false);
    expect(input({ ...request, mode: "analysis-readout", runId: "run-1" })).toBe(false);
  });
  it("rejects an unsupported conclusion and an upgraded evidence assertion", () => {
    const { output } = compileContract("S172");
    expect(output(report)).toBe(true);
    expect(output({ ...report, governingMessage: { ...report.governingMessage, messageKind: "finding" } })).toBe(false);
    expect(output({ ...report, beats: [{
      beatId: "B1", headline: "Setup changed.", body: "Evidence is preliminary.",
      anchor: { kind: "S171-claim", id: "c1" }, numbers: [], upstreamAllowed: "preliminary",
      assertionStrength: "definitive", causalLanguage: false, optional: false,
    }] })).toBe(false);
  });
});

describe("S142 work item management candidate", () => {
  const asOf = "2026-12-05T09:00:00Z";
  const candidate = { candidateId: "c1", title: "Document setup", ownerHint: null, sourceRefs: [{ kind: "chat-turn", id: "turn-1" }] };
  const request = {
    mode: "direct", projectId: "project-1", candidates: [candidate], existingItems: [],
    anchorAt: asOf, asOf, timeZone: "Asia/Shanghai", locale: "en-US",
  };
  const created = {
    kind: "create", candidateId: "c1", proposalId: "proposal-1", fields: {
      title: candidate.title, ownerUserId: "user-1", executor: null, dueAt: null, riskLevel: null, waitingOn: null, status: "todo",
    }, dueDerivation: { stated: null, kind: "none" }, originRefs: ["turn-1"], executableVia: "POST /tasks",
  };
  const report = {
    changeSetId: "changeset-1", mode: request.mode, projectId: request.projectId, proposals: [created],
    dependencyProposals: [], needsOwner: [], needsTitle: [], findings: [], unwiredFields: [], openQuestions: [],
    warnings: [], effectState: "proposed-not-applied",
  };
  it("requires sourced candidates for materialization and a member set for hygiene review", () => {
    const { input } = compileContract("S142");
    expect(input(request)).toBe(true);
    expect(input({ ...request, candidates: [{ ...candidate, sourceRefs: [] }] })).toBe(false);
    expect(input({ ...request, mode: "hygiene-review" })).toBe(false);
  });
  it("keeps changes proposed and rejects agent owners and inbox creation", () => {
    const { output } = compileContract("S142");
    expect(output(report)).toBe(true);
    expect(output({ ...report, effectState: "applied" })).toBe(false);
    expect(output({ ...report, proposals: [{ ...created, fields: { ...created.fields, ownerUserId: "agent:test" } }] })).toBe(false);
    expect(output({ ...report, proposals: [{ ...created, fields: { ...created.fields, status: "inbox" } }] })).toBe(false);
  });
});

describe("S070 sprint planning candidate", () => {
  const request = {
    mode: "plan", locale: "en-US", market: "US",
    sprint: { name: "Setup sprint", startDate: "2026-12-07", endDate: "2026-12-18", timeZone: "America/New_York" },
    team: { teamId: "team-1", members: [{ principalId: "user-1", allocation: 1 }], hoursPerDay: 8, ceremonyHours: 2 },
    estimation: { unit: "points", scale: "fibonacci" },
    candidates: [{ candidateId: "c1", title: "Finish setup", origin: "manual", estimate: { value: 2, source: "team" } }],
  };
  const report = {
    planId: "plan-1", mode: "plan", sprint: request.sprint, entry: { mode: "unverified-backlog" }, status: "ready-for-commit",
    capacity: { unit: "points", basis: "cold-start", workingDays: 10, calendarRef: null, people: [], totalPersonDays: 8, capacity: 5, loadCeiling: 0.6 },
    goal: { text: "Finish setup", requirementIds: [], anchors: [], status: "ok" },
    committed: [{ candidateId: "c1", estimate: 2, estimateSource: "team", s068Tier: "none", reason: "should" }],
    stretch: [], excluded: [], mustNotFit: [], needsEstimate: [], tooLarge: [],
    load: { committed: 2, stretch: 0, committedRatio: 0.4 }, risks: [], assumptions: [], handoff: {},
  };
  it("requires a calendar for CN planning and refuses unreasoned carryover", () => {
    const { input } = compileContract("S070");
    expect(input(request)).toBe(true);
    expect(input({ ...request, market: "CN" })).toBe(false);
    expect(input({ ...request, candidates: [{ ...request.candidates[0], origin: "carryover" }] })).toBe(false);
  });
  it("refuses a Skill-estimated commitment and a ready result with unmet estimates", () => {
    const { output } = compileContract("S070");
    expect(output(report)).toBe(true);
    expect(output({ ...report, committed: [{ ...report.committed[0], estimateSource: "skill-proposed" }] })).toBe(false);
    expect(output({ ...report, needsEstimate: ["c2"] })).toBe(false);
    expect(output({ ...report, load: { ...report.load, committedRatio: 0.9 } })).toBe(false);
  });
});

describe("S076 design handoff candidate", () => {
  const prdRef = { documentId: "doc-1", versionId: "version-1" };
  const request = {
    designProjectId: "design-1", prototypeVersionId: "prototype-1", prdRef,
    prdRequirements: [{ requirementId: "REQ-1", text: "Show current setup status." }],
    targetPlatforms: ["web-desktop"], locales: ["en-US"],
  };
  const report = {
    designProjectId: "design-1", prototypeVersionId: "prototype-1", designFingerprint: "a".repeat(64), prdRef,
    tokens: { theme: "light", accent: "neutral", brand: null, font: "sans", radius: "default", density: "default" },
    screens: [{ screenIndex: 0, frame: "Status", nodes: [{ nodeId: "status", type: "text", requirementIds: ["REQ-1"], states: [] }] }],
    navigation: [], rawValues: [], acceptanceCriteria: [], uncoveredRequirements: [], untracedElements: [],
    workItemDrafts: [], blockers: [], gaps: [], readiness: "ready", gapsAcceptedBy: null, injectionFlags: [],
  };
  it("validates the missing-prototype error and disallows client-supplied run identity", () => {
    const { input, output } = compileContract("S076");
    expect(input(request)).toBe(true);
    // E14 verifies that the unpinned request cannot read a prototype.
    expect(input({ ...request, prototypeVersionId: undefined })).toBe(true);
    expect(output({ error: { code: "VERSION_REQUIRED" } })).toBe(true);
    expect(input({ ...request, orgId: "caller-claimed-org" })).toBe(false);
  });
  it("rejects unsupported design tokens, blockers hidden behind ready status, and caller acceptance", () => {
    const { output } = compileContract("S076");
    expect(output(report)).toBe(true);
    expect(output({ ...report, tokens: { ...report.tokens, radius: "unknown" } })).toBe(false);
    expect(output({ ...report, blockers: [{ kind: "SCREEN_NOT_DRAWN", ref: "screen-1", detail: "Screen missing." }] })).toBe(false);
    expect(output({ ...report, gapsAcceptedBy: "user-1" })).toBe(false);
  });
});

describe("S068 prioritization candidate", () => {
  const candidate = { candidateId: "c1", kind: "requirement", title: "Show the current setup step." };
  const request = { mode: "direct", candidates: [candidate, { ...candidate, candidateId: "c2" }], locale: "en-US" };
  const report = {
    proposalId: "proposal-1", version: 1, status: "proposed", mode: "rerank", locale: "en-US",
    framework: { used: "ICE" }, pinned: [], unestimated: ["c1", "c2"], bands: [],
    portfolio: { share: { incremental: "0/2", "big-bet": "0/2", "table-stakes": "0/2", unclassified: "2/2" } },
    changes: [{ candidateId: "c1", fromBand: 2, toBand: 1, changeCause: "new-evidence:review-1" }], handoff: {},
  };
  it("rejects unsupported effort sources and requires new information for reranking", async () => {
    const contract = compileContract("S068");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, mode: "rerank" }, "INPUT_INVALID");
    expect(input({ ...request, candidates: [{ ...candidate, factors: { effort: { value: 1, source: { kind: "assumed" } } } },
      request.candidates[1]] })).toBe(false);
  });
  it("requires a documented reason for the change and keeps decisions proposed", () => {
    const { output } = compileContract("S068");
    expect(output(report)).toBe(true);
    expect(output({ ...report, changes: [{ ...report.changes[0], changeCause: "looks nicer" }] })).toBe(false);
    expect(output({ ...report, status: "approved" })).toBe(false);
  });
});

describe("S069 roadmap planning candidate", () => {
  const request = {
    purpose: "plan", mode: "create", productScopeId: "product-1", calendar: "US-federal", locale: "en-US",
    outcomes: [{ outcomeId: "o1", statement: "Improve setup.", metricRef: "setup" }],
    initiatives: [{ initiativeId: "i1", title: "Clarify setup status", kind: "incremental", bucket: "feature",
      estimate: { personWeeks: 2, confidence: "medium" } }],
    rankingRef: { skill: "S068", rankingId: "ranking-1" }, capacity: { teams: [{ teamId: "team-1", headcount: 2 }] },
  };
  const ledger = {
    netCapacityPersonWeeks: 5, plannedWorkRatio: 0.65, buckets: { feature: 3, health: 1, buffer: 1 },
    nowLoad: 1.2, mix: { bet: 0, incremental: 1, foundation: 0 },
  };
  const health = { capacityLedger: ledger, churnNow: null, whiplashFlag: false,
    healthObservations: [{ code: "OVERLOAD", detail: "The current plan is over capacity." }] };
  it("requires an upstream ranking for a plan and an exact prior version for revision", async () => {
    const contract = compileContract("S069");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, rankingRef: undefined }, "RANKING_MISSING");
    await expectBusinessRefusal(contract, { ...request, mode: "revise" }, "PREVIOUS_PLAN_REQUIRED");
  });
  it("allows an overload to be recorded in the health projection and rejects plan-only fields there", () => {
    const { output } = compileContract("S069");
    expect(output(health)).toBe(true);
    expect(output({ ...health, status: "approved" })).toBe(false);
    expect(output({ ...health, planId: "plan-1" })).toBe(false);
  });
});

describe("S006 meeting summary candidate", () => {
  const request = { material: { kind: "notes", fileId: "notes-1", fileVersionId: "v1" }, locale: "en-US" };
  const decision = {
    decisionId: "D1", statement: "Keep the existing setup flow.", decisionState: "recorded-in-notes",
    decidedBy: { ref: "unknown", speakerResolved: false },
    evidence: [{ kind: "notes-line", id: "line-1", quote: "Keep the existing setup flow." }],
  };
  const report = {
    recordId: "record-1", materialRef: { ...request.material, contentDigest: "digest-1" },
    metadata: { title: "Setup review", heldAt: "unknown", durationMin: "unknown", organizer: "unknown", attendees: [],
      agendaSource: "none", meetingType: "unknown" },
    coverage: { totalSegments: 1, citableSegments: 1, excludedSegments: [], unassignedSpeakerChannels: [] },
    summary: [], topics: [], decisions: [decision], commitmentCandidates: [], unresolvedItems: [],
    contentOriginatedRequests: [], sensitivityFlags: [], distributionHint: "attendees", deliveryState: "draft-not-sent",
  };
  it("requires a frozen reference rather than inserted transcript content", () => {
    const { input } = compileContract("S006");
    expect(input(request)).toBe(true);
    expect(input({ ...request, material: { ...request.material, fileVersionId: undefined } })).toBe(false);
    expect(input({ ...request, maxDurationMin: 121 })).toBe(false);
  });
  it("separates a note from confirmation and restricts sensitive distribution", () => {
    const { output } = compileContract("S006");
    expect(output(report)).toBe(true);
    expect(output({ ...report, decisions: [{ ...decision, decisionState: "confirmed" }] })).toBe(false);
    expect(output({ ...report, decisions: [{ ...decision, decidedBy: { ref: { id: "user-1" }, speakerResolved: false } }] })).toBe(false);
    expect(output({ ...report, sensitivityFlags: ["external-attendees"] })).toBe(false);
  });
});

describe("S017 task extraction candidate", () => {
  const request = { mode: "meeting-commitments", meetingRecordRef: { recordId: "record-1", contentDigest: "digest-1" },
    upstreamSchemaVersion: "S006@2", locale: "en-US" };
  const candidate = {
    taskCandidateId: "T1", taskKind: "own-commitment", title: "Write setup note", deliverable: null,
    doneCriterion: null, vagueness: ["no-object", "no-done-signal"], beneficiary: null,
    commitmentStrength: "tentative", precondition: null, decisionGate: "awaiting-decision", relatedDecisionId: null,
    reviveWhen: null, requiresConfirmation: true, ownerHint: { side: "us" }, ownerHintBasis: null,
    ownerMissingReason: "speaker-unresolved", speakerChannelId: "channel-1", dueAsStated: null,
    dueExpression: { kind: "none" }, dueConflict: null, sourceCandidateIds: ["C1"], splitIndex: null,
    possibleSameDeliverableAs: [], evidence: [{ kind: "segment", id: "segment-1" }],
  };
  const report = {
    setId: "set-1", mode: request.mode, sourceRef: { kind: "s006-meeting-record", id: "record-1", contentDigest: "digest-1" },
    locale: "en-US", visibility: "author-only", taskCandidates: [candidate], excluded: [], noTaskReasons: [],
    coverage: { sourceCandidates: 1, emitted: 1, excluded: 0, split: 0, merged: 0 }, warnings: [], deliveryState: "draft-not-sent",
  };
  it("accepts the locked source and rejects the other mode's version or reference", () => {
    const { input } = compileContract("S017");
    expect(input(request)).toBe(true);
    expect(input({ ...request, upstreamSchemaVersion: "S006@1" })).toBe(false);
    expect(input({ ...request, synthesisRef: { synthesisId: "s1", contentDigest: "digest" } })).toBe(false);
  });
  it("requires confirmation and preserves the absence of a due date", () => {
    const { output } = compileContract("S017");
    expect(output(report)).toBe(true);
    expect(output({ ...report, taskCandidates: [{ ...candidate, requiresConfirmation: false }] })).toBe(false);
    expect(output({ ...report, taskCandidates: [{ ...candidate, dueExpression: { kind: "business-day-offset", n: 2 } }] })).toBe(false);
  });
});

describe("S028 sales call summary candidate", () => {
  const material = { kind: "notes", fileId: "notes-1", fileVersionId: "v1" };
  const request = { material, locale: "en-US" };
  const report = {
    recordId: "record-1", materialRef: { ...material, contentDigest: "digest-1" },
    account: { accountId: "unverified", opportunityId: "unverified", basis: "caller-declared" },
    callType: "unknown", participants: [], coverage: { totalSegments: 1, citableSegments: 1, excludedSegments: [] },
    coverageGaps: [{ kind: "no-brief", reason: "not-supplied" }], discoveredNeeds: [],
    qualification: { framework: "none", dimensions: [] }, objections: [], competitorsMentioned: [],
    commitments: { us: [], them: [] }, nextStep: { kind: "none", evidence: [] }, briefComparison: "no-brief",
    crmChangeProposals: [], followUpDraft: null, internalSummary: { tldr: [], risks: [] }, contentOriginatedRequests: [],
    complianceFlags: [], deliveryState: "draft-not-sent",
  };
  it("requires related references to belong to a declared workflow and account scope", async () => {
    const contract = compileContract("S028");
    const { input } = contract;
    expect(input(request)).toBe(true);
    await expectBusinessRefusal(contract, { ...request, meetingPrepBriefRef: "brief-1" }, "S028_REF_OUT_OF_SCOPE");
    await expectBusinessRefusal(contract, { ...request, claimedOpportunityId: "opportunity-1" }, "S028_INPUT_INVALID");
  });
  it("requires an explicit reason for a missing brief and does not report confirmed evidence from notes", () => {
    const { output } = compileContract("S028");
    expect(output(report)).toBe(true);
    expect(output({ ...report, coverageGaps: [] })).toBe(false);
    expect(output({ ...report, qualification: { framework: "BANT", dimensions: [{ key: "budget", strength: "evidenced", evidence: [] }] } })).toBe(false);
    expect(output({ ...report, deliveryState: "sent" })).toBe(false);
  });
});

describe("S008 competitive analysis candidate", () => {
  const request = { mode: "landscape", subject: { ourProductId: "p1", decisionContext: "strategy" }, evidence: {}, locale: "en-US" };
  const report = {
    analysisId: "analysis-1", mode: request.mode, status: "provisional", subject: request.subject,
    comparisonBasis: { geography: "US", segment: "small teams", edition: "public", asOf: "2026-12-05" },
    competitiveSet: [{ competitorId: "p1", name: "Setup tool", tier: "self", inclusionBasis: "self", inclusionEvidenceIds: [] }],
    sources: [], capabilities: [], matrix: [], positioning: [], implications: [], unknowns: [], offScopeObservations: [],
    inputDigest: { sourcesOffered: 0, sourcesRejected: [] }, audience: "internal-only",
  };
  it("requires the appropriate mode evidence and validates an inline search ledger", () => {
    const { input } = compileContract("S008");
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "win-loss" })).toBe(false);
    expect(input({ ...request, evidence: { searchLedger: {} } })).toBe(false);
  });
  it("preserves internal-only audience and requires evidence for a positive comparison cell", () => {
    const { output } = compileContract("S008");
    expect(output(report)).toBe(true);
    expect(output({ ...report, audience: "external" })).toBe(false);
    expect(output({ ...report, matrix: [{
      competitorId: "p1", featureId: "f1", status: "yes", evidenceIds: [], strongestSourceClass: null,
      observedAt: null, stale: false, geography: "US", note: "No verified source.",
    }] })).toBe(false);
  });
});

describe("S012 decision brief candidate", () => {
  const request = { mode: "framing-first", request: "Choose how to summarize the setup problem.", decisionDeadline: "2028-02-29" };
  const report = {
    briefId: "brief-1", selectedOptionId: "option-1", selectedBy: "choose_execution_option",
    interruptRequestId: "approval-1", reviewTrigger: { metric: "setup completion", threshold: "target", checkBy: "2028-03-30" },
    killCriteria: null, carriedAssumptions: [], recommendationWasFollowed: false,
  };
  it("validates real calendar dates and requires reviewed evidence for evidence-backed mode", () => {
    const { input } = compileContract("S012");
    expect(input(request)).toBe(true);
    expect(input({ ...request, decisionDeadline: "2027-02-29" })).toBe(false);
    expect(input({ ...request, mode: "evidence-backed" })).toBe(false);
    expect(input({ ...request, evidenceReviewReportId: "audit-1" })).toBe(false);
  });
  it("requires a human selection receipt before acceptance of an execution handoff", () => {
    const { output } = compileContract("S012");
    expect(output(report)).toBe(true);
    expect(output({ ...report, selectedBy: "model" })).toBe(false);
    expect(output({ ...report, interruptRequestId: undefined })).toBe(false);
  });
});

describe("S158 data validation candidate", () => {
  const request = { datasets: [{ datasetId: "example", inlineRows: [{ value: 1 }] }] };
  const rule = {
    ruleId: "rule-1", layer: "schema", severity: "blocker", severitySource: "default", status: "fail", failureCount: 1,
    failures: [{ datasetId: "example", rowKey: "row-1", observed: "absent", expected: "number" }],
  };
  const report = {
    profile: "analytical", profileSource: "fallback", snapshots: [], rules: [rule], recomputations: [],
    reconciliations: [], gate: "block", requiredCaveats: [], blockingRuleIds: ["rule-1"], ruleSetDigest: "a".repeat(64),
  };
  it("uses exactly one data source per dataset", () => {
    const { input } = compileContract("S158");
    expect(input(request)).toBe(true);
    expect(input({ datasets: [{ datasetId: "example" }] })).toBe(false);
    expect(input({ datasets: [{ ...request.datasets[0], fileRef: { fileId: "file-1" } }] })).toBe(false);
  });
  it("fails closed on blocking rules and never presents cleaned rows", () => {
    const { output } = compileContract("S158");
    expect(output(report)).toBe(true);
    expect(output({ ...report, gate: "pass", blockingRuleIds: [] })).toBe(false);
    expect(output({ ...report, rules: [{ ...rule, failureCount: 0 }] })).toBe(false);
    expect(output({ ...report, cleanedRows: [] })).toBe(false);
  });
});

describe("S157 data exploration candidate", () => {
  const datasetRef = { kind: "file", fileId: "dataset-1" };
  const request = { mode: "profile", datasets: [{ datasetRef }] };
  const column = {
    name: "private-label", role: "identifier", roleEvidence: "Imported key", nullRate: 0, distinctCount: "<10",
    cardinalityRatio: 1, topValues: [], sensitive: true, basis: "full",
  };
  const dataset = {
    datasetRef, manifest: { format: "csv", rowCount: 4, columnCount: 1 }, sampling: { basis: "full" },
    grain: { hypothesis: ["key"], status: "verified" }, columns: [column],
  };
  const report = {
    mode: request.mode, domainProfile: "general", profileSource: "fallback", datasets: [dataset], traps: [],
    candidateFindings: [], searchSpace: { slicesExamined: 0, metricsExamined: 0, timeWindowsExamined: 0 },
    answerability: "answerable", answerabilityReasons: [], handoff: {}, suppressedCells: 1, injectionFlags: [],
    execution: { codeSha256: "code", startedAt: "2026-12-05T00:00:00Z", finishedAt: "2026-12-05T00:01:00Z" },
  };
  it("requires a question or experiment plan in their respective modes", () => {
    const { input } = compileContract("S157");
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "question-scan" })).toBe(false);
    expect(input({ ...request, mode: "experiment-precheck" })).toBe(false);
  });
  it("grades omitted top values without permitting small-cell disclosure", () => {
    const { output } = compileContract("S157");
    const publicColumn = { ...column, name: "region", role: "dimension", sensitive: false, topValues: undefined };
    const withColumn = (entry: Omit<typeof column, "topValues"> & { topValues?: Array<{ value: string; count: number }> }) => ({
      ...report, execution: { ...report.execution, codeSha256: "a".repeat(64) },
      datasets: [{ ...dataset, columns: [entry] }],
    });
    const assertions = [{ kind: "invariants", spec: null }];
    const noTopValues = withColumn(publicColumn);
    expect(output(noTopValues)).toBe(true);
    expect(gradeDataExploration(assertions, noTopValues).outcome).toBe("pass");
    const leakingColumn = { ...publicColumn, topValues: [{ value: "region-a", count: 3 }] };
    expect(gradeDataExploration(assertions, withColumn(leakingColumn)).outcome).toBe("fail");
  });
  it("keeps sensitive values out and an unverified grain from a clean handoff", () => {
    const { output } = compileContract("S157");
    expect(output(report)).toBe(true);
    expect(output({ ...report, datasets: [{ ...dataset, columns: [{ ...column, topValues: [{ value: "value", count: 1 }] }] }] })).toBe(false);
    expect(output({ ...report, datasets: [{ ...dataset, grain: { ...dataset.grain, status: "unverified" } }] })).toBe(false);
  });
});

describe("S160 SQL query candidate", () => {
  const spec = { grain: ["channel"], measures: [{ name: "count", aggregate: "count" }] };
  const request = { mode: "answer", question: "Count setup requests by channel.", spec };
  const report = {
    status: "answered", spec, sql: "SELECT COUNT(*) FROM setup_requests", sqlSha256: "a".repeat(64), dataSourceId: "authorized-source",
    schemaSnapshot: [], result: { columns: ["count"], rows: [{ count: 1 }], rowCount: 1, truncated: false },
    probeFindings: [], assumptions: [], toolCalls: 3,
  };
  it("accepts a query spec and refuses caller-supplied datasource or an incomplete ratio", () => {
    const { input } = compileContract("S160");
    expect(input(request)).toBe(true);
    expect(input({ ...request, dataSourceId: "caller-source" })).toBe(false);
    expect(input({ ...request, spec: { ...spec, measures: [{ name: "share", aggregate: "ratio" }] } })).toBe(false);
  });
  it("rejects a truncated answer, omitted result and excess calls", () => {
    const { output } = compileContract("S160");
    expect(output(report)).toBe(true);
    expect(output({ ...report, result: { ...report.result, truncated: true } })).toBe(false);
    expect(output({ ...report, result: undefined })).toBe(false);
    expect(output({ ...report, toolCalls: 5 })).toBe(false);
  });
});

describe("S161 statistical analysis candidate", () => {
  const hypothesis = {
    hypothesisId: "h1", origin: "ad-hoc", estimand: "association", metric: { column: "setup", unit: "count" },
    analysisUnit: "workspace", direction: "two-sided", alpha: 0.05, practicalThreshold: 0, family: "primary",
  };
  const request = { mode: "ad-hoc", dataset: { inlineRows: [{ setup: 1 }] }, hypotheses: [hypothesis] };
  const result = {
    hypothesisId: "h1", method: "not-run", n: {}, estimate: null, ciLow: null, ciHigh: null, ciLevel: 0.95,
    statistic: null, pRaw: null, pAdjusted: null, correction: "none", correctionBudget: 1,
    significantAfterCorrection: null, practicalReading: null, assumptionChecks: [], flags: [],
    caveats: [], allowedAssertion: "do-not-report", notRunReason: "insufficient-n", codeSha256: "code",
  };
  const report = {
    reportId: "report-1", mode: "ad-hoc", domainProfile: "general", inputSnapshotSha256: "digest", specDigest: "spec",
    seed: 1, runtime: { python: "3", numpy: "2", pandas: "2", scipy: null, statsmodels: null },
    results: [result], verdict: "valid-with-caveats",
  };
  it("requires validation and an experiment design in experiment mode", () => {
    const { input } = compileContract("S161");
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "experiment" })).toBe(false);
    expect(input({ ...request, hypotheses: [{ ...hypothesis, origin: "exploratory" }] })).toBe(false);
  });
  it("records why a result did not run and disallows an established claim in the ad hoc mode", () => {
    const { output } = compileContract("S161");
    expect(output(report)).toBe(true);
    expect(output({ ...report, results: [{ ...result, notRunReason: undefined }] })).toBe(false);
    expect(output({ ...report, results: [{ ...result, allowedAssertion: "establishes" }] })).toBe(false);
  });
});

describe("S007 status update candidate", () => {
  it("validates the report period and subjects and permits only an unsent draft", () => {
    const { input, output } = compileContract("S007");
    const subjectRef = { kind: "project", projectId: "p1" };
    const period = { start: "2026-12-01", end: "2026-12-07", timezone: "Asia/Shanghai", calendar: "none" };
    const request = { updateKind: "subject-status", subjects: [{ subjectRef }], period, audience: { kind: "team" },
      rulesConfig: {}, evidence: [] };
    expect(input(request)).toBe(true);
    expect(input({ ...request, period: { ...period, end: "2026-12-40" } })).toBe(false);
    const report = {
      schemaVersion: "s007.v1", updateKind: request.updateKind, period, asOf: "2026-12-07T00:00:00Z",
      audience: { kind: "team", clearance: "author-only", clearanceBasis: "no-recipient-check-available" },
      items: [{ subjectIndex: 0, subjectRef, displayName: "Search", computedStatus: "unknown",
        effectiveStatus: "unknown", ruleId: "SR-X2", unknownReason: "no-evidence", facts: [],
        missingFacts: [], delta: { kind: "not-provable" } }],
      progress: [], plans: [], problems: [], proposals: [], asks: [], evidenceLedger: [], redactions: [],
      sensitivityFlags: [], counts: { green: 0, yellow: 0, red: 0, unknown: 1, needsHumanJudgment: 0 },
      renderedDraft: { format: "markdown", body: "Search status is unknown.", deliveryState: "draft-not-sent" },
    };
    expect(output(report)).toBe(true);
    expect(output({ ...report, renderedDraft: { ...report.renderedDraft, deliveryState: "sent" } })).toBe(false);
  });
});

describe("S063 research synthesis candidate", () => {
  it("requires the mode's evidence source and keeps qualitative findings provisional", () => {
    const { input, output } = compileContract("S063");
    const questions = [{ questionId: "q1", text: "Where do users lose context?" }];
    const request = { mode: "qualitative-corpus", locale: "en-US", questions,
      corpus: [{ sourceId: "s1", sourceVersionId: "v1", kind: "interview", segmentsRef: "seg-ref" }] };
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "reviewed-evidence" })).toBe(false);
    const report = { synthesisId: "r1", mode: request.mode, domainProfile: "general", locale: "en-US",
      status: "provisional", evidenceIdKind: "segmentId",
      inputDigest: { evidenceCount: 1, discarded: { irrelevant: 0, mentionsOnly: 0, omitted: 0 }, distinctIndependentRoots: 1 },
      findings: [], unansweredQuestions: [{ questionId: "q1", why: "insufficient" }],
      offQuestionObservations: [], limitations: ["Only one source"] };
    expect(output(report)).toBe(true);
    expect(output({ ...report, status: "final" })).toBe(false);
    expect(output({ ...report, evidenceIdKind: "recordId" })).toBe(false);
  });
});

describe("S071 experiment design candidate", () => {
  it("requires a guardrail margin and time-slice allocation with washout for switchbacks", () => {
    const { input, output } = compileContract("S071");
    const primary = { metricId: "rate", column: "success", kind: "proportion", baseline: 0.5,
      unit: "fraction", practicalThreshold: 0.05, direction: "increase" };
    const units = { randomizationUnit: "time-slice", analysisUnit: "time-slice", exposureTrigger: "Search viewed" };
    const arms = [{ armId: "A", isControl: true, weight: 0.5 }, { armId: "B", isControl: false, weight: 0.5 }];
    const dataBinding = { unitKey: "slice", armColumn: "arm" };
    const request = {
      mode: "switchback", units, arms, dataBinding, change: { summary: "Search", changeRisk: "reversible-low",
        touchesPricing: false, isEstablishedPractice: false },
      interference: { sharedSupply: true, socialOrCollab: false, sharedInstructor: false, carryoverWashoutMinutes: 15 },
      schedule: { plannedStartAt: "2026-12-07T00:00:00Z" },
      metrics: { primary, guardrails: [{ ...primary, metricId: "errors", nonInferiorityMargin: 0.02 }] },
      traffic: { eligibleUnitsPerDay: 24, trafficFraction: 1, maxDurationDays: 28 },
    };
    expect(input(request)).toBe(true);
    expect(input({ ...request, units: { ...units, randomizationUnit: "user" } })).toBe(false);
    expect(input({ ...request, metrics: { primary, guardrails: [{ ...primary, metricId: "errors" }] } })).toBe(false);
    const digest = "a".repeat(64);
    const report = {
      designId: "d1", designVersion: 1, designDigest: digest, hypothesesDigest: digest, status: "frozen",
      worthRunning: { verdict: "run-experiment", reasons: ["Check for interference"] },
      units: { ...units, design: "switchback", carryoverWashoutMinutes: 15 }, arms, hypotheses: [],
      multiplicity: { secondary: "none-no-secondary" },
      sampleSize: { perArm: { A: 100, B: 100 }, total: 200, mdeAbsolute: 0.05, mdeRelative: 0.1, analysisPopulation: "triggered",
        dilutionFactor: 1, inputsUsed: { baseline: 0.5, baselineSource: "caller-declared", alpha: 0.05, power: 0.8 } },
      duration: { days: 14, wholeWeeks: 2 }, stopping: { kind: "fixed-horizon" }, harmStops: [],
      assignment: { method: "hash-bucket", salt: "stable", buckets: 10000, seed: 1 },
      decisionRules: [], twymanThreshold: 0.1,
      precheckContract: { ...dataBinding, designedAllocation: { A: 0.5, B: 0.5 }, startAt: "2026-12-07T00:00:00Z",
        endAt: "2026-12-21T00:00:00Z", blindedMetrics: [] },
      analysisContract: { hypotheses: [], experimentDesign: { preregistrationDigest: digest, allocation: { A: 0.5, B: 0.5 },
        primaryMetricId: "rate", guardrailMetricIds: ["errors"] } }, rewrites: [], complianceFlags: [],
      amendments: [], computeReceipt: { script: "design-calc.mjs", scriptVersion: "v1", inputDigest: digest },
    };
    expect(output(report)).toBe(true);
    expect(output({ ...report, designDigest: "draft" })).toBe(false);
    expect(output({ ...report, status: "not-run", worthRunning: { verdict: "ship-without-test", reasons: ["Low risk"] } })).toBe(false);
  });
});

describe("S164 data visualization candidate", () => {
  it("requires the board gate, limits spec mode to dashboards, and types refusal", () => {
    const { input, output } = compileContract("S164");
    const sha256 = "a".repeat(64);
    const request = { question: "How did weekly search volume change?", intent: "trend",
      dataset: { datasetId: "d1", sha256, columns: [{ name: "week", role: "x", kind: "category" }], rows: [{ week: "48" }] },
      audience: "dashboard", mode: "spec", locale: "en-US" };
    expect(input(request)).toBe(true);
    expect(input({ ...request, audience: "board", mode: "static" })).toBe(false);
    expect(input({ ...request, audience: "weekly-review" })).toBe(false);
    const result = { status: "refused", intentResolved: "trend", intentInferred: false, inputSha256Recomputed: sha256,
      charts: [], error: { code: "UPSTREAM_GATE_BLOCKED", blockingRuleIds: ["missing-weeks"] },
      runtime: { engine: "spec-only", fontFamily: "", libVersions: {} } };
    expect(output(result)).toBe(true);
    expect(output({ ...result, error: undefined })).toBe(false);
  });
});

describe("S169 knowledge synthesis candidate", () => {
  it("preserves the review boundary and requires provenance for integrated propositions", () => {
    const { input, output } = compileContract("S169");
    const item = { itemId: "i1", origin: "direct", text: "Search shares a sidebar", quote: "Search shares a sidebar", sourceId: "s1" };
    const scope = { topic: "Search interface" };
    const request = { mode: "integrate-findings", scope, items: [item], locale: "en-US" };
    expect(input(request)).toBe(true);
    expect(input({ ...request, mode: "structure-evidence" })).toBe(false);
    const unit = { unitId: "ks_1", kind: "proposition", canonicalName: "Search sidebar", aliases: [], statement: item.text,
      provenance: [{ itemId: "i1", sourceId: "s1", quote: item.quote, provenanceClusterId: "p1" }],
      reconciliation: "novel", clusterId: "c1" };
    const result = { mode: request.mode, scope, domainProfile: "general", profileSource: "fallback",
      units: [unit], relations: [], clusters: [{ clusterId: "c1", label: "Search", unitIds: ["ks_1"] }],
      gaps: [], outOfScope: [], humanReviewItems: [], stats: { inputItems: 1, units: 1, mergedDuplicates: 0, supersededUnits: 0 } };
    expect(output(result)).toBe(true);
    expect(output({ ...result, units: [{ ...unit, provenance: [] }] })).toBe(false);
    expect(output({ ...result, units: [{ ...unit, confidence: "high" }] })).toBe(false);
  });
});

describe("S170 scientific research planning candidate", () => {
  it("requires a prior plan for amendments and a measurable estimand for causal questions", () => {
    const { input, output } = compileContract("S170");
    const request = { mode: "plan", question: "Which teams use the internal help center?" };
    expect(input(request)).toBe(true);
    expect(input({ ...request, orgId: "caller-selected" })).toBe(false);
    expect(input({ ...request, mode: "amend" })).toBe(false);
    const question = { questionId: "Q1", text: request.question, claimType: "descriptive", hypotheses: [],
      minimumEvidenceDesign: { design: "system-record", acceptableSubstitutes: [] }, answerCriteria: "Usage by team",
      falsificationCriteria: "Prior usage attribution cannot be traced to a team.",
      retrievalDirectives: { scopeHint: ["organization"], queries: ["Help center trends"], sourceTypesWanted: ["usage-record"], jurisdiction: "other" },
      dependsOn: [], priority: "core" };
    const plan = { planId: "p1", planVersion: 1, frozenAt: "2026-12-07T00:00:00Z", planningRegime: "organizational",
      regimeSource: "fallback", jurisdiction: "other", decisionContext: null,
      framing: { framework: "org-frame", slots: {}, openSlots: [], finerFlags: [] },
      planItems: [question], criticalAssumptions: [], scopeNotes: [], dataSensitivity: "none", deviations: [] };
    expect(output(plan)).toBe(true);
    expect(output({ ...plan, planItems: [{ ...question, claimType: "causal" }] })).toBe(false);
    expect(input({ ...request, mode: "amend", priorPlan: plan, amendRequest: { reason: "Broaden scope", triggeredBy: "scope-change" } })).toBe(true);
  });
});
