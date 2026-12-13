/**
 * `SwitchOrgAtLogin` (F22) -- F22 use case in `usecases.md`, coverage V5, UC-1.5 V10 ③④.
 *
 * ## ⚠ The most important property of this file is **how short it is**
 *
 * `usecases.md` states verbatim:
 *
 *   > It does not reimplement switching -- `identity.switchOrganization` already owns the complete
 *   > side-effect semantics (clear project context, clear auth cache, re-evaluate for the new org, O-12).
 *   > This use case only handles the session-side half, then **calls it**. Writing both sides separately
 *   > would be the eighth drift.
 *
 * Therefore there is no `clearProjectScoped`, no `invalidateUser`, and no `setOrg` here --
 * those three belong to the callee, and rewriting them here would create a second implementation.
 * A second implementation fails in the sneakiest way: **both keep running**, and when the identity
 * side later adds a fourth side effect (e.g., clearing Context Pack cache), users hitting
 * `/auth/switch-org` will miss it with zero errors.
 *
 * ⚠ This discipline is not guarded only by comments: `tests/auth/multi-org-membership.test.ts`
 * parses this file and asserts that it **calls** `switchOrganization` and **does not** touch those
 * three side effects itself. When "do not reimplement" can be checked mechanically, it shouldn't
 * remain just a convention.
 *
 * ## What is "the session-side half"
 *
 * Guard's principal comes from `validateSession`, which reads `currentOrgId` from the Redis bearer
 * session record. `identity.switchOrganization` cannot touch that record (it writes to identity's
 * own `SessionStore`, which stores per-user project-level context). ⇒ Without this half, after
 * switching **the server still sees the old org** while the UI shows the new one. See contract
 * `KNOWN_CONTRACT_GAPS.C8`.
 *
 * ## Order: verify membership first, then update the session
 *
 * `switchOrganization` throws `NoOrgMembershipError` if membership does not exist. Calling it first
 * guarantees a failed switch **never** leaves a session pointing at an unauthorized org.
 * Doing the reverse (updating session before verifying) would point the user's session at an org
 * they don't belong to on the failure path, and RLS would make every read return empty -- looking
 * like "everything vanished after switching", an auth bug disguised as data loss.
 */
import type { OrgId } from "../../domain/org-id";
import { switchOrganization, type SwitchOrgDeps } from "../identity/switch-organization";
import type { SessionTokenStore } from "./ports";
import type { OrganizationRow } from "../identity/ports";
import { AuthError } from "./errors";
import { checkSession } from "../../domain/auth/session-lifetime";
import type { Clock } from "./ports";

export interface SwitchOrgAtLoginDeps {
  readonly sessions: SessionTokenStore;
  readonly clock: Clock;
  /** Forwarded verbatim to `identity.switchOrganization` -- this use case interprets none of them. */
  readonly identity: SwitchOrgDeps;
}

export interface SwitchOrgAtLoginInput {
  /**
   * ⚠ Over HTTP this travels in the Authorization header, not the body (contract `switchOrgAtLogin.in` only has `toOrgId`).
   * The application-layer signature preserves `{ sessionToken, toOrgId }` from `usecases.md`.
   */
  readonly sessionToken: string;
  readonly toOrgId: OrgId;
}

export interface SwitchOrgAtLoginOutput {
  readonly org: OrganizationRow;
}

export async function switchOrgAtLogin(
  deps: SwitchOrgAtLoginDeps,
  input: SwitchOrgAtLoginInput,
): Promise<SwitchOrgAtLoginOutput> {
  /* 1. Session must be live, and failure reasons must be distinguishable.
   *
   * ⚠ Intentionally not reusing `validateSession`: it collapses all three cases to null (Guard only
   * needs a structural "non-null principal"). In this use case's contract err, `SESSION_EXPIRED` and
   * `SESSION_REVOKED` are **two distinct codes** -- `usecases.md` explicitly notes "users need to know
   * whether they were kicked out or timed out". Reusing it would silently drop that distinction. */
  const record = await deps.sessions.findByToken(input.sessionToken);
  if (record === null) throw new AuthError("SESSION_EXPIRED");
  const invalid = checkSession(record, deps.clock.now().getTime());
  if (invalid !== null) throw new AuthError(invalid);

  /* 2. The actual switch -- call, do not rewrite.
   * Throws `NoOrgMembershipError` when membership does not exist, bubbling to the controller as 404. */
  const result = await switchOrganization(deps.identity, {
    userId: record.userId,
    toOrgId: input.toOrgId,
  });

  /* 3. The session-side half.
   *
   * ⚠ Only mutate the session once we reach here: the previous step already confirmed membership.
   * Returning false means the session disappeared between the two steps (concurrent logout / revoke),
   * in which case we **must not** report success -- the client would render the new org and hit 401 on the next request. */
  const moved = await deps.sessions.setCurrentOrg(input.sessionToken, input.toOrgId);
  if (!moved) throw new AuthError("SESSION_REVOKED");

  return { org: result.org };
}
