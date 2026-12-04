import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { buildWorkProductPack } from "../../scripts/build-work-product-skill-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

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

function compileContract(stableId: string) {
  const skill = buildWorkProductPack().pack.skills.find(({ name }) => name === stableId);
  expect(skill?.semanticVersion).toBe(stableId === "S064" ? "1.1.1" : "1.0.1");
  const schema = WorkSkillManifest.parse(skill?.manifest.work);
  return {
    input: newWorkSkillSchemaValidator().compile(schema.inputSchema),
    output: newWorkSkillSchemaValidator().compile(schema.outputSchema),
  };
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

  it("enforces the documented seed and source limits", () => {
    const { input } = compileContract("S066");
    expect(input(brainstorm)).toBe(true);
    expect(input({ ...brainstorm, mode: "stress-test" })).toBe(false);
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

  it("requires mode-specific inputs and protects the privacy floor", () => {
    const { input } = compileContract("S074");
    expect(input(request)).toBe(true);
    expect(input({ ...request, retention: undefined })).toBe(false);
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

  it("requires a review stage and the version fields of the selected source", () => {
    const { input } = compileContract("S075");
    const request = { stage: "final", context: {}, locale: "en-US" };
    expect(input({ ...request, artifact: { kind: "image", assetVersionId: "asset-1" } })).toBe(true);
    expect(input({ ...request, stage: undefined, artifact: { kind: "image", assetVersionId: "asset-1" } })).toBe(false);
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
