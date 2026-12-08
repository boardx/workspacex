import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BoardThumbnailService } from '../../src/application/whiteboard/board-thumbnail';
import { toOrgId } from '../../src/domain/org-id';
import { appConfig } from '../../src/infrastructure/db/pg-config';
import { PgDatabase } from '../../src/infrastructure/db/pg-database';
import { PgBoardThumbnailJobs } from '../../src/infrastructure/whiteboard/pg-board-thumbnail-jobs';
import { PgWhiteboardRepository } from '../../src/infrastructure/whiteboard/pg-whiteboard-repository';
import { addOrgMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from '../support/db';

const orgId = toOrgId('wb-thumbnail-jobs');
const owner = { orgId, userId: 'wb-thumbnail-owner' };
const stranger = { orgId, userId: 'wb-thumbnail-stranger' };
let db: PgDatabase;

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  await resetOrgs(orgId);
  await seedOrg({ orgId, projectId: 'wb-thumbnail-project' });
  await addOrgMember(orgId, owner.userId, 'consultant', null);
  await addOrgMember(orgId, stranger.userId, 'consultant', null);
  db = new PgDatabase(appConfig());
});
afterAll(async () => { await db?.close(); await resetOrgs(orgId); });

it('coalesces committed saves, rejects a stale publish, and clears the prior image when the cover changes', async () => {
  const boards = new PgWhiteboardRepository(db);
  const jobs = new PgBoardThumbnailJobs(db);
  const delivery = new BoardThumbnailService(boards, jobs);
  const { id } = await boards.create(owner, { requestId: randomUUID(), name: 'Board thumbnail queue test' });
  const row = [orgId, id];
  expect(await delivery.read(owner, id)).toEqual({ state: 'empty' });
  expect(await delivery.read(stranger, id)).toBeNull();
  await db.withTenant(orgId, async tx => {
    await tx.query('INSERT INTO whiteboard_documents(org_id,board_id,seq) VALUES ($1,$2,1)', row);
    await tx.query('UPDATE whiteboard_documents SET seq=2 WHERE org_id=$1 AND board_id=$2', row);
  });
  expect(await delivery.read(owner, id)).toEqual({ state: 'pending' });
  const claimDue = async () => {
    // Set this fixture's legally claimable ordering without waiting on wall-clock debounce.
    await db.withTenant(orgId, tx => tx.query(
      "UPDATE whiteboard_thumbnails SET due_at='2000-01-01' WHERE org_id=$1 AND board_id=$2", row));
    const job = await jobs.claim();
    expect(job).toMatchObject({ orgId, boardId: id });
    return job!;
  };
  const stale = await claimDue();
  expect(stale.generation).toBe('2');
  await db.withTenant(orgId, tx => tx.query(
    'UPDATE whiteboard_documents SET seq=3 WHERE org_id=$1 AND board_id=$2', row));
  expect(await jobs.source(stale)).toBeNull();
  const image = { png: Buffer.from('queue test pixels'), etag: 'a'.repeat(64) };
  await jobs.complete(stale, image);
  expect(await delivery.read(owner, id)).toEqual({ state: 'pending' });
  const fresh = await claimDue();
  expect(await jobs.source(fresh)).toEqual({ ownerId: owner.userId, cover: null });
  await jobs.complete(fresh, image);
  expect(await delivery.read(owner, id)).toEqual({ state: 'ready', image });
  expect(await delivery.read(stranger, id)).toBeNull();
  const cover = { x: -50, y: 20, width: 320, height: 180 };
  await db.withTenant(orgId, tx => tx.query(
    'UPDATE whiteboards SET cover_region=$3 WHERE org_id=$1 AND id=$2', [...row, JSON.stringify(cover)]));
  expect(await delivery.read(owner, id)).toEqual({ state: 'pending' });
  const manual = await claimDue();
  expect(await jobs.source(manual)).toEqual({ ownerId: owner.userId, cover });
  await jobs.complete(manual, null);
  expect(await delivery.read(owner, id)).toEqual({ state: 'empty' });
});
