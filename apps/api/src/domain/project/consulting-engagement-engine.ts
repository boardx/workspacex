export const CONSULTING_STAGES = [
  "scoping",
  "discovery",
  "blueprint",
  "pilot",
  "handover",
] as const;

export type ConsultingStageId = (typeof CONSULTING_STAGES)[number];

export type ConsultingViewId = "delivery" | "brain_evidence" | "deliverables" | "governance";

export type ConsultingCapabilityId =
  | "project_setup"
  | "org_brain"
  | "deep_research"
  | "survey"
  | "interview"
  | "transcription"
  | "whiteboard"
  | "agent_skill"
  | "deliverables";

export type ConsultingPlaybookId =
  | "ai_transformation"
  | "operating_model"
  | "product_discovery"
  | "gtm_growth";

export interface ConsultingDeliverableSummary {
  id: string;
  title: string;
  status: "draft" | "internal_qa" | "partner_approved" | "client_shared" | "client_signed_off";
}

export interface ConsultingEngagementSnapshot {
  projectId: string;
  orgId: string;
  clientName: string;
  objective: string;
  playbookId: ConsultingPlaybookId;
  currentStage: ConsultingStageId;
  orgBrainSynced: boolean;
  evidenceCountByCapability: Partial<Record<ConsultingCapabilityId, number>>;
  deliverables: ConsultingDeliverableSummary[];
  teamCount: number;
}

export interface ConsultingStageReadiness {
  stage: ConsultingStageId;
  readyToAdvance: boolean;
  metChecks: number;
  totalChecks: number;
  missingRequirements: string[];
  nextStage: ConsultingStageId | null;
}

export interface ConsultingNextBestAction {
  actionId: string;
  title: string;
  rationale: string;
  ctaLabel: string;
  capability: ConsultingCapabilityId;
  targetView: ConsultingViewId;
}

export interface ConsultingPlaybookStageSpec {
  stage: ConsultingStageId;
  label: string;
  estimatedWeeks: number;
  recommendedCapabilities: ConsultingCapabilityId[];
}

export interface ConsultingPlaybookInstance {
  playbookId: ConsultingPlaybookId;
  projectTitle: string;
  totalWeeks: number;
  stages: ConsultingPlaybookStageSpec[];
  defaultDeliverables: string[];
}

export interface ConsultingCapabilityHandoff {
  capability: ConsultingCapabilityId;
  route: string;
  contextPack: {
    orgId: string;
    projectId: string;
    stage: ConsultingStageId;
    promptSeed: string;
    orgBrainClaimIds: string[];
  };
}

/** Evaluates concrete, evidence-backed gate readiness for a consulting stage without fabricating percentages. */
export function evaluateConsultingStageReadiness(
  snapshot: ConsultingEngagementSnapshot,
  stage: ConsultingStageId,
): ConsultingStageReadiness {
  const idx = CONSULTING_STAGES.indexOf(stage);
  const nextStage = idx >= 0 && idx < CONSULTING_STAGES.length - 1 ? CONSULTING_STAGES[idx + 1]! : null;
  const missing: string[] = [];
  let metChecks = 0;
  let totalChecks = 0;

  switch (stage) {
    case "scoping": {
      totalChecks = 2;
      if (snapshot.objective.trim().length > 0) metChecks += 1;
      else missing.push("Define the engagement objective and measurable target.");
      if (snapshot.orgBrainSynced) metChecks += 1;
      else missing.push("Sync Org Brain baseline context for this client.");
      break;
    }
    case "discovery": {
      totalChecks = 1;
      const discoverySources: ConsultingCapabilityId[] = ["deep_research", "interview", "survey", "transcription"];
      const distinctActive = discoverySources.filter((cap) => (snapshot.evidenceCountByCapability[cap] ?? 0) > 0).length;
      if (distinctActive >= 2) metChecks += 1;
      else missing.push("Collect evidence from at least 2 distinct discovery capabilities (e.g., Deep Research + Interview/Survey).");
      break;
    }
    case "blueprint": {
      totalChecks = 1;
      const blueprintCount =
        (snapshot.evidenceCountByCapability.whiteboard ?? 0) +
        (snapshot.evidenceCountByCapability.agent_skill ?? 0);
      if (blueprintCount >= 1) metChecks += 1;
      else missing.push("Create at least 1 architecture whiteboard or AI Agent/Skill prototype.");
      break;
    }
    case "pilot": {
      totalChecks = 1;
      const hasPartnerApproved = snapshot.deliverables.some(
        (d) => d.status === "partner_approved" || d.status === "client_shared" || d.status === "client_signed_off",
      );
      if (hasPartnerApproved) metChecks += 1;
      else missing.push("Complete Partner QA approval on at least 1 pilot deliverable.");
      break;
    }
    case "handover": {
      totalChecks = 1;
      const hasClientSignoff = snapshot.deliverables.some((d) => d.status === "client_signed_off");
      if (hasClientSignoff) metChecks += 1;
      else missing.push("Obtain Client Executive Sign-Off on the final handover deliverable.");
      break;
    }
  }

  return {
    stage,
    readyToAdvance: missing.length === 0,
    metChecks,
    totalChecks,
    missingRequirements: missing,
    nextStage,
  };
}

/** Computes the single highest-leverage Next Best Action so consultants never face blank-canvas paralysis. */
export function computeNextBestAction(snapshot: ConsultingEngagementSnapshot): ConsultingNextBestAction {
  if (snapshot.currentStage === "scoping") {
    if (snapshot.objective.trim().length === 0) {
      return {
        actionId: "define_objective",
        title: "Define Engagement Objective & Scope",
        rationale: "Anchor all downstream research, Org Brain recall, and ROI targets to a clear consulting goal.",
        ctaLabel: "Set Objective",
        capability: "project_setup",
        targetView: "delivery",
      };
    }
    if (!snapshot.orgBrainSynced) {
      return {
        actionId: "sync_org_brain",
        title: "Sync Org Brain Baseline Context",
        rationale: "Pull existing client entities, past lessons, and domain claims from Org Brain before fieldwork.",
        ctaLabel: "Sync Org Brain",
        capability: "org_brain",
        targetView: "brain_evidence",
      };
    }
    return {
      actionId: "advance_to_discovery",
      title: "Advance to Research & Evidence Stage",
      rationale: "Scoping gates are complete. Begin multi-source discovery with Deep Research, Interviews, and Surveys.",
      ctaLabel: "Enter Discovery",
      capability: "deep_research",
      targetView: "delivery",
    };
  }

  if (snapshot.currentStage === "discovery") {
    const researchCount = snapshot.evidenceCountByCapability.deep_research ?? 0;
    const voiceCount =
      (snapshot.evidenceCountByCapability.interview ?? 0) +
      (snapshot.evidenceCountByCapability.survey ?? 0) +
      (snapshot.evidenceCountByCapability.transcription ?? 0);
    if (researchCount === 0) {
      return {
        actionId: "launch_deep_research",
        title: "Run Deep Research Industry & AI Benchmark",
        rationale: "Establish external market evidence and competitor AI benchmarks linked directly to this project.",
        ctaLabel: "Launch Deep Research",
        capability: "deep_research",
        targetView: "delivery",
      };
    }
    if (voiceCount === 0) {
      return {
        actionId: "launch_stakeholder_voice",
        title: "Capture Stakeholder Interviews or Survey",
        rationale: "Triangulate external research with primary stakeholder interviews, surveys, or live transcripts.",
        ctaLabel: "Start Interview",
        capability: "interview",
        targetView: "delivery",
      };
    }
    return {
      actionId: "advance_to_blueprint",
      title: "Advance to AI Blueprint & Architecture",
      rationale: "Multi-source evidence is collected. Synthesize findings into an AI transformation blueprint.",
      ctaLabel: "Enter Blueprint",
      capability: "whiteboard",
      targetView: "delivery",
    };
  }

  if (snapshot.currentStage === "blueprint") {
    const blueprintCount =
      (snapshot.evidenceCountByCapability.whiteboard ?? 0) +
      (snapshot.evidenceCountByCapability.agent_skill ?? 0);
    if (blueprintCount === 0) {
      return {
        actionId: "create_blueprint_canvas",
        title: "Co-Create AI Architecture Whiteboard & Agent Prototype",
        rationale: "Map target workflows on Canvas and prototype the first Digital Human / Skill workflow.",
        ctaLabel: "Open Whiteboard",
        capability: "whiteboard",
        targetView: "delivery",
      };
    }
    return {
      actionId: "advance_to_pilot",
      title: "Advance to Pilot & Validation",
      rationale: "Blueprint artifacts are ready. Launch pilot metrics tracking and draft the pilot report.",
      ctaLabel: "Enter Pilot",
      capability: "deliverables",
      targetView: "deliverables",
    };
  }

  if (snapshot.currentStage === "pilot") {
    const hasPartnerApproved = snapshot.deliverables.some(
      (d) => d.status === "partner_approved" || d.status === "client_shared" || d.status === "client_signed_off",
    );
    if (!hasPartnerApproved) {
      return {
        actionId: "submit_pilot_deliverable",
        title: "Submit Pilot Findings for Partner QA",
        rationale: "Every client-facing AI transformation deliverable must pass Partner QA before handover.",
        ctaLabel: "Review Deliverables",
        capability: "deliverables",
        targetView: "deliverables",
      };
    }
    return {
      actionId: "advance_to_handover",
      title: "Advance to Executive Delivery & Handover",
      rationale: "Partner QA passed. Prepare executive presentation and request client sign-off.",
      ctaLabel: "Enter Handover",
      capability: "deliverables",
      targetView: "deliverables",
    };
  }

  const hasClientSigned = snapshot.deliverables.some((d) => d.status === "client_signed_off");
  if (!hasClientSigned) {
    return {
      actionId: "request_client_signoff",
      title: "Request Client Executive Sign-Off",
      rationale: "Share the Partner-approved handover bundle with the Client Sponsor for formal acceptance.",
      ctaLabel: "Request Sign-Off",
      capability: "deliverables",
      targetView: "deliverables",
    };
  }

  return {
    actionId: "reflow_to_org_brain",
    title: "Reflow Validated Insights to Org Brain",
    rationale: "Promote PII-sanitized transformation playbooks and benchmarks into your firm's Org Brain.",
    ctaLabel: "Publish to Org Brain",
    capability: "org_brain",
    targetView: "brain_evidence",
  };
}

const PLAYBOOK_CATALOG: Record<
  ConsultingPlaybookId,
  { defaultTitle: string; stages: ConsultingPlaybookStageSpec[]; defaultDeliverables: string[] }
> = {
  ai_transformation: {
    defaultTitle: "AI Transformation Engagement",
    stages: [
      { stage: "scoping", label: "Scoping & Org Brain Baseline", estimatedWeeks: 1, recommendedCapabilities: ["org_brain", "project_setup"] },
      { stage: "discovery", label: "Research, Interviews & Diagnostic", estimatedWeeks: 2, recommendedCapabilities: ["deep_research", "interview", "survey", "transcription"] },
      { stage: "blueprint", label: "AI Architecture & Agent Prototype", estimatedWeeks: 2, recommendedCapabilities: ["whiteboard", "agent_skill"] },
      { stage: "pilot", label: "Pilot Validation & ROI Proof", estimatedWeeks: 2, recommendedCapabilities: ["agent_skill", "survey", "deliverables"] },
      { stage: "handover", label: "Executive Sign-Off & Org Brain Reflow", estimatedWeeks: 1, recommendedCapabilities: ["deliverables", "org_brain"] },
    ],
    defaultDeliverables: [
      "AI Readiness & Opportunity Diagnostic",
      "Target AI Architecture & Agent Blueprint",
      "Pilot ROI & Risk Validation Report",
      "Executive Steering Deck & Handover Kit",
    ],
  },
  operating_model: {
    defaultTitle: "Operating Model Redesign",
    stages: [
      { stage: "scoping", label: "Mandate & Org Baseline", estimatedWeeks: 1, recommendedCapabilities: ["org_brain", "project_setup"] },
      { stage: "discovery", label: "Role & Process Diagnostic", estimatedWeeks: 2, recommendedCapabilities: ["interview", "survey", "transcription"] },
      { stage: "blueprint", label: "Future Operating Model Canvas", estimatedWeeks: 2, recommendedCapabilities: ["whiteboard", "agent_skill"] },
      { stage: "pilot", label: "Transition Governance Pilot", estimatedWeeks: 2, recommendedCapabilities: ["deliverables"] },
      { stage: "handover", label: "Rollout Playbook & Sign-Off", estimatedWeeks: 1, recommendedCapabilities: ["deliverables", "org_brain"] },
    ],
    defaultDeliverables: [
      "Current-State Operating Diagnostic",
      "Future-State RACI & Governance Blueprint",
      "Change Management Roadmap",
      "Executive Handover Package",
    ],
  },
  product_discovery: {
    defaultTitle: "Product & UX Discovery",
    stages: [
      { stage: "scoping", label: "Problem Framing", estimatedWeeks: 1, recommendedCapabilities: ["org_brain", "project_setup"] },
      { stage: "discovery", label: "User Interviews & Quant Survey", estimatedWeeks: 2, recommendedCapabilities: ["interview", "survey", "deep_research"] },
      { stage: "blueprint", label: "Opportunity Tree & Prototype", estimatedWeeks: 1, recommendedCapabilities: ["whiteboard", "agent_skill"] },
      { stage: "pilot", label: "Usability & Demand Validation", estimatedWeeks: 1, recommendedCapabilities: ["survey", "deliverables"] },
      { stage: "handover", label: "PRD & Investment Case", estimatedWeeks: 1, recommendedCapabilities: ["deliverables", "org_brain"] },
    ],
    defaultDeliverables: [
      "User Research & Jobs-to-be-Done Synthesis",
      "Interactive Concept & Prototype Deck",
      "Demand Validation Report",
      "Executive Roadmap Recommendation",
    ],
  },
  gtm_growth: {
    defaultTitle: "GTM & Revenue Growth Strategy",
    stages: [
      { stage: "scoping", label: "Growth Mandate & Baseline", estimatedWeeks: 1, recommendedCapabilities: ["org_brain", "project_setup"] },
      { stage: "discovery", label: "Market & Win/Loss Research", estimatedWeeks: 2, recommendedCapabilities: ["deep_research", "interview", "survey"] },
      { stage: "blueprint", label: "ICP, Pricing & Channel Blueprint", estimatedWeeks: 2, recommendedCapabilities: ["whiteboard", "agent_skill"] },
      { stage: "pilot", label: "Channel Experimentation", estimatedWeeks: 2, recommendedCapabilities: ["deliverables"] },
      { stage: "handover", label: "GTM Launch Playbook", estimatedWeeks: 1, recommendedCapabilities: ["deliverables", "org_brain"] },
    ],
    defaultDeliverables: [
      "Market Sizing & Competitive Intelligence",
      "ICP & Packaging Strategy",
      "Pilot Conversion & CAC Analysis",
      "Board-Ready GTM Playbook",
    ],
  },
};

/** Instantiates a deep-cloned consulting methodology playbook with stable default title fallback. */
export function instantiateConsultingPlaybook(
  playbookId: ConsultingPlaybookId,
  projectTitle: string,
): ConsultingPlaybookInstance {
  const effectiveId: ConsultingPlaybookId =
    playbookId in PLAYBOOK_CATALOG ? playbookId : "ai_transformation";
  const tpl = PLAYBOOK_CATALOG[effectiveId];
  const cleanTitle = projectTitle.trim() || tpl.defaultTitle;
  const stages = tpl.stages.map((s) => ({
    ...s,
    recommendedCapabilities: [...s.recommendedCapabilities],
  }));
  const totalWeeks = stages.reduce((acc, s) => acc + s.estimatedWeeks, 0);

  return {
    playbookId: effectiveId,
    projectTitle: cleanTitle,
    totalWeeks,
    stages,
    defaultDeliverables: [...tpl.defaultDeliverables],
  };
}

const CANONICAL_VIEWS = new Set<ConsultingViewId>([
  "delivery",
  "brain_evidence",
  "deliverables",
  "governance",
]);

const LEGACY_TAB_MAP: Record<string, ConsultingViewId> = {
  overview: "delivery",
  "general-overview": "delivery",
  prep: "delivery",
  live: "delivery",
  brain: "brain_evidence",
  research: "brain_evidence",
  results: "deliverables",
  todo: "governance",
  settings: "governance",
  members: "governance",
};

/** Resolves redesigned 4-view IA route while transparently redirecting legacy 10-tab bookmarks. */
export function resolveConsultingViewRoute(
  rawTab?: string,
): { view: ConsultingViewId; redirectedFrom?: string } {
  const normalized = rawTab?.trim().toLowerCase() ?? "";
  if (CANONICAL_VIEWS.has(normalized as ConsultingViewId)) {
    return { view: normalized as ConsultingViewId };
  }
  const mapped = LEGACY_TAB_MAP[normalized];
  if (mapped) {
    return { view: mapped, redirectedFrom: normalized };
  }
  return { view: "delivery" };
}

/** Builds a context-preserving WorkspaceX capability launch envelope with capped Org Brain claim IDs. */
export function buildCapabilityHandoffEnvelope(
  capability: ConsultingCapabilityId,
  ctx: {
    projectId: string;
    orgId: string;
    stage: ConsultingStageId;
    objective: string;
    orgBrainClaimIds: readonly string[];
  },
): ConsultingCapabilityHandoff {
  const params = new URLSearchParams();
  let basePath = `/projects/${encodeURIComponent(ctx.projectId)}`;

  switch (capability) {
    case "deep_research":
      basePath = "/studio/research";
      params.set("projectId", ctx.projectId);
      params.set("stage", ctx.stage);
      break;
    case "survey":
      basePath = "/studio/survey";
      params.set("create", "1");
      params.set("projectId", ctx.projectId);
      params.set("stage", ctx.stage);
      break;
    case "interview":
      basePath = "/studio/interview";
      params.set("projectId", ctx.projectId);
      params.set("stage", ctx.stage);
      break;
    case "transcription":
      basePath = "/studio/recording";
      params.set("projectId", ctx.projectId);
      params.set("stage", ctx.stage);
      break;
    case "whiteboard":
      params.set("view", "delivery");
      params.set("launch", "whiteboard");
      params.set("stage", ctx.stage);
      break;
    case "agent_skill":
      basePath = "/agents";
      params.set("projectId", ctx.projectId);
      params.set("stage", ctx.stage);
      break;
    case "org_brain":
      params.set("view", "brain_evidence");
      break;
    case "deliverables":
      params.set("view", "deliverables");
      break;
    case "project_setup":
      params.set("view", "delivery");
      params.set("setup", "1");
      break;
  }

  const query = params.toString();
  const route = query ? `${basePath}?${query}` : basePath;
  const cappedClaims = ctx.orgBrainClaimIds.slice(0, 20);
  const promptSeed = `[Stage: ${ctx.stage}] ${ctx.objective.trim()}`.trim();

  return {
    capability,
    route,
    contextPack: {
      orgId: ctx.orgId,
      projectId: ctx.projectId,
      stage: ctx.stage,
      promptSeed,
      orgBrainClaimIds: cappedClaims,
    },
  };
}
