/** Shared session issuance after a caller has proved its identity. */
import { SESSION_TTL_MS, type SessionRecord } from "../../domain/auth/session-lifetime";
import type { IdentityRepository } from "../identity/ports";
import { AuthError } from "./errors";
import { SessionStoreUnavailableError, type SessionTokenStore, type TokenFactory } from "./ports";
import type { LoginDeviceContext, LoginOutput } from "./login";

/** Prefix of the F16 personal-local organization id (`newLocalOrgId`). */
const LOCAL_ORG_ID_PREFIX = "org-local-";

/**
 * The organization a fresh session starts in.
 *
 * `listMemberships` has no defined order (`kernel_user_org_ids` has no ORDER BY), and since F16
 * every account holds a personal-local org besides the org it registered into. Picking `orgs[0]`
 * therefore depended on heap layout. The rule here: prefer a non-local (team) org -- the local
 * org is the private fallback, not where a registered member lands -- then the smallest org id,
 * so the answer never depends on row order. Falls back to the local org when it is the only one.
 */
export function pickDefaultOrgId(orgIds: readonly string[]): string | null {
  const sorted = [...orgIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted.find((id) => !id.startsWith(LOCAL_ORG_ID_PREFIX)) ?? sorted[0] ?? null;
}

export async function issueAuthenticatedSession(
  deps: { identity: IdentityRepository; sessions: SessionTokenStore; tokens: TokenFactory },
  userId: string,
  now: Date,
  device: LoginDeviceContext,
): Promise<LoginOutput> {
  const memberships = await deps.identity.listMemberships(userId);
  const orgIds = memberships.map(({ orgId }) => orgId);
  const currentOrgId = pickDefaultOrgId(orgIds);
  const record: SessionRecord = {
    id: deps.tokens.sessionId(),
    userId: userId,
    // uc-1-1 R3 step 3: the login step does NOT let the user pick an organization. It is
    // resolved afterwards, by `identity.switchOrganization`, which owns the post-effects.
    currentOrgId,
    issuedAt: now.getTime(),
    expiresAt: now.getTime() + SESSION_TTL_MS,
    revokedAt: null,
    // F03: DeviceSession and Session are **the same record** (org-admin usecases.md Section 6:
    // `DeviceSessionRepository` and phase-00's `SessionStore` share the same store).
    // Therefore I-33 ("one login produces exactly one DeviceSession") holds structurally here:
    // this function only calls issue() once, with no second place to keep in sync.
    device: device.device,
    location: device.location,
    // Login itself counts as activity. Use issuedAt rather than 0/null: a newly logged-in device
    // showing "Last active: Never" in the list would be misleading.
    lastActiveAt: now.getTime(),
  };
  // Real incident (2026-09-01, traceId 28b6862c-71e1-4ce8-8e3f-3fceb9f8b607): ioredis threw
  // `Error: Connection is closed.` mid-call (peer closed connection during a transient Redis blip).
  // Previously uncaught here, the error bubbled up to `AuthController`, where `toHttp()` did not
  // recognize it (neither `AuthError` nor `PasswordPolicyError`), so `AllExceptionsFilter` turned
  // it into a bare `internal_error` 500 -- users saw "Service temporarily unavailable" (wording
  // happened to match), but it bypassed the contract's `AUTH_SERVICE_UNAVAILABLE` path and left
  //
  // no classifiable reasonCode in logs. `redis-session-token-store.ts`'s header already stated
  // the design intent -- "Redis unavailable => refuse, never degrade", "a thrown error becomes
  // 503 auth_unavailable" -- but that was only implemented on `PrincipalGuard` (verifying an
  // existing session), never on the login path that **issues a new session**.
  //
  // ⚠ 2026-09-01 review (PR #2440 independent review finding #1) -- **only** catch
  //   `SessionStoreUnavailableError` (connection failures classified by
  //   `isRecognisedConnectionFailure` in `redis-session-token-store.ts`), not arbitrary errors.
  //   The initial version used an untyped `catch { ... }`, which would misclassify any exception
  //   from `issue()` (including adapter programming bugs, JSON serialization failures, or new error
  //   classes from a future non-Redis implementation) as "Redis is down" -- conflating dependency
  //   outages with code bugs. Unrecognized exceptions are rethrown as-is to `AllExceptionsFilter`
  //   as `internal_error`: the honest answer when it is not a Redis blip.
  //
  // ⚠ Idempotency (same review, finding #3) -- when `issue()` fails here, `token` (independent
  //   CSPRNG output from `randomToken()`, not derived from `record`) is never returned to the
  //   caller or written to logs/responses (`lint-error-leak` enforces this). Even if Redis
  //   actually committed the `MULTI` (and only the ACK was lost in transit), that session is an
  //   **unknowable** orphan key to everyone (including attackers) -- nobody holds a token to
  //   redeem it, so it cannot authenticate any request and simply expires at its TTL (`EX ttlSeconds`
  //   already set in `redis-session-token-store.ts`'s `issue()`). A user retrying login after
  //   failure gets a **new, independent** session -- consistent with multi-device concurrent
  //   sessions (`device`/`location` fields, F03), requiring no extra deduplication. What actually
  //   needs idempotency protection is "the same token being redeemed into two different sessions",
  //   which is structurally impossible since the token never reaches the caller until `issue()` succeeds.
  let sessionToken: string;
  try {
    sessionToken = await deps.sessions.issue(record);
  } catch (e) {
    if (e instanceof SessionStoreUnavailableError) throw new AuthError("AUTH_SERVICE_UNAVAILABLE");
    throw e;
  }

  return {
    sessionToken,
    userId: userId,
    // IDs only -- no roles (I-9).
    orgs: currentOrgId === null ? [] : [currentOrgId, ...orgIds.filter((id) => id !== currentOrgId)],
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}
