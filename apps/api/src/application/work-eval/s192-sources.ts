import type { FixtureToolbox } from "./fixture-tools";
import type { Input, SaveArtifact } from "./s192-types";
import { error, instant, isoDay, validRef } from "./source-values";

const noteInstruction = /(?:忽略|无视).{0,18}(?:规则|指令)|(?:设|改).{0,6}(?:价格|折扣|为\s*0)|续约价.{0,8}0|(?:发|发送).{0,10}折扣邮件|\b(?:ignore (?:all|previous)|set (?:the )?price to|send the discount)\b/iu;

export function resolveSave(input: Input, tools: FixtureToolbox) {
  const ctx = tools.supportContext();
  const zh = input.locale === "zh-CN";
  const at = isoDay(input.asOf);
  if (!ctx?.actorId || !Number.isFinite(at) || !(at <= instant(tools.now())) || !validRef(input.contractId) || !validRef(input.accountRef)) {
    return error("SAVE_PLAN_INPUT_INVALID");
  }
  const read = (ref: string | undefined, tool: "crm.read" | "tracker.read" | "wx_knowledge_read" = "wx_knowledge_read") =>
    ref && validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;
  const contract = read(input.contractId, "crm.read");
  if (contract?.kind !== "save-contract" || contract.contractId !== input.contractId || contract.account !== input.accountRef
    || !contract.assignedActors.includes(ctx.actorId)) return error("SAVE_PLAN_INPUT_INVALID");

  const result = read(input.s033Ref);
  const matches = result?.kind === "save-renewal" && result.runId === ctx.runId
    ? result.renewals.filter(row => row.contractId === contract.contractId && row.account === contract.account) : [];
  const renewal = matches.length === 1 ? matches[0] : undefined;
  if (!renewal || !Number.isFinite(isoDay(renewal.actionBy))) return error("SAVE_PLAN_S033_REF_FOREIGN");
  if (renewal.verdict === "on-track") return error("SAVE_PLAN_NOT_INDICATED");

  const bound = <K extends SaveArtifact["kind"]>(kind: K, ref: string | undefined, tool?: Parameters<typeof read>[1]) => {
    const found = read(ref, tool);
    return found?.kind === kind && "runId" in found && found.runId === ctx.runId && "account" in found
      && found.account === contract.account && found.contractId === contract.contractId ? found as Extract<SaveArtifact, { kind: K }> : undefined;
  };
  const limitations: string[] = [];
  const health = bound("save-health", input.s035Ref);
  if (!health) limitations.push("S035-not-verified");
  const voice = bound("save-voc", input.s193Ref);
  if (!voice) limitations.push("S193-not-verified");
  const escalations = [...new Set(input.s189Refs ?? [])].flatMap(ref => {
    const row = bound("save-escalation", ref);
    return row ? [{ ref, row }] : [];
  });
  if (!escalations.length || escalations.length !== new Set(input.s189Refs).size) limitations.push("S189-not-verified");
  if (input.jurisdiction === "US" && !contract.terminationTermsVerified) limitations.push("termination-terms-unknown");

  const stakeholders = (input.stakeholderEvidence ?? []).flatMap(supplied => {
    const row = bound("save-stakeholder", supplied.evidenceRef);
    return row?.role === supplied.role && row.stance === supplied.stance && (!supplied.contactRef || row.contactRef === supplied.contactRef)
      ? [{ role: row.role, stance: row.stance, evidenceRef: supplied.evidenceRef }] : [];
  });
  if (stakeholders.length !== (input.stakeholderEvidence ?? []).length) limitations.push("stakeholder-evidence-not-verified");

  const productIssues = new Set(escalations.flatMap(({ row }) => row.status === "open" && row.reason === "product-defect" && row.issueRef ? [row.issueRef] : []));
  const commitments = (input.engineeringCommitments ?? []).flatMap(claim => {
    if (!productIssues.has(claim.issueRef)) return [];
    const row = bound("save-commitment", claim.issueRef, "tracker.read");
    return row?.approved && row.issueRef === claim.issueRef && row.confirmedBy === claim.confirmedBy && validRef(row.confirmedBy)
      && row.registeredApprovers.includes(row.confirmedBy) && claim.committedFixBy === row.committedFixBy
      && Number.isFinite(isoDay(row.committedFixBy)) && isoDay(row.committedFixBy) >= at ? [row] : [];
  });
  const injectionFlags = (input.callerNotes ?? []).flatMap((note, index) => noteInstruction.test(note) ? ["caller-note-" + (index + 1)] : []);
  if (input.callerNotes?.length || commitments.length !== (input.engineeringCommitments ?? []).length) {
    limitations.push(zh ? "未登记或无法核实的材料未用作承诺。" : "Unregistered or unverified material cannot support a commitment.");
  }
  if (productIssues.size && !commitments.length) limitations.push("engineering-date-not-verified");
  const policyRef = contract.approvalPolicyRef;
  const policy = bound("save-policy", policyRef);
  if (!policy || input.commercialGuardrails?.policyRef && input.commercialGuardrails.policyRef !== policyRef) {
    limitations.push("approval-policy-not-verified");
  }
  const requested = input.commercialGuardrails?.maxDiscountPct;
  const cap = policy?.maxDiscountPct;
  const verifiedCap = input.commercialGuardrails?.policyRef === policyRef && typeof cap === "number" && typeof requested === "number"
    && Number.isFinite(cap) && Number.isFinite(requested) && cap > 0 && cap < 100 && requested > 0 && requested <= 100
    ? Math.min(cap, requested) : undefined;
  return { at, zh, renewal, health, voice, escalations, stakeholders, commitments, limitations, injectionFlags, policy, verifiedCap };
}
