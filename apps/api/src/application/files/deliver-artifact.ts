import { createHash } from "node:crypto";
import type { AgentArtifactDeliverySource } from "./agent-artifact-delivery-source";
/**
 * F32 -- 五类预览器 + 单个下载（短时效 · 一次性 · 写审计）。
 *
 * Three use cases: `previewArtifactVersion`, `issueDownloadUrl`, and the redemption that
 * `issueDownloadUrl`'s URL points at.
 *
 * ## Built on F31, and it must not weaken it
 *
 * F31's invariant is 「可见集合 ≡ 检索可见集合」: exactly ONE per-row predicate
 * (`wsx_visible_artifacts()`, migration 0023) and no second filter in TypeScript. These three
 * use cases read through that same predicate -- `findVisibleVersion` joins it -- so a version
 * you cannot see in the browser is a version you cannot preview and cannot download, by
 * construction rather than by a rule someone remembers.
 *
 * ## Why a denial is `ARTIFACT_NOT_FOUND` and never a permission code
 *
 * Look at the signed error lists: `previewArtifactVersion` and `issueDownloadUrl` have
 * **no permission error at all** (`ARTIFACT_NOT_FOUND | INTEGRITY_CHECK_FAILED |
 * DEPENDENCY_UNAVAILABLE`, plus the two redemption codes). That is N-25 already baked into the
 * contract's shape: 「不存在」 and 「不是你的」 must be one answer, or the error code becomes an
 * existence oracle over every artifact id in the organization.
 *
 * ## Where the audit is written, and why it is NOT at issuance
 *
 * The contract says 「下载动作写 provenance_events」. The download ACTION is the redemption --
 * that is the moment bytes leave. A URL that is issued and never clicked is not a download,
 * and recording it as one would corrupt the answer N-19 depends on (「回执须如实说明已出域内容」)
 * in the direction that matters: it would over-report what left the organization, and a
 * deletion receipt that over-reports is one nobody can act on.
 *
 * ⇒ Issuance records nothing. Redemption writes `downloaded`, INSIDE the consuming
 *   transaction (see `DownloadGrantRepository.consume`), so a consumed grant without a trail
 *   is not a state this system can be in.
 *
 * ## 🔴 F34 (V8·22-1): `INTEGRITY_CHECK_FAILED` is now real for `issueDownloadUrl`, still not
 * for `previewArtifactVersion`
 *
 * `issueDownloadUrl` reads the object's bytes through `ObjectIntegrityChecker` and compares
 * SHA-256 against `artifact_versions.content_hash` (via `DeliverableVersion.contentHash`)
 * before minting a token -- a tampered object is refused a download, not just noticed after
 * the fact. The check writes an `integrity-check-failed` provenance event first (⚠ pending
 * ADR-101-style ratification -- see the enum's own comment in `packages/contracts/src/
 * provenance.ts`), so "禁止下载并告警写审计" (E4·22-1) has an audit row backing it, and the
 * throw happens after the write has been attempted -- a download that got refused for
 * integrity reasons must not also be a download nobody can find a record of.
 *
 * `previewArtifactVersion` is DELIBERATELY left as before: it has no reason to read the whole
 * object (a preview does not stream the original), and doing the check there anyway would
 * mean paying the full-object read cost on every hover/click rather than once per actual
 * download intent. `INTEGRITY_CHECK_FAILED` therefore stays declared-and-unreachable on the
 * preview path -- narrower than the signed contract's `err` list promises, and that gap is
 * reported here rather than silently widened.
 */
import { files as C } from "@repo/contracts";
import { consultingDeliveryStages } from "@repo/contracts/consulting-delivery-catalog";
import { materializeArtifact } from "../artifact/materialize-artifact";
import type { z } from "zod";
import {
  decidePreview,
  type PreviewDecision,
} from "../../domain/files/preview-kind";
import { downloadExpiry, mintDownloadToken } from "../../domain/files/download-grant";
import { originalDownloadable } from "../../domain/files/ingestion-visibility";
import { sniffKind } from "../../domain/files/mime-sniff";
import { MATERIALIZATION_PLAN } from "../../domain/artifact/materialization";
import { SEVEN_SOURCE_FILE_PLAN } from "../../domain/files/seven-source-plan";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { ArtifactRepository, IdFactory, ObjectStore } from "../artifact/ports";
import type { BindingDeps, DeliveryPinWriter } from "../artifact/binding-ports";
import { NoProjectRoleError } from "../artifact/binding-errors";
import { visibleProjectBackflow } from "../artifact/list-backflow";
import type { ProvenanceWriter } from "../provenance/ports";
import { discloseDecided, isDisclosed, type Disclosed } from "../security/permission-filter";
import type { IntegrityResult, ObjectIntegrityChecker, ObjectStoreProbe } from "./ports";
import type {
  ConsumedDownloadGrant,
  DeliverableVersion,
  DownloadGrantRepository,
  DownloadUrlBuilder,
  MultiPartIntegrityChecker,
  RedeemFailure,
  VersionPartRef,
} from "./download-ports";

export type PreviewResult = z.infer<typeof C.operations.previewArtifactVersion.out>;
export type IssueDownloadUrlResult = z.infer<typeof C.operations.issueDownloadUrl.out>;

/** One of `files.FilesError`; `interface` maps it to a status. This layer knows no HTTP. */
export type DeliveryReasonCode =
  | "ARTIFACT_NOT_FOUND"
  | "DEPENDENCY_UNAVAILABLE"
  | "INTEGRITY_CHECK_FAILED"
  | "DOWNLOAD_URL_EXPIRED"
  | "DOWNLOAD_URL_CONSUMED";

export class FilesDeliveryError extends Error {
  constructor(readonly reasonCode: DeliveryReasonCode) {
    super("files_delivery_failed");
  }
}

export interface DeliveryDeps extends AuthorizeDeps {
  readonly agentArtifacts?: AgentArtifactDeliverySource;
  readonly grants: DownloadGrantRepository;
  readonly objectStore: ObjectStoreProbe;
  /** Optional byte reader for `sourceKind === "file"` download redemption. */
  readonly fileObjects?: Pick<ObjectStore, "get">;
  /** F34 (V8·22-1): the real byte-level SHA-256 check `issueDownloadUrl` runs before minting. */
  readonly integrity: ObjectIntegrityChecker;
  readonly urls: DownloadUrlBuilder;
  readonly provenance: ProvenanceWriter;
  /**
   * Grant row ids. Separate from `AuthorizeDeps["ids"]` (which mints permission-DECISION ids)
   * on purpose: one is an audit key that must trace back to `authorize`, the other is a
   * primary key. Sharing a factory is how a decision id ends up looking like a row id in the
   * trail and neither can be searched for reliably.
   */
  readonly idFactory: IdFactory;
  /** Injected so the TTL boundary is testable without sleeping for two minutes. */
  readonly now: () => Date;
}

export interface DeliveryInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly versionId: string;
  /** Optional caller-supplied parent identity; a mismatch remains indistinguishable from missing. */
  readonly artifactId?: string;
}

/**
 * The action delivery is judged as -- the SAME one the browser uses (`browse-artifacts.ts`).
 *
 * Deliberately not a looser surface such as `read.published`: an observer holds only that, and
 * choosing it here would hand observers a download path while nothing in the role matrix said
 * so. ⚠ Whether an observer SHOULD be able to download is `files.KNOWN_CONTRACT_GAPS.FS3`
 * (T-6, unruled) -- the prototype kept the download button's structure with one un-wired gate,
 * so the UI reads as decided when it is not. This takes the fail-closed branch. It is not a
 * ruling and it is the single line to change when T-6 lands.
 */
const DELIVER_ACTION = "read.allHands";

/**
 * Resolve the version and run the requester gate.
 *
 * Order matters and is the opposite of the obvious one: the ROW gate (SQL) runs first, because
 * the caller only supplies a `versionId` and the project the requester must be authorized
 * against is a property of the row. The row arrives `Guarded`, so nothing is disclosed before
 * `authorize` has produced a decision.
 */
async function resolveVisible(
  deps: DeliveryDeps,
  input: DeliveryInput,
): Promise<{ version: DeliverableVersion; decision: PermissionDecision; sourceKind: "file" | "agent" }> {
  const agentVersion = await deps.agentArtifacts?.resolve(input);
  if (agentVersion) return {...agentVersion,sourceKind:"agent"};
  return { ...(await resolveVisibleFile(deps, input)), sourceKind: "file" };
}

/**
 * The file branch of `resolveVisible`: row gate (`wsx_visible_artifacts`) + `authorize`.
 *
 * Split out so redemption can re-run exactly this -- a link minted while the requester could
 * see the version must stop working once the artifact is deleted or the requester's access is
 * revoked (FF-102). Same function, not a second judgement.
 */
export async function resolveVisibleFile(
  deps: Pick<DeliveryDeps, "repo" | "ids" | "grants">,
  input: DeliveryInput,
): Promise<{ version: DeliverableVersion; decision: PermissionDecision }> {
  const membership = await deps.repo.findOrgMembership(input.userId, input.orgId);
  const found = await deps.grants.findVisibleVersion({
    orgId: input.orgId,
    versionId: input.versionId,
    requesterTeamId: membership?.teamId ?? null,
  });
  // Not visible, or not there. One answer, on purpose -- see the header.
  if (!found || (input.artifactId !== undefined && found.artifactId !== input.artifactId)) {
    throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  }

  const decision = await authorize(deps, {
    userId: input.userId,
    orgId: input.orgId,
    // `?? undefined`: an unbound artifact has no project layer to intersect with, which
    // `authorize` expresses by the field being ABSENT, not by a null project id.
    projectId: found.projectId ?? undefined,
    object: { kind: "artifact", id: found.artifactId },
    action: DELIVER_ACTION,
  });
  const disclosed = discloseDecided(found.version, decision);
  if (!isDisclosed(disclosed)) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  return { version: (disclosed as Disclosed<DeliverableVersion>).payload, decision };
}

type ReadPinnedProjectTextResult = z.infer<typeof C.operations.readPinnedProjectText.out>;

export class PinnedProjectVersionChangedError extends Error {}

export async function listProjectDeliverySourceVersions(
  deps: DeliveryDeps,
  artifacts: Pick<ArtifactRepository, "listVersions">,
  input: z.output<typeof C.operations.listProjectDeliverySourceVersions.in> & Pick<DeliveryInput, "orgId" | "userId">,
) {
  const rows = await artifacts.listVersions(input.orgId, input.artifactId);
  const head = rows[0];
  if (!head) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  const { version } = await resolveVisibleFile(deps, { ...input, versionId: head.versionId });
  if (version.projectId !== input.projectId) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  return { versions: rows.map(row => row.versionNumber) };
}

export async function pinProjectDeliverySource(
  deps: DeliveryDeps,
  bindings: Pick<BindingDeps["bindings"], "findVersionIdByNumber">,
  writer: DeliveryPinWriter,
  input: z.output<typeof C.operations.pinProjectDeliverySource.in> & Pick<DeliveryInput, "orgId" | "userId">,
): Promise<z.output<typeof C.operations.pinProjectDeliverySource.out>> {
  const decision = await authorize(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: input.projectId,
    object: { kind: "project", id: input.projectId },
    action: "settings.manage",
  });
  if (!decision.allowed) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  const versionId = await bindings.findVersionIdByNumber(input.orgId, input.artifactId, input.version);
  if (!versionId) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  const { version } = await resolveVisible(deps, { ...input, versionId });
  if (version.projectId !== input.projectId) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  const result = await writer.pinProjectDelivery({
    ...input, versionId, actorId: input.userId, id: deps.idFactory.next("delivery"),
  });
  if (result === "missing") throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  if (result === "changed") throw new PinnedProjectVersionChangedError();
  return { bindingId: result.bindingId, version: input.version };
}

/** Import authored project material; the pin is independent of signatures and approvals. */
export async function importProjectDeliverySource(
  deps: DeliveryDeps,
  ports: {
    readonly bindings: BindingDeps["bindings"];
    readonly writer: DeliveryPinWriter;
    readonly artifacts: ArtifactRepository;
    readonly store: ObjectStore;
  },
  input: z.output<typeof C.operations.importProjectDeliverySource.in> & Pick<DeliveryInput, "orgId" | "userId">,
): Promise<z.output<typeof C.operations.importProjectDeliverySource.out>> {
  const { orgId, userId, projectId, deliveryCode, markdown } = input;
  const decision = await authorize(deps, {
    userId, orgId, projectId, object: { kind: "project", id: projectId }, action: "settings.manage",
  });
  if (!decision.allowed) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  const current = (await visibleProjectBackflow({ bindings: ports.bindings, auth: deps }, input))
    .find(row => row.deliveryCode === deliveryCode && row.mode === "pinned");
  if (current?.resolved) {
    const source = await readPinnedProjectText(deps, { bindings: ports.bindings, auth: deps }, ports.store, {
      ...input, bindingId: current.bindingId, version: current.resolved.versionNumber,
    });
    if (source.kind === "text" && source.text === markdown) {
      return { bindingId: current.bindingId, version: source.version };
    }
    throw new PinnedProjectVersionChangedError();
  }
  const item = consultingDeliveryStages.flatMap(stage => [...stage.items]).find(row => row.code === deliveryCode);
  if (!item) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");

  const stored = await materializeArtifact({ store: ports.store, repo: ports.artifacts, ids: deps.idFactory }, {
    orgId, projectId, source: "upload", actorId: userId, versionChangeSource: "upload",
    title: `${deliveryCode} ${item.title.zh}.md`,
    parts: { original: new TextEncoder().encode(markdown) },
  }).catch(() => { throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE"); });
  return pinProjectDeliverySource(deps, ports.bindings, ports.writer, {
    orgId, userId, projectId, deliveryCode, artifactId: stored.artifactId, version: stored.versionNumber, expectedBindingId: null,
  });
}

const maxPreviewBytes = 64 * 1024;

/** Render bounded UTF-8 source as text after both binding visibility and file delivery authorization. */
export async function readPinnedProjectText(
  deps: DeliveryDeps,
  bindingDeps: Pick<BindingDeps, "bindings" | "auth">,
  objects: ObjectStore,
  input: Pick<DeliveryInput, "userId" | "orgId"> & {
    readonly projectId: string;
    readonly bindingId: string;
    readonly version: number;
  },
): Promise<ReadPinnedProjectTextResult> {
  const rows = await visibleProjectBackflow(bindingDeps, input).catch((error: unknown) => {
    if (error instanceof NoProjectRoleError) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
    throw error;
  });
  const binding = rows.find(row => row.bindingId === input.bindingId);
  if (binding?.mode !== "pinned" || !binding.pinnedVersionId || !binding.resolved) {
    throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  }
  const { version, sourceKind } = await resolveVisible(deps, {
    ...input,
    artifactId: binding.artifactId,
    versionId: binding.pinnedVersionId,
  });
  if (version.projectId !== input.projectId) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
  if (binding.resolved.versionNumber !== input.version) throw new PinnedProjectVersionChangedError();
  const mime = version.mime.split(";", 1)[0]?.trim().toLowerCase();
  // Upload materialization records octet-stream for old and new originals. A text filename
  // only enables the bounded, byte-sniffed plaintext view, never inline MIME rendering.
  const uploadedText = sourceKind === "file" && mime === "application/octet-stream" && /\.(?:txt|md)$/i.test(binding.title);
  if ((!uploadedText && mime !== "text/markdown" && mime !== "text/plain") || version.sizeBytes > maxPreviewBytes) {
    return { kind: "unsupported" };
  }
  const metadata = await objects.head(version.objectKey).catch(() => {
    throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");
  });
  if (!metadata || metadata.sizeBytes !== version.sizeBytes) {
    throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
  }
  const bytes = await objects.get(version.objectKey).catch(() => {
    throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");
  });
  const byteHash = bytes ? computeContentHash(bytes) : null;
  // Agent/file staging may store the raw digest. Legacy materialization stores the ordered
  // digest of the part hashes. This preview shows only a verified single-part original.
  const matches = byteHash !== null && (byteHash === version.contentHash
    || (sourceKind === "file" && versionContentHash([byteHash]) === version.contentHash));
  if (!bytes || bytes.length !== version.sizeBytes || !matches) {
    throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
  }
  if (uploadedText && sniffKind(bytes) !== "text") return { kind: "unsupported" };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { kind: "unsupported" };
  }
  return { kind: "text", version: input.version, text, contentHash: version.contentHash };
}

export async function previewArtifactVersion(
  deps: DeliveryDeps,
  input: DeliveryInput,
): Promise<PreviewResult> {
  const { version } = await resolveVisible(deps, input);
  const decided: PreviewDecision = decidePreview(version.mime);

  return {
    kind: decided.kind,
    renderMode: decided.renderMode,
    meta: { mime: version.mime, sizeBytes: version.sizeBytes },
    anchorSupport: decided.anchorSupport,
    /**
     * E5·22-1: 「派生物未就绪时标『生成中』，并如实说明检索侧尚未可召回」.
     *
     * Derived from the ingestion state machine, not from a separate flag: `originalDownloadable`
     * is true from `STORED` onward, and everything before `READY`/`INDEXED` still has derived
     * work outstanding. Using the ONE table in `ingestion-visibility.ts` rather than a second
     * list here is the same discipline F31 applied to `retrievable`.
     */
    derivedGenerating:
      originalDownloadable(version.ingestionStatus) && version.ingestionStatus !== "READY" &&
      version.ingestionStatus !== "INDEXED",
  };
}

const MULTI_PART_PLANS: ReadonlyArray<ReadonlyArray<{ readonly name: string; readonly optional?: boolean }>> = (() => {
  const seen = new Set<string>();
  const out: Array<ReadonlyArray<{ readonly name: string; readonly optional?: boolean }>> = [];
  for (const plan of [...Object.values(MATERIALIZATION_PLAN), ...Object.values(SEVEN_SOURCE_FILE_PLAN)]) {
    if (plan.length <= 1) continue;
    const sig = plan.map((f) => `${f.name}:${"optional" in f && f.optional ? "1" : "0"}`).join(",");
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(plan);
  }
  return out;
})();

function candidateMultiPartPlans(objectKey: string): ReadonlyArray<readonly VersionPartRef[]> {
  const slash = objectKey.lastIndexOf("/");
  const prefix = slash >= 0 ? objectKey.slice(0, slash + 1) : "";
  const fileName = slash >= 0 ? objectKey.slice(slash + 1) : objectKey;
  return MULTI_PART_PLANS
    .filter((plan) => plan[0]?.name === fileName)
    .map((plan) => plan.map((f) => ({ objectKey: `${prefix}${f.name}`, optional: f.optional })));
}

async function verifyVersionIntegrity(
  integrity: ObjectIntegrityChecker,
  version: Pick<DeliverableVersion, "objectKey" | "contentHash">,
): Promise<IntegrityResult> {
  const single = await integrity.verify(version.objectKey, version.contentHash);
  if (single === "ok" || single === "object-missing") return single;

  const multi = integrity as MultiPartIntegrityChecker;
  if (typeof multi.verifyVersionParts !== "function") return single;

  const plans = candidateMultiPartPlans(version.objectKey);
  if (plans.length === 0) return single;

  let firstFailure: IntegrityResult = single;
  for (const parts of plans) {
    const result = await multi.verifyVersionParts(parts, version.contentHash);
    if (result === "ok") return "ok";
    if (firstFailure === single) firstFailure = result;
  }
  return firstFailure;
}

export async function issueDownloadUrl(
  deps: DeliveryDeps,
  input: DeliveryInput & { readonly purpose: "download" | "export" },
): Promise<IssueDownloadUrlResult> {
  const { version, decision, sourceKind } = await resolveVisible(deps, input);

  /**
   * 「pre: 对象存储可用」 (usecases.md, verbatim).
   *
   * Checked BEFORE minting, so a store outage produces `DEPENDENCY_UNAVAILABLE` rather than a
   * link that 404s two minutes from now -- V7·22-1's whole point is that a degraded download
   * says so instead of behaving like a broken one.
   */
  if (!(await deps.objectStore.available())) throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");

  /**
   * F34 (V8·22-1): 「对象 SHA-256 不匹配的行标『完整性校验失败』，禁止下载并告警写审计」.
   *
   * Runs AFTER the availability check (a down store is `DEPENDENCY_UNAVAILABLE`, not a
   * mismatch) and BEFORE minting (a corrupted object must never get as far as a valid,
   * signable download URL). The audit write happens before the throw, not after: if the
   * write itself failed there would be no record that a corrupted object was ever caught,
   * which is worse than the mismatch itself.
   */
  const integrity = await verifyVersionIntegrity(deps.integrity, version).catch(() => {
    throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");
  });
  if (integrity !== "ok") {
    await deps.provenance.append({
      orgId: input.orgId,
      type: "integrity-check-failed",
      actorId: input.userId,
      target: { kind: "artifact-version", id: version.versionId },
      detail: { artifactId: version.artifactId, objectKey: version.objectKey, reason: integrity },
    });
    throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
  }

  const token = mintDownloadToken();
  const now = deps.now();
  const expiresAt = downloadExpiry(now);

  await deps.grants.issue({
    sourceKind,
    id: deps.idFactory.next("dlg"),
    orgId: input.orgId,
    artifactId: version.artifactId,
    versionId: version.versionId,
    objectKey: version.objectKey,
    // 🔴 The link is bound to the person it was issued to. Short-lived + one-time alone would
    // still let a FORWARDED link work for whoever clicks first, which is exactly the
    // 「可转发」 N-24 forbids.
    principalUserId: input.userId,
    permissionDecisionId: decision.decisionId,
    purpose: input.purpose,
    // Only the hash is persisted. The raw token exists in this function and in the response.
    tokenHash: token.hash,
    expiresAt,
  });

  return {
    url: deps.urls.build(token.raw),
    expiresAt: expiresAt.toISOString(),
    permissionDecisionId: decision.decisionId,
    // `z.literal(true)`: the contract has no value for a reusable link, so neither does this.
    oneTime: true,
  };
}

/** What the redemption route needs in order to stream the bytes. */
export interface RedeemedDownload {
  readonly bytes?: Uint8Array;
  readonly mime?: string;
  readonly objectKey: string;
  readonly artifactId: string;
  readonly versionId: string;
  readonly provenanceEventId: string;
}

const FAILURE_CODE: Readonly<Record<RedeemFailure, DeliveryReasonCode>> = {
  expired: "DOWNLOAD_URL_EXPIRED",
  consumed: "DOWNLOAD_URL_CONSUMED",
  // A token that never existed, a token for another tenant, and a token issued to somebody
  // else are one answer. Distinguishing them would tell a holder of a forwarded link that the
  // link is real and merely not theirs.
  "not-found": "ARTIFACT_NOT_FOUND",
};

/**
 * Redeem a download URL: consume it and write the audit, atomically.
 *
 * The one-time condition is decided by the repository's single UPDATE (see
 * `DownloadGrantRepository.consume`). This function does not pre-check anything -- there is no
 * `if (grant.consumedAt)` here, and there must never be one, because a pre-check in front of
 * the update is exactly the concurrency hole F15 found: two callers both pass it, both update,
 * both download, nothing errors.
 */
export async function redeemDownloadUrl(
  deps: DeliveryDeps,
  input: { readonly userId: string; readonly orgId: OrgId; readonly tokenHash: string },
): Promise<RedeemedDownload> {
  let eventId = "";
  let bytes: Uint8Array | undefined;
  let mime: string | undefined;

  const result = await deps.grants.consume(
    { orgId: input.orgId, tokenHash: input.tokenHash, principalUserId: input.userId },
    async (session, grant: ConsumedDownloadGrant) => {
      if (grant.sourceKind === 'agent') {
        const current = await deps.agentArtifacts?.resolve({...input,artifactId:grant.artifactId,versionId:grant.versionId});
        if (!current) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
        if (current.version.objectKey !== grant.objectKey) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
        const readback = await deps.agentArtifacts!.readBytes(grant.objectKey);
        if (!readback || readback.length !== current.version.sizeBytes || createHash("sha256").update(readback).digest("hex") !== current.version.contentHash) throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
        bytes = readback;
        mime = current.version.mime;
      } else {
        // FF-102: the token proves the link was issued, not that the requester may still see
        // the version. Re-run the SAME gate issuance ran; a deleted artifact or a revoked
        // membership answers ARTIFACT_NOT_FOUND here, and throwing rolls the consumption back.
        const current = await resolveVisibleFile(deps, {
          userId: input.userId, orgId: input.orgId, versionId: grant.versionId, artifactId: grant.artifactId,
        });
        if (current.version.objectKey !== grant.objectKey) throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
        if (deps.fileObjects) {
          const integrity = await verifyVersionIntegrity(deps.integrity, current.version).catch(() => {
            throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");
          });
          if (integrity !== "ok") throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
          const readback = await deps.fileObjects.get(grant.objectKey).catch(() => {
            throw new FilesDeliveryError("DEPENDENCY_UNAVAILABLE");
          });
          if (readback === null || (readback.byteLength === 0 && current.version.sizeBytes !== 0)) {
            throw new FilesDeliveryError("INTEGRITY_CHECK_FAILED");
          }
          const isMaterializedSource =
            current.version.synthesized === true ||
            (current.version.source !== undefined && current.version.source !== "upload") ||
            versionContentHash([computeContentHash(readback)]) === current.version.contentHash;
          if (isMaterializedSource) {
            bytes = readback;
            mime = current.version.mime;
          }
        }
      }
      // Inside the consuming transaction. If this throws, the consumption rolls back and the
      // link is still good -- a download with no trail is not a state this system can reach.
      eventId = await deps.provenance.appendWithin(session, {
        orgId: input.orgId,
        type: "downloaded",
        actorId: input.userId,
        target: { kind: "artifact-version", id: grant.versionId },
        detail: {
          artifactId: grant.artifactId,
          purpose: grant.purpose,
          // 「为什么给你下」, recoverable afterwards: the decision that authorised the issuance.
          permissionDecisionId: grant.permissionDecisionId,
          grantId: grant.id,
        },
      });
    },
  );

  if ("failure" in result) throw new FilesDeliveryError(FAILURE_CODE[result.failure]);
  return {
    ...(bytes !== undefined ? { bytes, mime } : {}),
    objectKey: result.grant.objectKey,
    artifactId: result.grant.artifactId,
    versionId: result.grant.versionId,
    provenanceEventId: eventId,
  };
}
