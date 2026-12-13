/**
 * `PreviewExport` + `ExportToOrganization` (F17) -- **the sole aperture in the privacy promise**.
 *
 * ## What these two use cases must prove is not "export can succeed"
 *
 * The happy path is the least interesting part. F16 just made "the most private data never leaves
 * this device" a network-layer assertable property, and this file is the only place allowed to
 * open it. So we must prove four things **about the aperture itself**:
 *
 *   ① Opened only when a human explicitly initiates it, and **only for the selected items**
 *   ② Closes cleanly -- the guard returns to its original state after export completes
 *   ③ Audited, and **if audit write fails, the entire export fails**
 *   ④ Who can export and what can be exported are decided in exactly one place
 *
 * ① and ② are not implemented here; they live in the aperture of
 * `infrastructure/egress/local-egress-guard.ts` -- because they are network-layer properties, and
 * an application-layer function claiming it made no network calls is meaningless (see
 * `identity/domain.md` "why I-9 must be asserted at the network layer"). This file's job is to
 * **place byte copying inside the aperture**, not beside it.
 *
 * ③ lives in `LocalExportRepository.commitExport`'s single transaction.
 * ④ lives here: direction, membership, and token each have exactly one check site.
 *
 * ## The order is deliberate, and the order itself is a security property
 *
 *   1. Membership on both sides      -- answer "who are you" first (otherwise org existence leaks)
 *   2. Direction                     -- reverse requests terminate before reading any content
 *   3. Token (atomic consumption)    -- "human confirmed" becomes a one-time spent fact
 *   4. Request set == token set      -- confirmed manifest cannot be trimmed or swapped afterward
 *   5. Byte copy (inside aperture, per item)
 *   6. Single transaction: copy rows + dual-side audit
 *
 * ⚠ Step 5 precedes step 6. Reversing them (rows first, bytes second) makes "row exists without
 *   bytes" reachable -- the hardest kind of corruption to detect: an artifact pointing to an empty
 *   object appears in the target org, all queries look normal, and only someone downloading it
 *   discovers it is broken.
 *   The honest tradeoff: if step 6 fails, **orphan bytes** remain in the target keyspace -- no row
 *   points to them, so they are unaddressable, unreadable, and not a leak, making this the lesser
 *   of the two evils.
 */
import { randomUUID } from "node:crypto";
import {
  isExportDirectionAllowed,
  isPreviewFresh,
  sameSelection,
  targetObjectKey,
} from "../../domain/identity/local-export";
import type { OrgId } from "../../domain/org-id";
import {
  ExportDirectionForbiddenError,
  ExportPreviewRequiredError,
  NoOrgMembershipError,
} from "./errors";
import type {
  ExportPlanItem,
  LocalExportRepository,
} from "./local-export-ports";
import type { EgressGuard, ExportTransport } from "./local-org-ports";
import type { AuthorizeDeps } from "./authorize";
import { disclose } from "../security/permission-filter";
import type { ExportableArtifact } from "./local-export-ports";
import type { IdentityRepository } from "./ports";

/**
 * ⚠ Extends `AuthorizeDeps` because the export READS tenant content and hands titles back.
 * That is a guarded read like any other (UC-0.3 R7), so the use case needs what a decision
 * needs. In a single-member local organization the verdict is always "allowed" -- which is
 * precisely why the wiring must exist rather than be assumed: it is the shape that makes
 * "somebody reused the export reader for a shared organization" a compile-time problem
 * instead of a silent one.
 */
export interface ExportDeps extends AuthorizeDeps {
  readonly repo: IdentityRepository;
  readonly exports: LocalExportRepository;
  readonly egress: EgressGuard;
  readonly transport: ExportTransport;
  /** Injected so the freshness rule is assertable without waiting fifteen minutes. */
  readonly now: () => number;
}

/**
 * Checks both-sides membership and direction in one pass.
 *
 * ⚠ Membership precedes direction. Reversing them would let a caller belonging to neither side
 *   distinguish "that org is a local org" via error codes -- and the very existence of a local org
 *   is one of the things to hide (F16).
 */
async function requireBothSidesAndDirection(
  repo: IdentityRepository,
  input: { readonly userId: string; readonly fromLocalOrgId: OrgId; readonly toOrgId: OrgId },
): Promise<void> {
  const fromMembership = await repo.findOrgMembership(input.userId, input.fromLocalOrgId);
  if (fromMembership === null) throw new NoOrgMembershipError();
  const toMembership = await repo.findOrgMembership(input.userId, input.toOrgId);
  // Export is **one person** moving their own items into an org they also belong to, not pushing to a foreign org.
  if (toMembership === null) throw new NoOrgMembershipError();

  const from = await repo.findOrganization(input.fromLocalOrgId);
  const to = await repo.findOrganization(input.toOrgId);
  if (from === null || to === null) throw new NoOrgMembershipError();

  if (!isExportDirectionAllowed(from.kind, to.kind)) {
    // Reverse import stops right here. ⚠ There is **no** reverse operation in the contract; this error
    // code exists for "swapped arguments", not as a placeholder for an unimplemented feature -- the
    // difference is that the latter misleads readers into thinking it will be implemented later.
    throw new ExportDirectionForbiddenError();
  }
}


/**
 * The guarded read behind both operations.
 *
 * ⚠ `path: "file-browser"` is not decoration: `disclose` refuses any id that is not in
 * `PROPAGATION_PATHS`, so a new read path cannot be built without appearing in the registry
 * where R7's coverage claim is made. An EXISTING path is used rather than a new one on
 * purpose -- picking items out of your own local files to export IS browsing files, and a
 * made-up path id would read as covered while covering nothing new.
 *
 * ⚠ `withheld` items are simply not exportable. That is not an error, for the same reason a
 * missing id is not: the contract has no code for either (`KNOWN_CONTRACT_GAPS.C_F17_1`),
 * the preview lists what the person may actually send, and an export naming anything else
 * fails the selection check.
 */
async function readExportable(
  deps: ExportDeps,
  userId: string,
  fromLocalOrgId: OrgId,
  artifactIds: readonly string[],
): Promise<readonly ExportableArtifact[]> {
  const guarded = await deps.exports.findExportable(fromLocalOrgId, artifactIds);
  const d = await disclose<ExportableArtifact>(deps, {
    userId, orgId: fromLocalOrgId, action: "read", path: "file-browser", items: guarded,
  });
  return d.visible.map((v) => v.payload);
}

export interface PreviewExportInput {
  readonly userId: string;
  readonly fromLocalOrgId: OrgId;
  readonly toOrgId: OrgId;
  readonly artifactIds: readonly string[];
}

export interface PreviewExportResult {
  readonly items: readonly {
    readonly artifactId: string;
    readonly title: string;
    readonly willBeVisibleTo: readonly { kind: string; id: string; name: string }[];
  }[];
  readonly token: string;
}

/**
 * Item-by-item preview: **which materials will leave the device, and who will see them once inside**.
 *
 * ⚠ The second clause is the point and the entire reason this operation exists. A preview that
 *   only says "you are exporting 3 items" leaves the user unaware of what they are agreeing to --
 *   "export to company" and "export so 40 people in the company can read it" are two different
 *   decisions, and the latter is what actually happens.
 */
export async function previewExport(
  deps: ExportDeps,
  input: PreviewExportInput,
): Promise<PreviewExportResult> {
  await requireBothSidesAndDirection(deps.repo, input);

  const exportable = await readExportable(deps, input.userId, input.fromLocalOrgId, input.artifactIds);
  if (exportable.length === 0) {
    // Zero items ⇒ no manifest to confirm, so no token to issue.
    // Migration 0016's CHECK also rejects empty manifests -- "exporting zero items" is not an export.
    throw new ExportPreviewRequiredError();
  }

  const willBeVisibleTo = await deps.exports.previewVisibility(input.toOrgId);
  const { token } = await deps.exports.createPreview({
    fromLocalOrgId: input.fromLocalOrgId,
    toOrgId: input.toOrgId,
    actorId: input.userId,
    // Freeze the **actually existing set**, not the set supplied by the caller.
    artifactIds: exportable.map((a) => a.artifactId),
  });

  return {
    items: exportable.map((a) => ({
      artifactId: a.artifactId,
      title: a.title,
      // Same visibility for every item -- copies arrive unbound, hence org-wide visible
      // (F04 read model: unbound => org-wide). Computing per item would yield the same answer
      // while implying they could differ.
      willBeVisibleTo: willBeVisibleTo.map((s) => ({ kind: s.kind, id: s.id, name: s.name })),
    })),
    token,
  };
}

export interface ExportToOrganizationInput {
  readonly userId: string;
  readonly fromLocalOrgId: OrgId;
  readonly toOrgId: OrgId;
  readonly artifactIds: readonly string[];
  readonly confirmedPreviewToken: string;
}

export interface ExportToOrganizationResult {
  readonly copiedArtifactIds: readonly string[];
  readonly localProvenanceEventId: string;
  readonly targetProvenanceEventId: string;
}

export async function exportToOrganization(
  deps: ExportDeps,
  input: ExportToOrganizationInput,
): Promise<ExportToOrganizationResult> {
  await requireBothSidesAndDirection(deps.repo, input);

  /* ── 3. Token: atomic consumption. After this step, "human confirmed" has been spent ── */
  const consumed = await deps.exports.consumePreview(
    input.fromLocalOrgId,
    input.confirmedPreviewToken,
    input.userId,
  );
  if (consumed === null) throw new ExportPreviewRequiredError();
  if (!isPreviewFresh(consumed.issuedAtMs, deps.now())) {
    // Already consumed and **never refunded** -- migration 0016's trigger forbids refunding.
    // A token that "gets refunded on expiry" is no expiry at all.
    throw new ExportPreviewRequiredError();
  }
  if (consumed.toOrgId !== input.toOrgId) throw new ExportPreviewRequiredError();
  /* ── 4. Confirmed manifest cannot be trimmed or replaced afterward ── */
  if (!sameSelection(input.artifactIds, consumed.artifactIds)) {
    throw new ExportPreviewRequiredError();
  }

  const exportable = await readExportable(deps, input.userId, input.fromLocalOrgId, consumed.artifactIds);
  if (exportable.length !== consumed.artifactIds.length) {
    // An item disappeared between preview and export. The token is spent; the user must re-review the manifest.
    throw new ExportPreviewRequiredError();
  }

  /* ── Plan first, copy bytes second: destination keys must be fixed before copying ── */
  const plan: ExportPlanItem[] = exportable.map((a) => {
    const targetArtifactId = `art-imp-${randomUUID()}`;
    return {
      sourceArtifactId: a.artifactId,
      targetArtifactId,
      title: a.title,
      source: a.source,
      synthesized: a.synthesized,
      versions: a.versions.map((v) => {
        const targetVersionId = `ver-imp-${randomUUID()}`;
        return {
          sourceVersionId: v.versionId,
          targetVersionId,
          versionNumber: v.versionNumber,
          sourceObjectKey: v.objectStorageKey,
          // ⚠ Must switch prefix: `local/<orgId>/` is the identifiable "must not leave local" set,
          // and migration 0015's trigger blocks both directions—writing a formal org's row into local/ will be rejected.
          targetObjectKey: targetObjectKey({
            toOrgId: input.toOrgId,
            targetArtifactId,
            targetVersionId,
          }),
          contentHash: v.contentHash,
          mime: v.mime,
          sizeBytes: v.sizeBytes,
        };
      }),
    };
  });

  /* ── 5. Byte transfer: inside the aperture, opened **one item at a time** ── */
  //
  // ⚠ The shape of this block is the entire crux of this feature. `runExport` relaxes nothing—inside it
  //   is just as locked down as `runLocalOnly`; only `send(artifactId, ...)` opens for **that one item**,
  //   and only for the duration of that single call. Therefore:
  //     · any **other** outbound traffic during export (dependency telemetry, retry helpers, unrelated awaits) is still blocked
  //     · unselected artifacts **cannot leave**—`send` throws before any bytes move
  //   "Turning off the guard for the whole export" behaves identically on the happy path; the difference is purely on these two paths.
  await deps.egress.runExport(
    input.fromLocalOrgId,
    plan.map((p) => p.sourceArtifactId),
    async (aperture) => {
      for (const item of plan) {
        await aperture.send(item.sourceArtifactId, async () => {
          for (const v of item.versions) {
            await deps.transport.push({
              artifactId: item.sourceArtifactId,
              toOrgId: input.toOrgId,
              sourceObjectKey: v.sourceObjectKey,
              targetObjectKey: v.targetObjectKey,
              mime: v.mime,
            });
          }
        });
      }
    },
  );

  /* ── 6. Copy rows + audits on both sides, in one transaction. If audit fails to write, the export never happened ── */
  const committed = await deps.exports.commitExport({
    fromLocalOrgId: input.fromLocalOrgId,
    toOrgId: input.toOrgId,
    actorId: input.userId,
    ownerDisplayId: input.userId,
    items: plan,
  });

  return {
    // ⚠ Source id, not copy id. The contract's `copiedArtifactIds` cannot express this mapping
    // (`KNOWN_CONTRACT_GAPS.C_F17_2`); the mapping is recorded in `detail.copies` on both sides' events.
    copiedArtifactIds: plan.map((p) => p.sourceArtifactId),
    localProvenanceEventId: committed.localProvenanceEventId,
    targetProvenanceEventId: committed.targetProvenanceEventId,
  };
}
