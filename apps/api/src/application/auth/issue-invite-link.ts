/**
 * `IssueInviteLink` (F15 / UC-1.3) -- Orchestration. Agnostic to HTTP and PostgreSQL.
 *
 * Does: (1) Authorization check (only this project's facilitator may issue)
 *       (2) 4-way identity choice → persisted role (single conversion point)
 *       (3) Compute `expiresAt` from TTL tier (values from contract enum literals; see `domain/auth/invite-link.ts`)
 *       (4) Invite code: **only issued for the main link**.
 *
 * Does NOT do: **QR code rendering**. Contract `out.qrPayload` always equals `url` here --
 * "degrade to a copyable plain URL when QR service is unavailable, never fail silently" (`usecases.md`)
 * means the QR code is a **presentation** layer whose payload is that URL. Rendering a PNG on the backend
 * would turn that `AUTH_SERVICE_UNAVAILABLE` degradation path into a backend concern when it belongs to the frontend.
 * ⇒ This is not "unimplemented"; this layer only owes a payload.
 */
import {
  inviteCodeForDisplay,
  linkExpiresAt,
  newInviteCode,
  newInviteLinkId,
  newInviteLinkToken,
  projectRoleOf,
  type InviteLinkKind,
  type InviteLinkValidity,
  type ParticipantIdentityChoice,
} from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import { assertCanManageInviteLinks, type InviteLinkActor } from "./invite-link-authz";
import type { InviteLinkRepository } from "./invite-link-ports";

export interface IssueInviteLinkDeps {
  readonly repo: InviteLinkRepository;
  /** Injected so "expires after 24 hours" can be asserted without waiting 24 hours. */
  readonly now?: () => Date;
  /**
   * Public URL prefix (`https://…/w/<project>`). Injected rather than constant:
   * the domain is a **deployment fact**; hardcoding it in application would duplicate it against frontend config.
   */
  readonly baseUrl?: string;
}

export interface IssueInviteLinkInput extends InviteLinkActor {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly kind: InviteLinkKind;
  readonly groupId: string | null;
  readonly identity: ParticipantIdentityChoice;
  readonly validity: InviteLinkValidity;
}

export interface IssueInviteLinkOutput {
  readonly linkId: string;
  readonly url: string;
  readonly token: string;
  /** Display form (hyphen every 4 chars). Stored in DB as the raw unhyphenated value. */
  readonly inviteCode: string | null;
  readonly qrPayload: string | null;
  readonly replayed: boolean;
}

/**
 * ⚠ Exported rather than file-private: `get-checkin-board` must reconstruct the URLs for the **same**
 * links to display on-site (`links[].url`); duplicating the literal in two places would be another single-source violation.
 */
export const DEFAULT_BASE_URL = "https://workspacex.invalid";

export async function issueInviteLink(
  deps: IssueInviteLinkDeps,
  input: IssueInviteLinkInput,
): Promise<IssueInviteLinkOutput> {
  assertCanManageInviteLinks(input);

  // Group links require a group number; main links must omit it. A DB CHECK constraint backs this up,
  // but that would surface outside this layer as a 23514 error -- catching it here returns a contract error code.
  if ((input.kind === "group") !== (input.groupId !== null)) {
    throw new OrgAdminError("VERSION_CHANGED");
  }

  const now = (deps.now ?? (() => new Date()))();
  const projectRole = projectRoleOf(input.identity);

  /**
   * Invite codes are **only issued for main links** (`user_visible_behavior` verbatim:
   * "main link `?r=member` with 3 TTL tiers, copy/QR, invite code KCK-8F21-EU24",
   * while the group-link clause specifies only "one group link per group").
   *
   * ⚠ Implemented **as written**, not ruling that group links may never have codes.
   *   Adding codes to group links later is a one-line addition; removing them is a breaking change.
   */
  const inviteCode = input.kind === "main" ? newInviteCode() : null;

  const issued = await deps.repo.issue({
    linkId: newInviteLinkId(),
    orgId: input.orgId,
    projectId: input.projectId,
    actorId: input.actorId,
    kind: input.kind,
    groupId: input.groupId,
    projectRole,
    validity: input.validity,
    token: newInviteLinkToken(),
    inviteCode,
    expiresAt: linkExpiresAt(now, input.validity),
    now,
  });

  /**
   * `?r=` is a **display-only readable parameter**; authority always lives in the server's `linkId → project_role` mapping.
   * Appended to the URL here only because the prototype includes it (`?r=member`), not because anything reads it.
   * ⚠ Contract `KNOWN_CONTRACT_GAPS.OA4`: nothing at the contract level fails if the frontend trusts `?r=`.
   *   In this implementation it never enters any decision path -- `consume` only accepts `token`.
   */
  const base = deps.baseUrl ?? DEFAULT_BASE_URL;
  const url =
    input.kind === "group"
      ? `${base}/w/${input.projectId}/g/${input.groupId}?r=${input.identity}&t=${issued.token}`
      : `${base}/w/${input.projectId}?r=${input.identity}&t=${issued.token}`;

  return {
    linkId: issued.linkId,
    url,
    token: issued.token,
    inviteCode: issued.inviteCode === null ? null : inviteCodeForDisplay(issued.inviteCode),
    // See file header: the payload is that URL; the QR code is just a presentation layer.
    qrPayload: url,
    replayed: issued.replayed,
  };
}
