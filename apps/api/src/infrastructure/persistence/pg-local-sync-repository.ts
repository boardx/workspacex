/**
 * Local-First Outbox & Cloud-Authoritative AIDT Studio Workshop Sync Repository.
 *
 * Provides:
 * - `LocalSyncRepository` contract-aligned persistence interface
 * - `PgLocalSyncRepository`: authoritative Cloud PostgreSQL implementation using
 *   `DatabasePort.withTenant` (`FORCE ROW LEVEL SECURITY` on `app.current_org`),
 *   `application/security/permission-filter` guarded owner-scoped disclosure, and
 *   tenant-scoped tables (`local_sync_outbox_receipts`, `aidt_studio_workshops`)
 * - `InMemoryDurableLocalSyncStore`: injectable store surviving controller reinstantiation
 *   for explicit unit tests when no PostgreSQL `DatabasePort` is wired
 */
import {
  AidtStudioWorkshopSyncPayloadSchema,
  type AidtStudioWorkshopSyncPayload,
  type ClaimLocalBundleRequestValue,
  type ClaimLocalBundleResponseValue,
  type ListSyncedAidtWorkshopsResponse,
  type SyncedAidtWorkshopRecord,
} from "@repo/contracts/local-sync";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import {
  discloseDecided,
  guard,
  isDisclosed,
} from "../../application/security/permission-filter";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import { toOrgId } from "../../domain/org-id";

export interface LocalSyncScope {
  readonly orgId: string;
  readonly userId: string;
}

export interface LocalSyncClaimStatus {
  readonly ok: boolean;
  readonly claimedCount: number;
  readonly deviceCount: number;
  readonly lastSyncedAt: string | null;
}

export interface LocalSyncRepository {
  claimLocalBundle(
    scope: LocalSyncScope,
    request: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue>;
  getClaimStatus(scope: LocalSyncScope): Promise<LocalSyncClaimStatus>;
  listAidtWorkshops(scope: LocalSyncScope): Promise<ListSyncedAidtWorkshopsResponse>;
  getAidtWorkshop(
    scope: LocalSyncScope,
    workshopId: string,
  ): Promise<SyncedAidtWorkshopRecord | null>;
}

export const LOCAL_SYNC_REPOSITORY = Symbol.for("workspacex.LocalSyncRepository");

function assertScope(scope: LocalSyncScope): { orgId: string; userId: string } {
  const orgId = scope.orgId.trim();
  const userId = scope.userId.trim();
  if (!orgId) {
    throw new Error("LocalSyncRepository requires a non-empty orgId");
  }
  if (!userId) {
    throw new Error("LocalSyncRepository requires a non-empty userId");
  }
  return { orgId, userId };
}

function makeConflictWorkshopId(workshopId: string, clientOpId: string): string {
  const opSuffix = clientOpId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "op";
  const suffix = `--conflict-${opSuffix}`;
  const maxBaseLen = Math.max(1, 128 - suffix.length);
  return `${workshopId.slice(0, maxBaseLen)}${suffix}`;
}

function buildConflictCopyPayload(
  payload: AidtStudioWorkshopSyncPayload,
  conflictWorkshopId: string,
): AidtStudioWorkshopSyncPayload {
  return {
    ...payload,
    workshopId: conflictWorkshopId,
    title: payload.title.includes("(Conflict Copy)")
      ? payload.title
      : `${payload.title} (Conflict Copy)`,
    baseRevision: null,
  };
}

function resolveBaseRevision(
  payload: AidtStudioWorkshopSyncPayload,
  entryBaseVersion: number | null,
): number | null {
  if (payload.baseRevision !== null && payload.baseRevision !== undefined) {
    return payload.baseRevision;
  }
  return entryBaseVersion;
}

function cloneWorkshopRecord(record: SyncedAidtWorkshopRecord): SyncedAidtWorkshopRecord {
  return structuredClone(record);
}

function buildOwnerScopeDecision(
  scope: { orgId: string; userId: string },
  row: { org_id: string; user_id: string; workshop_id: string },
): PermissionDecision {
  const allowed = row.org_id === scope.orgId && row.user_id === scope.userId;
  return {
    allowed,
    orgLayer: { role: allowed ? "consultant" : null, teamId: null, passed: allowed },
    projectLayer: null,
    scopeLayer: { scope: "org-wide", passed: allowed },
    reasonCode: allowed ? null : "NO_ORG_MEMBERSHIP",
    decisionId: `local-sync:${scope.orgId}:${scope.userId}:${row.workshop_id}`,
  };
}

interface InMemoryScopeBucket {
  readonly processedOpIds: Set<string>;
  readonly deviceIds: Set<string>;
  readonly workshops: Map<string, SyncedAidtWorkshopRecord>;
  lastSyncedAt: string | null;
}

export class InMemoryDurableLocalSyncStore implements LocalSyncRepository {
  private readonly scopes = new Map<string, InMemoryScopeBucket>();

  private getBucket(scope: LocalSyncScope): InMemoryScopeBucket {
    const { orgId, userId } = assertScope(scope);
    const key = `${orgId}::${userId}`;
    let bucket = this.scopes.get(key);
    if (!bucket) {
      bucket = {
        processedOpIds: new Set<string>(),
        deviceIds: new Set<string>(),
        workshops: new Map<string, SyncedAidtWorkshopRecord>(),
        lastSyncedAt: null,
      };
      this.scopes.set(key, bucket);
    }
    return bucket;
  }

  async claimLocalBundle(
    scope: LocalSyncScope,
    request: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue> {
    const { orgId, userId } = assertScope(scope);
    const bucket = this.getBucket({ orgId, userId });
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
          bucket.processedOpIds.add(entry.clientOpId);
          acceptedOpIds.push(entry.clientOpId);
          continue;
        }

        const payload = AidtStudioWorkshopSyncPayloadSchema.parse(entry.payload);
        const existing = bucket.workshops.get(payload.workshopId);
        const baseRev = resolveBaseRevision(payload, entry.baseVersion);

        if (
          existing &&
          baseRev !== null &&
          baseRev !== existing.revision &&
          existing.contentSha256 !== payload.contentSha256
        ) {
          const conflictWorkshopId = makeConflictWorkshopId(payload.workshopId, entry.clientOpId);
          const copyPayload = buildConflictCopyPayload(payload, conflictWorkshopId);
          const conflictRecord: SyncedAidtWorkshopRecord = {
            workshopId: conflictWorkshopId,
            orgId,
            userId,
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
          };
          bucket.workshops.set(conflictWorkshopId, conflictRecord);
          conflicts.push({
            clientOpId: entry.clientOpId,
            entityId: payload.workshopId,
            resolution: "kept-copy",
            reason: `Revision conflict: baseRevision ${baseRev} !== current revision ${existing.revision}; preserved conflict copy as ${conflictWorkshopId}`,
          });
          bucket.processedOpIds.add(entry.clientOpId);
          acceptedOpIds.push(entry.clientOpId);
          continue;
        }

        const nextRevision = existing
          ? existing.contentSha256 === payload.contentSha256
            ? existing.revision
            : existing.revision + 1
          : 1;

        const record: SyncedAidtWorkshopRecord = {
          workshopId: payload.workshopId,
          orgId,
          userId,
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
        };
        bucket.workshops.set(payload.workshopId, record);
      }

      bucket.processedOpIds.add(entry.clientOpId);
      acceptedOpIds.push(entry.clientOpId);
    }

    bucket.lastSyncedAt = syncedAt;

    return {
      ok: true,
      acceptedOpIds,
      skippedDuplicateOpIds,
      conflicts,
      syncedAt,
    };
  }

  async getClaimStatus(scope: LocalSyncScope): Promise<LocalSyncClaimStatus> {
    const bucket = this.getBucket(scope);
    return {
      ok: true,
      claimedCount: bucket.processedOpIds.size,
      deviceCount: bucket.deviceIds.size,
      lastSyncedAt: bucket.lastSyncedAt,
    };
  }

  async listAidtWorkshops(scope: LocalSyncScope): Promise<ListSyncedAidtWorkshopsResponse> {
    const { orgId, userId } = assertScope(scope);
    const bucket = this.getBucket({ orgId, userId });
    const workshops = Array.from(bucket.workshops.values())
      .map(cloneWorkshopRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.workshopId.localeCompare(b.workshopId));
    return {
      ok: true,
      orgId,
      storageAuthority: "cloud-authoritative",
      workshops,
      syncedAt: bucket.lastSyncedAt,
    };
  }

  async getAidtWorkshop(
    scope: LocalSyncScope,
    workshopId: string,
  ): Promise<SyncedAidtWorkshopRecord | null> {
    const bucket = this.getBucket(scope);
    const record = bucket.workshops.get(workshopId);
    return record ? cloneWorkshopRecord(record) : null;
  }
}

interface AidtWorkshopRow {
  workshop_id: string;
  org_id: string;
  user_id: string;
  title: string;
  team_name: string;
  members: string | string[];
  revision: number;
  content_sha256: string;
  payload: unknown;
  is_conflict_copy: boolean;
  conflict_of_workshop_id: string | null;
  source_device_id: string | null;
  updated_at: Date | string;
  synced_at: Date | string;
}

function rowToGuardedWorkshopRecord(
  scope: { orgId: string; userId: string },
  row: AidtWorkshopRow,
): SyncedAidtWorkshopRecord | null {
  const payload = AidtStudioWorkshopSyncPayloadSchema.parse(row.payload);
  const record: SyncedAidtWorkshopRecord = {
    workshopId: row.workshop_id,
    orgId: row.org_id,
    userId: row.user_id,
    title: row.title,
    teamName: row.team_name,
    members: row.members,
    revision: Number(row.revision),
    contentSha256: row.content_sha256,
    payload,
    storageAuthority: "cloud-authoritative",
    isConflictCopy: Boolean(row.is_conflict_copy),
    conflictOfWorkshopId: row.conflict_of_workshop_id,
    sourceDeviceId: row.source_device_id,
    updatedAt: new Date(row.updated_at).toISOString(),
    syncedAt: new Date(row.synced_at).toISOString(),
  };
  const guarded = guard({ kind: "artifact", id: row.workshop_id }, record);
  const disclosed = discloseDecided(guarded, buildOwnerScopeDecision(scope, row));
  return isDisclosed(disclosed) ? disclosed.payload : null;
}

export class PgLocalSyncRepository implements LocalSyncRepository {
  constructor(private readonly db: DatabasePort) {}

  async claimLocalBundle(
    scope: LocalSyncScope,
    request: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue> {
    const { orgId, userId } = assertScope(scope);
    const tenantOrgId = toOrgId(orgId);

    return this.db.withTenant(tenantOrgId, async (session) => {
      const acceptedOpIds: string[] = [];
      const skippedDuplicateOpIds: string[] = [];
      const conflicts: ClaimLocalBundleResponseValue["conflicts"] = [];
      const syncedAt = new Date().toISOString();

      for (const entry of request.entries) {
        const dup = await session.query<{ client_op_id: string }>(
          `SELECT client_op_id
             FROM local_sync_outbox_receipts
            WHERE org_id = $1 AND user_id = $2 AND client_op_id = $3`,
          [tenantOrgId, userId, entry.clientOpId],
        );
        if (dup.rows.length > 0) {
          skippedDuplicateOpIds.push(entry.clientOpId);
          continue;
        }

        let conflictResolution: "kept-copy" | null = null;

        if (entry.entityKind === "aidt_studio_workshop") {
          if (entry.operation === "delete") {
            await session.query(
              `DELETE FROM aidt_studio_workshops
                WHERE org_id = $1 AND user_id = $2 AND workshop_id = $3`,
              [tenantOrgId, userId, entry.entityId],
            );
          } else {
            const payload = AidtStudioWorkshopSyncPayloadSchema.parse(entry.payload);
            const existingResult = await session.query<{
              revision: number;
              content_sha256: string;
            }>(
              `SELECT revision, content_sha256
                 FROM aidt_studio_workshops
                WHERE org_id = $1 AND user_id = $2 AND workshop_id = $3
                  FOR UPDATE`,
              [tenantOrgId, userId, payload.workshopId],
            );
            const existing = existingResult.rows[0];
            const baseRev = resolveBaseRevision(payload, entry.baseVersion);

            if (
              existing &&
              baseRev !== null &&
              baseRev !== Number(existing.revision) &&
              existing.content_sha256 !== payload.contentSha256
            ) {
              const conflictWorkshopId = makeConflictWorkshopId(
                payload.workshopId,
                entry.clientOpId,
              );
              const copyPayload = buildConflictCopyPayload(payload, conflictWorkshopId);
              await this.upsertWorkshopRow(session, {
                orgId: tenantOrgId,
                userId,
                workshopId: conflictWorkshopId,
                payload: copyPayload,
                revision: 1,
                isConflictCopy: true,
                conflictOfWorkshopId: payload.workshopId,
                sourceDeviceId: request.guestDeviceId,
                syncedAt,
              });
              conflictResolution = "kept-copy";
              conflicts.push({
                clientOpId: entry.clientOpId,
                entityId: payload.workshopId,
                resolution: "kept-copy",
                reason: `Revision conflict: baseRevision ${baseRev} !== current revision ${existing.revision}; preserved conflict copy as ${conflictWorkshopId}`,
              });
            } else {
              const nextRevision = existing
                ? existing.content_sha256 === payload.contentSha256
                  ? Number(existing.revision)
                  : Number(existing.revision) + 1
                : 1;
              await this.upsertWorkshopRow(session, {
                orgId: tenantOrgId,
                userId,
                workshopId: payload.workshopId,
                payload,
                revision: nextRevision,
                isConflictCopy: false,
                conflictOfWorkshopId: null,
                sourceDeviceId: request.guestDeviceId,
                syncedAt,
              });
            }
          }
        }

        await session.query(
          `INSERT INTO local_sync_outbox_receipts (
             org_id, user_id, client_op_id, guest_device_id, entity_kind, entity_id,
             operation, conflict_resolution, synced_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
           ON CONFLICT (org_id, user_id, client_op_id) DO NOTHING`,
          [
            tenantOrgId,
            userId,
            entry.clientOpId,
            request.guestDeviceId,
            entry.entityKind,
            entry.entityId,
            entry.operation,
            conflictResolution,
            syncedAt,
          ],
        );
        acceptedOpIds.push(entry.clientOpId);
      }

      return {
        ok: true,
        acceptedOpIds,
        skippedDuplicateOpIds,
        conflicts,
        syncedAt,
      };
    });
  }

  private async upsertWorkshopRow(
    session: TenantSession,
    args: {
      orgId: string;
      userId: string;
      workshopId: string;
      payload: AidtStudioWorkshopSyncPayload;
      revision: number;
      isConflictCopy: boolean;
      conflictOfWorkshopId: string | null;
      sourceDeviceId: string;
      syncedAt: string;
    },
  ): Promise<void> {
    await session.query(
      `INSERT INTO aidt_studio_workshops (
         org_id, user_id, workshop_id, title, team_name, members, revision,
         content_sha256, payload, is_conflict_copy, conflict_of_workshop_id,
         source_device_id, updated_at, synced_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6::jsonb, $7,
         $8, $9::jsonb, $10, $11,
         $12, $13::timestamptz, $14::timestamptz
       )
       ON CONFLICT (org_id, user_id, workshop_id)
       DO UPDATE SET
         title = EXCLUDED.title,
         team_name = EXCLUDED.team_name,
         members = EXCLUDED.members,
         revision = EXCLUDED.revision,
         content_sha256 = EXCLUDED.content_sha256,
         payload = EXCLUDED.payload,
         is_conflict_copy = EXCLUDED.is_conflict_copy,
         conflict_of_workshop_id = EXCLUDED.conflict_of_workshop_id,
         source_device_id = EXCLUDED.source_device_id,
         updated_at = EXCLUDED.updated_at,
         synced_at = EXCLUDED.synced_at`,
      [
        args.orgId,
        args.userId,
        args.workshopId,
        args.payload.title,
        args.payload.teamName,
        JSON.stringify(args.payload.members),
        args.revision,
        args.payload.contentSha256,
        JSON.stringify(args.payload),
        args.isConflictCopy,
        args.conflictOfWorkshopId,
        args.sourceDeviceId,
        args.payload.updatedAt,
        args.syncedAt,
      ],
    );
  }

  async getClaimStatus(scope: LocalSyncScope): Promise<LocalSyncClaimStatus> {
    const { orgId, userId } = assertScope(scope);
    const tenantOrgId = toOrgId(orgId);
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<{
        claimed_count: string | number;
        device_count: string | number;
        last_synced_at: Date | string | null;
      }>(
        `SELECT
           COUNT(*)::int AS claimed_count,
           COUNT(DISTINCT guest_device_id)::int AS device_count,
           MAX(synced_at) AS last_synced_at
           FROM local_sync_outbox_receipts
          WHERE org_id = $1 AND user_id = $2`,
        [tenantOrgId, userId],
      );
      const row = result.rows[0];
      return {
        ok: true,
        claimedCount: Number(row?.claimed_count ?? 0),
        deviceCount: Number(row?.device_count ?? 0),
        lastSyncedAt: row?.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
      };
    });
  }

  async listAidtWorkshops(scope: LocalSyncScope): Promise<ListSyncedAidtWorkshopsResponse> {
    const { orgId, userId } = assertScope(scope);
    const tenantOrgId = toOrgId(orgId);
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<AidtWorkshopRow>(
        `SELECT
           workshop_id, org_id, user_id, title, team_name, members, revision,
           content_sha256, payload, is_conflict_copy, conflict_of_workshop_id,
           source_device_id, updated_at, synced_at
           FROM aidt_studio_workshops
          WHERE org_id = $1 AND user_id = $2
          ORDER BY updated_at DESC, workshop_id ASC`,
        [tenantOrgId, userId],
      );
      const workshops: SyncedAidtWorkshopRecord[] = [];
      for (const row of result.rows) {
        const record = rowToGuardedWorkshopRecord({ orgId: tenantOrgId, userId }, row);
        if (record) {
          workshops.push(record);
        }
      }
      const syncedAt = workshops.reduce<string | null>((latest, item) => {
        if (!latest || item.syncedAt > latest) return item.syncedAt;
        return latest;
      }, null);
      return {
        ok: true,
        orgId: tenantOrgId,
        storageAuthority: "cloud-authoritative",
        workshops,
        syncedAt,
      };
    });
  }

  async getAidtWorkshop(
    scope: LocalSyncScope,
    workshopId: string,
  ): Promise<SyncedAidtWorkshopRecord | null> {
    const { orgId, userId } = assertScope(scope);
    const tenantOrgId = toOrgId(orgId);
    return this.db.withTenant(tenantOrgId, async (session) => {
      const result = await session.query<AidtWorkshopRow>(
        `SELECT
           workshop_id, org_id, user_id, title, team_name, members, revision,
           content_sha256, payload, is_conflict_copy, conflict_of_workshop_id,
           source_device_id, updated_at, synced_at
           FROM aidt_studio_workshops
          WHERE org_id = $1 AND user_id = $2 AND workshop_id = $3`,
        [tenantOrgId, userId, workshopId],
      );
      const row = result.rows[0];
      return row ? rowToGuardedWorkshopRecord({ orgId: tenantOrgId, userId }, row) : null;
    });
  }
}

export const defaultInMemoryLocalSyncStore = new InMemoryDurableLocalSyncStore();
