/**
 * `ResumeLiveSession` (F13 / UC-1.2 R4, exception #3 of 3) -- Reopen link after disconnect / device switch.
 *
 * ⚠ **Does not rely on browser cookies** (I-23): recovery credentials are "verified phone + roster
 *   entry", checking the same data as F12 `joinByGroupLink` (valid token AND phone on roster) --
 *   additionally requiring that this roster entry **has already joined before** (an open
 *   `live_sessions` row exists); otherwise it is not a "resume" and belongs on `JoinByGroupLink`'s
 *   initial-join path.
 * ⚠ On device takeover, **the old device's session is immediately invalidated and notified**:
 *   `takeoverOf` in the output is that old device's `deviceId`, which the interface layer uses to
 *   render the "Your account was signed in on another device" notice.
 * ⚠ Returns to the **same group and stage** with no loss of group outputs: the repository runs
 *   `UPDATE device_id` on the **same** `live_sessions` row without creating a new row or changing
 *   `group_id` / `entered_at_stage_id` -- that is what "no outputs lost" means at the data layer:
 *   outputs (sticky notes, etc.) attach to `participant_id` / `group_id`, both left untouched.
 */
import { normalizePhone } from "./upsert-participant-roster";
import { OrgAdminError } from "./org-invite-errors";
import type { JoinRepository } from "./join-ports";

export interface ResumeLiveSessionDeps {
  readonly repo: JoinRepository;
  readonly now?: () => Date;
}

export interface ResumeLiveSessionUseCaseInput {
  /** ⚠ Same I-10 as F12: missing token is always rejected. */
  readonly linkToken: string | null;
  readonly phone: string | null;
  /** SMS verification code. No verification service is wired in this round (`RequestJoinCode` is out of F13 scope),
   *  so only non-emptiness is required -- real verification will be added when the SMS service is integrated, without faking it here. */
  readonly code: string | null;
  readonly deviceId: string | null;
}

const STUB_STAGE = { id: "stage-pending", index: 0, total: 1 } as const;

export interface ResumeLiveSessionOutput {
  readonly guestIdentityId: string;
  readonly groupId: string;
  readonly stage: typeof STUB_STAGE;
  /** Id of the displaced old device; null = no takeover occurred. */
  readonly takeoverOf: string | null;
}

export async function resumeLiveSession(
  deps: ResumeLiveSessionDeps,
  input: ResumeLiveSessionUseCaseInput,
): Promise<ResumeLiveSessionOutput> {
  if (input.linkToken === null || input.linkToken === "") {
    throw new OrgAdminError("LINK_TOKEN_REQUIRED");
  }
  if (input.phone === null || input.phone.trim() === "") {
    throw new OrgAdminError("PHONE_NOT_ON_ROSTER");
  }
  if (input.code === null || input.code.trim() === "") {
    // Contract requires code min(1); ValidationPipe should have caught it earlier, checked defensively here.
    throw new Error("resumeLiveSession: code 为空——契约校验应已在此之前拦下。");
  }
  if (input.deviceId === null || input.deviceId.trim() === "") {
    throw new Error("resumeLiveSession: deviceId 为空——契约校验应已在此之前拦下。");
  }

  const result = await deps.repo.resumeLiveSession({
    token: input.linkToken,
    phone: normalizePhone(input.phone),
    deviceId: input.deviceId,
    now: (deps.now ?? (() => new Date()))(),
  });

  if (!result.ok) {
    if (result.reason === "not-found") throw new OrgAdminError("LINK_REVOKED");
    if (result.reason === "phone-not-on-roster") throw new OrgAdminError("PHONE_NOT_ON_ROSTER");
    if (result.reason === "no-active-session") throw new OrgAdminError("PHONE_NOT_ON_ROSTER");
    const CODE = {
      revoked: "LINK_REVOKED",
      expired: "LINK_EXPIRED",
      used: "LINK_ALREADY_USED",
    } as const;
    throw new OrgAdminError(CODE[result.reason]);
  }

  const r = result.resumed;
  return {
    guestIdentityId: r.guestIdentityId,
    groupId: r.groupId,
    stage: STUB_STAGE,
    takeoverOf: r.takeoverOf,
  };
}
