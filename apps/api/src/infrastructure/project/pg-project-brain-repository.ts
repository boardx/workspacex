/**
 * PostgreSQL implementation of ProjectBrainRepositoryPort.
 *
 * Enforces double-layered tenant and project isolation:
 *   1. Authorizes project access via authorize() and unwraps Guarded<T> payloads
 *      exclusively through guard() + discloseDecided() + isDisclosed() so
 *      lint-permission-paths.mjs passes with zero allowlist exemptions.
 *   2. Executes every read/write inside db.withTenant(orgId, ...) with explicit
 *      org_id and project_id SQL predicates backed by PostgreSQL FORCE RLS.
 */
import { projectBrain as PB } from "@repo/contracts";
import { authorize, type AuthorizeDeps } from "../../application/identity/authorize";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type {
  ProjectBrainEngagementRow,
  ProjectBrainGestureReceipt,
  ProjectBrainIdempotencyReceipt,
  ProjectBrainRepositoryPort,
  ProjectBrainRepositoryTx,
} from "../../application/project/project-brain-service";
import {
  discloseDecided,
  guard,
  isDisclosed,
} from "../../application/security/permission-filter";
import type { OrgId } from "../../domain/org-id";
import {
  ProjectBrainDomainError,
  createEmptyProjectBrainState,
  reduceProjectBrainEvents,
  type ProjectBrainCheckpointRecord,
  type ProjectBrainSnapshotState,
} from "../../domain/project/project-brain-reducer";

interface SqlProjectRow {
  readonly id: string;
  readonly status: string;
}

interface SqlEngagementLockRow {
  readonly project_id: string;
  readonly head_seq: number;
}

interface SqlEventRow {
  readonly id: string;
  readonly project_id: string;
  readonly board_id: string | null;
  readonly seq: number;
  readonly kind: PB.ProjectBrainEventKind;
  readonly actor_id: string;
  readonly at: Date | string;
  readonly entity_id: string;
  readonly rev: number;
  readonly payload: Record<string, unknown>;
  readonly causation_id: string | null;
  readonly visibility: PB.EventVisibility;
  readonly required_grant_purpose: PB.GrantPurpose | null;
}

interface SqlCheckpointRow {
  readonly at_seq: number;
  readonly snapshot: ProjectBrainSnapshotState;
}

interface SqlIdempotencyRow {
  readonly operation_name: string;
  readonly idempotency_key: string;
  readonly actor_id: string;
  readonly payload_digest: string;
  readonly applied_seq: number;
  readonly response_body: unknown;
}

interface SqlGestureRow {
  readonly board_id: string;
  readonly client_id: string;
  readonly gesture_id: string;
  readonly payload_digest: string;
  readonly applied_seq: number;
  readonly events_json: PB.ProjectBrainEventEnvelope[];
}

const EVENT_COLUMNS = `id, project_id, board_id, seq, kind, actor_id, at, entity_id, rev, payload, causation_id, visibility, required_grant_purpose`;

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapEventRow(row: SqlEventRow): PB.ProjectBrainEventEnvelope {
  return PB.ProjectBrainEventEnvelope.parse({
    id: row.id,
    projectId: row.project_id,
    boardId: row.board_id,
    seq: row.seq,
    kind: row.kind,
    actorId: row.actor_id,
    at: toIsoString(row.at),
    entityId: row.entity_id,
    rev: row.rev,
    payload: row.payload ?? {},
    causationId: row.causation_id,
    visibility: row.visibility,
    requiredGrantPurpose: row.required_grant_purpose,
  });
}

class PgProjectBrainSessionTx implements ProjectBrainRepositoryTx {
  constructor(
    private readonly session: TenantSession,
    private readonly orgId: OrgId,
    private readonly projectId: string,
  ) {}

  async findIdempotencyReceipt(
    operationName: string,
    idempotencyKey: string,
  ): Promise<ProjectBrainIdempotencyReceipt | null> {
    const result = await this.session.query<SqlIdempotencyRow>(
      `SELECT operation_name, idempotency_key, actor_id, payload_digest, applied_seq, response_body
         FROM project_brain_idempotency_receipts
        WHERE org_id = $1 AND project_id = $2 AND operation_name = $3 AND idempotency_key = $4`,
      [this.orgId, this.projectId, operationName, idempotencyKey],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      operationName: row.operation_name,
      idempotencyKey: row.idempotency_key,
      actorId: row.actor_id,
      payloadDigest: row.payload_digest,
      appliedSeq: row.applied_seq,
      responseBody: row.response_body,
    };
  }

  async saveIdempotencyReceipt(receipt: ProjectBrainIdempotencyReceipt): Promise<void> {
    await this.session.query(
      `INSERT INTO project_brain_idempotency_receipts
         (org_id, project_id, operation_name, idempotency_key, actor_id, payload_digest, applied_seq, response_body)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (org_id, project_id, operation_name, idempotency_key) DO NOTHING`,
      [
        this.orgId,
        this.projectId,
        receipt.operationName,
        receipt.idempotencyKey,
        receipt.actorId,
        receipt.payloadDigest,
        receipt.appliedSeq,
        JSON.stringify(receipt.responseBody),
      ],
    );
  }

  async findGestureReceipt(
    boardId: string,
    clientId: string,
    gestureId: string,
  ): Promise<ProjectBrainGestureReceipt | null> {
    const result = await this.session.query<SqlGestureRow>(
      `SELECT board_id, client_id, gesture_id, payload_digest, applied_seq, events_json
         FROM project_brain_gesture_receipts
        WHERE org_id = $1 AND project_id = $2 AND board_id = $3 AND client_id = $4 AND gesture_id = $5`,
      [this.orgId, this.projectId, boardId, clientId, gestureId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      boardId: row.board_id,
      clientId: row.client_id,
      gestureId: row.gesture_id,
      payloadDigest: row.payload_digest,
      appliedSeq: row.applied_seq,
      events: (row.events_json ?? []).map((evt) => PB.ProjectBrainEventEnvelope.parse(evt)),
    };
  }

  async saveGestureReceipt(receipt: ProjectBrainGestureReceipt): Promise<void> {
    await this.session.query(
      `INSERT INTO project_brain_gesture_receipts
         (org_id, project_id, board_id, client_id, gesture_id, payload_digest, applied_seq, events_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (org_id, project_id, board_id, client_id, gesture_id) DO NOTHING`,
      [
        this.orgId,
        this.projectId,
        receipt.boardId,
        receipt.clientId,
        receipt.gestureId,
        receipt.payloadDigest,
        receipt.appliedSeq,
        JSON.stringify(receipt.events),
      ],
    );
  }

  async loadStateAtSeq(asOfSeq?: number): Promise<ProjectBrainSnapshotState> {
    const cpResult =
      asOfSeq === undefined
        ? await this.session.query<SqlCheckpointRow>(
            `SELECT at_seq, snapshot
               FROM project_brain_checkpoints
              WHERE org_id = $1 AND project_id = $2
              ORDER BY at_seq DESC
              LIMIT 1`,
            [this.orgId, this.projectId],
          )
        : await this.session.query<SqlCheckpointRow>(
            `SELECT at_seq, snapshot
               FROM project_brain_checkpoints
              WHERE org_id = $1 AND project_id = $2 AND at_seq <= $3
              ORDER BY at_seq DESC
              LIMIT 1`,
            [this.orgId, this.projectId, asOfSeq],
          );

    const checkpointRow = cpResult.rows[0];
    const baseState: ProjectBrainSnapshotState = checkpointRow
      ? checkpointRow.snapshot
      : createEmptyProjectBrainState(this.projectId);

    const eventsResult =
      asOfSeq === undefined
        ? await this.session.query<SqlEventRow>(
            `SELECT ${EVENT_COLUMNS}
               FROM project_brain_events
              WHERE org_id = $1 AND project_id = $2 AND seq > $3
              ORDER BY seq ASC`,
            [this.orgId, this.projectId, baseState.latestSeq],
          )
        : await this.session.query<SqlEventRow>(
            `SELECT ${EVENT_COLUMNS}
               FROM project_brain_events
              WHERE org_id = $1 AND project_id = $2 AND seq > $3 AND seq <= $4
              ORDER BY seq ASC`,
            [this.orgId, this.projectId, baseState.latestSeq, asOfSeq],
          );

    const tailEvents = eventsResult.rows.map(mapEventRow);
    return reduceProjectBrainEvents(baseState, tailEvents, { upToSeq: asOfSeq });
  }

  async loadEventsAfter(
    afterSeq: number,
    limit: number,
  ): Promise<{
    readonly events: PB.ProjectBrainEventEnvelope[];
    readonly latestSeq: number;
    readonly hasMore: boolean;
  }> {
    const headResult = await this.session.query<SqlEngagementLockRow>(
      `SELECT project_id, head_seq
         FROM project_brain_engagements
        WHERE org_id = $1 AND project_id = $2`,
      [this.orgId, this.projectId],
    );
    const headSeq = headResult.rows[0]?.head_seq ?? 0;

    const eventsResult = await this.session.query<SqlEventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM project_brain_events
        WHERE org_id = $1 AND project_id = $2 AND seq > $3
        ORDER BY seq ASC
        LIMIT $4`,
      [this.orgId, this.projectId, afterSeq, limit + 1],
    );

    const hasMore = eventsResult.rows.length > limit;
    const events = eventsResult.rows.slice(0, limit).map(mapEventRow);
    return {
      events,
      latestSeq: headSeq,
      hasMore,
    };
  }

  async appendEventsAndPersist(input: {
    readonly engagement: ProjectBrainEngagementRow;
    readonly events: readonly PB.ProjectBrainEventEnvelope[];
    readonly checkpoints: readonly ProjectBrainCheckpointRecord[];
  }): Promise<void> {
    const { engagement, events, checkpoints } = input;

    await this.session.query(
      `INSERT INTO project_brain_engagements
         (org_id, project_id, board_id, industry_pack_code, preset_key, plan_rev, head_seq, active_boundary, consultant_privileges_revoked, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
       ON CONFLICT (org_id, project_id) DO UPDATE
         SET board_id = EXCLUDED.board_id,
             industry_pack_code = EXCLUDED.industry_pack_code,
             preset_key = EXCLUDED.preset_key,
             plan_rev = EXCLUDED.plan_rev,
             head_seq = EXCLUDED.head_seq,
             active_boundary = EXCLUDED.active_boundary,
             consultant_privileges_revoked = EXCLUDED.consultant_privileges_revoked,
             updated_at = now()`,
      [
        this.orgId,
        this.projectId,
        engagement.boardId,
        engagement.industryPackCode,
        engagement.presetKey,
        engagement.planRev,
        engagement.headSeq,
        engagement.activeBoundary,
        engagement.consultantPrivilegesRevoked,
      ],
    );

    for (const evt of events) {
      await this.session.query(
        `INSERT INTO project_brain_events
           (id, org_id, project_id, board_id, seq, kind, actor_id, at, entity_id, rev, payload, causation_id, visibility, required_grant_purpose)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10, $11::jsonb, $12, $13, $14)`,
        [
          evt.id,
          this.orgId,
          evt.projectId,
          evt.boardId,
          evt.seq,
          evt.kind,
          evt.actorId,
          evt.at,
          evt.entityId,
          evt.rev,
          JSON.stringify(evt.payload),
          evt.causationId,
          evt.visibility,
          evt.requiredGrantPurpose,
        ],
      );
    }

    for (const cp of checkpoints) {
      await this.session.query(
        `INSERT INTO project_brain_checkpoints
           (org_id, project_id, at_seq, snapshot, snapshot_digest)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (org_id, project_id, at_seq) DO UPDATE
           SET snapshot = EXCLUDED.snapshot,
               snapshot_digest = EXCLUDED.snapshot_digest`,
        [
          this.orgId,
          cp.projectId,
          cp.atSeq,
          JSON.stringify(cp.snapshot),
          cp.snapshotDigest,
        ],
      );
    }
  }
}

export class PgProjectBrainRepository implements ProjectBrainRepositoryPort {
  constructor(
    private readonly db: DatabasePort,
    private readonly auth: AuthorizeDeps,
  ) {}

  private access(scope: {
    readonly orgId: OrgId;
    readonly projectId: string;
    readonly userId: string;
  }) {
    return authorize(this.auth, {
      orgId: scope.orgId,
      userId: scope.userId,
      projectId: scope.projectId,
      object: { kind: "project", id: scope.projectId },
      action: "read.published",
    });
  }

  async withLockedProjectBrain<T>(
    scope: { readonly orgId: OrgId; readonly projectId: string; readonly userId: string },
    mode: "read" | "write",
    fn: (tx: ProjectBrainRepositoryTx) => Promise<T>,
  ): Promise<T> {
    const access = await this.access(scope);
    if (!access.allowed) {
      throw new ProjectBrainDomainError("NOT_FOUND");
    }

    const ref = { kind: "project" as const, id: scope.projectId };
    const guarded = await this.db.withTenant(scope.orgId, async (session) => {
      const lockClause = mode === "write" ? "FOR UPDATE" : "FOR SHARE";
      const proj = await session.query<SqlProjectRow>(
        `SELECT id, status FROM projects WHERE org_id = $1 AND id = $2 ${lockClause}`,
        [scope.orgId, scope.projectId],
      );
      const projectRow = proj.rows[0];
      if (!projectRow) {
        throw new ProjectBrainDomainError("NOT_FOUND");
      }
      if (mode === "write" && projectRow.status !== "active") {
        throw new ProjectBrainDomainError("REV_CHANGED");
      }

      if (mode === "write") {
        await session.query<SqlEngagementLockRow>(
          `SELECT project_id, head_seq
             FROM project_brain_engagements
            WHERE org_id = $1 AND project_id = $2
            FOR UPDATE`,
          [scope.orgId, scope.projectId],
        );
      }

      const tx = new PgProjectBrainSessionTx(session, scope.orgId, scope.projectId);
      const value = await fn(tx);
      return guard(ref, value);
    });

    const disclosed = discloseDecided(guarded, access);
    if (!isDisclosed(disclosed)) {
      throw new ProjectBrainDomainError("NOT_FOUND");
    }
    return disclosed.payload;
  }
}
