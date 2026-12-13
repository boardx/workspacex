import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  ConsultingProjectWorkspace,
  aggregateConsultingPortfolio,
  type ConsultingWorkspaceData,
  type PortfolioArtifactItem,
} from "../../components/project/consulting-project-workspace";

const baseData: ConsultingWorkspaceData = {
  projectId: "proj-ai-1",
  orgId: "org-firm-1",
  title: "Acme AI Transformation 2026",
  clientName: "Acme Manufacturing",
  objective: "",
  currentStage: "scoping",
  orgBrainSynced: false,
  orgBrainClaimCount: 0,
  contradictionCount: 0,
  staleEvidenceCount: 0,
  evidenceCountByCapability: {},
  deliverables: [
    { id: "d1", title: "Internal Working Paper", status: "draft", visibility: "internal_only", citedEvidenceCount: 2, version: 1 },
    { id: "d2", title: "Partner QA Diagnostic", status: "internal_qa", visibility: "internal_only", citedEvidenceCount: 4, version: 1 },
    { id: "d3", title: "Executive AI Blueprint", status: "client_shared", visibility: "client_visible", citedEvidenceCount: 8, version: 1 },
  ],
  roiSummary: { roiPct: 165, paybackMonths: 7 },
  engagementHealth: "amber",
  openCriticalRisks: 1,
};

describe("Round 16 (11 issues): Zero-Confusion First-Time Onboarding & Next-Best-Action Card", () => {
  it("R16-01: displays project title and client name clearly in header", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Acme AI Transformation 2026" })).toBeTruthy();
    expect(screen.getByText(/Acme Manufacturing/)).toBeTruthy();
  });

  it("R16-02: guides brand-new project with blank objective to 'Define Engagement Objective' first", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("nba-card")).toBeTruthy();
    expect(screen.getByText(/Define Engagement Objective/i)).toBeTruthy();
  });

  it("R16-03: guides user to 'Sync Org Brain' once objective is set but Org Brain not synced", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Cut ops cost 30%" }} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/Sync Org Brain Baseline/i)).toBeTruthy();
  });

  it("R16-04: triggers onSyncOrgBrain callback when clicking Sync Org Brain CTA", () => {
    const onSync = vi.fn();
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Cut ops cost 30%" }} role="lead_consultant" onLaunchCapability={vi.fn()} onSyncOrgBrain={onSync} />);
    fireEvent.click(screen.getByTestId("nba-cta"));
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it("R16-05: recommends Deep Research in discovery stage when zero evidence exists", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Goal", orgBrainSynced: true, currentStage: "discovery" }} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/Run Deep Research/i)).toBeTruthy();
  });

  it("R16-06: triggers onLaunchCapability('deep_research') from Next Best Action CTA in discovery", () => {
    const onLaunch = vi.fn();
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Goal", orgBrainSynced: true, currentStage: "discovery" }} role="lead_consultant" onLaunchCapability={onLaunch} />);
    fireEvent.click(screen.getByTestId("nba-cta"));
    expect(onLaunch).toHaveBeenCalledWith("deep_research");
  });

  it("R16-07: allows inline quick-save of engagement objective when blank", () => {
    const onSaveObj = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} onSaveObjective={onSaveObj} />);
    fireEvent.change(screen.getByLabelText(/Engagement objective/i), { target: { value: "Deploy AI Service Desk" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Objective/i }));
    expect(onSaveObj).toHaveBeenCalledWith("Deploy AI Service Desk");
  });

  it("R16-08: disables Save Objective button when input is empty/whitespace", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} onSaveObjective={vi.fn()} />);
    expect((screen.getByRole("button", { name: /Save Objective/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("R16-09: hides internal objective setup form from client_viewer role", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_viewer" onLaunchCapability={vi.fn()} onSaveObjective={vi.fn()} />);
    expect(screen.queryByLabelText(/Engagement objective/i)).toBeNull();
  });

  it("R16-10: displays honest stage gate checklist count (0/2) rather than fabricated percentage", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("stage-gate-count").textContent).toContain("0 / 2");
  });

  it("R16-11: updates stage gate count to 2/2 when objective & Org Brain sync are complete", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Goal", orgBrainSynced: true }} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("stage-gate-count").textContent).toContain("2 / 2");
  });
});

describe("Round 17 (11 issues): 5-Stage Delivery Spine, 4-View IA Navigation & Capability Launcher", () => {
  it("R17-01: renders all 5 consulting delivery stages in order", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("stage-scoping")).toBeTruthy();
    expect(screen.getByTestId("stage-discovery")).toBeTruthy();
    expect(screen.getByTestId("stage-blueprint")).toBeTruthy();
    expect(screen.getByTestId("stage-pilot")).toBeTruthy();
    expect(screen.getByTestId("stage-handover")).toBeTruthy();
  });

  it("R17-02: marks active stage with aria-current='step'", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, currentStage: "blueprint" }} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("stage-blueprint").getAttribute("aria-current")).toBe("step");
  });

  it("R17-03: renders exactly 4 consolidated primary IA views (replacing 10 legacy tabs)", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
  });

  it("R17-04: switches cleanly between Delivery Hub, Org Brain & Evidence, Deliverables, and Governance views", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /Org Brain/i }));
    expect(screen.getByTestId("view-brain-evidence")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Deliverables/i }));
    expect(screen.getByTestId("view-deliverables")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Governance/i }));
    expect(screen.getByTestId("view-governance")).toBeTruthy();
  });

  it("R17-05: supports initialView='brain_evidence' deep-link", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("view-brain-evidence")).toBeTruthy();
  });

  it("R17-06: renders integrated WorkspaceX Capability Launcher buttons in Delivery Hub", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("launch-deep_research")).toBeTruthy();
    expect(screen.getByTestId("launch-survey")).toBeTruthy();
    expect(screen.getByTestId("launch-interview")).toBeTruthy();
    expect(screen.getByTestId("launch-transcription")).toBeTruthy();
    expect(screen.getByTestId("launch-whiteboard")).toBeTruthy();
    expect(screen.getByTestId("launch-agent_skill")).toBeTruthy();
  });

  it("R17-07: fires onLaunchCapability with exact capability ID when clicked", () => {
    const onLaunch = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={onLaunch} />);
    fireEvent.click(screen.getByTestId("launch-survey"));
    expect(onLaunch).toHaveBeenCalledWith("survey");
  });

  it("R17-08: displays live evidence count badge on each WorkspaceX capability card", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, evidenceCountByCapability: { deep_research: 4, survey: 2 } }} role="lead_consultant" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("launch-deep_research").textContent).toContain("4");
    expect(screen.getByTestId("launch-survey").textContent).toContain("2");
  });

  it("R17-09: hides internal capability launcher from client_viewer role", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_viewer" onLaunchCapability={vi.fn()} />);
    expect(screen.queryByTestId("launch-agent_skill")).toBeNull();
  });

  it("R17-10: triggers onAdvanceStage when stage gate is ready and Advance button clicked", () => {
    const onAdvance = vi.fn();
    render(<ConsultingProjectWorkspace data={{ ...baseData, objective: "Goal", orgBrainSynced: true }} role="lead_consultant" onLaunchCapability={vi.fn()} onAdvanceStage={onAdvance} />);
    fireEvent.click(screen.getByRole("button", { name: /Advance to discovery/i }));
    expect(onAdvance).toHaveBeenCalledWith("discovery");
  });

  it("R17-11: disables Advance Stage button when stage gates are unmet", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" onLaunchCapability={vi.fn()} onAdvanceStage={vi.fn()} />);
    expect((screen.getByRole("button", { name: /Advance to discovery/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Round 18 (11 issues): Org Brain & Evidence View, Contradiction Alerts & Reflow", () => {
  it("R18-01: displays Org Brain sync status and linked claim count", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, orgBrainSynced: true, orgBrainClaimCount: 14 }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("org-brain-claim-count").textContent).toContain("14");
  });

  it("R18-02: highlights contradiction alert banner when contradictionCount > 0", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, contradictionCount: 2 }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("contradiction-alert").textContent).toContain("2");
  });

  it("R18-03: hides contradiction alert when contradictionCount === 0", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, contradictionCount: 0 }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.queryByTestId("contradiction-alert")).toBeNull();
  });

  it("R18-04: shows stale evidence warning when staleEvidenceCount > 0", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, staleEvidenceCount: 3 }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("stale-evidence-alert").textContent).toContain("3");
  });

  it("R18-05: provides 1-click Publish to Org Brain reflow button for consulting roles", () => {
    const onReflow = vi.fn();
    render(<ConsultingProjectWorkspace data={{ ...baseData, orgBrainSynced: true }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} onReflowOrgBrain={onReflow} />);
    fireEvent.click(screen.getByRole("button", { name: /Publish Sanitized Insights to Org Brain/i }));
    expect(onReflow).toHaveBeenCalledTimes(1);
  });

  it("R18-06: hides Org Brain reflow trigger from client_sponsor and client_viewer", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_sponsor" initialView="brain_evidence" onLaunchCapability={vi.fn()} onReflowOrgBrain={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Publish Sanitized Insights/i })).toBeNull();
  });

  it("R18-07: provides 1-click Sync Org Brain button when orgBrainSynced=false", () => {
    const onSync = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} onSyncOrgBrain={onSync} />);
    fireEvent.click(screen.getByRole("button", { name: /Sync Org Brain/i }));
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it("R18-08: displays total multi-source evidence count across capabilities", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, evidenceCountByCapability: { deep_research: 3, interview: 2, survey: 5 } }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("total-evidence-count").textContent).toContain("10");
  });

  it("R18-09: renders honest empty state when zero evidence collected yet", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/No project evidence linked yet/i)).toBeTruthy();
  });

  it("R18-10: shows citation integrity notice reminding consultants every recommendation needs evidence", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/citation-grounded/i)).toBeTruthy();
  });

  it("R18-11: renders Synced badge once orgBrainSynced=true", () => {
    render(<ConsultingProjectWorkspace data={{ ...baseData, orgBrainSynced: true }} role="lead_consultant" initialView="brain_evidence" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/Org Brain Synced/i)).toBeTruthy();
  });
});

describe("Round 19 (11 issues): Deliverable Sign-Off Console, Confidentiality Wall & Governance", () => {
  it("R19-01: shows all 3 deliverables to engagement_partner including internal drafts", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="engagement_partner" initialView="deliverables" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText("Internal Working Paper")).toBeTruthy();
    expect(screen.getByText("Executive AI Blueprint")).toBeTruthy();
  });

  it("R19-02: strictly hides internal_only deliverables from client_sponsor", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_sponsor" initialView="deliverables" onLaunchCapability={vi.fn()} />);
    expect(screen.queryByText("Internal Working Paper")).toBeNull();
    expect(screen.queryByText("Partner QA Diagnostic")).toBeNull();
    expect(screen.getByText("Executive AI Blueprint")).toBeTruthy();
  });

  it("R19-03: shows Partner Approve button ONLY to engagement_partner on internal_qa items", () => {
    const onApprove = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="engagement_partner" initialView="deliverables" onLaunchCapability={vi.fn()} onDeliverableAction={onApprove} />);
    fireEvent.click(screen.getByTestId("partner-approve-d2"));
    expect(onApprove).toHaveBeenCalledWith("d2", "partner_approved");
  });

  it("R19-04: hides Partner Approve button from lead_consultant", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="lead_consultant" initialView="deliverables" onLaunchCapability={vi.fn()} onDeliverableAction={vi.fn()} />);
    expect(screen.queryByTestId("partner-approve-d2")).toBeNull();
  });

  it("R19-05: shows Client Sign-Off button ONLY to client_sponsor on client_shared items", () => {
    const onSign = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="client_sponsor" initialView="deliverables" onLaunchCapability={vi.fn()} onDeliverableAction={onSign} />);
    fireEvent.click(screen.getByTestId("client-signoff-d3"));
    expect(onSign).toHaveBeenCalledWith("d3", "client_signed_off");
  });

  it("R19-06: hides Client Sign-Off button from client_viewer", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_viewer" initialView="deliverables" onLaunchCapability={vi.fn()} onDeliverableAction={vi.fn()} />);
    expect(screen.queryByTestId("client-signoff-d3")).toBeNull();
  });

  it("R19-07: renders ROI & Payback KPIs in Governance view", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="engagement_partner" initialView="governance" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("roi-pct").textContent).toContain("165%");
    expect(screen.getByTestId("payback-months").textContent).toContain("7");
  });

  it("R19-08: displays engagement R/A/G health badge and critical RAID count in Governance view", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="engagement_partner" initialView="governance" onLaunchCapability={vi.fn()} />);
    expect(screen.getByTestId("health-badge").textContent?.toUpperCase()).toContain("AMBER");
    expect(screen.getByTestId("critical-risk-count").textContent).toContain("1");
  });

  it("R19-09: triggers onExportSteeringBrief from Governance view", () => {
    const onExport = vi.fn();
    render(<ConsultingProjectWorkspace data={baseData} role="engagement_partner" initialView="governance" onLaunchCapability={vi.fn()} onExportSteeringBrief={onExport} />);
    fireEvent.click(screen.getByRole("button", { name: /Export Steering Brief/i }));
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it("R19-10: shows Client Confidentiality Wall indicator when viewing as client_sponsor", () => {
    render(<ConsultingProjectWorkspace data={baseData} role="client_sponsor" initialView="deliverables" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/Client Portal View/i)).toBeTruthy();
  });

  it("R19-11: renders empty deliverables message when none are visible to client_viewer", () => {
    const internalOnlyData = { ...baseData, deliverables: [baseData.deliverables[0]!] };
    render(<ConsultingProjectWorkspace data={internalOnlyData} role="client_viewer" initialView="deliverables" onLaunchCapability={vi.fn()} />);
    expect(screen.getByText(/No deliverables available yet/i)).toBeTruthy();
  });
});

describe("Round 20 (11 issues): 1,000-Artifact / 50-Engagement Scale & Multi-Org Tenant Isolation Benchmarks", () => {
  const artifacts: PortfolioArtifactItem[] = Array.from({ length: 1000 }, (_, i) => ({
    id: `art-${i}`,
    orgId: `org-${i % 10}`,
    projectId: `proj-${i % 50}`,
    capability: (["deep_research", "survey", "interview", "whiteboard", "agent_skill"] as const)[i % 5]!,
    title: i % 20 === 0 ? `AI转型蓝图报告-${i}` : `Artifact ${i}`,
    clientVisible: i % 3 === 0,
    citedCount: i % 7,
  }));

  it("R20-01: filters & aggregates 1,000 multi-org artifacts in < 35ms", () => {
    const start = performance.now();
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0" });
    expect(res.totalArtifacts).toBe(100);
    expect(performance.now() - start).toBeLessThan(35);
  });

  it("R20-02: guarantees zero cross-tenant leakage across 10 consulting firms", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-4" });
    expect(res.items.every((a) => a.orgId === "org-4")).toBe(true);
  });

  it("R20-03: filters strictly to clientVisible items when clientOnly=true", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0", clientOnly: true });
    expect(res.items.every((a) => a.clientVisible)).toBe(true);
  });

  it("R20-04: filters by projectId accurately within org", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0", projectId: "proj-10" });
    expect(res.items.every((a) => a.projectId === "proj-10")).toBe(true);
    expect(res.totalArtifacts).toBeGreaterThan(0);
  });

  it("R20-05: supports CJK keyword search across artifact titles", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0", search: "AI转型蓝图" });
    expect(res.totalArtifacts).toBeGreaterThan(0);
    expect(res.items.every((a) => a.title.includes("AI转型蓝图"))).toBe(true);
  });

  it("R20-06: filters by specific WorkspaceX capability cleanly", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0", capability: "deep_research" });
    expect(res.items.every((a) => a.capability === "deep_research")).toBe(true);
  });

  it("R20-07: computes accurate groundedArtifactCount (citedCount > 0)", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0" });
    const expected = res.items.filter((a) => a.citedCount > 0).length;
    expect(res.groundedArtifactCount).toBe(expected);
  });

  it("R20-08: never mutates caller's artifact array", () => {
    const snapshot = artifacts.slice(0, 40);
    const before = snapshot.map((a) => a.id);
    aggregateConsultingPortfolio(snapshot, { orgId: "org-0" });
    expect(snapshot.map((a) => a.id)).toEqual(before);
  });

  it("R20-09: handles non-existent orgId cleanly with zero counts", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-ghost" });
    expect(res.totalArtifacts).toBe(0);
    expect(res.items).toEqual([]);
  });

  it("R20-10: ignores whitespace-only search query without dropping org items", () => {
    const res = aggregateConsultingPortfolio(artifacts, { orgId: "org-0", search: "   " });
    expect(res.totalArtifacts).toBe(100);
  });

  it("R20-11: renders ConsultingProjectWorkspace with 60 deliverables smoothly within budget", () => {
    const manyDeliverables = Array.from({ length: 60 }, (_, i) => ({
      id: `d-${i}`,
      title: `Deliverable ${i}`,
      status: (i % 2 === 0 ? "client_shared" : "draft") as "client_shared" | "draft",
      visibility: (i % 2 === 0 ? "client_visible" : "internal_only") as "client_visible" | "internal_only",
      citedEvidenceCount: i + 1,
      version: 1,
    }));
    const start = performance.now();
    render(<ConsultingProjectWorkspace data={{ ...baseData, deliverables: manyDeliverables }} role="engagement_partner" initialView="deliverables" onLaunchCapability={vi.fn()} />);
    expect(performance.now() - start).toBeLessThan(250);
  });
});
