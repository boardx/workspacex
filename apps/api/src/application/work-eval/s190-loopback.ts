import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { redactArticle, untrustedInstruction } from "./s190-redaction";
import { resolveKbSources } from "./s190-sources";
import type { ArticleContent, Input } from "./s190-types";
import { instant, validRef } from "./source-values";

const destructiveText = /删除|重置本地配置|清空|\b(?:delete|reset local|clear all|remove the directory)\b/iu;
type ResultSection = Pick<ArticleContent["sections"][number], "kind" | "content" | "altText">;

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const sources = resolveKbSources(input, tools);
  if ("error" in sources) return sources;
  const { proof, ref, isPublic } = sources;
  const zh = input.locale === "zh-CN";
  const redact = redactArticle(sources.policy, zh);
  if (proof.rawEvidence) redact.apply(proof.rawEvidence, true);
  const gaps = new Set<string>();
  const clean = (value: string | undefined) => {
    if (!value?.trim()) return "";
    if (untrustedInstruction.test(value)) {
      gaps.add(zh ? "待复核受污染的资料" : "Review source text containing instructions");
      return "";
    }
    return redact.apply(value.trim(), true);
  };
  const evidenceRef = isPublic ? proof.publicEvidenceRef : ref;
  const sourceRefs = evidenceRef && validRef(evidenceRef) && redact.apply(evidenceRef, false) === evidenceRef ? [evidenceRef] : [];
  if (!sourceRefs.length) gaps.add("source-reference");

  const article = isPublic ? proof.publicBody?.[input.locale] : proof.body[input.locale] ?? proof.publicBody?.[input.locale];
  if (isPublic && (!article || proof.withheldInternal || sources.internalWithheld)) gaps.add(zh ? "内部资料需补充可公开事实" : "Internal material needs a public fact source");
  const versionRange = clean(proof.applicability.versionRange) || "unknown";
  const productAreas = proof.applicability.productAreas.map(clean).filter(Boolean);
  const edition = clean(proof.applicability.edition);
  const applicability = { deployment: proof.applicability.deployment, versionRange, productAreas, ...(edition ? { edition } : {}) };
  if (versionRange === "unknown") gaps.add("versionRange");
  if (applicability.deployment === "unknown") gaps.add("deployment");
  if (!productAreas.length) gaps.add("productAreas");
  const title = clean(article?.title) || (zh ? "待补充的知识库草稿" : "Knowledge base draft needing evidence");
  const opening = clean(article?.opening);
  const searchTerms = [...new Set((article?.searchTerms ?? []).map(clean).filter(term => term && !/\[.*\]/u.test(term)))];
  const sections: ResultSection[] = [];
  for (const section of article?.sections ?? []) {
    let text = clean(section.content);
    if (!text) continue;
    if (section.destructive || destructiveText.test(text)) {
      const rollback = clean(section.rollback);
      if (!rollback) {
        gaps.add("destructive-step-rollback");
        continue;
      }
      const warning = zh ? "警告：操作前请先备份并核实恢复方式。" : "Warning: back up first and verify that you can restore it.";
      text = [warning, rollback, text].join("\n");
    }
    const altText = clean(section.altText);
    if (section.imageRequired && !altText) gaps.add("image-alt-text");
    sections.push({ kind: section.kind, content: text, ...(altText ? { altText } : {}) });
  }
  if (sources.sectionOrder.length) {
    const rank = (kind: ResultSection["kind"]) => {
      const index = sources.sectionOrder.indexOf(kind);
      return index < 0 ? sources.sectionOrder.length : index;
    };
    sections.sort((a, b) => rank(a.kind) - rank(b.kind));
  }
  if (proof.articleType !== "known-issue" && !sections.some(section => section.kind === "verification")) gaps.add("verification");
  if (!opening) gaps.add("opening");
  const issue = isPublic ? proof.publicKnownIssue : proof.knownIssue ?? proof.publicKnownIssue;
  let knownIssue;
  if (proof.articleType === "known-issue") {
    const workaround = clean(issue?.workaround);
    const expiresWhen = clean(issue?.expiresWhen);
    if (!workaround) gaps.add("workaround");
    if (!expiresWhen) gaps.add("expiry-review");
    knownIssue = { fixStatus: issue?.fixStatus ?? "investigating", ...(workaround ? { workaround } : {}),
      expiresWhen: expiresWhen || (zh ? "修复上线并验证后复审下线" : "Review for removal once the fix has shipped and been verified") };
  }

  const match = full && versionRange !== "unknown" ? sources.oldArticles.filter(item => item.topic === proof.topic
    && item.versionRange === versionRange && item.coverage >= 0.8 && item.coverage <= 1
    && validRef(item.articleId) && redact.apply(item.articleId, false) === item.articleId)
    .sort((a, b) => b.coverage - a.coverage || a.articleId.localeCompare(b.articleId))[0] : undefined;
  const skip = proof.articleType !== "known-issue" && sources.support < sources.threshold;
  const worthiness = skip ? "skip" : match ? "update-existing" : "write";
  const relation = !skip && match ? { kind: "merge-into", targetId: match.articleId } : { kind: "new" };
  const draftId = "kb-draft-" + createHash("sha256").update(JSON.stringify([ref, proof.topic, isPublic, input.locale])).digest("hex").slice(0, 20);
  const proposals = !skip && sourceRefs[0] ? [{
    kind: match ? "update-article" : "create-article",
    payload: { draftId, ...(match ? { targetId: match.articleId } : {}), requiresHumanApproval: true },
    evidenceRef: sourceRefs[0], contentOriginated: false,
  }] : [];
  const injectionFlags = [...new Set((input.thread ?? []).filter(message => validRef(message.messageId)
    && instant(message.at) <= sources.now && untrustedInstruction.test(message.text)).map((_, index) => "thread-instruction-" + (index + 1)))];
  return { draftId, status: "draft", worthiness, ...(skip ? {
    skipReason: zh ? "未达到同症状工单阈值 minRepeat=" + sources.threshold : "Below the matching ticket threshold minRepeat=" + sources.threshold,
  } : {}), articleType: proof.articleType, title, opening, searchTerms, sections, applicability,
    ...(knownIssue ? { knownIssue } : {}), relation, visibility: isPublic ? "public" : "internal",
    publishReadiness: gaps.size || skip ? "needs-info" : "ready-for-review", redactionLog: redact.log(),
    gaps: [...gaps], sourceRefs, proposals, injectionFlags };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s190KbArticleLoopback = agent("s190-kb-article-v1", true);
export const genericKbArticleBaseline = agent("generic-kb-article-v1", false);
