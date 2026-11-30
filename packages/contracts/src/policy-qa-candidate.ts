import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ documentId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const locale = z.enum(["en-US", "zh-CN"]);
const topic = z.enum(["documentation-home", "templates-location", "help-channel"]);
const citation = z.object({ key: topic, locale, source }).strict();
const excerpt = citation.extend({ workspaceId: id, text: z.string().min(1).max(600) });

export const PolicyQaCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  workspaceId: id,
  question: z.object({ key: topic, locale }).strict(),
  documentIndex: z.array(citation).max(6),
  excerpts: z.array(excerpt).max(12),
}).strict();
export const PolicyQaCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  workspaceId: id,
  question: PolicyQaCandidateInput.shape.question,
  status: z.enum(["documentation-excerpt", "question-not-indexed", "locale-not-indexed", "exact-edition-unavailable", "conflicting-excerpts"]),
  answer: z.string().min(1).max(600).nullable(),
  citation: source.nullable(),
  validation: z.literal("matched-document-topic-locale-and-exact-edition"),
  assumptions: z.tuple([z.literal("synthetic-internal-documentation")]),
  riskFlags: z.tuple([z.literal("no-personnel-determination")]),
  recommendation: z.literal("ask-document-owner-if-source-is-unavailable-or-unclear"),
  humanReviewRequired: z.literal(true),
}).strict().superRefine((result, context) => {
  if ((result.status === "documentation-excerpt") !== (result.answer !== null && result.citation !== null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "An excerpt requires its citation" });
  }
  if (result.status !== "documentation-excerpt" && (result.answer !== null || result.citation !== null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Unavailable answers cannot carry an excerpt or citation" });
  }
});
