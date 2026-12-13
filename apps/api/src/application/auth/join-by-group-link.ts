/**
 * `JoinByGroupLink` (F12 / UC-1.2) -- Registration-free entry: dual check on token + phone
 * allowlist; creates no account, only a guest identity (D-01 + O-06).
 *
 * ⚠ **Both conditions must hold** (I-19): valid token ∧ phone number on this session's roster.
 *   Token only = forwarded link opens to everyone; roster only = token is decorative. Both checks
 *   happen in the same `JoinRepository.joinByGroupLink` transaction; not duplicated here.
 * ⚠ **No account created** (I-18) -- `credentials` table row count is unchanged before and after,
 *   see `tests/auth/join-no-account-created.test.ts`.
 * ⚠ The `stage` structure "comes from 06-onsite-collab; this bundle reads without defining it"
 *   (verbatim from `StagePosition` contract comment). Until the onsite agenda module is built, a
 *   **placeholder stage** (index 0 / total 1) is returned -- not a ruling on onsite-collab; once
 *   that module lands, replace this line with a real read.
 *
 * ## Known gap: `existingSessionId` "already an org member, skip login" branch not implemented
 *
 * `usecases.md`: "if already an org member, take the `existingSessionId` login-free branch without
 * asking for phone". Its credential source is phase-00's `SessionTokenStore` -- a **different
 * store** from the Postgres transaction in `JoinRepository` (see `login.ts` session store note).
 * Cross-store "verify session elsewhere, then atomically write here" needs a two-phase composition
 * not delivered in this timebox; to avoid pretending support while silently skipping phone checks,
 * non-empty values are explicitly rejected with a reason rather than wired to a fake branch.
 * **Not closed by this feature** -- left for a dedicated follow-up (same registration pattern as
 * `KNOWN_CONTRACT_GAPS`).
 */
import { normalizePhone } from "./upsert-participant-roster";
import { OrgAdminError } from "./org-invite-errors";
import type { ProjectRoleValue } from "../../domain/auth/invite-link";
import type { JoinRepository } from "./join-ports";

export interface JoinByGroupLinkDeps {
  readonly repo: JoinRepository;
  /** Guest identity id generator. Tests inject a fixed value to assert idempotent replay. */
  readonly newGuestIdentityId: () => string;
  readonly now?: () => Date;
}

export interface JoinByGroupLinkUseCaseInput {
  /** ⚠ `null` / empty string = request omitted `?t=` entirely. */
  readonly linkToken: string | null;
  readonly phone: string | null;
  /** Login-free branch for existing org members -- see file header "Known gap"; non-empty values are rejected in this iteration. */
  readonly existingSessionId: string | null;
}

/** Placeholder stage until the onsite agenda module is built. See file header. */
const STUB_STAGE = { id: "stage-pending", index: 0, total: 1 } as const;

export interface JoinByGroupLinkOutput {
  readonly guestIdentityId: string;
  readonly projectId: string;
  readonly groupId: string;
  readonly projectRole: ProjectRoleValue;
  readonly alias: string;
  readonly stage: typeof STUB_STAGE;
  readonly redirectedFromLinkGroup: boolean;
}

export async function joinByGroupLink(
  deps: JoinByGroupLinkDeps,
  input: JoinByGroupLinkUseCaseInput,
): Promise<JoinByGroupLinkOutput> {
  /**
   * The other half of I-10: entry requests without a token are always rejected.
   * Stripping `?t=` and accessing directly is rejected (V6a ①) -- this assertion depends on
   * neither roster nor session, and is the only check that can conclude before touching storage.
   */
  if (input.linkToken === null || input.linkToken === "") {
    throw new OrgAdminError("LINK_TOKEN_REQUIRED");
  }

  // See file header "Known gap": login-free branch unsupported in this iteration; reject explicitly rather than faking validation.
  if (input.existingSessionId !== null && input.existingSessionId !== "") {
    throw new OrgAdminError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (input.phone === null || input.phone.trim() === "") {
    // An empty phone number matches no roster row either, semantically identical to "checked, not on roster",
    // so no second error code needs to be invented for it.
    throw new OrgAdminError("PHONE_NOT_ON_ROSTER");
  }

  const result = await deps.repo.joinByGroupLink({
    token: input.linkToken,
    phone: normalizePhone(input.phone),
    candidateGuestIdentityId: deps.newGuestIdentityId(),
    now: (deps.now ?? (() => new Date()))(),
  });

  if (!result.ok) {
    if (result.reason === "not-found") throw new OrgAdminError("LINK_REVOKED");
    if (result.reason === "phone-not-on-roster") throw new OrgAdminError("PHONE_NOT_ON_ROSTER");
    const CODE = {
      revoked: "LINK_REVOKED",
      expired: "LINK_EXPIRED",
      used: "LINK_ALREADY_USED",
    } as const;
    throw new OrgAdminError(CODE[result.reason]);
  }

  const g = result.grant;
  return {
    guestIdentityId: g.guestIdentityId,
    projectId: g.projectId,
    groupId: g.groupId,
    projectRole: g.projectRole,
    alias: g.alias,
    stage: STUB_STAGE,
    redirectedFromLinkGroup: g.redirectedFromLinkGroup,
  };
}
