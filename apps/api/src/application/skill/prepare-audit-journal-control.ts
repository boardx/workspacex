import { createHash } from "node:crypto";
import {
  AuditApprovalRegister, AuditJournalControlInput, AuditJournalControlRequest, AuditPostingRegister,
} from "@repo/contracts/audit-journal-control-candidate";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

export async function prepareAuditJournalControl(
  sources: CurrentProjectSourceBytes, actor: { orgId: OrgId; userId: string }, raw: unknown,
) {
  try {
    const request = AuditJournalControlRequest.parse(raw);
    const read = async (reference: typeof request.postings) => {
      const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, request.projectId, reference);
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes || metadata.versionId !== reference.versionId ||
          metadata.contentHash !== reference.expectedSha256 ||
          createHash("sha256").update(bytes).digest("hex") !== reference.expectedSha256) throw new Error();
      return {
        source: { versionId: metadata.versionId, artifactId: metadata.artifactId, sha256: metadata.contentHash },
        data: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [postings, approvals] = await Promise.all([read(request.postings), read(request.approvals)]);
    if (postings.source.artifactId === approvals.source.artifactId) return null;
    return AuditJournalControlInput.parse({
      projectId: request.projectId, sources: { postings: postings.source, approvals: approvals.source },
      postings: AuditPostingRegister.parse(postings.data), approvals: AuditApprovalRegister.parse(approvals.data),
    });
  } catch {
    return null;
  }
}
