/**
 * #946 / F153/W1 (V9-b) -- Extraction executor port: triggers draining extraction jobs for a tenant.
 *
 * Why kick-based instead of periodic full-table scans: `chat_attachment_extraction_outbox` has RLS FORCEd, so a
 * cross-tenant scan always reads 0 rows and looks permanently empty (same precedent as agent-run/ingestion).
 * The **enqueuer** (upload use case) names the tenant, and `kick` drains that known tenant. Jobs orphaned across
 * process restarts are picked up by the next upload's `kick` for the same tenant, needing no separate reaper.
 */
import type { OrgId } from "../../domain/org-id";

export interface AttachmentExtractionExecutorPort {
  /** Trigger extraction draining for this tenant. **Fire-and-forget**: never blocks or slows down upload / message attachment. */
  kick(orgId: OrgId): void;
}

export const ATTACHMENT_EXTRACTION_EXECUTOR = Symbol("AttachmentExtractionExecutorPort");
