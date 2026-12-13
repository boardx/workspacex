/**
 * F03 -- `ListDeviceSessions` / `KickDeviceSession` (org-admin `usecases.md` Section 5).
 *
 * ## Authority level of this capability
 *
 * `KNOWN_CONTRACT_GAPS.OA1` states verbatim that the entire device-and-session area is missing
 * prototype confirmation: 30-day TTL / device fingerprint / kick-session **all originate from
 * `[Backlog]`**, and the shapes of `listDeviceSessions` / `kickDeviceSession` **are proposals,
 * not signed-off decisions**. This file implements that proposal without silently promoting it to
 * a confirmed requirement: every shape comes verbatim from `packages/contracts/src/org-admin.ts`
 * with zero invented fields.
 *
 * ## The one invariant genuinely enforced: I-32
 *
 * "A kicked session becomes invalid on its **next** request, without waiting for natural expiry."
 * This file does not enforce it -- this file only writes the revocation mark; invalidation is
 * evaluated in `checkSession` (`domain/auth/session-lifetime.ts`, revocation before expiry) and
 * enforced at `validateSession` -> `PrincipalGuard`. This is deliberate: **the correctness of
 * kicking a session must not depend on the kick code itself**, otherwise "shown as kicked in the
 * list" and "that device can no longer get in" would just be two claims from the same code.
 *
 * ## Own sessions only
 *
 * `usecases.md` `pre` verbatim: "can only list/kick **own** sessions -- this UC does not let
 * admins kick others; that belongs to `RemoveOrgMember`". Both use cases therefore **accept only
 * a single `userId` from the principal**, with no parameter to act on behalf of another user.
 * Ownership is checked again in `SessionTokenStore.revokeSession`.
 */
import { orgAdmin as C } from "@repo/contracts";
import type { z } from "zod";
import { checkSession } from "../../domain/auth/session-lifetime";
import type { Clock, SessionTokenStore } from "./ports";

export interface DeviceSessionDeps {
  readonly sessions: SessionTokenStore;
  readonly clock: Clock;
}

export type ListDeviceSessionsOutput = z.infer<typeof C.operations.listDeviceSessions.out>;
export type KickDeviceSessionOutput = z.infer<typeof C.operations.kickDeviceSession.out>;

export interface ListDeviceSessionsInput {
  /** Always from the principal. Contract `in` is `{}` -- the list can **only** be the caller's own. */
  readonly userId: string;
  /**
   * The session used by the current request, to mark `current: true`.
   * `null` = unresolvable (e.g., test-injected principal instead of a bearer token) --
   * in that case **every row has `current: false`** rather than picking an arbitrary row.
   */
  readonly currentSessionId: string | null;
}

/**
 * Lists **still-active** device sessions.
 *
 * ⚠ Revoked/expired records **are excluded from the list**, yet remain in storage (I-7).
 *   Both matter: leaving a kicked device in the UI makes users think the kick failed and retry;
 *   deleting records makes "who was kicked when" unanswerable.
 *   ⇒ Filtering happens at the **read layer**, not by deleting data.
 *   `listForUser` still returns all rows, so tests can directly assert that the record remains marked.
 *
 * ⚠ Ordering: descending by last active. Not specified in any spec; a presentation rule chosen here
 *   rather than left to the frontend so both sides do not sort "which device I just used" differently.
 */
export async function listDeviceSessions(
  deps: DeviceSessionDeps,
  input: ListDeviceSessionsInput,
): Promise<ListDeviceSessionsOutput> {
  const now = deps.clock.now().getTime();
  const all = await deps.sessions.listForUser(input.userId);
  const live = all.filter((s) => checkSession(s, now) === null);
  const sessions = live
    .slice()
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    .map((s) => ({
      id: s.id,
      device: s.device,
      location: s.location,
      // Contract `out` uses ISO strings; storage uses epoch ms (comparable without parsing).
      // Conversion happens only in this single place.
      lastActiveAt: new Date(s.lastActiveAt).toISOString(),
      current: input.currentSessionId !== null && s.id === input.currentSessionId,
    }));
  return { sessions };
}

/** Contract-level failure for kicking a session. `reasonCode` is constrained by contract `err`. */
export class DeviceSessionError extends Error {
  constructor(readonly reasonCode: (typeof C.operations.kickDeviceSession.err)[number]) {
    super(reasonCode);
    this.name = "DeviceSessionError";
  }
}

export interface KickDeviceSessionInput {
  readonly userId: string;
  readonly targetSessionId: string;
  /**
   * Contract is `z.literal(true)`: secondary confirmation cannot be bypassed at the **contract** level.
   *
   * ⚠ Checked again here, not redundant. `ZodBodyPipe` only validates HTTP entry points;
   *   future callers (background jobs, CLI) will not pass through that pipe, and kicking a user's
   *   device without confirmation is irreversible.
   */
  readonly confirmed: boolean;
}

/**
 * Kicks (revokes) a session.
 *
 * ⚠ "Not found / not mine / already purged from storage" all return `VERSION_CHANGED`.
 *
 *   **This is a known contract gap, not an invented semantic.** `kickDeviceSession.err` is the
 *   closed set `[NO_ORG_MEMBERSHIP, VERSION_CHANGED, AUTH_SERVICE_UNAVAILABLE]`, which has **no**
 *   code for "target session does not exist". Moreover, per `pre` (own sessions only), those three
 *   cases must be indistinguishable to the caller -- otherwise this becomes a session-ID existence
 *   oracle. `VERSION_CHANGED` is the only member in the closed set that conveys "the target you saw
 *   is no longer in that state".
 *
 *   ⇒ Logged on the issue: either add a contract code or explicitly document that not-found maps to
 *     `VERSION_CHANGED`. Either requires human sign-off; agents must not add members to `OrgAdminError`.
 *
 * ⚠ Idempotent: repeated kicks return the same `revokedAt` (guaranteed by the storage layer).
 */
export async function kickDeviceSession(
  deps: DeviceSessionDeps,
  input: KickDeviceSessionInput,
): Promise<KickDeviceSessionOutput> {
  // ⚠ Deliberately **not** `DeviceSessionError`: `confirmed` is `z.literal(true)` in the contract,
  //   so `false` is not a "contract-level failure", it is a caller contract violation.
  //   Giving it a `reasonCode` would surface it in the response body as a user-actionable condition.
  if (input.confirmed !== true) {
    throw new Error("kickDeviceSession requires confirmed: true (contract: z.literal(true))");
  }
  const result = await deps.sessions.revokeSession(
    input.userId,
    input.targetSessionId,
    deps.clock.now(),
  );
  if (result === null) throw new DeviceSessionError("VERSION_CHANGED");
  return {
    revokedAt: new Date(result.revokedAt).toISOString(),
    affectedDevice: result.device,
  };
}
