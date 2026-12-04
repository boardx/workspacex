import { createHash, randomUUID } from 'node:crypto';
import type { DatabasePort } from '../../application/ports/database.port';
import type { ReportFileActor } from '../../application/report-files/ports';
import type { FileJob, ReportFileReuseKey } from '../../application/report-files/job-ports';
import type { BackgroundReportRecord, BackgroundReportStore, ReportFileByteRange } from '../../application/report-files/background-ports';
import type { OrgId } from '../../domain/org-id';

function reuseDigest(key: ReportFileReuseKey): string {
  const { kind, id, reportVersion, reportHash } = key.source;
  return createHash('sha256').update(JSON.stringify([
    kind, id, reportVersion, reportHash, key.format, key.bindingKey, key.renderHash,
  ])).digest('hex');
}

interface DispatchRow {
  job_id: string;
  tenant_key: OrgId;
  lease_token: string;
  attempts: number;
}
export interface BackgroundReportClaim {
  record: BackgroundReportRecord;
  leaseToken: string;
  attempts: number;
}

export class PgBackgroundReportStore implements BackgroundReportStore {
  onQueued?: () => void;
  constructor(private readonly db: DatabasePort) {}

  private async read(actor: ReportFileActor, column: 'id' | 'request_id' | 'reuse_key', value: string) {
    const reusable = column === 'reuse_key' ? "AND record #>> '{job,status}' IN ('queued','running','succeeded')" : '';
    return this.db.withTenant(actor.orgId, async session => {
      const result = await session.query<{record: BackgroundReportRecord}>(
        `SELECT record FROM background_report_exports WHERE org_id=$1 AND actor_user_id=$2 AND ${column}=$3 ${reusable}`,
        [actor.orgId, actor.userId, value]);
      return result.rows[0]?.record ?? null;
    });
  }

  get(actor: ReportFileActor, id: string) { return this.read(actor, 'id', id); }
  findByRequest(actor: ReportFileActor, requestId: string) { return this.read(actor, 'request_id', requestId); }
  findReusable(key: ReportFileReuseKey) { return this.read(key.actor, 'reuse_key', reuseDigest(key)); }

  async insert(record: BackgroundReportRecord): Promise<boolean> {
    const { actor, job } = record;
    const digest = reuseDigest({ ...record, format: job.format, source: job.source });
    const inserted = await this.db.withTenant(actor.orgId, async session => {
      const result = await session.query(
        `INSERT INTO background_report_exports (id, org_id, actor_user_id, request_id, reuse_key, record)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
        [job.id, actor.orgId, actor.userId, record.requestId, digest, JSON.stringify(record)]);
      if (!result.rows.length) return false;
      await session.query('INSERT INTO background_report_dispatch(job_id,tenant_key) VALUES($1,$2)', [job.id, actor.orgId]);
      return true;
    });
    if (inserted) this.onQueued?.();
    return inserted;
  }

  async bytes(actor: ReportFileActor, id: string, range?: ReportFileByteRange & { sizeBytes: number }): Promise<Uint8Array | null> {
    return this.db.withTenant(actor.orgId, async session => {
      if (range) {
        const slice = await session.query<{contents: Buffer}>(
          `SELECT substring(contents FROM $4::int FOR $5::int) AS contents FROM background_report_exports
           WHERE org_id=$1 AND actor_user_id=$2 AND id=$3 AND record #>> '{job,status}'='succeeded'
             AND octet_length(contents)=$6`,
          [actor.orgId, actor.userId, id, range.start + 1, range.end - range.start + 1, range.sizeBytes]);
        return slice.rows[0]?.contents ?? null;
      }
      const result = await session.query<{contents: Buffer}>(
        "SELECT contents FROM background_report_exports WHERE org_id=$1 AND actor_user_id=$2 AND id=$3 AND record #>> '{job,status}'='succeeded'",
        [actor.orgId, actor.userId, id]);
      return result.rows[0]?.contents ?? null;
    });
  }

  async claim(): Promise<BackgroundReportClaim | null> {
    const token = randomUUID();
    // Cross-tenant scheduling reads only IDs and lease bookkeeping. A crashed
    // worker becomes eligible again at available_at without a user status poll.
    const entry = await this.db.withoutTenant(async session => (await session.query<DispatchRow>(
      `UPDATE background_report_dispatch SET lease_token=$1, attempts=attempts+1,
         available_at=now()+interval '5 minutes'
       WHERE job_id=(SELECT job_id FROM background_report_dispatch WHERE available_at<=now()
                     ORDER BY available_at,job_id FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING job_id,tenant_key,lease_token,attempts`, [token])).rows[0]);
    if (!entry) return null;
    return this.db.withTenant(entry.tenant_key, async session => {
      const row = (await session.query<{record: BackgroundReportRecord}>(
        `UPDATE background_report_exports SET record=jsonb_set(record,'{job,status}','"running"')
         WHERE org_id=$1 AND id=$2 AND record #>> '{job,status}' IN ('queued','running')
           AND EXISTS (SELECT 1 FROM background_report_dispatch WHERE job_id=$2 AND lease_token=$3)
         RETURNING record`, [entry.tenant_key, entry.job_id, token])).rows[0];
      return row ? { record: row.record, leaseToken: token, attempts: entry.attempts } : null;
    });
  }

  async retry(claim: BackgroundReportClaim) {
    await this.db.withTenant(claim.record.actor.orgId, session => session.query(
      `UPDATE background_report_dispatch SET lease_token=NULL, available_at=now()+interval '2 seconds'
       WHERE job_id=$1 AND tenant_key=$2 AND lease_token=$3`,
      [claim.record.job.id, claim.record.actor.orgId, claim.leaseToken]));
  }

  async finish(claim: BackgroundReportClaim, job: FileJob, bytes?: Uint8Array) {
    const orgId = claim.record.actor.orgId;
    await this.db.withTenant(orgId, async session => {
      const own = await session.query(
        'DELETE FROM background_report_dispatch WHERE job_id=$1 AND tenant_key=$2 AND lease_token=$3 RETURNING job_id',
        [job.id, orgId, claim.leaseToken]);
      if (!own.rows.length) return;
      const saved = await session.query(
        "UPDATE background_report_exports SET record=jsonb_set(record,'{job}',$3::jsonb), contents=$4 WHERE org_id=$1 AND id=$2 RETURNING id",
        [orgId, job.id, JSON.stringify(job), bytes ? Buffer.from(bytes) : null]);
      if (!saved.rows.length) throw new Error('Report export could not be finalized');
    });
  }
}
