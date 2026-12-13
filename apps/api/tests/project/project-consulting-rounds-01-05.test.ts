import { describe, expect, it } from "vitest";
import {
  CONSULTING_STAGES,
  evaluateConsultingStageReadiness,
  computeNextBestAction,
  instantiateConsultingPlaybook,
  resolveConsultingViewRoute,
  buildCapabilityHandoffEnvelope,
  type ConsultingEngagementSnapshot,
} from "../../src/domain/project/consulting-engagement-engine";

const emptyEngagement: ConsultingEngagementSnapshot = {
  projectId: "proj-1",
  orgId: "org-consulting-1",
  clientName: "Acme Manufacturing",
  objective: "",
  playbookId: "ai_transformation",
  currentStage: "scoping",
  orgBrainSynced: false,
  evidenceCountByCapability: {},
  deliverables: [],
  teamCount: 1,
};

describe("Round 1 (11 issues): 5-Stage AI Transformation Lifecycle & Evidence-Backed Gate Readiness", () => {
  it("R01-01: defines exact ordered 5-stage consulting delivery spine", () => {
    expect(CONSULTING_STAGES).toEqual(["scoping", "discovery", "blueprint", "pilot", "handover"]);
  });

  it("R01-02: blocks scoping -> discovery advancement when objective is blank", () => {
    const res = evaluateConsultingStageReadiness(emptyEngagement, "scoping");
    expect(res.readyToAdvance).toBe(false);
    expect(res.missingRequirements.some((m) => m.includes("objective"))).toBe(true);
  });

  it("R01-03: marks scoping ready once objective is defined and Org Brain context synced", () => {
    const res = evaluateConsultingStageReadiness({ ...emptyEngagement, objective: "Reduce ops cycle time 30% via AI agents", orgBrainSynced: true }, "scoping");
    expect(res.readyToAdvance).toBe(true);
    expect(res.missingRequirements).toHaveLength(0);
  });

  it("R01-04: requires at least 2 distinct evidence sources (e.g., research + interview/survey) to exit discovery", () => {
    const oneSource = evaluateConsultingStageReadiness({ ...emptyEngagement, objective: "Goal", orgBrainSynced: true, evidenceCountByCapability: { deep_research: 3 } }, "discovery");
    expect(oneSource.readyToAdvance).toBe(false);
    const twoSources = evaluateConsultingStageReadiness({ ...emptyEngagement, objective: "Goal", orgBrainSynced: true, evidenceCountByCapability: { deep_research: 2, interview: 1 } }, "discovery");
    expect(twoSources.readyToAdvance).toBe(true);
  });

  it("R01-05: requires at least 1 blueprint artifact (whiteboard or agent_skill) to exit blueprint stage", () => {
    const none = evaluateConsultingStageReadiness({ ...emptyEngagement, currentStage: "blueprint" }, "blueprint");
    expect(none.readyToAdvance).toBe(false);
    const ready = evaluateConsultingStageReadiness({ ...emptyEngagement, currentStage: "blueprint", evidenceCountByCapability: { whiteboard: 1 } }, "blueprint");
    expect(ready.readyToAdvance).toBe(true);
  });

  it("R01-06: requires at least 1 partner-approved deliverable to exit pilot stage", () => {
    const draftOnly = evaluateConsultingStageReadiness({ ...emptyEngagement, deliverables: [{ id: "d1", title: "Pilot Report", status: "draft" }] }, "pilot");
    expect(draftOnly.readyToAdvance).toBe(false);
    const approved = evaluateConsultingStageReadiness({ ...emptyEngagement, deliverables: [{ id: "d1", title: "Pilot Report", status: "partner_approved" }] }, "pilot");
    expect(approved.readyToAdvance).toBe(true);
  });

  it("R01-07: requires client_signed_off deliverable to complete handover stage", () => {
    const notSigned = evaluateConsultingStageReadiness({ ...emptyEngagement, deliverables: [{ id: "d1", title: "Final Deck", status: "partner_approved" }] }, "handover");
    expect(notSigned.readyToAdvance).toBe(false);
    const signed = evaluateConsultingStageReadiness({ ...emptyEngagement, deliverables: [{ id: "d1", title: "Final Deck", status: "client_signed_off" }] }, "handover");
    expect(signed.readyToAdvance).toBe(true);
  });

  it("R01-08: never fabricates fake percentage progress — reports exact metCount / totalChecks", () => {
    const res = evaluateConsultingStageReadiness(emptyEngagement, "scoping");
    expect(res.metChecks).toBe(0);
    expect(res.totalChecks).toBe(2);
  });

  it("R01-09: computes nextStage cleanly for stages 1..4 and null for final handover", () => {
    expect(evaluateConsultingStageReadiness(emptyEngagement, "scoping").nextStage).toBe("discovery");
    expect(evaluateConsultingStageReadiness(emptyEngagement, "handover").nextStage).toBeNull();
  });

  it("R01-10: counts survey and transcription as valid discovery evidence capabilities", () => {
    const res = evaluateConsultingStageReadiness({ ...emptyEngagement, evidenceCountByCapability: { survey: 1, transcription: 2 } }, "discovery");
    expect(res.readyToAdvance).toBe(true);
  });

  it("R01-11: treats whitespace-only objective as missing", () => {
    const res = evaluateConsultingStageReadiness({ ...emptyEngagement, objective: "   ", orgBrainSynced: true }, "scoping");
    expect(res.readyToAdvance).toBe(false);
  });
});

describe("Round 2 (11 issues): Zero-Confusion 'Next Best Action' Onboarding Engine", () => {
  it("R02-01: guides brand-new project to define engagement objective first", () => {
    const nba = computeNextBestAction(emptyEngagement);
    expect(nba.actionId).toBe("define_objective");
    expect(nba.capability).toBe("project_setup");
  });

  it("R02-02: recommends syncing Org Brain baseline immediately after objective is set", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, objective: "AI Customer Support Transformation" });
    expect(nba.actionId).toBe("sync_org_brain");
    expect(nba.capability).toBe("org_brain");
  });

  it("R02-03: recommends advancing to discovery once scoping gates are met", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, objective: "AI Ops", orgBrainSynced: true });
    expect(nba.actionId).toBe("advance_to_discovery");
  });

  it("R02-04: recommends launching Deep Research when in discovery with zero evidence", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, currentStage: "discovery", objective: "AI Ops", orgBrainSynced: true });
    expect(nba.actionId).toBe("launch_deep_research");
    expect(nba.capability).toBe("deep_research");
  });

  it("R02-05: recommends Stakeholder Interview or Survey when only Deep Research exists in discovery", () => {
    const nba = computeNextBestAction({
      ...emptyEngagement, currentStage: "discovery", objective: "AI Ops", orgBrainSynced: true,
      evidenceCountByCapability: { deep_research: 2 },
    });
    expect(nba.actionId).toBe("launch_stakeholder_voice");
    expect(nba.capability).toBe("interview");
  });

  it("R02-06: recommends Co-Creating Architecture Whiteboard when entering blueprint stage", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, currentStage: "blueprint", objective: "AI Ops", orgBrainSynced: true });
    expect(nba.actionId).toBe("create_blueprint_canvas");
    expect(nba.capability).toBe("whiteboard");
  });

  it("R02-07: recommends submitting pilot report for Partner QA in pilot stage", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, currentStage: "pilot", objective: "AI Ops", orgBrainSynced: true });
    expect(nba.actionId).toBe("submit_pilot_deliverable");
    expect(nba.capability).toBe("deliverables");
  });

  it("R02-08: recommends requesting Client Executive Sign-Off in handover stage", () => {
    const nba = computeNextBestAction({
      ...emptyEngagement, currentStage: "handover", objective: "AI Ops", orgBrainSynced: true,
      deliverables: [{ id: "d1", title: "Exec Deck", status: "partner_approved" }],
    });
    expect(nba.actionId).toBe("request_client_signoff");
  });

  it("R02-09: recommends Org Brain Knowledge Reflow once handover is signed off", () => {
    const nba = computeNextBestAction({
      ...emptyEngagement, currentStage: "handover", objective: "AI Ops", orgBrainSynced: true,
      deliverables: [{ id: "d1", title: "Exec Deck", status: "client_signed_off" }],
    });
    expect(nba.actionId).toBe("reflow_to_org_brain");
    expect(nba.capability).toBe("org_brain");
  });

  it("R02-10: always returns non-empty title, rationale, and CTA label for zero-ambiguity UX", () => {
    const nba = computeNextBestAction(emptyEngagement);
    expect(nba.title.length).toBeGreaterThan(5);
    expect(nba.rationale.length).toBeGreaterThan(10);
    expect(nba.ctaLabel.length).toBeGreaterThan(2);
  });

  it("R02-11: includes targetView matching the 4-view redesigned IA", () => {
    const nba = computeNextBestAction({ ...emptyEngagement, objective: "AI Ops", orgBrainSynced: false });
    expect(["delivery", "brain_evidence", "deliverables", "governance"]).toContain(nba.targetView);
  });
});

describe("Round 3 (11 issues): Consulting Methodology Playbook Templates", () => {
  it("R03-01: instantiates AI Transformation playbook with 5 stages & recommended capabilities", () => {
    const pb = instantiateConsultingPlaybook("ai_transformation", "Acme AI 2026");
    expect(pb.playbookId).toBe("ai_transformation");
    expect(pb.stages).toHaveLength(5);
    expect(pb.defaultDeliverables.length).toBeGreaterThanOrEqual(4);
  });

  it("R03-02: instantiates Operating Model Redesign playbook", () => {
    const pb = instantiateConsultingPlaybook("operating_model", "Org Redesign");
    expect(pb.playbookId).toBe("operating_model");
    expect(pb.stages).toHaveLength(5);
  });

  it("R03-03: instantiates Product & UX Discovery playbook", () => {
    const pb = instantiateConsultingPlaybook("product_discovery", "NextGen App");
    expect(pb.playbookId).toBe("product_discovery");
    expect(pb.stages[1]!.recommendedCapabilities).toContain("survey");
  });

  it("R03-04: instantiates GTM & Revenue Growth playbook", () => {
    const pb = instantiateConsultingPlaybook("gtm_growth", "APAC Expansion");
    expect(pb.playbookId).toBe("gtm_growth");
    expect(pb.stages[1]!.recommendedCapabilities).toContain("deep_research");
  });

  it("R03-05: returns deep-cloned objects so mutating one instance never corrupts future templates", () => {
    const a = instantiateConsultingPlaybook("ai_transformation", "Client A");
    a.defaultDeliverables.push("MUTATED");
    const b = instantiateConsultingPlaybook("ai_transformation", "Client B");
    expect(b.defaultDeliverables).not.toContain("MUTATED");
  });

  it("R03-06: falls back to ai_transformation playbook for unknown template IDs", () => {
    const pb = instantiateConsultingPlaybook("non_existent_id" as never, "Fallback");
    expect(pb.playbookId).toBe("ai_transformation");
  });

  it("R03-07: applies stable default title when user omits project name", () => {
    const pb = instantiateConsultingPlaybook("ai_transformation", "   ");
    expect(pb.projectTitle).toBe("AI Transformation Engagement");
  });

  it("R03-08: includes Org Brain baseline step in stage 1 of every playbook", () => {
    for (const id of ["ai_transformation", "operating_model", "product_discovery", "gtm_growth"] as const) {
      const pb = instantiateConsultingPlaybook(id, "Test");
      expect(pb.stages[0]!.recommendedCapabilities).toContain("org_brain");
    }
  });

  it("R03-09: binds Agent/Skill prototyping capability to blueprint or pilot stages", () => {
    const pb = instantiateConsultingPlaybook("ai_transformation", "Test");
    expect(pb.stages[2]!.recommendedCapabilities).toContain("agent_skill");
  });

  it("R03-10: assigns estimated duration weeks per stage summing to totalWeeks", () => {
    const pb = instantiateConsultingPlaybook("ai_transformation", "Test");
    const sum = pb.stages.reduce((acc, s) => acc + s.estimatedWeeks, 0);
    expect(sum).toBe(pb.totalWeeks);
    expect(pb.totalWeeks).toBeGreaterThanOrEqual(4);
  });

  it("R03-11: supports CJK project names cleanly without truncation corruption", () => {
    const pb = instantiateConsultingPlaybook("ai_transformation", "华东制造集团 AI 转型咨询一期");
    expect(pb.projectTitle).toBe("华东制造集团 AI 转型咨询一期");
  });
});

describe("Round 4 (11 issues): 4-View Information Architecture Router & Legacy 10-Tab Redirects", () => {
  it("R04-01: resolves primary views directly ('delivery', 'brain_evidence', 'deliverables', 'governance')", () => {
    expect(resolveConsultingViewRoute("delivery").view).toBe("delivery");
    expect(resolveConsultingViewRoute("brain_evidence").view).toBe("brain_evidence");
    expect(resolveConsultingViewRoute("deliverables").view).toBe("deliverables");
    expect(resolveConsultingViewRoute("governance").view).toBe("governance");
  });

  it("R04-02: maps legacy 'overview' and 'general-overview' tabs to 'delivery'", () => {
    expect(resolveConsultingViewRoute("overview")).toEqual({ view: "delivery", redirectedFrom: "overview" });
    expect(resolveConsultingViewRoute("general-overview")).toEqual({ view: "delivery", redirectedFrom: "general-overview" });
  });

  it("R04-03: maps legacy 'prep' and 'live' tabs to 'delivery'", () => {
    expect(resolveConsultingViewRoute("prep").view).toBe("delivery");
    expect(resolveConsultingViewRoute("live").view).toBe("delivery");
  });

  it("R04-04: maps legacy 'brain' and 'research' tabs to 'brain_evidence'", () => {
    expect(resolveConsultingViewRoute("brain").view).toBe("brain_evidence");
    expect(resolveConsultingViewRoute("research").view).toBe("brain_evidence");
  });

  it("R04-05: maps legacy 'results' tab to 'deliverables'", () => {
    expect(resolveConsultingViewRoute("results").view).toBe("deliverables");
  });

  it("R04-06: maps legacy 'todo' and 'settings' and 'members' tabs to 'governance'", () => {
    expect(resolveConsultingViewRoute("todo").view).toBe("governance");
    expect(resolveConsultingViewRoute("settings").view).toBe("governance");
    expect(resolveConsultingViewRoute("members").view).toBe("governance");
  });

  it("R04-07: defaults empty or undefined tab parameter to 'delivery'", () => {
    expect(resolveConsultingViewRoute(undefined).view).toBe("delivery");
    expect(resolveConsultingViewRoute("").view).toBe("delivery");
  });

  it("R04-08: defaults unknown garbage tab parameter safely to 'delivery'", () => {
    expect(resolveConsultingViewRoute("../../etc/passwd").view).toBe("delivery");
  });

  it("R04-09: handles case-insensitive tab slugs cleanly", () => {
    expect(resolveConsultingViewRoute("BRAIN").view).toBe("brain_evidence");
  });

  it("R04-10: omits redirectedFrom when already on a canonical 4-view slug", () => {
    expect(resolveConsultingViewRoute("deliverables").redirectedFrom).toBeUndefined();
  });

  it("R04-11: trims whitespace around legacy tab parameter", () => {
    expect(resolveConsultingViewRoute("  results  ").view).toBe("deliverables");
  });
});

describe("Round 5 (11 issues): Cross-Capability Launcher & Context Handoff Envelope", () => {
  const baseCtx = { projectId: "proj-42", orgId: "org-1", stage: "discovery" as const, objective: "Automate supply chain forecasting", orgBrainClaimIds: ["c1", "c2"] };

  it("R05-01: builds Deep Research handoff route with projectId & stage query params", () => {
    const env = buildCapabilityHandoffEnvelope("deep_research", baseCtx);
    expect(env.route).toContain("/studio/research");
    expect(env.route).toContain("projectId=proj-42");
    expect(env.route).toContain("stage=discovery");
  });

  it("R05-02: builds Survey launcher route matching mod-survey contract (/studio/survey?create=1&projectId=...)", () => {
    const env = buildCapabilityHandoffEnvelope("survey", baseCtx);
    expect(env.route).toContain("/studio/survey?create=1&projectId=proj-42");
  });

  it("R05-03: builds User Interview launcher route with project context", () => {
    const env = buildCapabilityHandoffEnvelope("interview", baseCtx);
    expect(env.route).toContain("/studio/interview");
    expect(env.route).toContain("projectId=proj-42");
  });

  it("R05-04: builds Realtime Transcription launcher route", () => {
    const env = buildCapabilityHandoffEnvelope("transcription", baseCtx);
    expect(env.route).toContain("/studio/recording");
  });

  it("R05-05: builds Whiteboard/Canvas launcher route for architecture co-creation", () => {
    const env = buildCapabilityHandoffEnvelope("whiteboard", baseCtx);
    expect(env.route).toContain("/projects/proj-42");
    expect(env.capability).toBe("whiteboard");
  });

  it("R05-06: builds Agent/Skill Studio launcher route for AI workflow prototyping", () => {
    const env = buildCapabilityHandoffEnvelope("agent_skill", baseCtx);
    expect(env.route).toContain("/agents");
  });

  it("R05-07: embeds deterministic Org Brain context packet IDs into handoff payload", () => {
    const env = buildCapabilityHandoffEnvelope("deep_research", baseCtx);
    expect(env.contextPack.orgBrainClaimIds).toEqual(["c1", "c2"]);
    expect(env.contextPack.orgId).toBe("org-1");
  });

  it("R05-08: URL-encodes special characters in projectId safely", () => {
    const env = buildCapabilityHandoffEnvelope("survey", { ...baseCtx, projectId: "proj/a b" });
    expect(env.route).toContain("projectId=proj%2Fa+b");
  });

  it("R05-09: caps orgBrainClaimIds in handoff packet to 20 to keep context lean", () => {
    const many = Array.from({ length: 35 }, (_, i) => `c-${i}`);
    const env = buildCapabilityHandoffEnvelope("deep_research", { ...baseCtx, orgBrainClaimIds: many });
    expect(env.contextPack.orgBrainClaimIds).toHaveLength(20);
  });

  it("R05-10: generates prefilled prompt seed combining objective and stage", () => {
    const env = buildCapabilityHandoffEnvelope("deep_research", baseCtx);
    expect(env.contextPack.promptSeed).toContain("Automate supply chain forecasting");
  });

  it("R05-11: builds Org Brain Knowledge Graph drawer route cleanly", () => {
    const env = buildCapabilityHandoffEnvelope("org_brain", baseCtx);
    expect(env.route).toContain("/projects/proj-42?view=brain_evidence");
  });
});
