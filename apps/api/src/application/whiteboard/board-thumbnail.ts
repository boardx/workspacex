import type { WhiteboardObject } from '@repo/whiteboard-core';
import type { whiteboard as C } from '@repo/contracts';
import type { OrgId } from '../../domain/org-id';
import type { Principal } from '../../domain/principal';
import type { WhiteboardRepository } from './ports';

export const BOARD_THUMBNAIL_SERVICE = Symbol('BoardThumbnailService');
export const BOARD_THUMBNAIL_JOBS = Symbol('BoardThumbnailJobs');
export const BOARD_THUMBNAIL_RENDERER = Symbol('BoardThumbnailRenderer');

export type GeneratedBoardThumbnail = { png: Buffer; etag: string };
export type BoardThumbnailState = { state: 'pending' | 'empty' } | { state: 'ready'; image: GeneratedBoardThumbnail };
export type BoardThumbnailJob = { orgId: OrgId; boardId: string; generation: string; claim: string };
export type BoardThumbnailSource = { ownerId: string; cover: C.BoardCoverRegion | null };

export interface BoardThumbnailJobs {
  readOrEnqueue(principal: Principal, boardId: string): Promise<BoardThumbnailState>;
  claim(): Promise<BoardThumbnailJob | null>;
  source(job: BoardThumbnailJob): Promise<BoardThumbnailSource | null>;
  complete(job: BoardThumbnailJob, image: GeneratedBoardThumbnail | null): Promise<void>;
  retry(job: BoardThumbnailJob): Promise<void>;
  release(job: BoardThumbnailJob): Promise<void>;
}

export interface BoardThumbnailRenderer {
  readonly enabled: boolean;
  render(input: {
    boardId: string;
    objects: readonly WhiteboardObject[];
    cover: C.BoardCoverRegion | null;
    images: Record<string, { mime: string; base64: string }>;
  }): Promise<Buffer | null>;
  close(): Promise<void>;
}

export class BoardThumbnailService {
  constructor(private readonly boards: Pick<WhiteboardRepository, 'get'>, private readonly jobs: BoardThumbnailJobs) {}

  async read(principal: Principal, boardId: string): Promise<BoardThumbnailState | null> {
    if (!await this.boards.get(principal, boardId)) return null;
    const result = await this.jobs.readOrEnqueue(principal, boardId);
    // Recheck before disclosing cached pixels or allowing a conditional response.
    return result.state === 'ready' && !await this.boards.get(principal, boardId) ? null : result;
  }
}
