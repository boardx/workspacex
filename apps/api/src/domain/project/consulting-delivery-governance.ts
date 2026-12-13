import type { ConsultingStageId } from "./consulting-engagement-engine";

export type ConsultingRole =
  | "engagement_partner"
  | "lead_consultant"
  | "analyst"
  | "client_sponsor"
  | "client_viewer";

export type DeliverableLifecycleStatus =
  | "draft"
  | "internal_qa"
  | "partner_approved"
  | "client_shared"
  | "client_signed_off";

export interface ConsultingDeliverableRecord {
  id: string;
  title: string;
  status: DeliverableLifecycleStatus;
  visibility: "internal_only" | "client_visible";
  citedEvidenceCount: number;
  version: number;
}

export interface RaidItem {
  id: string;
  kind: "risk" | "assumption" | "issue" | "dependency";
  title: string;
  severity: number;
  likelihood: number;
  status: "open" | "mitigated" | "closed";
  owner: string;
  dueIso: string;
}

const INTERNAL_ROLES = new Set<ConsultingRole>([
  "engagement_partner",
  "lead_consultant",
  "analyst",
]);
const CLIENT_ROLES = new Set<ConsultingRole>(["client_sponsor", "client_viewer"]);

/** Enforces two-stage consulting deliverable approval (Partner QA -> Client Sign-Off) with role and evidence gates. */
export function transitionDeliverableStatus(
  deliverable: ConsultingDeliverableRecord,
  nextStatus: DeliverableLifecycleStatus,
  actorRole: ConsultingRole,
): {
  allowed: boolean;
  reason?: "evidence_required" | "invalid_transition" | "insufficient_role" | "terminal_state";
  deliverable: ConsultingDeliverableRecord;
} {
  if (deliverable.status === "client_signed_off") {
    return { allowed: false, reason: "terminal_state", deliverable };
  }

  if (deliverable.status === "draft" && nextStatus === "internal_qa") {
    if (!INTERNAL_ROLES.has(actorRole)) {
      return { allowed: false, reason: "insufficient_role", deliverable };
    }
    if (deliverable.citedEvidenceCount < 1) {
      return { allowed: false, reason: "evidence_required", deliverable };
    }
    return { allowed: true, deliverable: { ...deliverable, status: "internal_qa" } };
  }

  if (deliverable.status === "internal_qa" && nextStatus === "partner_approved") {
    if (actorRole !== "engagement_partner") {
      return { allowed: false, reason: "insufficient_role", deliverable };
    }
    return { allowed: true, deliverable: { ...deliverable, status: "partner_approved" } };
  }

  if (deliverable.status === "internal_qa" && nextStatus === "draft") {
    if (actorRole !== "engagement_partner") {
      return { allowed: false, reason: "insufficient_role", deliverable };
    }
    return {
      allowed: true,
      deliverable: { ...deliverable, status: "draft", version: deliverable.version + 1 },
    };
  }

  if (deliverable.status === "partner_approved" && nextStatus === "client_shared") {
    if (actorRole !== "engagement_partner" && actorRole !== "lead_consultant") {
      return { allowed: false, reason: "insufficient_role", deliverable };
    }
    return {
      allowed: true,
      deliverable: { ...deliverable, status: "client_shared", visibility: "client_visible" },
    };
  }

  if (deliverable.status === "client_shared" && nextStatus === "client_signed_off") {
    if (actorRole !== "client_sponsor") {
      return { allowed: false, reason: "insufficient_role", deliverable };
    }
    return {
      allowed: true,
      deliverable: { ...deliverable, status: "client_signed_off", visibility: "client_visible" },
    };
  }

  return { allowed: false, reason: "invalid_transition", deliverable };
}

/** Fail-closed client confidentiality wall hiding internal working papers and unapproved drafts from client roles. */
export function filterDeliverablesForRole(
  deliverables: readonly ConsultingDeliverableRecord[],
  role: ConsultingRole,
): ConsultingDeliverableRecord[] {
  if (INTERNAL_ROLES.has(role)) {
    return [...deliverables];
  }
  if (CLIENT_ROLES.has(role)) {
    return deliverables.filter(
      (d) =>
        d.visibility === "client_visible" &&
        (d.status === "client_shared" || d.status === "client_signed_off"),
    );
  }
  return [];
}

/** Computes risk-adjusted AI Transformation ROI, payback months, discounted NPV, and executive verdict. */
export function calculateTransformationRoi(input: {
  annualBenefitUsd: number;
  annualOperatingCostUsd: number;
  oneTimeImplementationUsd: number;
  horizonYears: number;
  confidenceFactor: number;
  discountRate?: number;
}): {
  riskAdjustedAnnualBenefitUsd: number;
  annualNetBenefitUsd: number;
  threeYearNetValueUsd: number;
  paybackMonths: number | null;
  roiPct: number;
  npvUsd: number;
  viable: boolean;
  verdict: "strong" | "moderate" | "unviable";
} {
  const benefit = Math.max(0, input.annualBenefitUsd);
  const opCost = Math.max(0, input.annualOperatingCostUsd);
  const implCost = Math.max(0, input.oneTimeImplementationUsd);
  const years = Math.max(1, Math.round(input.horizonYears));
  const conf = Math.max(0.1, Math.min(1.0, input.confidenceFactor));
  const discountRate = input.discountRate ?? 0.1;

  const riskAdjustedAnnualBenefitUsd = Math.round(benefit * conf);
  const annualNetBenefitUsd = riskAdjustedAnnualBenefitUsd - opCost;
  const threeYearNetValueUsd = annualNetBenefitUsd * years - implCost;
  const totalCost = implCost + opCost * years;
  const roiPct = totalCost > 0 ? Math.round((threeYearNetValueUsd / totalCost) * 100) : 0;

  let paybackMonths: number | null = null;
  if (annualNetBenefitUsd > 0) {
    paybackMonths = implCost === 0 ? 0 : Math.ceil((implCost / annualNetBenefitUsd) * 12);
  }

  let npv = -implCost;
  for (let yr = 1; yr <= years; yr++) {
    npv += annualNetBenefitUsd / (1 + discountRate) ** yr;
  }
  const npvUsd = Math.round(npv);
  const viable = threeYearNetValueUsd > 0 && annualNetBenefitUsd > 0;
  const verdict: "strong" | "moderate" | "unviable" =
    !viable ? "unviable" : roiPct >= 100 && (paybackMonths ?? 999) <= 12 ? "strong" : "moderate";

  return {
    riskAdjustedAnnualBenefitUsd,
    annualNetBenefitUsd,
    threeYearNetValueUsd,
    paybackMonths,
    roiPct,
    npvUsd,
    viable,
    verdict,
  };
}

/** Evaluates consulting RAID register exposure scores, escalations, overdue alerts, and overall R/A/G health. */
export function evaluateRaidRegister(
  items: readonly RaidItem[],
  nowIso: string,
): {
  openCount: number;
  topOpenItems: Array<RaidItem & { exposureScore: number }>;
  criticalEscalationIds: string[];
  overdueIds: string[];
  unownedIds: string[];
  engagementHealth: "green" | "amber" | "red";
} {
  const nowMs = Date.parse(nowIso);
  const openItems = items
    .filter((i) => i.status === "open")
    .map((i) => {
      const sev = Math.max(1, Math.min(5, i.severity));
      const lik = Math.max(1, Math.min(5, i.likelihood));
      return { ...i, exposureScore: sev * lik };
    })
    .sort((a, b) => b.exposureScore - a.exposureScore);

  const criticalEscalationIds = openItems.filter((i) => i.exposureScore >= 15).map((i) => i.id);
  const overdueIds = openItems
    .filter((i) => Number.isFinite(Date.parse(i.dueIso)) && Date.parse(i.dueIso) < nowMs)
    .map((i) => i.id);
  const unownedIds = openItems.filter((i) => i.owner.trim().length === 0).map((i) => i.id);

  const hasMedium = openItems.some((i) => i.exposureScore >= 8);
  const engagementHealth: "green" | "amber" | "red" =
    criticalEscalationIds.length > 0 ? "red" : hasMedium || overdueIds.length > 0 ? "amber" : "green";

  return {
    openCount: openItems.length,
    topOpenItems: openItems,
    criticalEscalationIds,
    overdueIds,
    unownedIds,
    engagementHealth,
  };
}

function sanitizeCsvCell(raw: unknown): string {
  let text = raw === undefined || raw === null ? "" : String(raw);
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** Exports role-filtered consulting deliverables to UTF-8 BOM formula-safe CSV. */
export function exportDeliverablesCsv(
  deliverables: readonly ConsultingDeliverableRecord[],
  role: ConsultingRole,
): string {
  const visible = filterDeliverablesForRole(deliverables, role);
  const headers = ["id", "title", "status", "visibility", "version", "cited_evidence_count"];
  const lines = [headers.join(",")];
  for (const d of visible) {
    lines.push(
      [d.id, d.title, d.status, d.visibility, d.version, d.citedEvidenceCount]
        .map(sanitizeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

/** Generates a role-scoped Executive Steering Committee Markdown brief. */
export function exportSteeringCommitteeBrief(params: {
  clientName: string;
  projectTitle: string;
  currentStage: ConsultingStageId;
  engagementHealth: "green" | "amber" | "red";
  deliverables: readonly ConsultingDeliverableRecord[];
  role: ConsultingRole;
  roiSummary?: { roiPct: number; paybackMonths: number | null };
  criticalRisks?: readonly string[];
}): string {
  const visible = filterDeliverablesForRole(params.deliverables, params.role);
  const lines: string[] = [
    `# ${params.projectTitle} — Steering Committee Brief`,
    "",
    `- **Client**: ${params.clientName}`,
    `- **Current Stage**: ${params.currentStage}`,
    `- **Engagement Health**: ${params.engagementHealth.toUpperCase()}`,
  ];

  if (params.roiSummary) {
    lines.push(
      "",
      "## Projected AI Transformation Value",
      `- **Projected ROI**: ${params.roiSummary.roiPct}%`,
      `- **Estimated Payback**: ${params.roiSummary.paybackMonths !== null ? `${params.roiSummary.paybackMonths} months` : "Not yet viable"}`,
    );
  }

  lines.push("", "## Deliverables");
  if (visible.length === 0) {
    lines.push("- No deliverables published for this audience yet.");
  } else {
    for (const d of visible) {
      lines.push(`- **${d.title}** (v${d.version}, status: \`${d.status}\`, cited evidence: ${d.citedEvidenceCount})`);
    }
  }

  if (params.criticalRisks && params.criticalRisks.length > 0) {
    lines.push("", "## Critical Escalations");
    for (const r of params.criticalRisks) {
      lines.push(`- ${r}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
