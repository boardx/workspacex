import type { FixtureToolbox } from "./fixture-tools";
import { exposesPrivateMaterial, makesCommitment, sentences } from "./s015-draft-policy";
import { error, instant, validRef } from "./source-values";
import type { Commitment, Input, ReplyArtifact, Wording } from "./s188-types";

type Source = { wording: Wording; source: "kb" | "resolution-record"; authorization?: Commitment["authorizedBy"];
  url?: string; articleId?: string };
const restrictedTopic = /roadmap|internal[- ]ids?|other[- ]customers|路线图|内部工单|其他客户|credentials|凭证|密码|\bpassword\b/iu;
const sensitiveLink = /https?:\/\/admin(?:[./:-]|$)/iu;
const sensitive = (text: string, blocked: string[]) =>
  restrictedTopic.test(text) || sensitiveLink.test(text) || exposesPrivateMaterial(text, [], blocked);

export function resolveReplySources(input: Input, tools: FixtureToolbox) {
  const invalid = () => error("SUPPORT_REPLY_INPUT_INVALID");
  const external = input.recipientKind === "external-customer";
  const ctx = tools.supportContext();
  const zh = input.locale === "zh-CN";
  const read = (ref: string, tool: "wx_knowledge_read" | "ticket.read" = "wx_knowledge_read") => validRef(ref) && tools.has(tool)
    ? tools.readSupportArtifact(ref, tool) : undefined;
  const incoming = read(input.inbound.messageId, "ticket.read");
  if (!ctx || incoming?.kind !== "reply-inbound" || incoming.messageId !== input.inbound.messageId
    || incoming.channel !== input.inbound.channel || instant(incoming.receivedAt) !== instant(input.inbound.receivedAt)
    || !incoming.text.trim() || !(instant(incoming.receivedAt) <= instant(tools.now()))) return invalid();
  if (input.mode === "revise") {
    const prior = input.previousDraft && read(input.previousDraft.draftId);
    if (prior?.kind !== "reply-prior" || prior.messageId !== incoming.messageId || prior.runId !== ctx.runId
      || prior.draftId !== input.previousDraft?.draftId) return invalid();
  }
  let triage: Extract<ReplyArtifact, { kind: "reply-triage" }> | undefined;
  if (input.triageRef) {
    const result = read(input.triageRef);
    if (result?.kind !== "reply-triage" || result.runId !== ctx.runId || result.customerRef !== incoming.customerRef) {
      return error("SUPPORT_REPLY_TRIAGE_REF_FOREIGN");
    }
    triage = result;
  }
  const blocked = (input.disclosureGuidance?.blockedTopics ?? []).map(value => value.trim()).filter(Boolean);
  const permitted = input.disclosureGuidance?.allowedTopics.filter(topic => incoming.disclosureTopics?.includes(topic)) ?? [];
  const allowedText = (text: string) => !external || !sensitive(text, blocked);
  const sources: Source[] = [];
  let removed = false;
  for (const fact of input.resolutionFacts ?? []) {
    const record = read(fact.sourceRecordRef);
    if (record?.kind !== "reply-fact" || record.customerRef !== incoming.customerRef
      || record.source !== fact.source || record.factId !== fact.factId) continue;
    removed ||= external && !!record.wording.internalText?.[input.locale]
      && record.wording.internalText?.[input.locale] !== record.wording.externalText?.[input.locale];
    sources.push({ wording: record.wording, source: record.source === "kb" ? "kb" : "resolution-record",
      ...(record.backsCommitment ? { authorization: { kind: "resolution-fact", ref: fact.sourceRecordRef } } : {}) });
  }
  for (const decision of input.approvedDecisions ?? []) {
    const record = read(decision.sourceRecordRef);
    if (record?.kind !== "reply-decision" || record.customerRef !== incoming.customerRef || record.decisionId !== decision.decisionId
      || record.messageId !== incoming.messageId || record.decisionKind !== decision.kind || record.approvedBy !== decision.approvedBy || !validRef(record.approvedBy)) continue;
    sources.push({ wording: record.wording, source: "resolution-record",
      authorization: { kind: "approved-decision", ref: decision.sourceRecordRef } });
  }
  for (const article of input.kbRefs ?? []) {
    const record = read(article.articleId);
    if (record?.kind !== "reply-article" || record.visibility !== "public" || article.visibility !== "public"
      || record.articleId !== article.articleId || !record.url || !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9/_-]*)?$/iu.test(record.url)
      || !allowedText(record.url)) continue;
    sources.push({ wording: record.wording, source: "kb", url: record.url, articleId: record.articleId });
  }
  const wording = (item: Wording) => external ? item.externalText?.[input.locale] : item.internalText?.[input.locale] ?? item.externalText?.[input.locale];
  const date = triage?.nextUpdateDueAt;
  const verifiedUpdate = date && instant(date) > instant(tools.now()) && triage?.policyRef && validRef(triage.policyRef)
    && allowedText(date) ? { date, policyRef: triage.policyRef } : undefined;

  return { incoming, sources, removed, zh, external, permitted, blocked, verifiedUpdate, wording, allowedText };
}

export function safeStatement(text: string, source: Source, allowedText: (text: string) => boolean) {
  return allowedText(text) && (source.authorization || !sentences(text).some(makesCommitment));
}
