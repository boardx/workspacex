/**
 * Error surface for general project invitations (#4787) -- one class carrying a member of contract `projectInvitation.ProjectInvitationReason`.
 *
 * One class instead of one class per code: same as `ProjectError` / `OrgAdminError` -- the interface layer maps them to
 * a single response shape; splitting into multiple classes invites separate `catch` blocks that drift into divergent response shapes.
 *
 * ⚠ `.message` is for logs only (`lint-error-leak` forbids the interface layer from reading `.message`); user-facing text
 * comes from the contract's `PROJECT_INVITATION_REASON_TEXT[reasonCode]`, never duplicated here.
 */
import { projectInvitation as C } from "@repo/contracts";
import type { z } from "zod";

export type ProjectInvitationReasonCode = z.infer<typeof C.ProjectInvitationReason>;

export class ProjectInvitationError extends Error {
  readonly reasonCode: ProjectInvitationReasonCode;
  /** Rate-limit errors only: seconds to wait before retrying. */
  readonly retryAfterSeconds: number | null;

  constructor(reasonCode: ProjectInvitationReasonCode, retryAfterSeconds: number | null = null) {
    super(reasonCode);
    this.reasonCode = reasonCode;
    this.retryAfterSeconds = retryAfterSeconds;
    this.name = "ProjectInvitationError";
  }
}
