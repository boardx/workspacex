"use strict";

function exactSource(expected, actual) {
  return expected.documentId === actual.documentId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function answerDocumentationQuestion(input) {
  if (input.syntheticOnly !== true) throw new Error("S127_SYNTHETIC_INPUT_REQUIRED");
  const { workspaceId, question, documentIndex, excerpts } = input;
  if (excerpts.some(excerpt => excerpt.workspaceId !== workspaceId)) throw new Error("S127_SCOPE_MISMATCH");
  if (new Set(documentIndex.map(({ key, locale }) => key + "/" + locale)).size !== documentIndex.length) {
    throw new Error("S127_AMBIGUOUS_DOCUMENT_INDEX");
  }
  const indexed = documentIndex.filter(entry => entry.key === question.key);
  const scoped = indexed.find(entry => entry.locale === question.locale);
  const eligibleExcerpts = scoped ? excerpts.filter(excerpt => excerpt.key === scoped.key &&
    excerpt.locale === scoped.locale && exactSource(scoped.source, excerpt.source)) : [];
  const texts = new Set(eligibleExcerpts.map(excerpt => excerpt.text));
  let status = "question-not-indexed";
  if (indexed.length) status = "locale-not-indexed";
  if (scoped) status = "exact-edition-unavailable";
  if (texts.size > 1) status = "conflicting-excerpts";
  if (texts.size === 1) status = "documentation-excerpt";
  const found = status === "documentation-excerpt";
  return {
    summary: found ? "Found a synthetic documentation excerpt at the indexed edition." : "No unambiguous excerpt is available for this question and locale.",
    workspaceId, question, status,
    answer: found ? eligibleExcerpts[0].text : null, citation: found ? scoped.source : null,
    validation: "matched-document-topic-locale-and-exact-edition",
    assumptions: ["synthetic-internal-documentation"], riskFlags: ["no-personnel-determination"],
    recommendation: "ask-document-owner-if-source-is-unavailable-or-unclear", humanReviewRequired: true,
  };
}
module.exports = { answerDocumentationQuestion };
