import { orgAdmin } from "@repo/contracts";
import { ApiError, apiRequest } from "@/lib/api-client";

const accept = orgAdmin.operations.acceptOrgInviteLink;

/** Always use the credentials of the account that chose to join. */
export function acceptSharedInvitation(token: string, sessionToken: string) {
  return apiRequest<typeof accept.out._output>(accept.path, {
    method: accept.method, sessionToken, body: { token },
  });
}

export function sharedInvitationRejection(error: unknown) {
  if (!(error instanceof ApiError)) return null;
  if (error.reasonCode === "QUOTA_EXHAUSTED") return "invitation.quotaFull";
  if (error.reasonCode === "INVITE_NOT_FOUND") return "invitation.sharedInvalid";
  return null;
}
