/** Organization admins invite ordinary members immediately, without peer review.
 * The controller delivers the newly issued bearer through OrgInvitationDelivery;
 * sent_at is written only after the transactional mail provider accepts it.
 */
import { normalizeEmail } from "../../domain/auth/registration";
import {
  newOrgInviteId,
  newOrgInviteToken,
  ORG_INVITE_LINK_VALIDITY_MS,
} from "../../domain/auth/org-invite";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { CreateOrgInviteResult, OrgInviteRepository } from "./org-invite-ports";

export interface InviteOrgMemberDeps {
  readonly repo: OrgInviteRepository;
  /** Injected so the "7 days" rule can be asserted without waiting 7 days. */
  readonly now?: () => Date;
}

export interface InviteOrgMemberInput {
  readonly orgId: OrgId;
  /**
   * Caller already authenticated by Guard.
   * ⚠ Never read from the request body -- that is a forgeable field, and the entire precondition of this path is "caller is an admin".
   */
  readonly actorId: string;
  /** Caller's role in this organization, resolved by identity and passed in. */
  readonly actorOrgRole: string;
  readonly email: string;
  readonly orgRole: string;
  readonly teamId: string | null;
}

export interface InviteOrgMemberOutput {
  readonly inviteId: string;
  readonly status: "pending" | "awaiting-review";
  /**
   * Unallocated quota slots reserved by this call (real ledger since F11; see `quota-exhausted`
   * comment in org-invite-ports.ts and exhaustion check in `pg-org-invite-repository.ts`).
   *
   * ⚠ **0 on idempotent replay** (`result.replayed`) -- that `(org, email, orgRole, teamId)`
   *   already claimed a slot on the first call, so replaying does not claim a second.
   *   A newly created invite (whether `pending` or `awaiting-review`) consumes **1** slot.
   */
  readonly quotaReserved: number;
  /** ⚠ Always false when `status = "awaiting-review"` (I-3). */
  readonly tokenIssued: boolean;
  /**
   * Plaintext token. **Appears only once in the issuance response** (contract `OrgInvite` entity
   * deliberately omits token). Callers must either embed it in an email or discard it; never persist it back.
   */
  readonly token: string | null;
}

export async function inviteOrgMember(
  deps: InviteOrgMemberDeps,
  input: InviteOrgMemberInput,
): Promise<InviteOrgMemberOutput> {
  // V7: project leads / consultants are always rejected.
  //
  // ⚠ Checks the **caller's org-level role**, not whether they hold some project role. The two layers are orthogonal
  // (identity domain.md), and admin member management is an org-level concern -- checking project roles here
  // would let any consultant acting as facilitator in an arbitrary project gain member-invite privileges.
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();
  const status = "pending" as const;

  // Legacy clients cannot use an invitation to grant administrative privileges.
  const token = newOrgInviteToken();
  const tokenExpiresAt =
    token === null ? null : new Date(now.getTime() + ORG_INVITE_LINK_VALIDITY_MS);

  const result: CreateOrgInviteResult = await deps.repo.create({
    inviteId: newOrgInviteId(),
    orgId: input.orgId,
    actorId: input.actorId,
    email: normalizeEmail(input.email),
    orgRole: "consultant",
    teamId: input.teamId,
    status,
    token,
    tokenExpiresAt,
  });

  if (!result.ok) {
    // I-9: when quota is exhausted, **always fail and create no OrgInvite row** -- the repository checks under
    // the same lock and skips insertion (see `pg-org-invite-repository.ts`); here we only map the three reasons to codes.
    if (result.reason === "quota-exhausted") throw new OrgAdminError("QUOTA_EXHAUSTED");
    throw new OrgAdminError(
      result.reason === "already-member" ? "INVITE_ALREADY_MEMBER" : "INVITE_DUPLICATE",
    );
  }

  return {
    inviteId: result.inviteId,
    status,
    // Idempotent replay does not double-deduct quota (verbatim from usecases.md); otherwise this is a real reservation of 1.
    quotaReserved: result.replayed ? 0 : 1,
    tokenIssued: result.tokenIssued,
    // Do not emit the existing invite's token again on replay: that would let any admin read
    // someone else's activation link just by inviting them again. Replayed callers get inviteId, not the token.
    token: result.replayed ? null : token,
  };
}
