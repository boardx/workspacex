/**
 * Domain rules for project invite links (F15 / UC-1.3) -- innermost layer, pure functions,
 * no DB or HTTP.
 *
 * ## Where the three validity durations live: the contract enum literals themselves
 *
 * `orgAdmin.InviteLinkValidity` is `["24h", "7d", "once"]`. Those literals already state
 * their durations (`"24h"` means 24 hours), so this file does NOT maintain a second lookup
 * table — it parses the enum literal directly.
 *
 * A hand-maintained table drifts easily (e.g. changing `"24h"` to `"48h"` and copy-pasting
 * the wrong millisecond value, silently expiring 48h links in 24h). Parsing the literal
 * makes drift impossible because the value is computed from the name.
 *
 * ⚠ This is NOT the same fact as `ORG_INVITE_LINK_VALIDITY_MS` (`org-invite.ts`, 7 days):
 *   that is UC-1.6's org-member activation link (org-level grant), whereas this is one tier
 *   of UC-1.3's project entry link (project-level grant). They happen to share "7 days"
 *   from different sources (O-28 #4 vs R10 link validity table) and must stay independent.
 * ⚠ `KNOWN_CONTRACT_GAPS.OA3` (no single source for org invite link 7-day TTL) is neither
 *   closed nor expanded by this feature.
 *
 * ## What does NOT live here
 *
 * Revocation and consumption. I-11 (single-use link invalidated on use with `usedBy` recorded)
 * and I-15 (single-link revocation only invalidates that link) are transactional write
 * properties that pure functions cannot guarantee. They live in `pg-invite-link-repository.ts`
 * (conditional UPDATE + partial unique index), tested by `tests/auth/invite-onetime-used-by.test.ts`.
 */
import { randomBytes, randomInt } from "node:crypto";
import { orgAdmin } from "@repo/contracts";
import type { z } from "zod";
/** ⚠ Project role vocabulary is already derived from contracts in `domain/identity/roles.ts`; reuse it here. */
import type { ProjectRole as ProjectRoleValue } from "../identity/roles";
import type { PermissionDecision } from "../identity/permission-decision";

export type { ProjectRoleValue };
export type InviteLinkValidity = z.infer<typeof orgAdmin.InviteLinkValidity>;
export type InviteLinkKind = z.infer<typeof orgAdmin.InviteLinkKind>;
export type ParticipantIdentityChoice = z.infer<typeof orgAdmin.ParticipantIdentityChoice>;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Duration in ms for a validity tier; `null` = does not expire by time.
 *
 * Pattern: `<positive-int><h|d>`. Any other member must be explicitly handled here or throw —
 * defaulting unknown tiers to `null` would silently make new tiers (e.g. `"30d"`) never expire.
 *
 * ⚠ Returning `null` for `"once"` reflects an open gap, not a ruling that it never expires:
 *   its expiry trigger is being used (I-11). Whether single-use links also have a time cap
 *   is tracked as `KNOWN_CONTRACT_GAPS.OA8`.
 */
export function validityDurationMs(validity: InviteLinkValidity): number | null {
  if (validity === "once") return null;
  const m = /^(\d+)([hd])$/.exec(validity);
  if (m === null) {
    throw new Error(
      `InviteLinkValidity "${validity}" 既不是 <数字><h|d> 也不是 "once"：` +
        `本函数拒绝猜。请在 domain/auth/invite-link.ts 里显式给出它的时长语义。`,
    );
  }
  return Number(m[1]) * (m[2] === "h" ? HOUR_MS : DAY_MS);
}

/** `issuedAt` plus tier duration, or `null` if the tier does not expire by time (`once`). */
export function linkExpiresAt(issuedAt: Date, validity: InviteLinkValidity): Date | null {
  const ms = validityDurationMs(validity);
  return ms === null ? null : new Date(issuedAt.getTime() + ms);
}

/** Whether this tier is single-use (invalidated upon first use, I-11). */
export function isSingleUse(validity: InviteLinkValidity): boolean {
  return validity === "once";
}

/**
 * Four participant identity choices -> persisted `project_memberships.project_role` (I-17 / O-03).
 *
 * ⚠ `coFacilitator` is a display alias persisted as `facilitator` — no fifth role value.
 * ⚠ Typed with `satisfies Record<ParticipantIdentityChoice, ProjectRoleValue>` rather than
 *   a `switch` so adding a new contract choice fails at compile time instead of falling into
 *   a default branch.
 * ⚠ This mapping is injective (4 choices -> 4 distinct roles), so the DB stores only
 *   `project_role` and `identityChoiceOf` derives the choice — storing both would duplicate
 *   a single fact and invite drift.
 */
export const IDENTITY_CHOICE_TO_PROJECT_ROLE = {
  member: "member",
  groupLead: "groupLead",
  observer: "observer",
  coFacilitator: "facilitator",
} as const satisfies Record<ParticipantIdentityChoice, ProjectRoleValue>;

export function projectRoleOf(choice: ParticipantIdentityChoice): ProjectRoleValue {
  return IDENTITY_CHOICE_TO_PROJECT_ROLE[choice];
}

/** Inverse of `projectRoleOf`. Injectivity guarantees totality; throws if injectivity is ever broken. */
export function identityChoiceOf(role: ProjectRoleValue): ParticipantIdentityChoice {
  const hit = (Object.keys(IDENTITY_CHOICE_TO_PROJECT_ROLE) as ParticipantIdentityChoice[]).filter(
    (c) => IDENTITY_CHOICE_TO_PROJECT_ROLE[c] === role,
  );
  if (hit.length !== 1) {
    throw new Error(
      `project_role "${role}" 对应 ${hit.length} 个身份四选 —— IDENTITY_CHOICE_TO_PROJECT_ROLE ` +
        `不再是单射，库里只存 project_role 一列的前提失效了。`,
    );
  }
  return hit[0] as ParticipantIdentityChoice;
}

/**
 * Entry token. This is a secret — holding it grants entry to the project with the link's role.
 *
 * 256-bit CSPRNG, base64url. Same spec/rationale as `newOrgInviteToken`, and deliberately
 * does NOT encode projectId / groupId / role: `?r=member` is only a display query param;
 * authority always lives in the server-side `linkId -> project_role` mapping (`usecases.md`).
 */
export function newInviteLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Invite link row ID. Not derivable from project/group IDs since it appears in URLs and logs. */
export function newInviteLinkId(): string {
  return `il-${randomBytes(12).toString("hex")}`;
}

/** Roster participant row ID. */
export function newParticipantId(): string {
  return `pp-${randomBytes(12).toString("hex")}`;
}

/**
 * Invite code alphabet — deliberately excludes `I`, `O`, `0`, `1` to prevent visual
 * confusion when read aloud or transcribed from a room screen (`KCK-8F21-EU24`).
 * Contract `InviteCodeValue` only validates length so offline-issued codes stay accepted;
 * this narrows generation for readability while keeping validation permissive.
 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Generates an invite code whose length comes from `AUTH_POLICY.inviteCodeLength` (never hardcoded).
 *
 * ⚠ Unresolved contract discrepancy (tracked as `KNOWN_CONTRACT_GAPS.OA9`):
 *   `AUTH_POLICY.inviteCodeLength = 14` originates from UC-1.5 / O-29 #1 (org creation code),
 *   whereas the project prototype `KCK-8F21-EU24` shows 12 alphanumerics in 3 hyphenated groups.
 *   We follow the contract (`AUTH_POLICY.inviteCodeLength = 14`); hyphen grouping is display-only
 *   (`inviteCodeForDisplay`), never persisted or compared.
 */
export function newInviteCode(): string {
  const n = orgAdmin.ORG_ADMIN_POLICY.inviteCodeLength;
  let out = "";
  for (let i = 0; i < n; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

/**
 * Display formatting: hyphen every 4 chars (`KCK8F21EU24` -> `KCK8-F21E-U24`).
 *
 * ⚠ Display only. Persisted and compared values are always the unhyphenated raw code so
 *   grouping format changes never invalidate existing codes.
 */
export function inviteCodeForDisplay(code: string): string {
  return (code.match(/.{1,4}/g) ?? []).join("-");
}

/* ─────────────────── Link usability: one check, three codes ─────────────────── */

export type LinkUsability =
  | { readonly usable: true }
  | { readonly usable: false; readonly reason: "revoked" | "expired" | "used" };

export interface InviteLinkState {
  readonly revokedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly usedAt: Date | null;
  readonly singleUse: boolean;
}

/**
 * Evaluates whether an invite link is currently usable.
 *
 * ⚠ The three failure reasons stay distinct here and are only collapsed at the response layer
 *   for participants (contract: render all three as "ask facilitator to resend"). Keeping them
 *   separate lets the facilitator admin UI distinguish revoked / expired / used.
 *
 * ⚠ Precedence: `revoked` wins over `expired` — revocation is an explicit human action,
 *   whereas expiration is passive.
 *
 * ⚠ `usedAt` only invalidates `singleUse` links. A 7-day master link used 30 times remains
 *   usable; treating `usedAt` unconditionally as unusable would turn master links into single-use.
 */
export function linkUsability(state: InviteLinkState, now: Date): LinkUsability {
  if (state.revokedAt !== null) return { usable: false, reason: "revoked" };
  if (state.singleUse && state.usedAt !== null) return { usable: false, reason: "used" };
  if (state.expiresAt !== null && state.expiresAt.getTime() <= now.getTime()) {
    return { usable: false, reason: "expired" };
  }
  return { usable: true };
}

/** Unusable reason -> contract `OrgAdminError` code. Single mapping shared across interface handlers. */
export const USABILITY_REASON_TO_CODE = {
  revoked: "LINK_REVOKED",
  expired: "LINK_EXPIRED",
  used: "LINK_ALREADY_USED",
} as const satisfies Record<
  Exclude<LinkUsability, { usable: true }>["reason"],
  z.infer<typeof orgAdmin.OrgAdminError>
>;

/**
 * Who can issue / revoke invite links: facilitators only (`usecases.md` `IssueInviteLink.pre` /
 * `RevokeInviteLink.pre`).
 *
 * ⚠ Whether group leads or project owners may revoke is `domain.md [TBD H]` (undecided).
 *   We enforce the stricter documented rule (facilitator only) until resolved.
 */
export function canManageInviteLinks(projectRole: string | null): boolean {
  return projectRole === "facilitator";
}

/**
 * Authorization decision for invite-link management (issue / revoke / list links & roster) —
 * `authorize` cannot express this.
 *
 * Same reason as `decideOrgExport`: invite links have no `acl_bindings` rows, so `authorize`
 * falls back to `org-wide` and would allow any org member (even outside the project).
 * This rule lives in domain for direct unit testing, and payloads go through `discloseDecided`.
 *
 * ⚠ Both layers must pass (F01 intersection): org layer verifies org membership; project
 *   layer verifies facilitator role in this project.
 */
export function decideInviteLinkManagement(input: {
  readonly decisionId: string;
  readonly orgRole: string | null;
  readonly teamId: string | null;
  readonly projectRole: string | null;
  readonly groupId: string | null;
}): PermissionDecision {
  const orgPassed = input.orgRole !== null;
  const projectPassed = canManageInviteLinks(input.projectRole);
  const allowed = orgPassed && projectPassed;
  return {
    allowed,
    orgLayer: {
      role: input.orgRole as PermissionDecision["orgLayer"]["role"],
      teamId: input.teamId,
      passed: orgPassed,
    },
    projectLayer: {
      role: input.projectRole as NonNullable<PermissionDecision["projectLayer"]>["role"],
      groupId: input.groupId,
      passed: projectPassed,
    },
    /**
     * ⚠ Always `org-wide`. Invite links are project-level objects with no team-only scope —
     *   a synthetic team-only scope would misdirect denial explanations.
     */
    scopeLayer: { scope: "org-wide" as const, passed: allowed },
    /**
     * ⚠ Three distinct reason codes (R4 E3): "not in org", "not in project", and "in project
     *   but not facilitator" require completely different remedies. This does not conflict with
     *   collapsing codes for participants (which applies to entry failures, not admin surfaces).
     */
    reasonCode: allowed
      ? null
      : !orgPassed
        ? "NO_ORG_MEMBERSHIP"
        : input.projectRole === null
          ? "NO_PROJECT_ROLE"
          : "PROJECT_ROLE_INSUFFICIENT",
    decisionId: input.decisionId,
  };
}
