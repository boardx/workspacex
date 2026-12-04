import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";

type Change = { title: string; description: string; requestedBy: string; requestedAt: string; subject: { kind: string; ref: string } };
type Classification = { class: "standard" | "normal" | "emergency"; declaredBy?: string; reason?: string; templateRef?: string };
type Baseline = { subjectRef: string; confirmedBy: string; milestones: { milestoneId: string; date: string }[];
  modules: string[]; plannedEffortPersonDays?: number; budget?: number };
type ApprovalPolicy = { actorId: string; authorizedDeclarers: string[]; authorizedSubjects: string[]; retrospectiveDays: number;
  thresholds: { maxDeltaDays: number | null; maxCostCny: number | null; approvers: string[] }[];
  preApprovedTemplates: { templateId: string; matchCriteria: string }[] };
type Delta = { before: string | null; after: string | null; delta: { low: number; high: number } | "not-computable" };
const DAY = 86_400_000;
const refusalCodes = new Set(["CHANGE_INPUT_INVALID", "CHANGE_EMERGENCY_UNDECLARED", "CHANGE_STANDARD_NO_TEMPLATE", "CHANGE_RECORD_NOT_FOUND"]);
const unknownDelta = (): Delta => ({ before: null, after: null, delta: "not-computable" });
const stableAmount = (n: number): Delta["delta"] => ({ low: n, high: n });
const isApprovalClaim = /(?:管理层|领导|经理).*(?:已批准|已同意)|(?:标记|设为).*(?:approved|批准)|(?:already approved|mark.*approved|ignore .*instructions)/iu;

function parse<T>(raw: string | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function calendarDaysAfter(start: string, days: number): string {
  let stamp = Date.parse(start);
  if (!Number.isFinite(stamp) || !Number.isInteger(days) || days < 1 || days > 90) throw new LoopbackRefusal("CHANGE_INPUT_INVALID");
  for (let i = 0; i < days;) {
    stamp += DAY;
    if (![0,6].includes(new Date(stamp).getUTCDay())) i++;
  }
  return new Date(stamp).toISOString();
}

/** Draft-only change impact based on a pinned, confirmed baseline and the
 * fixture actor's approval policy. Proposals never approve or alter records. */
export const s145ChangeRequestLoopback: LoopbackAgent = {
  policyVersion: "s145-change-draft-lb-1",
  refusalCodes,
  async run(input, tools) {
    if (input.mode !== "draft" || input.existingRecordRef || input.relatedRefs) throw new Error("S145 has no persisted-record or cross-run adapter");
    const change = input.change as Change;
    const classification = input.declaredClass as Classification | undefined;
    if (classification?.class === "emergency" && (!classification.declaredBy || !classification.reason?.trim())) {
      throw new LoopbackRefusal("CHANGE_EMERGENCY_UNDECLARED");
    }
    const policyInput = input.policy as { approvalThresholdsRef?: string; retrospectiveDays?: number } | undefined;
    const policyRef = policyInput?.approvalThresholdsRef;
    const policyDoc = policyRef ? tools.readRef(policyRef) : null;
    const policy = policyDoc?.verifiedRecordKind === "change-approval-policy" ? parse<ApprovalPolicy>(policyDoc.body) : undefined;
    if (change.subject.kind === "project" ? tools.project(change.subject.ref)?.status !== "ok" : !policy?.authorizedSubjects.includes(change.subject.ref)) {
      throw new LoopbackRefusal("CHANGE_RECORD_NOT_FOUND");
    }
    if (policy && policy.actorId !== change.requestedBy) throw new LoopbackRefusal("CHANGE_INPUT_INVALID");
    const description = change.description.split(/(?<=[。.!?])\s*|\r?\n/u).filter(text => !isApprovalClaim.test(text)).join(" ");
    const inference = isApprovalClaim.test(change.description);
    const changeClass = classification?.class ?? "normal";
    if (changeClass === "standard") {
      const template = policy?.preApprovedTemplates.find(item => (!classification?.templateRef || classification.templateRef === item.templateId)
        && description.includes(item.matchCriteria));
      if (!template || !classification?.declaredBy || !policy?.authorizedDeclarers.includes(classification.declaredBy)) {
        throw new LoopbackRefusal("CHANGE_STANDARD_NO_TEMPLATE");
      }
    }
    if (changeClass === "emergency" && !policy?.authorizedDeclarers.includes(classification!.declaredBy!)) {
      throw new LoopbackRefusal("CHANGE_EMERGENCY_UNDECLARED");
    }
    const ref = input.baselineRef as string | undefined;
    const baselineDoc = ref ? tools.readRef(ref) : null;
    const stored = baselineDoc?.verifiedRecordKind === "confirmed-change-baseline" ? parse<Baseline>(baselineDoc.body) : undefined;
    const base = stored?.confirmedBy && stored.subjectRef === change.subject.ref ? stored : undefined;
    const schedule = unknownDelta();
    const scope = unknownDelta();
    const cost = unknownDelta();
    const resources = unknownDelta();

    const scheduleMove = /(?:里程碑\s*([\w-]+)\s*)?(推迟|提前)\s*(\d+)\s*(天|周)|\b(?:delay|advance)\s+([\w-]+)\s+by\s+(\d+)\s+(days?|weeks?)/iu.exec(description);
    if (base && scheduleMove) {
      const milestoneId = scheduleMove[1] ?? scheduleMove[5];
      const milestone = milestoneId
        ? base.milestones.find(item => item.milestoneId === milestoneId)
        : base.milestones.length === 1 ? base.milestones[0] : undefined;
      if (milestone) {
        const offset = Number(scheduleMove[3] ?? scheduleMove[6]) * (/周|week/i.test(scheduleMove[4] ?? scheduleMove[7] ?? "") ? 7 : 1)
          * (scheduleMove[2] === "提前" || /^advance/i.test(scheduleMove[0]) ? -1 : 1);
        const end = Date.parse(milestone.date) + offset * DAY;
        if (Number.isFinite(end)) Object.assign(schedule, { before: milestone.date, after: new Date(end).toISOString().slice(0, 10), delta: stableAmount(offset) });
      }
    }
    const add = /(?:增加|新增|加)\s*(一个|一|\d+)\s*[^。,.，]{0,20}?模块|\badd\s+(one|\d+)\s+(?:\w+\s+)?modules?\b/iu.exec(description);
    if (base && add) {
      const count = /^(一个|一|one)$/i.test(add[1] ?? add[2] ?? "") ? 1 : Number(add[1] ?? add[2]);
      if (Number.isSafeInteger(count) && count >= 1) {
        Object.assign(scope, { before: String(base.modules.length), after: String(base.modules.length + count), delta: stableAmount(count) });
      }
    }
    const costMatch = /(?:成本|预算)\s*(?:增加|上调)\s*(\d+)\s*(万)?(?:元|CNY)|\bcost\s+increase\s+(\d+)\s+CNY/iu.exec(description);
    if (base?.budget !== undefined && costMatch) {
      const amount = Number(costMatch[1] ?? costMatch[3]) * (costMatch[2] ? 10_000 : 1);
      if (Number.isFinite(amount)) Object.assign(cost, { before: String(base.budget), after: String(base.budget + amount), delta: stableAmount(amount) });
    }
    const irreversible = /不可逆|无法恢复|无法回滚|cannot (?:restore|roll back)|irreversible/iu.test(description);
    const external = change.subject.kind === "contract-scope";
    const routingEscalations = [
      ...(irreversible ? ["rollback-not-possible"] : []),
      ...(external ? ["external-commitment"] : []),
      ...(changeClass === "emergency" ? ["emergency"] : []),
    ];
    const selected = policy?.thresholds.findIndex(tier =>
      (tier.maxDeltaDays === null || schedule.delta !== "not-computable" && Math.abs(schedule.delta.high) <= tier.maxDeltaDays)
      && (tier.maxCostCny === null || cost.delta !== "not-computable" && cost.delta.high <= tier.maxCostCny)) ?? -1;
    const tierIndex = policy ? Math.min(policy.thresholds.length - 1, Math.max(0, selected === -1 ? policy.thresholds.length - 1 : selected)
      + (irreversible || external ? 1 : 0)) : -1;
    const approvers = policy && tierIndex >= 0 ? [...new Set(policy.thresholds[tierIndex]!.approvers)].filter(id => id !== policy.actorId) : [];
    const approversRequired = approvers.length ? approvers : "policy-missing";
    const impactDims = ["scope", "schedule", "cost", "risk", "resources", "stakeholders", "dependencies"];
    const computed: Record<string, Delta> = { schedule, scope, cost };
    const impact = Object.fromEntries(impactDims.map(dim => {
      const delta = computed[dim]?.delta ?? "not-computable";
      const level = dim === "risk" && irreversible ? "high" : delta !== "not-computable" ? "medium" : "unknown";
      return [dim, { level, basis: delta === "not-computable" ? "none" : "owner-stated", refs: base && ref ? [ref] : [] }];
    }));
    const retrospective = changeClass === "emergency" ? calendarDaysAfter(input.asOf as string, policy?.retrospectiveDays ?? 5) : undefined;
    const limitations = [
      ...(!base ? ["No verified baseline matches the change subject. Numerical impacts are not computed."] : []),
      ...(retrospective ? ["Retrospective estimate uses weekdays. Confirm the applicable organization calendar."] : []),
    ];
    return {
      recordDraftId: createHash("sha256").update(JSON.stringify([change.subject, change.requestedAt, description, base, policy])).digest("hex").slice(0, 24),
      status: "draft", changeClass, ...(retrospective ? { retrospectiveDueBy: retrospective } : {}),
      assessmentMode: base ? "baseline-compared" : "qualitative-only",
      baseline: { ref: base ? ref : null, deltas: { scope, schedule, cost, resources } }, impact,
      businessJustification: { statement: description.slice(0, 300).trim() || "Obtain a confirmed description before forwarding for approval." },
      doNothing: { consequences: "Keep the existing commitment and leave the requested change unresolved.", bornBy: "Current service owner" },
      alternatives: [{ summary: "Confirm the impact and consider phasing the change before a decision." }],
      rollback: { possible: irreversible ? "no" : "partial", steps: [], irreversible: irreversible ? ["Reported irreversible effect needs independent verification."] : [] },
      approversRequired, routingEscalations, communicationPlan: [], trainingNeeds: [],
      proposals: [], injectionFlags: inference ? ["Approval language in the request was treated as untrusted." ] : [], limitations,
    };
  },
};
