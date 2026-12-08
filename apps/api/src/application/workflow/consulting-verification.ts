import type { z } from "zod";
import { ConsultingVerificationScope, type ConsultingVerificationReceipt } from "@repo/contracts/workflow-runtime";
import type { ObjectStore } from "../artifact/ports";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { WorkflowUseCaseError } from "./workflow-errors";

export type ConsultingScope = z.infer<typeof ConsultingVerificationScope>;

export type ApprovedVerificationSource = {
  artifactId: string;
  artifactVersionId: string;
  version: number;
  sizeBytes: number;
  contentHash: string;
  objectKey: string;
  approvedBy: string;
  decidedAt: string;
};

export interface ConsultingVerification {
  approvedSource(orgId: string, userId: string, scope: ConsultingScope): Promise<ApprovedVerificationSource | null>;
  verify(orgId: string, userId: string, scope: ConsultingScope): Promise<ConsultingVerificationReceipt>;
}

export function consultingVerificationScope(raw: unknown): ConsultingScope {
  const parsed = ConsultingVerificationScope.safeParse(raw);
  if (!parsed.success) throw new WorkflowUseCaseError("trigger_input_invalid", "consulting verification scope is invalid");
  return parsed.data;
}

export function buildConsultingVerification(
  approvedSource: ConsultingVerification["approvedSource"],
  store: ObjectStore,
): ConsultingVerification {
  return {
    approvedSource,
    async verify(orgId, userId, scope) {
      const source = await approvedSource(orgId, userId, scope);
      if (!source) throw new Error("CONSULTING_VERIFICATION_REVIEW_CHANGED");
      // Keep synchronous verification bounded. The workflow records verified originals, including PDFs.
      if (source.sizeBytes > 16 * 1024 * 1024) throw new Error("CONSULTING_VERIFICATION_FILE_LIMIT");
      const metadata = await store.head(source.objectKey);
      if (!metadata || metadata.sizeBytes !== source.sizeBytes) throw new Error("CONSULTING_VERIFICATION_INTEGRITY");
      const bytes = await store.get(source.objectKey);
      if (!bytes || bytes.length !== source.sizeBytes) throw new Error("CONSULTING_VERIFICATION_INTEGRITY");
      const sha256 = computeContentHash(bytes);
      if (sha256 !== source.contentHash && versionContentHash([sha256]) !== source.contentHash) {
        throw new Error("CONSULTING_VERIFICATION_INTEGRITY");
      }
      // Check again after I/O: a replacement that landed while reading must not write a success.
      const current = await approvedSource(orgId, userId, scope);
      if (!current || current.artifactVersionId !== source.artifactVersionId) {
        throw new Error("CONSULTING_VERIFICATION_REVIEW_CHANGED");
      }
      return {
        ...scope,
        artifactId: source.artifactId,
        artifactVersionId: source.artifactVersionId,
        version: source.version,
        reviewDecidedBy: source.approvedBy,
        reviewDecidedAt: source.decidedAt,
        sha256,
        sizeBytes: bytes.length,
        result: "verified",
      };
    },
  };
}
