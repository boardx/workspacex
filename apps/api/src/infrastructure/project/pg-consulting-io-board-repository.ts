import { createHash } from "node:crypto";
import { authorize, type AuthorizeDeps } from "../../application/identity/authorize";
import type { DatabasePort } from "../../application/ports/database.port";
import type {
  ConsultingIoBoardPersistedState,
  ConsultingIoBoardRepositoryPort,
  ConsultingIoBoardScope,
} from "../../application/project/consulting-io-board-service";
import {
  discloseDecided,
  guard,
  isDisclosed,
} from "../../application/security/permission-filter";
import { ConsultingIoDomainError } from "../../domain/project/consulting-io-decision-engine";

interface SqlProjectRow {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

interface SqlStateRow {
  readonly response_body: ConsultingIoBoardPersistedState;
}

const STATE_OPERATION_NAME = "consulting_io_board_v1";
const STATE_KEY = "head";

export class PgConsultingIoBoardRepository implements ConsultingIoBoardRepositoryPort {
  constructor(
    private readonly db: DatabasePort,
    private readonly auth: AuthorizeDeps,
  ) {}

  async withLockedBoard<T>(
    scope: ConsultingIoBoardScope,
    mode: "read" | "write",
    fn: (ctx: {
      projectTitle: string;
      loadState: () => Promise<ConsultingIoBoardPersistedState | null>;
      saveState: (next: ConsultingIoBoardPersistedState) => Promise<void>;
    }) => Promise<T>,
  ): Promise<T> {
    const access = await authorize(this.auth, {
      orgId: scope.orgId,
      userId: scope.userId,
      projectId: scope.projectId,
      object: { kind: "project", id: scope.projectId },
      action: "read.published",
    });
    if (!access.allowed) {
      throw new ConsultingIoDomainError("CONSULTING_NOT_FOUND");
    }

    const ref = { kind: "project" as const, id: scope.projectId };
    const guarded = await this.db.withTenant(scope.orgId, async (session) => {
      const lockClause = mode === "write" ? "FOR UPDATE" : "FOR SHARE";
      const projRes = await session.query<SqlProjectRow>(
        `SELECT id, name, status FROM projects WHERE org_id = $1 AND id = $2 ${lockClause}`,
        [scope.orgId, scope.projectId],
      );
      const projectRow = projRes.rows[0];
      if (!projectRow) {
        throw new ConsultingIoDomainError("CONSULTING_NOT_FOUND");
      }
      if (mode === "write" && projectRow.status !== "active") {
        throw new ConsultingIoDomainError("INVALID_HANDOFF_STATE");
      }

      const loadState = async (): Promise<ConsultingIoBoardPersistedState | null> => {
        const res = await session.query<SqlStateRow>(
          `SELECT response_body
             FROM project_brain_idempotency_receipts
            WHERE org_id = $1 AND project_id = $2 AND operation_name = $3 AND idempotency_key = $4`,
          [scope.orgId, scope.projectId, STATE_OPERATION_NAME, STATE_KEY],
        );
        return res.rows[0]?.response_body ?? null;
      };

      const saveState = async (next: ConsultingIoBoardPersistedState): Promise<void> => {
        const serialized = JSON.stringify(next);
        const digest = createHash("sha256").update(serialized).digest("hex");
        await session.query(
          `INSERT INTO project_brain_idempotency_receipts
             (org_id, project_id, operation_name, idempotency_key, actor_id, payload_digest, applied_seq, response_body)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7::jsonb)
           ON CONFLICT (org_id, project_id, operation_name, idempotency_key)
           DO UPDATE SET
             actor_id = EXCLUDED.actor_id,
             payload_digest = EXCLUDED.payload_digest,
             response_body = EXCLUDED.response_body`,
          [
            scope.orgId,
            scope.projectId,
            STATE_OPERATION_NAME,
            STATE_KEY,
            scope.userId,
            digest,
            serialized,
          ],
        );
      };

      const value = await fn({
        projectTitle: projectRow.name,
        loadState,
        saveState,
      });
      return guard(ref, value);
    });

    const disclosed = discloseDecided(guarded, access);
    if (!isDisclosed(disclosed)) {
      throw new ConsultingIoDomainError("CONSULTING_NOT_FOUND");
    }
    return disclosed.payload;
  }
}
