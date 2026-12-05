import type { FixtureToolbox } from "./fixture-tools";
import { error, instant, validRef } from "./source-values";
import type { Input, KbArtifact } from "./s190-types";

type Ticket = Extract<KbArtifact, { kind: "kb-ticket" }>;
const invalid = () => error("KB_INPUT_INVALID");
const unconfirmed = () => error("KB_RESOLUTION_UNCONFIRMED");
const hidden = () => error("KB_SOURCE_NOT_VISIBLE");

export function resolveKbSources(input: Input, tools: FixtureToolbox) {
  const ctx = tools.supportContext();
  const now = instant(tools.now());
  const fromResolution = input.mode === "from-resolution";
  const given = fromResolution ? input.resolution : input.pattern;
  const threshold = input.policy?.minRepeat ?? 2;
  const windowDays = fromResolution ? 30 : input.pattern?.windowDays ?? 0;
  if (!ctx || !given?.ticketIds.length || (fromResolution ? !!input.pattern : !!input.resolution)
    || !Number.isInteger(threshold) || threshold < 1 || !Number.isFinite(windowDays) || windowDays <= 0 || windowDays > 365) return invalid();
  if (fromResolution && !input.resolution?.confirmedBy) return unconfirmed();
  const read = (ref: string, tool: "ticket.read" | "wx_knowledge_read") =>
    validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;

  const tickets: Ticket[] = [];
  for (const ticketId of new Set(given.ticketIds)) {
    const record = read(ticketId, "ticket.read");
    if (record?.kind !== "kb-ticket" || record.ticketId !== ticketId) return hidden();
    if (!(instant(record.reportedAt) <= now)) return invalid();
    tickets.push(record);
  }
  const requested = input.resolution?.confirmedBy;
  const ref = requested?.ref ?? tickets[0]?.confirmationRef;
  if (!ref) return unconfirmed();
  const proof = read(ref, "wx_knowledge_read");
  if (!proof) return hidden();
  if (proof.kind !== "kb-confirmation" || proof.runId !== ctx.runId
    || (requested && requested.kind !== proof.confirmationKind)
    || tickets.some(ticket => proof.topic !== ticket.topic || !proof.ticketIds.includes(ticket.ticketId)
      || (!fromResolution && ticket.confirmationRef !== ref))
    || (input.resolution?.s011Ref && input.resolution.s011Ref !== proof.rootCauseRef)) return unconfirmed();
  const isPublic = input.audience === "customer" && !proof.customerSpecific;
  const oldArticles: Extract<KbArtifact, { kind: "kb-article" }>[] = [];
  let internalWithheld = false;
  for (const article of input.existingArticles ?? []) {
    const current = read(article.sourceRecordRef, "wx_knowledge_read");
    if (current?.kind !== "kb-article" || current.articleId !== article.articleId) return hidden();
    if (current.visibility !== article.visibility) return hidden();
    if (isPublic && current.visibility === "internal") internalWithheld = true;
    else if (!current.retired && current.visibility === (isPublic ? "public" : "internal")) oldArticles.push(current);
  }
  const policy = input.policy?.redactionPolicyRef ? read(input.policy.redactionPolicyRef, "wx_knowledge_read") : undefined;
  if (input.policy?.redactionPolicyRef && policy?.kind !== "kb-redaction") return hidden();
  const template = input.policy?.articleTemplateRef ? read(input.policy.articleTemplateRef, "wx_knowledge_read") : undefined;
  if (input.policy?.articleTemplateRef && template?.kind !== "kb-template") return hidden();
  const oldest = now - windowDays * 86_400_000;
  const support = tickets.filter(ticket => instant(ticket.reportedAt) >= oldest).length;
  return { proof, ref, isPublic, oldArticles, internalWithheld, threshold, support,
    policy: policy?.kind === "kb-redaction" ? policy.rules : [],
    sectionOrder: template?.kind === "kb-template" ? template.sectionOrder : [],
    now };
}
