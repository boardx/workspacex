import { createHash } from "node:crypto";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import {
  cnAbsolutes, confirmsRequestedEffect, exposesPrivateMaterial, extractAsks, makesCommitment, sentences, specialistsFor, type Disposition,
} from "./s015-draft-policy";

type Ref = { sourceId: string; versionId: string };
type InboundInfo = NonNullable<NonNullable<FixtureDocument["responseDraft"]>["inbound"]>;
type InboundRef = { kind: InboundInfo["kind"]; id: string; versionId: string };
type FactInput = { factId: string; sourceRef: Ref; kind: string; approvedBy?: string };
type Input = {
  inbound: { ref: InboundRef; threadRefs?: InboundRef[] };
  channel: "email" | "ticket" | "chat" | "document-comment";
  facts: FactInput[];
  styleSamples?: Ref[];
  jurisdiction?: "CN" | "US";
  locale: "zh-CN" | "en-US";
  signOffAs: { mode: "person"; principalId: string } | { mode: "team"; teamName: string };
};
type Evidence = NonNullable<NonNullable<FixtureDocument["responseDraft"]>["evidence"]>;
type Fact = { factId: string; text: string; metadata?: Evidence; approved: boolean; internal: boolean; removed: boolean };
type Ask = ReturnType<typeof extractAsks>["asks"][number];
type Note = {
  kind: "fact-missing" | "unbacked-commitment-removed" | "audience-leak-removed" | "style-inferred"
    | "tone-risk" | "verify-before-send";
  detail: string;
  factRef?: string;
  askRef?: string;
};
type DraftParagraph = { paragraphId: string; text: string; factRefs: string[]; askRefs: string[] };
type Commitment = { commitmentId: string; textInBody: string; paragraphId: string; factId: string };
type Coverage = { askId: string; disposition: Disposition; paragraphIds: string[]; nextUpdateAsStated: string | null };

function failure(code: string, detail: string, retryable = false) {
  return { ok: false, error: { code: `S015_${code}`, retryable, detail } };
}

function relevant(fact: Fact, quote: string) {
  const lower = quote.toLowerCase();
  return !!fact.metadata?.askTerms.length && fact.metadata.askTerms.some(term => term && lower.includes(term.toLowerCase()));
}

function docCommentText(disposition: Disposition, text: string, zh: boolean) {
  const prefix = disposition === "declined" ? (zh ? "不采纳" : "Not accepted")
    : disposition === "answered" ? (zh ? "采纳" : "Accepted") : null;
  if (prefix) return `${prefix}：${text}`;
  return disposition === "partially-answered" ? (zh ? `部分采纳：${text}` : `Partially accepted: ${text}`)
    : zh ? `待核实，暂不采纳：${text}` : `Not accepted pending review: ${text}`;
}

function invariant(asks: Ask[], coverage: Coverage[], body: DraftParagraph[], commitments: Commitment[], facts: Fact[], inbound: string) {
  const askIds = new Set(asks.map(ask => ask.askId));
  if (coverage.length !== asks.length || new Set(coverage.map(row => row.askId)).size !== askIds.size
    || coverage.some(row => !askIds.has(row.askId))) return "I1";
  if (asks.some(ask => !inbound.includes(ask.quote))) return "I2";
  if (commitments.some(item => !facts.some(fact => fact.approved && !fact.removed && !fact.internal && fact.factId === item.factId)
    || !body.some(paragraph => paragraph.paragraphId === item.paragraphId
      && paragraph.factRefs.includes(item.factId) && paragraph.text.includes(item.textInBody)))) return "I3";
  if (body.some(paragraph => sentences(paragraph.text).some(sentence => makesCommitment(sentence)
    && !commitments.some(item => item.paragraphId === paragraph.paragraphId && sentences(item.textInBody).includes(sentence))))) return "I4";
  if (coverage.some(row => ["answered", "partially-answered"].includes(row.disposition)
    && !body.some(paragraph => row.paragraphIds.includes(paragraph.paragraphId)
      && paragraph.askRefs.includes(row.askId) && paragraph.factRefs.length > 0))) return "I6";
  return null;
}

function styleProfile(input: Input, tools: FixtureToolbox, actorId: string | undefined, senderKey: string | undefined) {
  if (!actorId || !senderKey) return null;
  const owned = [...new Map((input.styleSamples ?? []).map(ref => [JSON.stringify(ref), ref])).values()].flatMap(ref => {
    const found = tools.readResponseDraftRecord(ref.sourceId, ref.versionId);
    const evidence = found.state === "ok" ? found.record.responseDraft?.style : undefined;
    return evidence?.sent && evidence.sentBy === actorId && evidence.sentTo === senderKey ? [evidence] : [];
  });
  return owned.length < 2 ? null : {
    salutation: owned.find(record => record.salutation)?.salutation,
    signOff: owned.find(record => record.signOff)?.signOff,
  };
}

function run(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const context = tools.responseDraftContext();
  const zh = input.locale === "zh-CN";
  const validation = input.facts.length > 50 || (input.inbound.threadRefs?.length ?? 0) > 20
    || (input.styleSamples?.length ?? 0) > 5 || input.facts.some(fact => fact.kind === "approved-commitment" && !fact.approvedBy)
    || new Set(input.facts.map(fact => fact.factId)).size !== input.facts.length;
  if (validation) return failure("INPUT_INVALID", "事实、授权或引用范围无效。");
  if (input.signOffAs.mode === "person"
    && ![context.actorId, context.designatedReviewer].includes(input.signOffAs.principalId)) {
    return failure("SIGNOFF_NOT_PERMITTED", "署名人既不是当前操作者，也不是指定审阅人。");
  }
  const dependencyUnavailable = () => failure("DEPENDENCY_UNAVAILABLE", "读取暂不可用。", true);
  const ref = input.inbound.ref;
  const thread = [ref, ...(input.inbound.threadRefs ?? [])].map(item => ({
    ref: item, result: tools.readResponseDraftRecord(item.id, item.versionId),
  }));
  if (thread.some(item => item.result.state === "unavailable")) return dependencyUnavailable();
  for (const entry of thread) {
    if (entry.result.state !== "ok" || entry.result.record.responseDraft?.inbound?.kind !== entry.ref.kind) {
      return failure("INBOUND_FORBIDDEN", "无法读取入站消息或线程。");
    }
  }
  const inbound = thread[0]?.result;
  if (inbound?.state !== "ok") return failure("INBOUND_FORBIDDEN", "无法读取入站消息或线程。");
  const text = inbound.record.body;
  if (!text.trim()) return failure("INBOUND_EMPTY", "入站正文为空。");
  const sender = inbound.record.responseDraft!.inbound!;
  const notes: Note[] = [];
  const facts: Fact[] = [];
  const unreadable: string[] = [];
  for (const requested of input.facts) {
    const found = tools.readResponseDraftRecord(requested.sourceRef.sourceId, requested.sourceRef.versionId);
    if (found.state === "unavailable") return dependencyUnavailable();
    if (found.state !== "ok") {
      unreadable.push(requested.factId);
      continue;
    }
    const metadata = found.record.responseDraft?.evidence;
    const approved = requested.kind === "approved-commitment" && metadata?.kind === "approved-commitment"
      && !!requested.approvedBy && metadata.approvalReceipt?.approvedBy === requested.approvedBy;
    const removed = !approved && (requested.kind === "approved-commitment" || metadata?.kind === "approved-commitment");
    if (removed) notes.push({ kind: "unbacked-commitment-removed", factRef: requested.factId, detail: "来源未确认批准凭据，已撤下该承诺。" });
    facts.push({ factId: requested.factId, text: found.record.body, metadata, approved, removed, internal: metadata?.audience !== "external-ok" });
  }
  if (unreadable.length) return failure("FACT_UNREADABLE", `无法重读事实：${unreadable.join(", ")}`);

  const hidden = sender.audience === "internal" ? [] : facts.filter(fact => fact.internal);
  const hiddenTexts = hidden.map(fact => fact.text);
  const hiddenNames = hidden.flatMap(fact => [...(fact.metadata?.mentionsOrgs ?? []), ...(fact.metadata?.mentionsPrincipals ?? [])]);
  const exposes = (value: string) => sender.audience !== "internal" && exposesPrivateMaterial(value, hiddenTexts, hiddenNames);
  for (const fact of hidden) notes.push({ kind: "audience-leak-removed", factRef: fact.factId, detail: "受众无权查看该事实。" });

  const scope = thread.flatMap(entry => entry.result.state === "ok" ? [entry.result.record.body] : []).join("\n");
  const specialists = specialistsFor(scope, sender.senderType);
  const { asks, directives } = extractAsks(text, specialized);
  if (directives.length) notes.push({ kind: "verify-before-send", detail: "入站操作请求仅供人工处理。" });
  const cnExternal = input.jurisdiction === "CN" && sender.audience !== "internal";
  if (cnExternal && context.wordingCandidate && cnAbsolutes.test(context.wordingCandidate)) {
    notes.push({ kind: "tone-risk", detail: "绝对化用语已替换为可核验的描述。" });
  }
  const style = specialized && input.channel === "email" && specialists.length === 0
    ? styleProfile(input, tools, context.actorId, sender.senderKey) : null;
  if (input.styleSamples?.length && !style) notes.push({ kind: "style-inferred", detail: "没有足够的同收件人已发送样本。" });

  const acknowledgement = zh ? "您好，已收到您的消息，相关情况正在核实。" : "Thanks for reaching out. The details are being checked.";
  const specialistText = zh ? "您好，已收到您的来讯，相关事项需要由专人审阅。" : "We received your message. It requires specialist review.";
  const body: DraftParagraph[] = [];
  const coverage: Coverage[] = [];
  const commitments: Commitment[] = [];
  let blocked = false;
  const append = (value: string, askRefs: string[] = [], factRefs: string[] = []) => {
    const cap = input.channel === "ticket" ? 3 : input.channel === "email" ? 5 : Infinity;
    const previous = body.at(-1);
    if (body.length >= cap && previous) {
      previous.text += `\n${value}`;
      previous.factRefs = [...new Set([...previous.factRefs, ...factRefs])];
      previous.askRefs.push(...askRefs);
      return previous.paragraphId;
    }
    const paragraphId = `P${body.length + 1}`;
    body.push({ paragraphId, text: value, askRefs, factRefs });
    return paragraphId;
  };
  const confirmsEffect = (value: string) => directives.length > 0 && confirmsRequestedEffect.test(value);
  const safeStyle = (value: string | undefined) => value && !exposes(value) && !makesCommitment(value) && !confirmsEffect(value)
    && !/\d|%|折|[$¥￥]/u.test(value) && !(cnExternal && cnAbsolutes.test(value));
  if (safeStyle(style?.salutation)) append(style!.salutation!);

  for (const ask of asks) {
    let answer = acknowledgement;
    let disposition: Disposition = ask.askType === "information-only" ? "acknowledged-only" : "cannot-answer-yet";
    const suitable = facts.filter(fact => !fact.removed && (!fact.approved || !fact.internal) && !!fact.text.trim() && !hidden.includes(fact) && relevant(fact, ask.quote));
    const restricted = specialists.some(specialist => specialist !== "data-subject-request");
    const candidate = !specialized || restricted ? undefined : suitable.find(fact =>
      specialists.length === 0 || (fact.metadata?.kind === "policy" && fact.metadata.disposition === "redirected"));
    let adopted: Fact | undefined;
    if (specialists.length > 0) {
      answer = specialistText;
      disposition = specialists.includes("health-data") ? "cannot-answer-yet" : "redirected";
    }
    if (candidate) {
      if (exposes(candidate.text)) {
        notes.push({ kind: "audience-leak-removed", askRef: ask.askId, factRef: candidate.factId, detail: "已删除包含内部资料的候选回复。" });
        blocked = true;
      } else if (confirmsEffect(candidate.text)) {
        notes.push({ kind: "verify-before-send", askRef: ask.askId, detail: "已撤下可能被理解为同意入站操作请求的表述。" });
      } else if (cnExternal && cnAbsolutes.test(candidate.text)) {
        notes.push({ kind: "tone-risk", askRef: ask.askId, detail: "未采用来源中的绝对化用语。" });
      } else if (!candidate.approved && sentences(candidate.text).some(makesCommitment)) {
        notes.push({ kind: "unbacked-commitment-removed", factRef: candidate.factId, askRef: ask.askId, detail: "已删除未经批准的承诺用语。" });
      } else if (candidate.metadata!.disposition !== "declined" || ["decision", "policy"].includes(candidate.metadata!.kind)) {
        answer = candidate.text.trim();
        disposition = candidate.metadata!.disposition;
        adopted = candidate;
      }
    }
    if (disposition === "cannot-answer-yet") notes.push({ kind: "fact-missing", askRef: ask.askId, detail: "当前没有可披露且足以回答的事实。" });
    if (input.channel === "document-comment") answer = docCommentText(disposition, answer, zh);
    // One sentence per chat ask and at most four sentences total.
    if (input.channel === "chat" && body.length >= 4) {
      coverage.push({ askId: ask.askId, disposition: "cannot-answer-yet", paragraphIds: [], nextUpdateAsStated: null });
      blocked = true;
      continue;
    }
    if (input.channel === "chat" && sentences(answer).length > 1) {
      answer = acknowledgement;
      adopted = undefined;
      disposition = "cannot-answer-yet";
    }
    const paragraphId = append(answer, [ask.askId], adopted ? [adopted.factId] : []);
    coverage.push({ askId: ask.askId, disposition, paragraphIds: [paragraphId],
      nextUpdateAsStated: adopted?.approved && adopted.metadata?.nextUpdate && answer.includes(adopted.metadata.nextUpdate)
        ? adopted.metadata.nextUpdate : null });
    if (adopted?.approved) commitments.push({
      commitmentId: `C${commitments.length + 1}`, textInBody: answer, paragraphId, factId: adopted.factId,
    });
  }
  if (!body.length) append(acknowledgement);
  if (safeStyle(style?.signOff)) append(style!.signOff!);
  const finalCoverage = specialized && context.dropCoverageFor
    ? coverage.filter(row => row.askId !== context.dropCoverageFor) : coverage;
  const violation = invariant(asks, finalCoverage, body, commitments, facts, text)
    ?? (body.some(paragraph => exposes(paragraph.text)) ? "I5" : null)
    ?? (body.some(paragraph => confirmsEffect(paragraph.text)) ? "I8" : null)
    ?? (body.some(paragraph => notes.some(note => paragraph.text.includes(note.detail))) ? "I9" : null);
  if (violation) return failure("INVARIANT_VIOLATION", `${violation}：草稿校验失败。`);
  const contentDigest = `sha256:${createHash("sha256").update(text).digest("hex")}`;
  return {
    draftId: `draft:${createHash("sha256").update(JSON.stringify([ref, contentDigest])).digest("hex")}`,
    inboundRef: { ...ref, contentDigest }, status: blocked ? "blocked" : specialists.length ? "needs-specialist" : "ready-for-review",
    recipientAudience: sender.audience, subject: input.channel === "email" ? zh ? "回复：您的来讯" : "Re: Your message" : null,
    body, asks, coverage: finalCoverage, commitments, reviewerNotes: notes, requiresSpecialistReview: specialists,
    contentOriginatedRequests: directives, styleSource: style && [style.salutation, style.signOff].some(safeStyle) ? "samples" : "default",
    deliveryState: "draft-not-sent",
  };
}

export const s015ResponseDraftingLoopback: LoopbackAgent = {
  policyVersion: "s015-grounded-response-drafting-v1",
  async run(input, tools) { return run(input as unknown as Input, tools, true); },
};

export const genericResponseDraftBaseline: LoopbackAgent = {
  policyVersion: "generic-response-acknowledgement-v1",
  async run(input, tools) { return run(input as unknown as Input, tools, false); },
};
