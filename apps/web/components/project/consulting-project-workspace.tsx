"use client";

import React, { useMemo, useState } from "react";

export type ConsultingStageKey = "scoping" | "discovery" | "blueprint" | "pilot" | "handover";
export type ConsultingViewKey = "delivery" | "brain_evidence" | "deliverables" | "governance";
export type ConsultingMemberRole =
  | "engagement_partner"
  | "lead_consultant"
  | "analyst"
  | "client_sponsor"
  | "client_viewer";

export type WorkspaceCapabilityKey =
  | "deep_research"
  | "survey"
  | "interview"
  | "transcription"
  | "whiteboard"
  | "agent_skill";

export interface ConsultingDeliverableViewItem {
  id: string;
  title: string;
  status: "draft" | "internal_qa" | "partner_approved" | "client_shared" | "client_signed_off";
  visibility: "internal_only" | "client_visible";
  citedEvidenceCount: number;
  version: number;
}

export interface ConsultingWorkspaceData {
  projectId: string;
  orgId: string;
  title: string;
  clientName: string;
  objective: string;
  currentStage: ConsultingStageKey;
  orgBrainSynced: boolean;
  orgBrainClaimCount: number;
  contradictionCount: number;
  staleEvidenceCount: number;
  evidenceCountByCapability: Partial<Record<WorkspaceCapabilityKey, number>>;
  deliverables: ConsultingDeliverableViewItem[];
  roiSummary?: { roiPct: number; paybackMonths: number | null };
  engagementHealth: "green" | "amber" | "red";
  openCriticalRisks: number;
}

export interface PortfolioArtifactItem {
  id: string;
  orgId: string;
  projectId: string;
  capability: WorkspaceCapabilityKey;
  title: string;
  clientVisible: boolean;
  citedCount: number;
}

const STAGES: Array<{ id: ConsultingStageKey; label: string }> = [
  { id: "scoping", label: "1. Scoping" },
  { id: "discovery", label: "2. Discovery" },
  { id: "blueprint", label: "3. Blueprint" },
  { id: "pilot", label: "4. Pilot" },
  { id: "handover", label: "5. Handover" },
];

const VIEWS: Array<{ id: ConsultingViewKey; label: string }> = [
  { id: "delivery", label: "Delivery Hub" },
  { id: "brain_evidence", label: "Org Brain & Evidence" },
  { id: "deliverables", label: "Deliverables & Sign-Off" },
  { id: "governance", label: "Team & Governance" },
];

const CAPABILITIES: Array<{ id: WorkspaceCapabilityKey; label: string; desc: string }> = [
  { id: "deep_research", label: "Deep Research", desc: "Market & AI benchmark synthesis" },
  { id: "survey", label: "Survey", desc: "Quantitative org readiness diagnostic" },
  { id: "interview", label: "User Interview", desc: "Executive & frontline stakeholder voice" },
  { id: "transcription", label: "Realtime Transcription", desc: "Capture live workshops & meetings" },
  { id: "whiteboard", label: "Whiteboard", desc: "Co-create target AI architecture" },
  { id: "agent_skill", label: "Agent & Skills", desc: "Prototype Digital Humans & workflows" },
];

function isInternalRole(role: ConsultingMemberRole): boolean {
  return role === "engagement_partner" || role === "lead_consultant" || role === "analyst";
}

function computeStageGate(data: ConsultingWorkspaceData): {
  met: number;
  total: number;
  ready: boolean;
  nextStage: ConsultingStageKey | null;
} {
  const idx = STAGES.findIndex((s) => s.id === data.currentStage);
  const nextStage = idx >= 0 && idx < STAGES.length - 1 ? STAGES[idx + 1]!.id : null;

  if (data.currentStage === "scoping") {
    const met = (data.objective.trim().length > 0 ? 1 : 0) + (data.orgBrainSynced ? 1 : 0);
    return { met, total: 2, ready: met === 2, nextStage };
  }
  if (data.currentStage === "discovery") {
    const active = (["deep_research", "survey", "interview", "transcription"] as const).filter(
      (k) => (data.evidenceCountByCapability[k] ?? 0) > 0,
    ).length;
    const met = Math.min(2, active);
    return { met, total: 2, ready: active >= 2, nextStage };
  }
  if (data.currentStage === "blueprint") {
    const count = (data.evidenceCountByCapability.whiteboard ?? 0) + (data.evidenceCountByCapability.agent_skill ?? 0);
    return { met: count >= 1 ? 1 : 0, total: 1, ready: count >= 1, nextStage };
  }
  if (data.currentStage === "pilot") {
    const approved = data.deliverables.some(
      (d) => d.status === "partner_approved" || d.status === "client_shared" || d.status === "client_signed_off",
    );
    return { met: approved ? 1 : 0, total: 1, ready: approved, nextStage };
  }
  const signed = data.deliverables.some((d) => d.status === "client_signed_off");
  return { met: signed ? 1 : 0, total: 1, ready: signed, nextStage: null };
}

function computeUiNextBestAction(data: ConsultingWorkspaceData): {
  title: string;
  rationale: string;
  ctaLabel: string;
  kind: "setup_objective" | "sync_org_brain" | "launch_deep_research" | "launch_whiteboard" | "open_deliverables" | "reflow";
} {
  if (data.currentStage === "scoping") {
    if (data.objective.trim().length === 0) {
      return {
        title: "Define Engagement Objective & Scope",
        rationale: "Set a clear AI transformation target so every downstream capability and Org Brain query stays aligned.",
        ctaLabel: "Set Objective",
        kind: "setup_objective",
      };
    }
    if (!data.orgBrainSynced) {
      return {
        title: "Sync Org Brain Baseline Context",
        rationale: "Recall prior firm benchmarks, client entities, and verified claims from Org Brain before fieldwork.",
        ctaLabel: "Sync Org Brain",
        kind: "sync_org_brain",
      };
    }
  }
  if (data.currentStage === "discovery" && (data.evidenceCountByCapability.deep_research ?? 0) === 0) {
    return {
      title: "Run Deep Research AI Benchmark",
      rationale: "Build external market evidence linked directly to this engagement's evidence chain.",
      ctaLabel: "Launch Deep Research",
      kind: "launch_deep_research",
    };
  }
  if (data.currentStage === "blueprint") {
    return {
      title: "Co-Create Target AI Architecture Whiteboard",
      rationale: "Translate discovery findings into an executable blueprint and prototype your first AI Agent.",
      ctaLabel: "Open Whiteboard",
      kind: "launch_whiteboard",
    };
  }
  if (data.currentStage === "handover" && data.deliverables.some((d) => d.status === "client_signed_off")) {
    return {
      title: "Reflow Validated Insights to Org Brain",
      rationale: "Publish PII-sanitized transformation learnings back to your consulting firm's Org Brain.",
      ctaLabel: "Publish to Org Brain",
      kind: "reflow",
    };
  }
  return {
    title: "Review Deliverables & Approval Gates",
    rationale: "Track Partner QA and Client Executive Sign-Off on evidence-backed consulting deliverables.",
    ctaLabel: "Open Deliverables",
    kind: "open_deliverables",
  };
}

export interface ConsultingProjectWorkspaceProps {
  data: ConsultingWorkspaceData;
  role: ConsultingMemberRole;
  initialView?: ConsultingViewKey;
  onLaunchCapability: (capability: WorkspaceCapabilityKey) => void;
  onSaveObjective?: (objective: string) => void;
  onSyncOrgBrain?: () => void;
  onReflowOrgBrain?: () => void;
  onAdvanceStage?: (nextStage: ConsultingStageKey) => void;
  onDeliverableAction?: (deliverableId: string, nextStatus: "partner_approved" | "client_signed_off") => void;
  onExportSteeringBrief?: () => void;
}

/** Redesigned 4-View, 5-Stage AI Transformation Consulting Project Workspace. */
export function ConsultingProjectWorkspace(props: ConsultingProjectWorkspaceProps) {
  const [activeView, setActiveView] = useState<ConsultingViewKey>(props.initialView ?? "delivery");
  const [objectiveDraft, setObjectiveDraft] = useState(props.data.objective);

  const internal = isInternalRole(props.role);
  const gate = useMemo(() => computeStageGate(props.data), [props.data]);
  const nba = useMemo(() => computeUiNextBestAction(props.data), [props.data]);

  const visibleDeliverables = useMemo(() => {
    if (internal) return props.data.deliverables;
    return props.data.deliverables.filter(
      (d) =>
        d.visibility === "client_visible" &&
        (d.status === "client_shared" || d.status === "client_signed_off"),
    );
  }, [internal, props.data.deliverables]);

  const totalEvidence = useMemo(
    () => Object.values(props.data.evidenceCountByCapability).reduce((acc, v) => acc + (v ?? 0), 0),
    [props.data.evidenceCountByCapability],
  );

  function handleNbaClick() {
    if (nba.kind === "sync_org_brain") props.onSyncOrgBrain?.();
    else if (nba.kind === "launch_deep_research") props.onLaunchCapability("deep_research");
    else if (nba.kind === "launch_whiteboard") props.onLaunchCapability("whiteboard");
    else if (nba.kind === "reflow") props.onReflowOrgBrain?.();
    else if (nba.kind === "open_deliverables") setActiveView("deliverables");
  }

  return (
    <div className="space-y-6 text-foreground">
      <header className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Client: {props.data.clientName}
            </p>
            <h1 className="text-xl font-semibold tracking-tight">{props.data.title}</h1>
          </div>
          <div className="flex items-center gap-3">
            <span data-testid="stage-gate-count" className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Stage Gates: {gate.met} / {gate.total}
            </span>
            {internal && gate.nextStage && props.onAdvanceStage && (
              <button
                type="button"
                disabled={!gate.ready}
                onClick={() => props.onAdvanceStage?.(gate.nextStage!)}
                className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground"
              >
                Advance to {gate.nextStage}
              </button>
            )}
          </div>
        </div>

        <ol className="grid grid-cols-5 gap-2" aria-label="Consulting delivery stages">
          {STAGES.map((st) => {
            const isCurrent = st.id === props.data.currentStage;
            return (
              <li
                key={st.id}
                data-testid={`stage-${st.id}`}
                aria-current={isCurrent ? "step" : undefined}
                className={`rounded-md border px-3 py-2 text-xs font-medium ${
                  isCurrent ? "border-primary bg-muted text-foreground" : "border-border bg-background text-muted-foreground"
                }`}
              >
                {st.label}
              </li>
            );
          })}
        </ol>

        <nav role="tablist" aria-label="Project workspace views" className="flex flex-wrap gap-2 border-t border-border pt-3">
          {VIEWS.map((v) => {
            const selected = activeView === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveView(v.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </nav>
      </header>

      {activeView === "delivery" && (
        <section data-testid="view-delivery" className="space-y-4">
          <div data-testid="nba-card" className="rounded-xl border border-border bg-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Next Best Action</p>
            <h2 className="mt-1 text-base font-semibold">{nba.title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{nba.rationale}</p>

            {internal && props.data.objective.trim().length === 0 && props.onSaveObjective && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  aria-label="Engagement objective"
                  type="text"
                  value={objectiveDraft}
                  onChange={(e) => setObjectiveDraft(e.target.value)}
                  placeholder="e.g., Reduce L1 ops cycle time by 30% with AI agents"
                  className="min-w-[260px] flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                />
                <button
                  type="button"
                  disabled={objectiveDraft.trim().length === 0}
                  onClick={() => props.onSaveObjective?.(objectiveDraft.trim())}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground"
                >
                  Save Objective
                </button>
              </div>
            )}

            <div className="mt-3">
              <button
                type="button"
                data-testid="nba-cta"
                onClick={handleNbaClick}
                className="rounded-md bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                {nba.ctaLabel}
              </button>
            </div>
          </div>

          {internal && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Integrated WorkspaceX Capabilities</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CAPABILITIES.map((cap) => {
                  const count = props.data.evidenceCountByCapability[cap.id] ?? 0;
                  return (
                    <button
                      key={cap.id}
                      type="button"
                      data-testid={`launch-${cap.id}`}
                      onClick={() => props.onLaunchCapability(cap.id)}
                      className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-muted"
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="text-sm font-medium">{cap.label}</span>
                        <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">{count}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">{cap.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {activeView === "brain_evidence" && (
        <section data-testid="view-brain-evidence" className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Org Brain & Multi-Source Evidence</h2>
              <p className="text-xs text-muted-foreground">
                Every consulting recommendation is citation-grounded against verified project evidence and Org Brain claims.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {props.data.orgBrainSynced ? (
                <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-success">
                  Org Brain Synced
                </span>
              ) : (
                internal && props.onSyncOrgBrain && (
                  <button
                    type="button"
                    onClick={props.onSyncOrgBrain}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    Sync Org Brain
                  </button>
                )
              )}
              {internal && props.onReflowOrgBrain && (
                <button
                  type="button"
                  onClick={props.onReflowOrgBrain}
                  className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Publish Sanitized Insights to Org Brain
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Org Brain Claims</p>
              <strong data-testid="org-brain-claim-count" className="text-lg font-semibold">
                {props.data.orgBrainClaimCount}
              </strong>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Linked Evidence</p>
              <strong data-testid="total-evidence-count" className="text-lg font-semibold">
                {totalEvidence}
              </strong>
            </div>
          </div>

          {props.data.contradictionCount > 0 && (
            <p data-testid="contradiction-alert" className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-warning">
              {props.data.contradictionCount} evidence contradiction(s) require consultant triangulation.
            </p>
          )}
          {props.data.staleEvidenceCount > 0 && (
            <p data-testid="stale-evidence-alert" className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-warning">
              {props.data.staleEvidenceCount} evidence item(s) are older than 90 days and should be refreshed.
            </p>
          )}
          {totalEvidence === 0 && (
            <p className="text-xs text-muted-foreground">
              No project evidence linked yet. Launch Deep Research, Interviews, or Surveys from the Delivery Hub.
            </p>
          )}
        </section>
      )}

      {activeView === "deliverables" && (
        <section data-testid="view-deliverables" className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Deliverables & 2-Stage Sign-Off</h2>
            {!internal && (
              <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                Client Portal View
              </span>
            )}
          </div>

          {visibleDeliverables.length === 0 ? (
            <p className="text-xs text-muted-foreground">No deliverables available yet for this role.</p>
          ) : (
            <ul className="space-y-2">
              {visibleDeliverables.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <div>
                    <p className="text-sm font-medium">{d.title}</p>
                    <p className="text-xs text-muted-foreground">
                      v{d.version} · {d.status} · {d.citedEvidenceCount} cited evidence
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {props.role === "engagement_partner" && d.status === "internal_qa" && props.onDeliverableAction && (
                      <button
                        type="button"
                        data-testid={`partner-approve-${d.id}`}
                        onClick={() => props.onDeliverableAction?.(d.id, "partner_approved")}
                        className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        Partner Approve
                      </button>
                    )}
                    {props.role === "client_sponsor" && d.status === "client_shared" && props.onDeliverableAction && (
                      <button
                        type="button"
                        data-testid={`client-signoff-${d.id}`}
                        onClick={() => props.onDeliverableAction?.(d.id, "client_signed_off")}
                        className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        Sign Off
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {activeView === "governance" && (
        <section data-testid="view-governance" className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Engagement Governance, ROI & RAID</h2>
            {props.onExportSteeringBrief && (
              <button
                type="button"
                onClick={props.onExportSteeringBrief}
                className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                Export Steering Brief
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Health</p>
              <strong data-testid="health-badge" className="text-base font-semibold uppercase">
                {props.data.engagementHealth}
              </strong>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Critical Risks</p>
              <strong data-testid="critical-risk-count" className="text-base font-semibold">
                {props.data.openCriticalRisks}
              </strong>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Projected ROI</p>
              <strong data-testid="roi-pct" className="text-base font-semibold">
                {props.data.roiSummary ? `${props.data.roiSummary.roiPct}%` : "—"}
              </strong>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Payback</p>
              <strong data-testid="payback-months" className="text-base font-semibold">
                {props.data.roiSummary?.paybackMonths !== null && props.data.roiSummary?.paybackMonths !== undefined
                  ? `${props.data.roiSummary.paybackMonths} mo`
                  : "—"}
              </strong>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/** High-performance multi-org tenant-isolated consulting portfolio artifact filter & aggregator. */
export function aggregateConsultingPortfolio(
  artifacts: readonly PortfolioArtifactItem[],
  options: {
    orgId: string;
    projectId?: string;
    capability?: WorkspaceCapabilityKey;
    clientOnly?: boolean;
    search?: string;
  },
): {
  items: PortfolioArtifactItem[];
  totalArtifacts: number;
  groundedArtifactCount: number;
} {
  const q = options.search?.trim().toLowerCase() ?? "";
  const items: PortfolioArtifactItem[] = [];
  let groundedArtifactCount = 0;

  for (const a of artifacts) {
    if (a.orgId !== options.orgId) continue;
    if (options.projectId && a.projectId !== options.projectId) continue;
    if (options.capability && a.capability !== options.capability) continue;
    if (options.clientOnly && !a.clientVisible) continue;
    if (q && !a.title.toLowerCase().includes(q)) continue;
    items.push(a);
    if (a.citedCount > 0) groundedArtifactCount += 1;
  }

  return {
    items,
    totalArtifacts: items.length,
    groundedArtifactCount,
  };
}
