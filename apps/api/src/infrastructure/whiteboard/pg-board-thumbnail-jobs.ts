import { randomUUID } from 'node:crypto';
import { whiteboard as C } from '@repo/contracts';
import type { DatabasePort } from '../../application/ports/database.port';
import type {
  BoardThumbnailJob, BoardThumbnailJobs, BoardThumbnailSource, BoardThumbnailState, GeneratedBoardThumbnail,
} from '../../application/whiteboard/board-thumbnail';
import { toOrgId } from '../../domain/org-id';
import type { Principal } from '../../domain/principal';

export class PgBoardThumbnailJobs implements BoardThumbnailJobs {
  constructor(private readonly db: DatabasePort) {}

  // The service checks the existing board ACL before and after reading pixels.
  async readOrEnqueue(principal: Principal, boardId: string): Promise<BoardThumbnailState> {
    return this.db.withTenant(principal.orgId, async session => {
      const args = [principal.orgId, boardId];
      const result = await session.query<{ png: Buffer | null; etag: string | null; ready: boolean | null }>(`
        SELECT png,etag,ready_generation=generation AS ready FROM whiteboard_thumbnails
        WHERE org_id=$1 AND board_id=$2`, args);
      const row = result.rows[0];
      if (row?.png && row.etag) return { state: 'ready', image: { png: row.png, etag: row.etag } };
      if (row?.ready) return { state: 'empty' };
      if (!row) {
        // Existing untouched boards without a document are already empty. Only saved
        // documents that predate this migration need visible-card backfill.
        const saved = await session.query(`SELECT 1 FROM whiteboard_documents WHERE org_id=$1 AND board_id=$2`, args);
        if (!saved.rows.length) return { state: 'empty' };
        await session.query(`INSERT INTO whiteboard_thumbnails(org_id,board_id) VALUES ($1,$2)
          ON CONFLICT (org_id,board_id) DO NOTHING`, args);
      }
      return { state: 'pending' };
    });
  }

  async claim(): Promise<BoardThumbnailJob | null> {
    const claim = randomUUID();
    const { rows } = await this.db.withoutTenant(session => session.query<{
      job_org: string; job_board: string; job_generation: string;
    }>('SELECT * FROM claim_whiteboard_thumbnail($1)', [claim]));
    const row = rows[0];
    return row ? { orgId: toOrgId(row.job_org), boardId: row.job_board, generation: row.job_generation, claim } : null;
  }

  async source(job: BoardThumbnailJob): Promise<BoardThumbnailSource | null> {
    return this.db.withTenant(job.orgId, async session => {
      const { rows } = await session.query<{ owner_id: string; cover_region: unknown }>(`
        SELECT b.owner_id,b.cover_region FROM whiteboard_thumbnails t
        JOIN whiteboards b ON b.org_id=t.org_id AND b.id=t.board_id
        WHERE t.org_id=$1 AND t.board_id=$2 AND t.generation=$3 AND t.claim=$4`,
      [job.orgId, job.boardId, job.generation, job.claim]);
      return rows[0] ? { ownerId: rows[0].owner_id, cover: C.BoardCoverRegion.nullable().parse(rows[0].cover_region) } : null;
    });
  }

  async complete(job: BoardThumbnailJob, image: GeneratedBoardThumbnail | null): Promise<void> {
    await this.db.withTenant(job.orgId, async session => {
      await session.query(`
        UPDATE whiteboard_thumbnails SET
          png=CASE WHEN generation=$3 THEN $5::bytea ELSE png END,
          etag=CASE WHEN generation=$3 THEN $6::text ELSE etag END,
          ready_generation=CASE WHEN generation=$3 THEN generation ELSE ready_generation END,
          claim=NULL,lease_until=NULL
        WHERE org_id=$1 AND board_id=$2 AND claim=$4`,
      [job.orgId, job.boardId, job.generation, job.claim, image?.png ?? null, image?.etag ?? null]);
    });
  }

  async retry(job: BoardThumbnailJob): Promise<void> {
    await this.db.withTenant(job.orgId, async session => {
      await session.query(`
        UPDATE whiteboard_thumbnails SET
          due_at=CASE WHEN generation=$3 THEN clock_timestamp() +
            make_interval(secs => LEAST(900, 5 * (1 << LEAST(attempts,8)))) ELSE due_at END,
          attempts=CASE WHEN generation=$3 THEN LEAST(9,attempts+1) ELSE attempts END,
          claim=NULL,lease_until=NULL
        WHERE org_id=$1 AND board_id=$2 AND claim=$4`,
      [job.orgId, job.boardId, job.generation, job.claim]);
    });
  }

  async release(job: BoardThumbnailJob): Promise<void> {
    await this.db.withTenant(job.orgId, async session => {
      await session.query('UPDATE whiteboard_thumbnails SET claim=NULL,lease_until=NULL WHERE org_id=$1 AND board_id=$2 AND claim=$3',
        [job.orgId, job.boardId, job.claim]);
    });
  }
}
