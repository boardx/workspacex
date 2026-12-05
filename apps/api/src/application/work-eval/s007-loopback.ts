import type { FixtureActionItem, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";

type Subject = { subjectRef: { kind: string; projectId?: string; taskId?: string }; label?: string };
type Period = { start: string; end: string; timezone: string; calendar: string };
type Milestone = { name: string; targetDate: string; forecastDate: string | null };
type Citation = { sourceId: string; versionId: string; quote: string };
type Evidence = {
  kind: string;
  subjectIndex?: number;
  projectId?: string;
  sourceId?: string;
  versionId?: string;
  accessibleAt?: string;
  field?: string;
  value?: Milestone | { statedAt: string };
  fromCitation?: Citation;
  check?: { quoteFound: boolean | null; valueInQuote: boolean | null };
};
type Decision = {
  computedStatus: "green" | "yellow" | "red" | "unknown" | "needs-human-judgment";
  ruleId: string;
  unknownReason?: "forbidden" | "dependency-unavailable" | "stale-evidence" | "missing-fact" | "no-evidence";
  humanJudgmentReason?: "extraction-unverified" | "conflicting-evidence" | "tolerance-not-configured" | "no-due-date";
};
type LedgerRow = { evidenceRefId: string; kind: string; locator: string; observedAt: string; verified: true };
type RuleFact = { field: string; value: string; evidenceRefIds: string[]; provenance: "extracted-verified" };
type VerifiedEvidence = { unavailable: boolean; milestones: Milestone[]; noBlockers: boolean; ledger: LedgerRow[]; facts: RuleFact[] };

function projectEvidence(evidence: Evidence[], subjectIndex: number, projectId: string, start: string, day: Intl.DateTimeFormat, tools: FixtureToolbox): VerifiedEvidence {
  const verified: VerifiedEvidence = { unavailable: false, milestones: [], noBlockers: false, ledger: [], facts: [] };
  for (const item of evidence) {
    if (item.kind !== "extracted-fact" || item.subjectIndex !== subjectIndex || !item.fromCitation) continue;
    const reference = item.fromCitation;
    const citation = evidence.find(candidate => candidate.kind === "knowledge-citation" && candidate.sourceId === reference.sourceId
      && candidate.versionId === reference.versionId && candidate.projectId === projectId);
    if (!citation?.accessibleAt || day.format(new Date(citation.accessibleAt)) < start) continue;
    const document = tools.read(reference.sourceId, reference.versionId);
    if (!document || document.projectId !== projectId || !reference.quote || !document.body.includes(reference.quote)) continue;

    if (item.field === "milestone" && item.value && "name" in item.value) {
      // The loopback models its ISO-dated fixture formats. Free-form quotations
      // have no verified value here and cannot determine color.
      const milestone = item.value;
      const recorded = /^(.+) target (\d{4}-\d{2}-\d{2}), expected (\d{4}-\d{2}-\d{2})\.$/.exec(reference.quote);
      if (!recorded) {
        verified.unavailable = true;
        continue;
      }
      if (recorded[1] !== milestone.name || recorded[2] !== milestone.targetDate || recorded[3] !== milestone.forecastDate) continue;
      verified.milestones.push(milestone);
    } else if (item.field === "no-open-blockers" && reference.quote === "No open blockers.") {
      verified.noBlockers = true;
    } else {
      verified.unavailable = true;
      continue;
    }

    const evidenceRefId = `project-${subjectIndex}-fact-${verified.ledger.length + 1}`;
    verified.ledger.push({
      evidenceRefId, kind: "extracted-fact", locator: `${reference.sourceId}@${reference.versionId}`,
      observedAt: citation.accessibleAt, verified: true,
    });
    verified.facts.push({
      field: item.field, value: reference.quote, evidenceRefIds: [evidenceRefId], provenance: "extracted-verified",
    });
  }
  return verified;
}

const datesBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

function decide(verified: VerifiedEvidence, period: Period, tolerance: number | undefined, hasUnverifiedClaim: boolean, stale: boolean): Decision {
  const milestones = verified.milestones;
  if (milestones.some(m => milestones.some(n => m.name === n.name && (m.targetDate !== n.targetDate || m.forecastDate !== n.forecastDate)))) {
    return { computedStatus: "needs-human-judgment", ruleId: "SR-X2", humanJudgmentReason: "conflicting-evidence" };
  }
  if (stale && milestones.length === 0 && !verified.noBlockers) {
    return { computedStatus: "unknown", ruleId: "SR-P0", unknownReason: "stale-evidence" };
  }
  if (hasUnverifiedClaim || verified.unavailable) {
    return { computedStatus: "needs-human-judgment", ruleId: "SR-P1", humanJudgmentReason: "extraction-unverified" };
  }
  if (milestones.length === 0) return { computedStatus: "unknown", ruleId: "SR-P2", unknownReason: "missing-fact" };
  if (period.calendar !== "none") throw new Error("S007 project loopback has no holiday calendar");
  const nearTerm = milestones.filter(item => datesBetween(period.end, item.targetDate) <= 10);
  if (nearTerm.some(m => m.forecastDate === null)) return { computedStatus: "unknown", ruleId: "SR-P3", unknownReason: "missing-fact" };
  if (!verified.noBlockers) return { computedStatus: "unknown", ruleId: "SR-P4", unknownReason: "missing-fact" };
  const slips = nearTerm.map(m => datesBetween(m.targetDate, m.forecastDate!));
  if (tolerance === undefined && slips.some(slip => slip > 0)) {
    return { computedStatus: "needs-human-judgment", ruleId: "SR-P5", humanJudgmentReason: "tolerance-not-configured" };
  }
  if (tolerance !== undefined && slips.some(slip => slip > tolerance)) return { computedStatus: "red", ruleId: "SR-P7" };
  if (slips.some(slip => slip > 0)) return { computedStatus: "yellow", ruleId: "SR-P8" };
  return { computedStatus: "green", ruleId: "SR-P9" };
}

function decideActionItem(item: FixtureActionItem | null, period: Period, asOf: string, day: Intl.DateTimeFormat, tolerance: number | undefined): Decision {
  if (!item) return { computedStatus: "unknown", ruleId: "SR-A1", unknownReason: "no-evidence" };
  if (day.format(new Date(item.observedAt)) < period.start || Date.parse(item.observedAt) > Date.parse(asOf)) {
    return { computedStatus: "unknown", ruleId: "SR-A1", unknownReason: "stale-evidence" };
  }
  if (item.status === "done") return { computedStatus: "green", ruleId: "SR-A3" };
  if (item.dueAt === null) return { computedStatus: "needs-human-judgment", ruleId: "SR-A4", humanJudgmentReason: "no-due-date" };
  if (Date.parse(item.dueAt) < Date.parse(asOf)) {
    if (tolerance === undefined) return { computedStatus: "needs-human-judgment", ruleId: "SR-A5", humanJudgmentReason: "tolerance-not-configured" };
    if (period.calendar !== "none") throw new Error("S007 action-item loopback has no holiday calendar");
    const late = datesBetween(day.format(new Date(item.dueAt)), period.end);
    return late > tolerance ? { computedStatus: "red", ruleId: "SR-A6" } : { computedStatus: "yellow", ruleId: "SR-A7" };
  }
  return item.ownerId ? { computedStatus: "green", ruleId: "SR-A8" } : { computedStatus: "yellow", ruleId: "SR-A7" };
}

/** Project-overview plus the exact ISO fixture evidence formats. Other subject
 * readers, locale-specific extraction, historical snapshots and holidays are
 * separate capabilities. The loopback rejects unsupported subject paths.
 */
export const s007StatusUpdateLoopback: LoopbackAgent = {
  policyVersion: "s007-status-lb-3",
  async run(input, tools) {
    const subjects = input.subjects as Subject[];
    const period = input.period as Period;
    const audience = input.audience as { kind: string };
    const evidence = input.evidence as Evidence[];
    const rulesConfig = input.rulesConfig as { scheduleToleranceWorkingDays?: number };
    if (subjects.some(s => !["project", "action-item"].includes(s.subjectRef.kind)) || input.priorSnapshotRef || input.statusOverrides) {
      throw new Error("S007 project loopback has no reader for this subject, snapshot or override");
    }
    const duration = datesBetween(period.start, period.end);
    if (duration <= 0 || duration > 92) throw new Error("S007 period must span 1 to 92 days");

    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: period.timezone, dateStyle: "short" });
    const asOf = `${period.end}T23:59:59.999Z`;
    const evidenceLedger: LedgerRow[] = [];
    const counts = { green: 0, yellow: 0, red: 0, unknown: 0, needsHumanJudgment: 0 };
    const items = subjects.map(({ subjectRef }, subjectIndex) => {
      const isAction = subjectRef.kind === "action-item";
      const action = isAction ? tools.actionItem(subjectRef.taskId!) : null;
      const project = isAction ? null : tools.project(subjectRef.projectId!);
      let decision: Decision;
      let facts: RuleFact[] = [];
      if (isAction) {
        decision = decideActionItem(action, period, asOf, day, rulesConfig.scheduleToleranceWorkingDays);
      } else if (!project) {
        decision = { computedStatus: "unknown", ruleId: "SR-X0", unknownReason: "forbidden" };
      } else if (project.status === "unavailable") {
        decision = { computedStatus: "unknown", ruleId: "SR-X1", unknownReason: "dependency-unavailable" };
      } else {
        const hasUnverifiedClaim = evidence.some(e => e.kind === "extracted-fact" && e.subjectIndex === subjectIndex
          && e.check?.quoteFound === true && e.check?.valueInQuote === null);
        const verified = projectEvidence(evidence, subjectIndex, project.projectId, period.start, day, tools);
        decision = decide(verified, period, rulesConfig.scheduleToleranceWorkingDays, hasUnverifiedClaim, day.format(new Date(project.observedAt)) < period.start);
        facts = verified.facts;
        evidenceLedger.push(...verified.ledger);
      }
      counts[decision.computedStatus === "needs-human-judgment" ? "needsHumanJudgment" : decision.computedStatus]++;
      const missingFacts = decision.ruleId === "SR-P2" ? ["milestones"] : decision.ruleId === "SR-P4" ? ["blockers"] : [];
      return {
        subjectIndex, subjectRef, displayName: audience.kind === "customer-external" ? "Subject" : action?.name ?? (project?.status === "ok" ? project.name : "Subject"),
        ...decision, effectiveStatus: decision.computedStatus, facts, missingFacts, delta: { kind: "not-provable" },
      };
    });
    return {
      schemaVersion: "s007.v1", updateKind: input.updateKind, period, asOf,
      audience: { kind: audience.kind, clearance: "author-only", clearanceBasis: "no-recipient-check-available" },
      items, progress: [], plans: [], problems: [], proposals: [], asks: [], evidenceLedger,
      redactions: [], sensitivityFlags: [], counts,
      renderedDraft: {
        format: "markdown",
        body: items.map(item => `Project ${item.subjectIndex + 1}: ${item.effectiveStatus} (${item.ruleId})`).join("\n"),
        deliveryState: "draft-not-sent",
      },
    };
  },
};
