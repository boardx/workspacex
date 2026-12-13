import { describe, expect, it } from "vitest";
import {
  transitionDeliverableStatus,
  filterDeliverablesForRole,
  calculateTransformationRoi,
  evaluateRaidRegister,
  exportSteeringCommitteeBrief,
  exportDeliverablesCsv,
  type ConsultingDeliverableRecord,
  type ConsultingRole,
  type RaidItem,
} from "../../src/domain/project/consulting-delivery-governance";

describe("Round 11 (11 issues): Deliverable Lifecycle & 2-Stage Approval Gate (Partner QA -> Client Sign-Off)", () => {
  const draft: ConsultingDeliverableRecord = {
    id: "del-1",
    title: "AI Target Architecture Deck",
    status: "draft",
    visibility: "internal_only",
    citedEvidenceCount: 3,
    version: 1,
  };

  it("R11-01: allows consultant to submit draft -> internal_qa when citedEvidenceCount >= 1", () => {
    const res = transitionDeliverableStatus(draft, "internal_qa", "lead_consultant");
    expect(res.allowed).toBe(true);
    expect(res.deliverable.status).toBe("internal_qa");
  });

  it("R11-02: blocks draft -> internal_qa when deliverable has 0 cited evidence", () => {
    const ungrounded = { ...draft, citedEvidenceCount: 0 };
    const res = transitionDeliverableStatus(ungrounded, "internal_qa", "lead_consultant");
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("evidence_required");
  });

  it("R11-03: allows ONLY engagement_partner to approve internal_qa -> partner_approved", () => {
    const qa = { ...draft, status: "internal_qa" as const };
    expect(transitionDeliverableStatus(qa, "partner_approved", "lead_consultant").allowed).toBe(false);
    expect(transitionDeliverableStatus(qa, "partner_approved", "engagement_partner").allowed).toBe(true);
  });

  it("R11-04: blocks skipping Partner QA directly from draft -> client_shared", () => {
    const res = transitionDeliverableStatus(draft, "client_shared", "engagement_partner");
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("invalid_transition");
  });

  it("R11-05: promotes visibility to client_visible when transitioning partner_approved -> client_shared", () => {
    const approved = { ...draft, status: "partner_approved" as const };
    const res = transitionDeliverableStatus(approved, "client_shared", "lead_consultant");
    expect(res.allowed).toBe(true);
    expect(res.deliverable.visibility).toBe("client_visible");
  });

  it("R11-06: allows ONLY client_sponsor to sign off client_shared -> client_signed_off", () => {
    const shared = { ...draft, status: "client_shared" as const, visibility: "client_visible" as const };
    expect(transitionDeliverableStatus(shared, "client_signed_off", "engagement_partner").allowed).toBe(false);
    expect(transitionDeliverableStatus(shared, "client_signed_off", "client_viewer").allowed).toBe(false);
    expect(transitionDeliverableStatus(shared, "client_signed_off", "client_sponsor").allowed).toBe(true);
  });

  it("R11-07: allows partner to reject internal_qa -> draft for revision and increments version", () => {
    const qa = { ...draft, status: "internal_qa" as const };
    const res = transitionDeliverableStatus(qa, "draft", "engagement_partner");
    expect(res.allowed).toBe(true);
    expect(res.deliverable.version).toBe(2);
  });

  it("R11-08: locks client_signed_off as terminal immutable state", () => {
    const signed = { ...draft, status: "client_signed_off" as const, visibility: "client_visible" as const };
    expect(transitionDeliverableStatus(signed, "draft", "engagement_partner").allowed).toBe(false);
  });

  it("R11-09: allows analyst to submit draft -> internal_qa", () => {
    expect(transitionDeliverableStatus(draft, "internal_qa", "analyst").allowed).toBe(true);
  });

  it("R11-10: blocks analyst from sharing partner_approved deliverable externally to client", () => {
    const approved = { ...draft, status: "partner_approved" as const };
    expect(transitionDeliverableStatus(approved, "client_shared", "analyst").allowed).toBe(false);
  });

  it("R11-11: does not mutate input deliverable object during transition", () => {
    transitionDeliverableStatus(draft, "internal_qa", "lead_consultant");
    expect(draft.status).toBe("draft");
  });
});

describe("Round 12 (11 issues): Consulting Multi-Role RBAC & Client Confidentiality Wall", () => {
  const mixed: ConsultingDeliverableRecord[] = [
    { id: "d1", title: "Internal Working Paper — Margin Analysis", status: "draft", visibility: "internal_only", citedEvidenceCount: 2, version: 1 },
    { id: "d2", title: "Partner QA Draft — Pricing Sensitivity", status: "internal_qa", visibility: "internal_only", citedEvidenceCount: 4, version: 1 },
    { id: "d3", title: "Executive AI Blueprint v1", status: "client_shared", visibility: "client_visible", citedEvidenceCount: 8, version: 1 },
    { id: "d4", title: "Signed Handover Pack", status: "client_signed_off", visibility: "client_visible", citedEvidenceCount: 10, version: 2 },
  ];

  it("R12-01: shows all 4 deliverables to engagement_partner", () => {
    expect(filterDeliverablesForRole(mixed, "engagement_partner")).toHaveLength(4);
  });

  it("R12-02: shows all 4 deliverables to lead_consultant", () => {
    expect(filterDeliverablesForRole(mixed, "lead_consultant")).toHaveLength(4);
  });

  it("R12-03: shows all 4 deliverables to analyst", () => {
    expect(filterDeliverablesForRole(mixed, "analyst")).toHaveLength(4);
  });

  it("R12-04: strictly hides internal_only working papers from client_sponsor", () => {
    const visible = filterDeliverablesForRole(mixed, "client_sponsor");
    expect(visible.map((d) => d.id)).toEqual(["d3", "d4"]);
  });

  it("R12-05: strictly hides internal_only working papers from client_viewer", () => {
    const visible = filterDeliverablesForRole(mixed, "client_viewer");
    expect(visible.map((d) => d.id)).toEqual(["d3", "d4"]);
  });

  it("R12-06: never exposes draft or internal_qa items to client roles even if visibility misconfigured", () => {
    const misconfigured: ConsultingDeliverableRecord[] = [
      { id: "bad", title: "Unapproved Draft", status: "draft", visibility: "client_visible", citedEvidenceCount: 1, version: 1 },
    ];
    expect(filterDeliverablesForRole(misconfigured, "client_sponsor")).toHaveLength(0);
  });

  it("R12-07: hides partner_approved (not yet shared) items from client roles", () => {
    const notShared: ConsultingDeliverableRecord[] = [
      { id: "pa", title: "Approved Internally", status: "partner_approved", visibility: "internal_only", citedEvidenceCount: 2, version: 1 },
    ];
    expect(filterDeliverablesForRole(notShared, "client_viewer")).toHaveLength(0);
  });

  it("R12-08: returns empty array cleanly when no deliverables exist", () => {
    expect(filterDeliverablesForRole([], "client_sponsor")).toEqual([]);
  });

  it("R12-09: preserves original order of visible deliverables", () => {
    const visible = filterDeliverablesForRole(mixed, "client_sponsor");
    expect(visible[0]!.id).toBe("d3");
    expect(visible[1]!.id).toBe("d4");
  });

  it("R12-10: handles unknown role fail-closed (returns empty array)", () => {
    expect(filterDeliverablesForRole(mixed, "unknown_role" as ConsultingRole)).toEqual([]);
  });

  it("R12-11: does not mutate input array", () => {
    const copy = [...mixed];
    filterDeliverablesForRole(copy, "client_viewer");
    expect(copy).toHaveLength(4);
  });
});

describe("Round 13 (11 issues): AI Transformation Value & ROI Model Calculator", () => {
  it("R13-01: computes annual net benefit, ROI %, and payback months accurately", () => {
    const roi = calculateTransformationRoi({
      annualBenefitUsd: 600_000,
      annualOperatingCostUsd: 100_000,
      oneTimeImplementationUsd: 250_000,
      horizonYears: 3,
      confidenceFactor: 1.0,
    });
    // Annual net = 500k; 3-yr net = 1,500k - 250k = 1,250k; total cost = 250k + 300k = 550k
    expect(roi.annualNetBenefitUsd).toBe(500_000);
    expect(roi.paybackMonths).toBe(6); // 250k / (500k/12) = 6 months
    expect(roi.threeYearNetValueUsd).toBe(1_250_000);
  });

  it("R13-02: applies risk-adjusted confidenceFactor (0..1) conservatively to benefits", () => {
    const roi = calculateTransformationRoi({
      annualBenefitUsd: 1_000_000,
      annualOperatingCostUsd: 200_000,
      oneTimeImplementationUsd: 400_000,
      horizonYears: 3,
      confidenceFactor: 0.7,
    });
    // Risk-adjusted benefit = 700k, net = 500k
    expect(roi.riskAdjustedAnnualBenefitUsd).toBe(700_000);
    expect(roi.annualNetBenefitUsd).toBe(500_000);
  });

  it("R13-03: returns paybackMonths=null when annual net benefit <= 0 (unprofitable)", () => {
    const roi = calculateTransformationRoi({
      annualBenefitUsd: 50_000,
      annualOperatingCostUsd: 80_000,
      oneTimeImplementationUsd: 100_000,
      horizonYears: 3,
      confidenceFactor: 1,
    });
    expect(roi.paybackMonths).toBeNull();
    expect(roi.viable).toBe(false);
  });

  it("R13-04: clamps confidenceFactor strictly to [0.1, 1.0]", () => {
    const hi = calculateTransformationRoi({ annualBenefitUsd: 100, annualOperatingCostUsd: 0, oneTimeImplementationUsd: 50, horizonYears: 1, confidenceFactor: 5 });
    const lo = calculateTransformationRoi({ annualBenefitUsd: 100, annualOperatingCostUsd: 0, oneTimeImplementationUsd: 50, horizonYears: 1, confidenceFactor: -2 });
    expect(hi.riskAdjustedAnnualBenefitUsd).toBe(100);
    expect(lo.riskAdjustedAnnualBenefitUsd).toBe(10);
  });

  it("R13-05: handles zero implementation cost with paybackMonths=0 when net benefit > 0", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: 120_000, annualOperatingCostUsd: 20_000, oneTimeImplementationUsd: 0, horizonYears: 3, confidenceFactor: 1 });
    expect(roi.paybackMonths).toBe(0);
    expect(roi.viable).toBe(true);
  });

  it("R13-06: computes ROI percentage over total horizon cost accurately", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: 300_000, annualOperatingCostUsd: 100_000, oneTimeImplementationUsd: 100_000, horizonYears: 2, confidenceFactor: 1 });
    // Total benefit = 600k, total cost = 100k + 200k = 300k -> net = 300k -> ROI = 100%
    expect(roi.roiPct).toBe(100);
  });

  it("R13-07: computes discounted NPV using default 10% discount rate", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: 500_000, annualOperatingCostUsd: 100_000, oneTimeImplementationUsd: 200_000, horizonYears: 3, confidenceFactor: 1 });
    expect(roi.npvUsd).toBeGreaterThan(700_000);
    expect(roi.npvUsd).toBeLessThan(1_000_000);
  });

  it("R13-08: enforces minimum horizonYears=1", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: 100_000, annualOperatingCostUsd: 0, oneTimeImplementationUsd: 50_000, horizonYears: 0, confidenceFactor: 1 });
    expect(roi.threeYearNetValueUsd).toBe(50_000);
  });

  it("R13-09: handles zero total cost without NaN or Infinity", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: 0, annualOperatingCostUsd: 0, oneTimeImplementationUsd: 0, horizonYears: 3, confidenceFactor: 1 });
    expect(roi.roiPct).toBe(0);
    expect(Number.isFinite(roi.npvUsd)).toBe(true);
  });

  it("R13-10: assigns executive verdict band ('strong' / 'moderate' / 'unviable')", () => {
    const strong = calculateTransformationRoi({ annualBenefitUsd: 600_000, annualOperatingCostUsd: 100_000, oneTimeImplementationUsd: 200_000, horizonYears: 3, confidenceFactor: 0.9 });
    expect(strong.verdict).toBe("strong");
  });

  it("R13-11: clamps negative input costs/benefits safely to 0", () => {
    const roi = calculateTransformationRoi({ annualBenefitUsd: -100, annualOperatingCostUsd: -50, oneTimeImplementationUsd: -10, horizonYears: 3, confidenceFactor: 1 });
    expect(roi.riskAdjustedAnnualBenefitUsd).toBe(0);
  });
});

describe("Round 14 (11 issues): RAID Risk/Issue/Dependency Register & Escalation Engine", () => {
  const nowIso = "2026-12-14T00:00:00Z";
  const raid: RaidItem[] = [
    { id: "r1", kind: "risk", title: "Legacy ERP API delay", severity: 5, likelihood: 4, status: "open", owner: "Alice", dueIso: "2026-12-10T00:00:00Z" },
    { id: "r2", kind: "issue", title: "Data privacy sign-off pending", severity: 4, likelihood: 3, status: "open", owner: "Bob", dueIso: "2026-12-20T00:00:00Z" },
    { id: "r3", kind: "dependency", title: "Cloud VPC provisioning", severity: 2, likelihood: 2, status: "mitigated", owner: "Carol", dueIso: "2026-12-01T00:00:00Z" },
    { id: "r4", kind: "risk", title: "Unassigned governance owner", severity: 4, likelihood: 4, status: "open", owner: "", dueIso: "2026-12-18T00:00:00Z" },
  ];

  it("R14-01: computes exposure score = severity * likelihood (1..25) per open item", () => {
    const res = evaluateRaidRegister(raid, nowIso);
    expect(res.topOpenItems[0]!.id).toBe("r1");
    expect(res.topOpenItems[0]!.exposureScore).toBe(20);
  });

  it("R14-02: flags open items with exposureScore >= 15 as criticalEscalations", () => {
    const res = evaluateRaidRegister(raid, nowIso);
    expect(res.criticalEscalationIds).toEqual(["r1", "r4"]);
  });

  it("R14-03: detects overdue open items past dueIso while ignoring mitigated/closed items", () => {
    const res = evaluateRaidRegister(raid, nowIso);
    expect(res.overdueIds).toEqual(["r1"]);
  });

  it("R14-04: flags open items with empty owner as unownedIds", () => {
    const res = evaluateRaidRegister(raid, nowIso);
    expect(res.unownedIds).toEqual(["r4"]);
  });

  it("R14-05: sets engagementHealth='red' when critical escalations or overdue critical items exist", () => {
    expect(evaluateRaidRegister(raid, nowIso).engagementHealth).toBe("red");
  });

  it("R14-06: sets engagementHealth='amber' when medium open risks (8..14) exist without criticals", () => {
    expect(evaluateRaidRegister([raid[1]!], nowIso).engagementHealth).toBe("amber");
  });

  it("R14-07: sets engagementHealth='green' when all risks are mitigated or low exposure", () => {
    expect(evaluateRaidRegister([raid[2]!], nowIso).engagementHealth).toBe("green");
  });

  it("R14-08: sorts topOpenItems descending by exposureScore", () => {
    const res = evaluateRaidRegister(raid, nowIso);
    expect(res.topOpenItems.map((i) => i.id)).toEqual(["r1", "r4", "r2"]);
  });

  it("R14-09: excludes mitigated and closed items from openCount", () => {
    expect(evaluateRaidRegister(raid, nowIso).openCount).toBe(3);
  });

  it("R14-10: clamps severity and likelihood to 1..5", () => {
    const extreme: RaidItem[] = [{ id: "e1", kind: "risk", title: "X", severity: 99, likelihood: 99, status: "open", owner: "A", dueIso: "2027-01-01T00:00:00Z" }];
    expect(evaluateRaidRegister(extreme, nowIso).topOpenItems[0]!.exposureScore).toBe(25);
  });

  it("R14-11: returns green health cleanly for empty RAID register", () => {
    expect(evaluateRaidRegister([], nowIso).engagementHealth).toBe("green");
  });
});

describe("Round 15 (11 issues): Steering-Committee Digest & Formula-Safe Client Handover Export", () => {
  const deliverables: ConsultingDeliverableRecord[] = [
    { id: "d1", title: "Internal Notes", status: "draft", visibility: "internal_only", citedEvidenceCount: 1, version: 1 },
    { id: "d2", title: "=SUM(A1:A2) AI Blueprint", status: "client_shared", visibility: "client_visible", citedEvidenceCount: 6, version: 2 },
  ];

  it("R15-01: generates executive Markdown steering brief with clientName, stage & health", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme Manufacturing",
      projectTitle: "AI Ops 2026",
      currentStage: "pilot",
      engagementHealth: "amber",
      deliverables,
      role: "client_sponsor",
    });
    expect(md).toContain("# AI Ops 2026 — Steering Committee Brief");
    expect(md).toContain("Acme Manufacturing");
    expect(md).toContain("AMBER");
  });

  it("R15-02: excludes internal_only deliverables from client_sponsor brief", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme",
      projectTitle: "AI Ops",
      currentStage: "pilot",
      engagementHealth: "green",
      deliverables,
      role: "client_sponsor",
    });
    expect(md).not.toContain("Internal Notes");
    expect(md).toContain("AI Blueprint");
  });

  it("R15-03: includes internal_only deliverables in engagement_partner brief", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme",
      projectTitle: "AI Ops",
      currentStage: "pilot",
      engagementHealth: "green",
      deliverables,
      role: "engagement_partner",
    });
    expect(md).toContain("Internal Notes");
  });

  it("R15-04: prepends UTF-8 BOM to CSV export for Excel CJK compatibility", () => {
    const csv = exportDeliverablesCsv(deliverables, "engagement_partner");
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("R15-05: neutralizes CSV formula injection (=, +, -, @) in deliverable titles", () => {
    const csv = exportDeliverablesCsv(deliverables, "client_sponsor");
    expect(csv).toContain("'=SUM(A1:A2) AI Blueprint");
  });

  it("R15-06: enforces client confidentiality filter in CSV export too", () => {
    const csv = exportDeliverablesCsv(deliverables, "client_viewer");
    expect(csv).not.toContain("Internal Notes");
  });

  it("R15-07: includes ROI summary section when roiSummary provided", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme",
      projectTitle: "AI Ops",
      currentStage: "pilot",
      engagementHealth: "green",
      deliverables,
      role: "client_sponsor",
      roiSummary: { roiPct: 145, paybackMonths: 7 },
    });
    expect(md).toContain("145%");
    expect(md).toContain("7 months");
  });

  it("R15-08: renders clear empty deliverables notice when none are visible to role", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme",
      projectTitle: "AI Ops",
      currentStage: "scoping",
      engagementHealth: "green",
      deliverables: [deliverables[0]!],
      role: "client_viewer",
    });
    expect(md).toContain("No deliverables published");
  });

  it("R15-09: emits CSV header row cleanly when zero deliverables match", () => {
    const csv = exportDeliverablesCsv([], "engagement_partner");
    const lines = csv.replace(/^\uFEFF/, "").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe("id,title,status,visibility,version,cited_evidence_count");
  });

  it("R15-10: quotes CSV cells containing commas cleanly per RFC 4180", () => {
    const comma: ConsultingDeliverableRecord[] = [{ id: "c1", title: "Phase 1, Phase 2 Plan", status: "client_shared", visibility: "client_visible", citedEvidenceCount: 2, version: 1 }];
    const csv = exportDeliverablesCsv(comma, "client_sponsor");
    expect(csv).toContain('"Phase 1, Phase 2 Plan"');
  });

  it("R15-11: includes critical RAID escalation callout in steering brief when provided", () => {
    const md = exportSteeringCommitteeBrief({
      clientName: "Acme",
      projectTitle: "AI Ops",
      currentStage: "pilot",
      engagementHealth: "red",
      deliverables,
      role: "engagement_partner",
      criticalRisks: ["Legacy ERP API delay"],
    });
    expect(md).toContain("Legacy ERP API delay");
  });
});
