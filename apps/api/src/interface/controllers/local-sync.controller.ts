/**
 * Phase C: Local-First guest asset claim & cloud-authoritative Outbox sync controller.
 *
 * - `POST /sync/claim-local-bundle`: accepts `ClaimLocalBundleRequest`, deduplicates by
 *   `(orgId, userId, clientOpId)` via `local_sync_outbox_receipts`, and persists
 *   `aidt_studio_workshop` entities into cloud PostgreSQL (`aidt_studio_workshops`).
 * - `GET /sync/claim-status`: returns claimed receipt count, device count, and last sync timestamp.
 * - `GET /sync/aidt-workshops`: lists cloud-authoritative AIDT Studio workshops for `(orgId, userId)`.
 * - `GET /sync/aidt-workshops/:workshopId`: returns a single cloud-authoritative AIDT Studio workshop.
 */
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";
import {
  AidtStudioWorkshopSyncPayloadSchema,
  ClaimLocalBundleRequest,
  type ClaimLocalBundleRequestValue,
  type ClaimLocalBundleResponseValue,
  type ListSyncedAidtWorkshopsResponse,
  type SyncedAidtWorkshopRecord,
} from "@repo/contracts/local-sync";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

export const LOCAL_SYNC_REPOSITORY = Symbol.for("workspacex.LocalSyncRepository");

export interface LocalSyncClaimStatusResponse {
  readonly ok: boolean;
  readonly claimedCount: number;
  readonly deviceCount: number;
  readonly lastSyncedAt: string | null;
}

export interface LocalSyncRepositoryPort {
  claimLocalBundle(
    scope: { readonly orgId: string; readonly userId: string },
    request: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue>;
  getClaimStatus(scope: {
    readonly orgId: string;
    readonly userId: string;
  }): Promise<LocalSyncClaimStatusResponse>;
  listAidtWorkshops(scope: {
    readonly orgId: string;
    readonly userId: string;
  }): Promise<ListSyncedAidtWorkshopsResponse>;
  getAidtWorkshop(
    scope: { readonly orgId: string; readonly userId: string },
    workshopId: string,
  ): Promise<SyncedAidtWorkshopRecord | null>;
}

function createIsolatedTestFallbackRepository(): LocalSyncRepositoryPort {
  const buckets = new Map<
    string,
    {
      processedOpIds: Set<string>;
      deviceIds: Set<string>;
      workshops: Map<string, SyncedAidtWorkshopRecord>;
      lastSyncedAt: string | null;
    }
  >();

  const getBucket = (orgId: string, userId: string) => {
    const key = `${orgId}::${userId}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        processedOpIds: new Set<string>(),
        deviceIds: new Set<string>(),
        workshops: new Map<string, SyncedAidtWorkshopRecord>(),
        lastSyncedAt: null,
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  return {
    async claimLocalBundle(scope, request) {
      const bucket = getBucket(scope.orgId, scope.userId);
      bucket.deviceIds.add(request.guestDeviceId);
      const acceptedOpIds: string[] = [];
      const skippedDuplicateOpIds: string[] = [];
      const conflicts: ClaimLocalBundleResponseValue["conflicts"] = [];
      const syncedAt = new Date().toISOString();

      for (const entry of request.entries) {
        if (bucket.processedOpIds.has(entry.clientOpId)) {
          skippedDuplicateOpIds.push(entry.clientOpId);
          continue;
        }
        if (entry.entityKind === "aidt_studio_workshop") {
          if (entry.operation === "delete") {
            bucket.workshops.delete(entry.entityId);
          } else {
            const payload = AidtStudioWorkshopSyncPayloadSchema.parse(entry.payload);
            const existing = bucket.workshops.get(payload.workshopId);
            const baseRev = payload.baseRevision ?? entry.baseVersion;
            if (
              existing &&
              baseRev !== null &&
              baseRev !== existing.revision &&
              existing.contentSha256 !== payload.contentSha256
            ) {
              const opSuffix = entry.clientOpId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "op";
              const suffix = `--conflict-${opSuffix}`;
              const conflictId = `${payload.workshopId.slice(0, Math.max(1, 128 - suffix.length))}${suffix}`;
              const copyPayload = {
                ...payload,
                workshopId: conflictId,
                title: payload.title.includes("(Conflict Copy)")
                  ? payload.title
                  : `${payload.title} (Conflict Copy)`,
                baseRevision: null,
              };
              bucket.workshops.set(conflictId, {
                workshopId: conflictId,
                orgId: scope.orgId,
                userId: scope.userId,
                title: copyPayload.title,
                teamName: copyPayload.teamName,
                members: copyPayload.members,
                revision: 1,
                contentSha256: copyPayload.contentSha256,
                payload: copyPayload,
                storageAuthority: "cloud-authoritative",
                isConflictCopy: true,
                conflictOfWorkshopId: payload.workshopId,
                sourceDeviceId: request.guestDeviceId,
                updatedAt: copyPayload.updatedAt,
                syncedAt,
              });
              conflicts.push({
                clientOpId: entry.clientOpId,
                entityId: payload.workshopId,
                resolution: "kept-copy",
                reason: `Revision conflict: baseRevision ${baseRev} !== current revision ${existing.revision}; preserved conflict copy as ${conflictId}`,
              });
            } else {
              const nextRevision = existing
                ? existing.contentSha256 === payload.contentSha256
                  ? existing.revision
                  : existing.revision + 1
                : 1;
              bucket.workshops.set(payload.workshopId, {
                workshopId: payload.workshopId,
                orgId: scope.orgId,
                userId: scope.userId,
                title: payload.title,
                teamName: payload.teamName,
                members: payload.members,
                revision: nextRevision,
                contentSha256: payload.contentSha256,
                payload,
                storageAuthority: "cloud-authoritative",
                isConflictCopy: false,
                conflictOfWorkshopId: null,
                sourceDeviceId: request.guestDeviceId,
                updatedAt: payload.updatedAt,
                syncedAt,
              });
            }
          }
        }
        bucket.processedOpIds.add(entry.clientOpId);
        acceptedOpIds.push(entry.clientOpId);
      }

      bucket.lastSyncedAt = syncedAt;
      return { ok: true, acceptedOpIds, skippedDuplicateOpIds, conflicts, syncedAt };
    },
    async getClaimStatus(scope) {
      const bucket = getBucket(scope.orgId, scope.userId);
      return {
        ok: true,
        claimedCount: bucket.processedOpIds.size,
        deviceCount: bucket.deviceIds.size,
        lastSyncedAt: bucket.lastSyncedAt,
      };
    },
    async listAidtWorkshops(scope) {
      const bucket = getBucket(scope.orgId, scope.userId);
      const workshops = Array.from(bucket.workshops.values()).sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.workshopId.localeCompare(b.workshopId),
      );
      return {
        ok: true,
        orgId: scope.orgId,
        storageAuthority: "cloud-authoritative",
        workshops,
        syncedAt: bucket.lastSyncedAt,
      };
    },
    async getAidtWorkshop(scope, workshopId) {
      return getBucket(scope.orgId, scope.userId).workshops.get(workshopId) ?? null;
    },
  };
}

function requireAuthenticatedPrincipal(principal: Principal | null | undefined): Principal {
  if (!principal || !principal.userId?.trim() || !principal.orgId?.trim()) {
    throw new UnauthorizedException("unauthenticated");
  }
  assertPrincipal(principal);
  return principal;
}

function resolveAuthorizedOrgId(principal: Principal, requestedOrgId?: string): string {
  const trimmed = requestedOrgId?.trim();
  if (!trimmed) {
    return principal.orgId;
  }
  if (trimmed !== principal.orgId) {
    throw new ForbiddenException("targetOrgId does not match authenticated principal orgId");
  }
  return trimmed;
}

@Controller("/sync")
export class LocalSyncController {
  private readonly repository: LocalSyncRepositoryPort;

  constructor(
    @Optional()
    @Inject(LOCAL_SYNC_REPOSITORY)
    repository?: LocalSyncRepositoryPort,
  ) {
    if (!repository && process.env.NODE_ENV === "production") {
      throw new Error(
        "LocalSyncController requires an injected LOCAL_SYNC_REPOSITORY (PgLocalSyncRepository) in production; refusing to fall back to in-memory storage",
      );
    }
    this.repository = repository ?? createIsolatedTestFallbackRepository();
  }

  @Post("/claim-local-bundle")
  @HttpCode(HttpStatus.OK)
  async claimLocalBundle(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodBodyPipe(ClaimLocalBundleRequest)) body: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue> {
    const auth = requireAuthenticatedPrincipal(principal);
    const orgId = resolveAuthorizedOrgId(auth, body.targetOrgId);
    return this.repository.claimLocalBundle(
      { orgId, userId: auth.userId },
      { ...body, targetOrgId: orgId },
    );
  }

  @Get("/claim-status")
  async claimStatus(
    @CurrentPrincipal() principal: Principal,
    @Query("targetOrgId") targetOrgId?: string,
  ): Promise<LocalSyncClaimStatusResponse> {
    const auth = requireAuthenticatedPrincipal(principal);
    const orgId = resolveAuthorizedOrgId(auth, targetOrgId);
    return this.repository.getClaimStatus({ orgId, userId: auth.userId });
  }

  @Get("/aidt-workshops")
  async listAidtWorkshops(
    @CurrentPrincipal() principal: Principal,
    @Query("targetOrgId") targetOrgId?: string,
  ): Promise<ListSyncedAidtWorkshopsResponse> {
    const auth = requireAuthenticatedPrincipal(principal);
    const orgId = resolveAuthorizedOrgId(auth, targetOrgId);
    return this.repository.listAidtWorkshops({ orgId, userId: auth.userId });
  }

  @Get("/aidt-workshops/:workshopId")
  async getAidtWorkshop(
    @CurrentPrincipal() principal: Principal,
    @Param("workshopId") workshopId: string,
    @Query("targetOrgId") targetOrgId?: string,
  ): Promise<{ readonly ok: boolean; readonly workshop: SyncedAidtWorkshopRecord }> {
    const auth = requireAuthenticatedPrincipal(principal);
    const orgId = resolveAuthorizedOrgId(auth, targetOrgId);
    const record = await this.repository.getAidtWorkshop(
      { orgId, userId: auth.userId },
      workshopId,
    );
    if (!record) {
      throw new NotFoundException(`Synced AIDT workshop '${workshopId}' not found`);
    }
    return { ok: true, workshop: record };
  }
}
