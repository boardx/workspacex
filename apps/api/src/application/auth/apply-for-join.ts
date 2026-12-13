/**
 * `ApplyForJoin` (F13 / UC-1.2 R4, edge case 2 of 3) -- Off-roster guest applies to join.
 *
 * ⚠ **Creates no identity and writes no roster entry** -- this use case only records a pending application.
 *   "Before approval the guest enters no group and reads no content" (I-21) is guaranteed because
 *   `JoinApplicationRepository.apply` never touches `project_participants`, not by an extra check here.
 * ⚠ About `JOIN_PENDING_APPROVAL`: see `join-application-ports.ts` header --
 *   the contract error enum contradicts `usecases.md` prose; this implementation follows `usecases.md` (idempotent success).
 */
import { normalizePhone } from "./upsert-participant-roster";
import { OrgAdminError } from "./org-invite-errors";
import type { JoinApplicationRepository } from "./join-application-ports";

export interface ApplyForJoinDeps {
  readonly repo: JoinApplicationRepository;
  readonly newApplicationId: () => string;
  readonly now?: () => Date;
}

export interface ApplyForJoinUseCaseInput {
  /** ⚠ `null` / empty string = request omitted `?t=` entirely (same as F12's I-10). */
  readonly linkToken: string | null;
  readonly phone: string | null;
}

export interface ApplyForJoinOutput {
  readonly applicationId: string;
  readonly status: "pending";
}

export async function applyForJoin(
  deps: ApplyForJoinDeps,
  input: ApplyForJoinUseCaseInput,
): Promise<ApplyForJoinOutput> {
  if (input.linkToken === null || input.linkToken === "") {
    throw new OrgAdminError("LINK_TOKEN_REQUIRED");
  }
  if (input.phone === null || input.phone.trim() === "") {
    // Contract `phone` is `z.string().min(1)` so the interface ValidationPipe already rejects empty strings;
    // defensively check here instead of silently passing an empty string down, though no dedicated error code exists --
    // this path should be unreachable after contract validation.
    throw new Error("applyForJoin: phone 为空——契约校验应已在此之前拦下。");
  }

  const result = await deps.repo.apply({
    token: input.linkToken,
    phone: normalizePhone(input.phone),
    candidateApplicationId: deps.newApplicationId(),
    now: (deps.now ?? (() => new Date()))(),
  });

  if (!result.ok) {
    const CODE = {
      "not-found": "LINK_REVOKED",
      revoked: "LINK_REVOKED",
      expired: "LINK_EXPIRED",
      // Contract `applyForJoin.err` has no `LINK_ALREADY_USED` -- a `once` TTL tier on a broadcast/main link could
      // theoretically hit this branch, but join applications use group/main links (24h/7d); conservatively map to `LINK_REVOKED`.
      used: "LINK_REVOKED",
    } as const;
    throw new OrgAdminError(CODE[result.reason]);
  }

  return { applicationId: result.grant.applicationId, status: "pending" };
}
