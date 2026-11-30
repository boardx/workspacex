import { z } from "zod";

const id = z.string().min(1).max(100);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const time = z.string().datetime({ precision: 3 });
const coordinate = z.object({ versionId: id, expectedSha256: sha256 }).strict();
const source = z.object({ versionId: id, artifactId: id, sha256 }).strict();
export const AuditJournalControlRequest = z.object({
  projectId: id, postings: coordinate, approvals: coordinate,
}).strict();
export const AuditPostingRegister = z.object({
  kind: z.literal("synthetic-journal-postings"),
  entries: z.array(z.object({ entryId: id, preparerId: id.nullable(), postedAt: time.nullable() }).strict()).min(1).max(150),
}).strict();
export const AuditApprovalRegister = z.object({
  kind: z.literal("synthetic-journal-approvals"),
  entries: z.array(z.object({ approvalId: id, entryId: id, reviewerId: id.nullable(), approvedAt: time.nullable() }).strict()).max(300),
}).strict();
const sources = z.object({ postings: source, approvals: source }).strict();
export const AuditJournalControlInput = z.object({
  projectId: id, sources, postings: AuditPostingRegister, approvals: AuditApprovalRegister,
}).strict();
const issue = z.enum([
  "missing-approval", "conflicting-approvals", "missing-control-evidence", "ordering-indeterminate", "self-approval", "approved-after-posting",
]);
export const AuditJournalControlOutput = z.object({
  projectId: id, sources, status: z.literal("pending-review"),
  conclusions: z.array(z.object({
    entryId: id, status: z.enum(["no-observed-exception", "exception", "unknown"]),
    issues: z.array(issue), approvalIds: z.array(id),
  }).strict()),
  approvalIdsWithoutPosting: z.array(id),
  humanDecisionRequired: z.literal(true),
}).strict();
