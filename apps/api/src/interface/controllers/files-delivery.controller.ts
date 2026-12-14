import {AGENT_ARTIFACT_DELIVERY_SOURCE,type AgentArtifactDeliverySource} from "../../application/files/agent-artifact-delivery-source";
/**
 * F32's three delivery routes. Protocol adaptation only -- every judgement is in `application`.
 *
 *   GET  /artifact-versions/:versionId/preview       contract `previewArtifactVersion`
 *   POST /artifact-versions/:versionId/download-url  contract `issueDownloadUrl`
 *   GET  /downloads/:token                           **not in the contract** -- see below
 *
 * ## ⚠ The redemption route has no contract operation, and that is a contract gap
 *
 * `issueDownloadUrl.err` declares `DOWNLOAD_URL_EXPIRED` and `DOWNLOAD_URL_CONSUMED`. Neither
 * can ever arise while ISSUING a link -- a link that has just been minted is neither expired
 * nor consumed. They can only arise when one is REDEEMED, and the contract has no operation
 * for redemption: `out.url` is a bare string with no route behind it.
 *
 * ⇒ So the URL has to point somewhere, and this is that somewhere. It is reported rather than
 *   quietly regularised: the signed contract should either grow a `redeemDownloadUrl`
 *   operation or move those two codes onto it. Until then the two error codes are declared on
 *   an operation that cannot raise them, and this route is the only place they are real.
 *
 * ## Denials are a BARE 404, byte-identical to a missing artifact
 *
 * `files.FilesError.ARTIFACT_NOT_FOUND` carries an explicit tightening in the contract:
 * 「与『真的不存在』**逐字节同响应**（状态码 + 响应体 + 响应头，N-25 / V6·22-1）。任何差异都
 * 是资源存在性泄露」. So this controller throws `NotFoundException()` with NO body and NO
 * `reasonCode` for every not-visible / not-yours / not-there case -- the same treatment
 * `interview-scope.controller.ts` gives `NO_INTERVIEW_ACCESS`, and for the same reason. A
 * later "helpful" change that attaches a reasonCode here reopens an existence oracle over
 * every artifact id in the organization.
 *
 * ⚠ The contract also names response TIME as part of that identity. This code does not
 *   equalise timing (a visible version does one more query than an invisible one), and no
 *   test here asserts it. The contract itself says 「那一条契约表达不了，只能在验收里测」;
 *   it is unmet, and saying so is better than a comment implying otherwise.
 */
import {
  Optional, StreamableFile, Body, Controller, Get, Header, Inject, NotFoundException, Param, Post, Query, ServiceUnavailableException,
  ConflictException, GoneException, UnprocessableEntityException,
} from "@nestjs/common";
import { files as C } from "@repo/contracts";
import {
  FilesDeliveryError,
  issueDownloadUrl,
  previewArtifactVersion,
  readPinnedProjectText,
  pinProjectDeliverySource,
  importProjectDeliverySource,
  listProjectDeliverySourceVersions,
  PinnedProjectVersionChangedError,
  redeemDownloadUrl,
  type DeliveryDeps,
  type IssueDownloadUrlResult,
  type PreviewResult,
} from "../../application/files/deliver-artifact";
import {
  DELIVERY_REVIEWS, decideProjectDeliveryReview, listProjectDeliveryReviews, requestProjectDeliveryReview,
  type DeliveryReviewRepository,
} from "../../application/files/project-delivery-reviews";
import {
  DOWNLOAD_GRANT_REPOSITORY,
  DOWNLOAD_URL_BUILDER,
  type DownloadGrantRepository,
  type DownloadUrlBuilder,
} from "../../application/files/download-ports";
import {
  OBJECT_INTEGRITY_CHECKER, OBJECT_STORE_PROBE,
  type ObjectIntegrityChecker, type ObjectStoreProbe,
} from "../../application/files/ports";
import {
  DECISION_ID_FACTORY,
  IDENTITY_REPOSITORY,
  type DecisionIdFactory,
  type IdentityRepository,
} from "../../application/identity/ports";
import { ARTIFACT_REPOSITORY, ID_FACTORY, OBJECT_STORE, type ArtifactRepository, type IdFactory, type ObjectStore } from "../../application/artifact/ports";
import { BINDING_REPOSITORY, DELIVERY_PIN_WRITER, type BindingRepository, type DeliveryPinWriter } from "../../application/artifact/binding-ports";
import { PROVENANCE_WRITER, type ProvenanceWriter } from "../../application/provenance/ports";
import { hashDownloadToken } from "../../domain/files/download-grant";
import { toOrgId } from "../../domain/org-id";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

export const PREVIEW_SCHEMA = C.operations.previewArtifactVersion.in;
export const ISSUE_DOWNLOAD_SCHEMA = C.operations.issueDownloadUrl.in;

/** Legacy file-domain metadata response. Native Agent grants return verified attachment bytes. */
export interface RedeemResponse {
  readonly objectKey: string;
  readonly artifactId: string;
  readonly versionId: string;
  readonly provenanceEventId: string;
  /**
   * 🔴 Always `attachment`, for every type, not only unknown ones.
   *
   * The contract's rule is 「未知类型一律 attachment + 隔离域名」. This route serves from the
   * isolated origin only and never inlines, so the stronger blanket rule costs nothing and
   * removes the branch where a MIME sniff decides whether a file gets to run.
   */
  readonly contentDisposition: "attachment";
}

@Controller()
export class FilesDeliveryController {
  constructor(
    @Inject(DOWNLOAD_GRANT_REPOSITORY) private readonly grants: DownloadGrantRepository,
    @Inject(DOWNLOAD_URL_BUILDER) private readonly urls: DownloadUrlBuilder,
    @Inject(OBJECT_STORE_PROBE) private readonly objectStore: ObjectStoreProbe,
    @Inject(OBJECT_INTEGRITY_CHECKER) private readonly integrity: ObjectIntegrityChecker,
    @Inject(IDENTITY_REPOSITORY) private readonly repo: IdentityRepository,
    @Inject(DECISION_ID_FACTORY) private readonly ids: DecisionIdFactory,
    @Inject(ID_FACTORY) private readonly idFactory: IdFactory,
    @Inject(PROVENANCE_WRITER) private readonly provenance: ProvenanceWriter,
    @Optional() @Inject(AGENT_ARTIFACT_DELIVERY_SOURCE) private readonly agentArtifacts?: AgentArtifactDeliverySource,
    @Optional() @Inject(BINDING_REPOSITORY) private readonly projectBindings?: BindingRepository,
    @Optional() @Inject(OBJECT_STORE) private readonly artifactObjects?: ObjectStore,
    @Optional() @Inject(DELIVERY_PIN_WRITER) private readonly deliveryPinWriter?: DeliveryPinWriter,
    @Optional() @Inject(ARTIFACT_REPOSITORY) private readonly projectArtifacts?: ArtifactRepository,
    @Optional() @Inject(DELIVERY_REVIEWS) private readonly deliveryReviews?: DeliveryReviewRepository,
  ) {}

  private get deps(): DeliveryDeps {
    return {
      agentArtifacts: this.agentArtifacts,
      repo: this.repo,
      ids: this.ids,
      grants: this.grants,
      objectStore: this.objectStore,
      ...(this.artifactObjects ? { fileObjects: this.artifactObjects } : {}),
      integrity: this.integrity,
      urls: this.urls,
      provenance: this.provenance,
      idFactory: this.idFactory,
      now: () => new Date(),
    };
  }

  @Get(C.operations.listProjectDeliveryReviews.path)
  @Header("Cache-Control", "private, no-store")
  async listDeliveryReviews(@CurrentPrincipal() principal: Principal, @Param() params: Record<string, string>) {
    assertPrincipal(principal);
    const schema = C.operations.listProjectDeliveryReviews.in;
    const input = new ZodBodyPipe(schema).transform(params) as ReturnType<typeof schema.parse>;
    return this.mapErrors(() => listProjectDeliveryReviews(this.deps, this.reviewRepository(), {
      ...input, userId: principal.userId, orgId: toOrgId(principal.orgId),
    }));
  }

  @Post(C.operations.requestProjectDeliveryReview.path)
  async requestDeliveryReview(@CurrentPrincipal() principal: Principal, @Param() params: Record<string, string>,
    @Body() body: Record<string, unknown>) {
    assertPrincipal(principal);
    const schema = C.operations.requestProjectDeliveryReview.in;
    const input = new ZodBodyPipe(schema).transform({ ...body, ...params }) as ReturnType<typeof schema.parse>;
    return this.mapErrors(() => requestProjectDeliveryReview(this.deps, this.reviewRepository(), {
      ...input, userId: principal.userId, orgId: toOrgId(principal.orgId),
    }));
  }

  @Post(C.operations.decideProjectDeliveryReview.path)
  async decideDeliveryReview(@CurrentPrincipal() principal: Principal, @Param() params: Record<string, string>,
    @Body() body: Record<string, unknown>) {
    assertPrincipal(principal);
    const schema = C.operations.decideProjectDeliveryReview.in;
    const input = new ZodBodyPipe(schema).transform({ ...body, ...params }) as ReturnType<typeof schema.parse>;
    return this.mapErrors(() => decideProjectDeliveryReview(this.deps, this.reviewRepository(), {
      ...input, userId: principal.userId, orgId: toOrgId(principal.orgId),
    }));
  }

  private reviewRepository() {
    if (!this.deliveryReviews) throw new ServiceUnavailableException({ reasonCode: "DEPENDENCY_UNAVAILABLE" });
    return this.deliveryReviews;
  }

  @Get(C.operations.listProjectDeliverySourceVersions.path)
  @Header("Cache-Control", "private, no-store")
  async listDeliveryVersions(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("artifactId") artifactId: string,
  ) {
    assertPrincipal(principal);
    const schema = C.operations.listProjectDeliverySourceVersions.in;
    const input = new ZodBodyPipe(schema).transform({ projectId, artifactId }) as ReturnType<typeof schema.parse>;
    const artifacts = this.projectArtifacts;
    if (!artifacts) throw new ServiceUnavailableException({ reasonCode: "DEPENDENCY_UNAVAILABLE" });
    return this.mapErrors(() => listProjectDeliverySourceVersions(this.deps, artifacts, {
      ...input,
      userId: principal.userId,
      orgId: toOrgId(principal.orgId),
    }));
  }

  @Post(C.operations.pinProjectDeliverySource.path)
  async pinDeliverySource(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("deliveryCode") deliveryCode: string,
    @Body() body: Record<string, unknown>,
  ) {
    assertPrincipal(principal);
    const schema = C.operations.pinProjectDeliverySource.in;
    const input = new ZodBodyPipe(schema).transform({ ...body, projectId, deliveryCode }) as ReturnType<typeof schema.parse>;
    const bindings = this.projectBindings;
    const writer = this.deliveryPinWriter;
    if (!bindings || !writer) throw new ServiceUnavailableException({ reasonCode: "DEPENDENCY_UNAVAILABLE" });
    return this.mapErrors(() => pinProjectDeliverySource(this.deps, bindings, writer, {
      ...input,
      userId: principal.userId,
      orgId: toOrgId(principal.orgId),
    }));
  }

  @Post(C.operations.importProjectDeliverySource.path)
  async importDeliverySource(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string,
    @Param("deliveryCode") deliveryCode: string, @Body() body: Record<string, unknown>) {
    assertPrincipal(principal);
    const schema = C.operations.importProjectDeliverySource.in;
    const input = new ZodBodyPipe(schema).transform({ ...body, projectId, deliveryCode }) as ReturnType<typeof schema.parse>;
    const { projectBindings: bindings, deliveryPinWriter: writer, projectArtifacts: artifacts, artifactObjects: store } = this;
    if (!bindings || !writer || !artifacts || !store) throw new ServiceUnavailableException({ reasonCode: "DEPENDENCY_UNAVAILABLE" });
    return this.mapErrors(() => importProjectDeliverySource(this.deps, { bindings, writer, artifacts, store }, {
      ...input, userId: principal.userId, orgId: toOrgId(principal.orgId),
    }));
  }

  @Get(C.operations.readPinnedProjectText.path)
  @Header("Cache-Control", "private, no-store")
  async readProjectText(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("bindingId") bindingId: string,
    @Query("version") version?: string,
  ) {
    assertPrincipal(principal);
    const schema = C.operations.readPinnedProjectText.in;
    const input = new ZodBodyPipe(schema).transform({ projectId, bindingId, version }) as ReturnType<typeof schema.parse>;
    const bindings = this.projectBindings;
    const objects = this.artifactObjects;
    if (!bindings || !objects) {
      throw new ServiceUnavailableException({ reasonCode: "DEPENDENCY_UNAVAILABLE" });
    }
    return this.mapErrors(() => readPinnedProjectText(this.deps, { bindings, auth: this.deps }, objects, {
      ...input,
      userId: principal.userId,
      orgId: toOrgId(principal.orgId),
    }));
  }

  @Get("/artifact-versions/:versionId/preview")
  async preview(
    @CurrentPrincipal() principal: Principal,
    @Param("versionId") versionId: string,
  ): Promise<PreviewResult> {
    assertPrincipal(principal);
    const input = PREVIEW_SCHEMA.parse({ versionId });
    return this.mapErrors(() =>
      previewArtifactVersion(this.deps, {
        userId: principal.userId,
        orgId: toOrgId(principal.orgId),
        versionId: input.versionId,
      }),
    );
  }

  @Post("/artifact-versions/:versionId/download-url")
  async issue(
    @CurrentPrincipal() principal: Principal,
    @Param("versionId") versionId: string,
    @Query("purpose") purpose: string | undefined,
  ): Promise<IssueDownloadUrlResult> {
    assertPrincipal(principal);
    // `download` is the default: the export path passes `purpose=export` explicitly, and a
    // missing value defaulting to the broader one would let an export be recorded as an
    // ordinary download in the audit trail.
    const input = ISSUE_DOWNLOAD_SCHEMA.parse({ versionId, purpose: purpose ?? "download" });
    return this.mapErrors(() =>
      issueDownloadUrl(this.deps, {
        userId: principal.userId,
        orgId: toOrgId(principal.orgId),
        versionId: input.versionId,
        purpose: input.purpose,
      }),
    );
  }

  /**
   * Redeem. Authenticated, because the grant is bound to a principal. Native Agent
   * sources return verified bytes; the legacy file-domain JSON response stays compatible.
   *
   * ⚠ The RAW token never reaches the application layer -- it is hashed here and only the
   * hash travels inward. Same treatment as a session token: the fewer frames a bearer
   * credential passes through in plaintext, the fewer places it can end up in a log.
   */
  @Get("/downloads/:token")
  async redeem(
    @CurrentPrincipal() principal: Principal,
    @Param("token") token: string,
  ): Promise<RedeemResponse | StreamableFile> {
    assertPrincipal(principal);
    const result = await this.mapErrors(() =>
      redeemDownloadUrl(this.deps, {
        userId: principal.userId,
        orgId: toOrgId(principal.orgId),
        tokenHash: hashDownloadToken(token),
      }),
    );
    if (result.bytes !== undefined) {
      return new StreamableFile(Buffer.from(result.bytes), {
        type: result.mime ?? "application/octet-stream",
        disposition: "attachment",
        length: result.bytes.length,
      });
    }
    return { ...result, contentDisposition: "attachment" };
  }

  /**
   * The reason travels in the body only where it is safe to; `ARTIFACT_NOT_FOUND` is bare.
   *
   * 410 for expired and 409 for consumed: both are gone, but for different reasons and with
   * different next steps (「重新点下载」 versus 「这条链接已经被用掉了，是你用的吗」), and the
   * `reasonCode` in the body is what the UI renders. `files.FilesError` is a closed enum in
   * `@repo/contracts` and `AllExceptionsFilter` parses against it -- nothing outside it passes.
   */
  private async mapErrors<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof PinnedProjectVersionChangedError) throw new ConflictException({ reasonCode: "VERSION_CHANGED" });
      if (!(e instanceof FilesDeliveryError)) throw e;
      switch (e.reasonCode) {
        case "ARTIFACT_NOT_FOUND":
          // No body. See the header -- byte-identical with a version that does not exist.
          throw new NotFoundException();
        case "DEPENDENCY_UNAVAILABLE":
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        // F34 (V8·22-1): 422 -- the request and the caller's permission are both fine; the
        // OBJECT is the thing that is wrong. Distinct from 503 (retry later, the store came
        // back) and from 404 (nothing here says the artifact does not exist).
        case "INTEGRITY_CHECK_FAILED":
          throw new UnprocessableEntityException({ reasonCode: e.reasonCode });
        case "DOWNLOAD_URL_EXPIRED":
          throw new GoneException({ reasonCode: e.reasonCode });
        case "DOWNLOAD_URL_CONSUMED":
          throw new ConflictException({ reasonCode: e.reasonCode });
      }
    }
  }
}
