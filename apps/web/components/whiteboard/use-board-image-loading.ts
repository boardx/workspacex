"use client";

import { useEffect, useState } from "react";
import type { WhiteboardAssetMetadata } from "@repo/contracts/whiteboard-asset";
import { readContentObject, type WhiteboardObject } from "@repo/whiteboard-core";
import { BoardDurableImageSession, durableBoardImageMetadata } from "./board-session-image-assets";

const DOWNLOAD_CONCURRENCY = 4;

class BoardImageLoadQueue {
  private desired = new Map<string, WhiteboardAssetMetadata>();
  private readonly active = new Map<string, AbortController>();
  private readonly failed = new Set<string>();

  constructor(readonly session: BoardDurableImageSession, private readonly changed: () => void) {}

  update(objects: readonly WhiteboardObject[]) {
    this.desired = new Map();
    for (const object of objects) {
      if (object.kind !== "image" || object.hidden) continue;
      const metadata = durableBoardImageMetadata(readContentObject(object));
      if (metadata) this.desired.set(metadata.assetId, metadata);
    }
    for (const [assetId, controller] of this.active) {
      if (this.desired.has(assetId)) continue;
      this.active.delete(assetId);
      controller.abort();
    }
    for (const assetId of this.failed) {
      if (!this.desired.has(assetId)) this.failed.delete(assetId);
    }
    this.pump();
  }

  status(assetId: string): "loading" | "failed" | undefined {
    if (this.session.get(assetId)) return undefined;
    return this.failed.has(assetId) ? "failed" : "loading";
  }

  retry(assetId: string) {
    if (!this.failed.delete(assetId)) return;
    this.pump(assetId);
    this.changed();
  }

  private pump(priorityId?: string) {
    if (priorityId) {
      const next = this.desired.get(priorityId);
      if (next && this.active.size < DOWNLOAD_CONCURRENCY) this.start(next);
    }
    for (const [assetId, metadata] of this.desired) {
      if (this.active.size >= DOWNLOAD_CONCURRENCY) break;
      if (!this.active.has(assetId) && !this.failed.has(assetId) && !this.session.get(assetId)) this.start(metadata);
    }
  }

  private start(metadata: WhiteboardAssetMetadata) {
    const { assetId } = metadata;
    const controller = new AbortController();
    this.active.set(assetId, controller);
    void this.session.ensure(metadata, controller.signal).catch(() => {
      if (this.active.get(assetId) !== controller) return;
      this.failed.add(assetId);
      this.changed();
    }).finally(() => {
      if (this.active.get(assetId) !== controller) return;
      this.active.delete(assetId);
      this.pump();
    });
  }

  dispose() {
    this.update([]);
    this.session.dispose();
  }
}

export function useBoardImageLoading(boardId: string, scope: unknown, objects: readonly WhiteboardObject[]) {
  const [state, setState] = useState<{ scope: unknown; queue: BoardImageLoadQueue } | null>(null);
  const [imageRevision, setImageRevision] = useState(0);
  const queue = state?.scope === scope ? state?.queue : undefined;
  useEffect(() => {
    let active = true;
    const changed = () => { if (active) setImageRevision(value => value + 1); };
    const next = new BoardImageLoadQueue(new BoardDurableImageSession(boardId, changed), changed);
    setState({ scope, queue: next });
    return () => {
      active = false;
      next.dispose();
    };
  }, [boardId, scope]);
  useEffect(() => { queue?.update(objects); }, [queue, objects]);
  return { queue, imageSession: queue?.session, imageRevision };
}
