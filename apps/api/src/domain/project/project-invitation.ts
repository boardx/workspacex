/**
 * Pure domain rules for general project invitations (#4787): tokens, email normalization,
 * status derivation, usability checks, and resend rate limits. No I/O; shared by repos and use cases.
 *
 * Numeric limits (TTL / cap / cooldown) are declared once in contract `PROJECT_INVITATION_LIMITS`.
 */
import { createHash, randomBytes } from "node:crypto";
import { projectInvitation as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgRole } from "../identity/roles";

export type InvitationKind = z.infer<typeof C.ProjectInvitationKind>;
export type InvitationStoredStatus = z.infer<typeof C.ProjectInvitationStatus>;
export type InvitationSendError = z.infer<typeof C.ProjectInvitationSendError>;

export const LIMITS = C.PROJECT_INVITATION_LIMITS;

/**
 * Org role granted to a new org member joining via project invitation: least-privileged tier
 * (see contract `INVITED_ORG_ROLE`). Read by both `activateProjectInvitation` and logged-in
 * `acceptProjectInvitation`.
 */
export const INVITED_ORG_ROLE: OrgRole = C.INVITED_ORG_ROLE;

export const INVITATION_TTL_MS = LIMITS.ttlDays * 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = LIMITS.resendCooldownSeconds * 1000;
export const DAILY_CAP_WINDOW_MS = 24 * 60 * 60 * 1000;

/** 256-bit CSPRNG, base64url. Grants project entry until expiry/revocation, so never stored in plaintext. */
export function newInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Stored form: SHA-256 hex. 256-bit random tokens do not need slow password hashing. */
export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Invitation row ID. Opaque (appears in lists and logs). */
export function newInvitationId(): string {
  return `pinv-${randomBytes(12).toString("hex")}`;
}

/** Matches `credentials.email`: trimmed and lowercased, without +tag or dot folding. */
export function normalizeInviteEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Basic email syntax check (single `@`, non-empty local/domain, dot in domain, no whitespace, <= 254 chars).
 * Actual deliverability is determined by the mail provider (`MAIL_RECIPIENT_REJECTED`).
 */
export function isPlausibleEmail(normalized: string): boolean {
  if (normalized.length === 0 || normalized.length > 254) return false;
  if (/\s/.test(normalized)) return false;
  const at = normalized.indexOf("@");
  if (at <= 0 || at !== normalized.lastIndexOf("@")) return false;
  const domain = normalized.slice(at + 1);
  return domain.length > 2 && domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

export function expiresAtFrom(now: Date): Date {
  return new Date(now.getTime() + INVITATION_TTL_MS);
}

/**
 * Derives external status from stored status + clock: `pending` past `expiresAt` -> `expired`
 * on read (does not rely on a cron job to flip rows). Single derivation rule.
 */
export function deriveInvitationStatus(row: { status: InvitationStoredStatus; expiresAt: Date }, now: Date): InvitationStoredStatus {
  if (row.status === "pending" && row.expiresAt.getTime() <= now.getTime()) return "expired";
  return row.status;
}

export interface InvitationUseInput {
  readonly kind: InvitationKind;
  readonly status: InvitationStoredStatus;
  readonly expiresAt: Date;
  /** Bound normalized email for email invitations; `null` for link invitations. */
  readonly email: string | null;
  /** Logged-in viewer's email when accepting while signed in; `null` for anonymous activation/preview. */
  readonly viewerEmail: string | null;
}

/**
 * Evaluates whether this invitation can currently be used:
 *   - `invalid`: missing / expired / revoked / already used (collapsed to `INVITATION_INVALID` to prevent enumeration)
 *   - `email-mismatch`: email invitation whose bound email does not match the signed-in account
 *   - `ok`
 * Called by the repository after locking the invitation row.
 */
export function decideInvitationUse(input: InvitationUseInput, now: Date): "ok" | "invalid" | "email-mismatch" {
  if (deriveInvitationStatus({ status: input.status, expiresAt: input.expiresAt }, now) !== "pending") return "invalid";
  if (input.kind === "email" && input.viewerEmail !== null && input.email !== normalizeInviteEmail(input.viewerEmail)) {
    return "email-mismatch";
  }
  return "ok";
}

export interface ResendInput {
  readonly kind: InvitationKind;
  readonly status: InvitationStoredStatus;
  readonly expiresAt: Date;
  readonly sendAttempts: number;
  readonly lastSentAt: Date | null;
}

export type ResendVerdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "not-resendable" | "expired" | "too-soon" | "limit-reached"; readonly retryAfterMs?: number };

/** Resend check order: kind -> status (including clock-derived expiry) -> max-sends cap -> cooldown. */
export function decideResend(row: ResendInput, now: Date): ResendVerdict {
  if (row.kind !== "email") return { ok: false, reason: "not-resendable" };
  const status = deriveInvitationStatus({ status: row.status, expiresAt: row.expiresAt }, now);
  if (status === "expired") return { ok: false, reason: "expired" };
  if (status !== "pending") return { ok: false, reason: "not-resendable" };
  if (row.sendAttempts >= LIMITS.maxSendsPerInvitation) return { ok: false, reason: "limit-reached" };
  if (row.lastSentAt !== null) {
    const elapsed = now.getTime() - row.lastSentAt.getTime();
    if (elapsed < RESEND_COOLDOWN_MS) return { ok: false, reason: "too-soon", retryAfterMs: RESEND_COOLDOWN_MS - elapsed };
  }
  return { ok: true };
}

/** List-view `canResend`: all `decideResend` checks except cooldown (button stays clickable and shows throttle notice). */
export function canResendIgnoringCooldown(row: ResendInput, now: Date): boolean {
  const v = decideResend({ ...row, lastSentAt: null }, now);
  return v.ok;
}

/**
 * Maps mail adapter failure `category` (`configuration_missing` / `configuration_invalid` /
 * `timeout` / `network` / `provider_http_<status>` / `provider_invalid_response`) to
 * `last_send_error`. HTTP 400/422 -> recipient rejected; 401/403 -> misconfigured; others -> send failed.
 */
export function classifySendError(category: string | null): InvitationSendError {
  if (category === "configuration_missing" || category === "configuration_invalid") return "MAIL_NOT_CONFIGURED";
  const m = category === null ? null : /^provider_http_(\d{3})$/.exec(category);
  if (m !== null) {
    const status = Number(m[1]);
    if (status === 400 || status === 422) return "MAIL_RECIPIENT_REJECTED";
    if (status === 401 || status === 403) return "MAIL_NOT_CONFIGURED";
  }
  return "MAIL_SEND_FAILED";
}
