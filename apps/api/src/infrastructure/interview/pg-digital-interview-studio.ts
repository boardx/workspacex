import type {
  DigitalInterviewStudioStore, OwnedStudio, StudioCard, StudioSave, StudioView,
} from "../../application/interview/digital-interview-studio";
import { DigitalInterviewConcurrentModificationError } from "../../application/interview/errors";
import type { DatabasePort } from "../../application/ports/database.port";
import { guard } from "../../application/security/permission-filter";
import type { Principal } from "../../domain/principal";

interface OwnerRow {
  id: string;
  org_id: string;
  created_by: string;
  org_role: OwnedStudio<unknown>["orgRole"];
  team_id: string | null;
}
type CardRow = Pick<StudioCard, "version" | "data">;

const ownerFields = "s.id, s.org_id, s.created_by, m.org_role, m.team_id";
const sessions = `interview_sessions s
  JOIN org_memberships m ON m.org_id = s.org_id AND m.user_id = s.created_by`;
const owned = `s.org_id = $1 AND s.created_by = $2
  AND s.digital_status IS NOT NULL AND NOT s.archived`;
const studio = `digital_interview_studios d
  ON d.org_id = s.org_id AND d.actor_id = s.created_by AND d.interview_id = s.id`;

function protect<T>(row: OwnerRow, data: T): OwnedStudio<T> {
  return {
    orgId: row.org_id, createdBy: row.created_by, orgRole: row.org_role, teamId: row.team_id,
    item: guard({ kind: "interview", id: row.id }, data),
  };
}

export class PgDigitalInterviewStudio implements DigitalInterviewStudioStore {
  constructor(private readonly db: DatabasePort) {}

  list(actor: Principal) {
    return this.db.withTenant(actor.orgId, async (tx) => {
      const rows = await tx.query<OwnerRow & CardRow>(
        `SELECT ${ownerFields}, d.version, d.card AS data FROM ${sessions}
           JOIN ${studio} WHERE ${owned} ORDER BY d.updated_at DESC, s.id`,
        [actor.orgId, actor.userId],
      );
      return rows.rows.map(row => protect(row, { interviewId: row.id, version: row.version, data: row.data }));
    });
  }

  get(actor: Principal, interviewId: string) {
    return this.db.withTenant(actor.orgId, async (tx) => {
      const { rows } = await tx.query<OwnerRow & (CardRow | { version: null; data: null }) & { payload: StudioSave["data"]["payload"] }>(
        `SELECT ${ownerFields}, d.version, d.card AS data, d.payload FROM ${sessions}
           LEFT JOIN ${studio} WHERE ${owned} AND s.id = $3`,
        [actor.orgId, actor.userId, interviewId],
      );
      const row = rows[0];
      if (!row) return null;
      return protect<StudioView>(row, row.version === null
        ? { version: 0, data: null }
        : { version: row.version, data: { ...row.data, payload: row.payload } });
    });
  }

  save(actor: Principal, interviewId: string, input: StudioSave) {
    return this.db.withTenant(actor.orgId, async (tx) => {
      // Prevent archival or membership removal between authorization and the CAS.
      const key = [actor.orgId, actor.userId, interviewId];
      const { rows: [owner] } = await tx.query<OwnerRow>(
        `SELECT ${ownerFields} FROM ${sessions} WHERE ${owned} AND s.id = $3 FOR SHARE OF s, m`, key,
      );
      if (!owner) return null;
      const { payload, ...card } = input.data;
      const values = [...key, JSON.stringify(card), JSON.stringify(payload)];
      const result = input.expectedVersion === 0
        ? await tx.query<{ version: number }>(
          `INSERT INTO digital_interview_studios(org_id, actor_id, interview_id, card, payload, version)
            VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 1) ON CONFLICT DO NOTHING RETURNING version`, values)
        : await tx.query<{ version: number }>(
          `UPDATE digital_interview_studios
              SET card = $4::jsonb, payload = $5::jsonb, version = version + 1, updated_at = now()
            WHERE org_id = $1 AND actor_id = $2 AND interview_id = $3 AND version = $6
            RETURNING version`, [...values, input.expectedVersion]);
      const saved = result.rows[0];
      if (!saved) throw new DigitalInterviewConcurrentModificationError(interviewId);
      return protect<StudioView>(owner, { version: saved.version, data: input.data });
    });
  }
}
