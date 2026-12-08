import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createWhiteboardDocument, readContentObject, readObjects, visibleWhiteboardObjects, type WhiteboardObject } from '@repo/whiteboard-core';
import * as Y from 'yjs';
import { BOARD_THUMBNAIL_JOBS, BOARD_THUMBNAIL_RENDERER, type BoardThumbnailJob, type BoardThumbnailJobs, type BoardThumbnailRenderer } from './board-thumbnail';
import { WHITEBOARD_COLLABORATION_STORE, type WhiteboardCollaborationStore } from './collaboration-ports';
import { WHITEBOARD_IMAGE_ASSETS, type WhiteboardImageAssets } from './image-assets';

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

@Injectable()
export class BoardThumbnailWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BoardThumbnailWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private current?: Promise<void>;

  constructor(
    @Inject(BOARD_THUMBNAIL_JOBS) private readonly jobs: BoardThumbnailJobs,
    @Inject(BOARD_THUMBNAIL_RENDERER) private readonly renderer: BoardThumbnailRenderer,
    @Inject(WHITEBOARD_COLLABORATION_STORE) private readonly collaboration: WhiteboardCollaborationStore,
    @Inject(WHITEBOARD_IMAGE_ASSETS) private readonly assets: WhiteboardImageAssets,
  ) {}

  onModuleInit(): void {
    if (!this.renderer.enabled) return;
    this.timer = setInterval(() => {
      this.current ??= this.runNext()
        .catch(() => this.logger.warn('Whiteboard thumbnail queue poll failed'))
        .finally(() => { this.current = undefined; });
    }, 1_000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.current;
    await this.renderer.close();
  }

  async runNext(): Promise<void> {
    const job = await this.jobs.claim();
    if (!job) return;
    try {
      await this.generate(job);
    } catch {
      await this.jobs.retry(job);
      this.logger.warn('Whiteboard thumbnail generation failed and was scheduled for retry');
    }
  }

  private async generate(job: BoardThumbnailJob): Promise<void> {
    const source = await this.jobs.source(job);
    if (!source) { await this.jobs.release(job); return; }
    const principal = { orgId: job.orgId, userId: source.ownerId };
    const snapshot = await this.collaboration.load(principal, job.boardId);
    const document = createWhiteboardDocument();
    let objects: WhiteboardObject[];
    try {
      Y.applyUpdate(document, snapshot.update);
      objects = readObjects(document);
    } finally { document.destroy(); }

    const visible = visibleWhiteboardObjects(objects);
    const images: Parameters<BoardThumbnailRenderer['render']>[0]['images'] = Object.create(null);
    let bytesRead = 0;
    for (const object of visible) {
      const content = readContentObject(object);
      if (content?.type !== 'image' || content.status !== 'ready' || !content.assetId || content.byteSize === undefined || images[content.assetId]) continue;
      if (bytesRead + content.byteSize > MAX_IMAGE_BYTES) throw new Error('BOARD_THUMBNAIL_SOURCE_TOO_LARGE');
      const { metadata, bytes } = await this.assets.read(principal, job.boardId, content.assetId);
      if (metadata.contentDigest !== content.contentDigest || metadata.byteSize !== content.byteSize) throw new Error('BOARD_THUMBNAIL_ASSET_MISMATCH');
      bytesRead += bytes.byteLength;
      images[content.assetId] = { mime: metadata.mimeType, base64: Buffer.from(bytes).toString('base64') };
    }
    const png = visible.length ? await this.renderer.render({ boardId: job.boardId, objects: visible, cover: source.cover, images }) : null;
    if (png && (png.length < 24 || png.length > 1024 * 1024 || !png.subarray(0, 8).equals(PNG_SIGNATURE) ||
      png.readUInt32BE(16) !== 640 || png.readUInt32BE(20) !== 360)) throw new Error('BOARD_THUMBNAIL_INVALID_PNG');
    await this.jobs.complete(job, png && { png, etag: createHash('sha256').update(png).digest('hex') });
  }
}
