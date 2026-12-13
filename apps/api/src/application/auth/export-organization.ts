/**
 * `ExportOrganization` (F22) -- O-29 #3 "During deactivation, **only admins can export**" / UC-1.5 V12 #2.
 *
 * ## ⚠ This use case knowingly crosses `auth`'s boundary; the rationale is here and registered in the contract
 *
 * domain.md section 0: "**This bundle must not make its own permission decisions.** Once it starts
 * deciding 'can this person see X', a second decision source exists, whereas all of X-1's work is
 * to ensure there is only one."
 * Yet "only admins can export" is a "can this person see X" decision.
 *
 * Gap A-2 in coverage.md already documented this dilemma: V6 has acceptance criteria with no
 * operation, and the identity bundle has no org-deactivation use case -- "if left undecided, F22
 * will carry an unverifiable acceptance criterion." It offered two paths: "add an operation" or
 * "explicitly assign to phase-03 governance".
 *
 * We chose "add the operation + register it loudly" (contract `KNOWN_CONTRACT_GAPS.C11`). Since we
 * must cross the boundary, we contain the decision in **one pure function** in
 * `domain/auth/org-lifecycle.ts` -- scattered `if (role !== 'admin')` checks across controllers and
 * repositories are the unrecoverable kind of boundary violation.
 *
 * ## Why export does **not** check whether the org is disabled
 *
 * Intuition says "only disabled orgs need export." Backwards: a capability that only exists after
 * deactivation forces customers to freeze themselves first just to get their data -- whereas
 * O-29 #3 is about "deactivation is **not** deletion; the data is still there and retrievable."
 * Deactivation makes it urgent, not a prerequisite. Adding `if (status !== 'disabled') deny` would
 * add another branch that must stay right forever, blocking nobody useful while breaking active-org
 * admins who click export.
 *
 * ## What is returned is a **manifest**, and that word is literal
 *
 * The organization row + lifecycle + row counts per tenant table under this org. **Zero business
 * content.** Real content packaging is outside phase-00 (contract `KNOWN_CONTRACT_GAPS.C12`).
 * Calling it "export" while silently returning empty content would be the worst outcome: tests
 * pass, users get no data.
 */
import { auth as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { decideOrgExport } from "../../domain/auth/org-lifecycle";
import { NoOrgMembershipError } from "../identity/errors";
import type { DecisionIdFactory, IdentityRepository } from "../identity/ports";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { OrgLifecycleRepository } from "./ports";

export interface ExportOrgDeps {
  readonly identity: IdentityRepository;
  readonly orgs: OrgLifecycleRepository;
  /** Decisions must carry an id, otherwise "why was it allowed/denied" is untraceable afterward (UC-0.3 R6). */
  readonly ids: DecisionIdFactory;
}

export type ExportOrgOutput = z.infer<typeof C.operations.exportOrganization.out>;

export async function exportOrganization(
  deps: ExportOrgDeps,
  input: { readonly userId: string; readonly orgId: OrgId },
): Promise<ExportOrgOutput> {
  const membership = await deps.identity.findOrgMembership(input.userId, input.orgId);

  const manifest = await deps.orgs.readExportManifest(input.orgId);
  // Org does not exist. ⚠ Returns the same error as "exists but you are not an admin": distinguishing
  // them would answer "does this org exist?", for the same reason identity's usecases.md conflates
  // NO_PROJECT_ROLE with "no such project".
  if (manifest === null) throw new NoOrgMembershipError();

  const decision = decideOrgExport({
    decisionId: deps.ids.next(),
    orgRole: membership?.orgRole ?? null,
    teamId: membership?.teamId ?? null,
  });

  // ⚠ Content can only emerge from here. `Guarded<T>`'s payload lives in a module-private WeakMap
  // accessible only to permission-filter -- turning "forgot authz" from an oversight into a type error.
  const result = discloseDecided(manifest, decision);
  if (!isDisclosed(result)) throw new NoOrgMembershipError();

  const { org, tables } = result.payload;

  return {
    org: {
      id: org.orgId,
      name: org.name,
      kind: org.kind,
      // The org row itself carries no team; `team` is a field on the **caller's** membership
      // (similarly populated where membership is known in switch-organization.ts / resolveIdentity).
      team: membership?.teamId ?? null,
      modelPolicy: org.modelPolicy as "any" | "self-hosted-only",
      // invite-link-and-reads delta #4 added `avatarUrl` to the `Organization` entity (serving the top-left
      // org menu read path). The export manifest payload has no avatar column, so set null truthfully --
      // export cares about table row counts and lifecycle; if export ever needs avatars, extend
      // `readExportManifest`'s payload rather than hand-assembling a URL here (single URL assembly point: pg-org-profile-repository.ts).
      avatarUrl: null,
    },
    lifecycle: {
      status: org.status,
      disabledAt: org.disabledAt?.toISOString() ?? null,
      retentionUntil: org.retentionUntil?.toISOString() ?? null,
    },
    tables: tables.map((t) => ({ table: t.table, rowCount: t.rowCount })),
  };
}
