"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { WHITEBOARD_FILE_LIMITS } from "@repo/contracts/whiteboard-file";
import { boardImageErrorMessage } from "./use-board-image-upload";
import { isBoardImageFile } from "./board-content-adapter";
import { boardDropPositions, type BoardDropSpace } from "./board-drop-placement";

type Point = { x: number; y: number };
type Item = { id: number; file: File; point: Point; error: string | null };
export const BOARD_DROP_QUEUE_LIMIT = 20;
const UPLOAD_TIMEOUT_MS = 120_000;

function uploadError(file: File, cause: unknown) {
  const code = cause instanceof Error ? cause.message : "";
  if (code === "BOARD_UPLOAD_TIMEOUT") return "上传超时，请检查网络后重试。";
  if (code === "FILE_COMMIT_REJECTED" || code === "IMAGE_COMMIT_REJECTED") return "暂时无法加入白板，请稍后重试。";
  if (isBoardImageFile(file)) return boardImageErrorMessage(cause);
  if (code === "FILE_TOO_LARGE") return `请选择非空且不超过 ${WHITEBOARD_FILE_LIMITS.bytes / (1024 * 1024)} MB 的文件。`;
  if (code === "FILE_ACCESS_DENIED") return "当前没有上传文件的权限。";
  if (code === "FILE_ASSET_INTEGRITY") return "文件校验失败，请重试。";
  return "文件上传失败，请检查网络后重试。";
}

export function useBoardDropUpload({ scope, readOnly, upload }: {
  scope: object;
  readOnly: boolean;
  upload: (file: File, point: Point, signal: AbortSignal) => Promise<void>;
}) {
  const current = useRef({ scope, readOnly, upload });
  current.current = { scope, readOnly, upload };
  const queue = useRef<Item[]>([]);
  const active = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const [items, setItems] = useState<Item[]>([]);
  const [limitHit, setLimitHit] = useState(false);
  const publish = useCallback(() => setItems([...queue.current]), []);
  const clear = useCallback(() => {
    active.current?.abort();
    active.current = null;
    queue.current = [];
    publish();
    setLimitHit(false);
  }, [publish]);

  useEffect(() => {
    clear();
    return () => {
      active.current?.abort();
      active.current = null;
      queue.current = [];
    };
  }, [scope, readOnly, clear]);

  const run = useCallback(async () => {
    if (active.current || current.current.readOnly) return;
    const controller = new AbortController();
    const capturedScope = current.current.scope;
    active.current = controller;
    const valid = () => !controller.signal.aborted && current.current.scope === capturedScope && !current.current.readOnly;
    try {
      for (let item = queue.current.find(entry => entry.error === null); item && valid(); item = queue.current.find(entry => entry.error === null)) {
        const timeout = new AbortController();
        const signal = AbortSignal.any([controller.signal, timeout.signal]);
        const timer = setTimeout(() => timeout.abort(new Error("BOARD_UPLOAD_TIMEOUT")), UPLOAD_TIMEOUT_MS);
        try {
          await current.current.upload(item.file, item.point, signal);
          signal.throwIfAborted();
          if (valid()) queue.current = queue.current.filter(entry => entry.id !== item.id);
        } catch (cause) {
          if (valid()) {
            const failure = timeout.signal.aborted ? timeout.signal.reason : cause;
            const code = failure instanceof Error ? failure.message : "";
            const denied = code === "FILE_ACCESS_DENIED" || code === "IMAGE_ACCESS_DENIED";
            const error = uploadError(item.file, failure);
            queue.current = queue.current.map(entry => {
              if (entry.id === item.id) return { ...entry, error };
              if (denied && entry.error === null) return { ...entry, error: "上传已暂停，请确认白板权限后重试。" };
              return entry;
            });
          }
        } finally {
          clearTimeout(timer);
        }
        if (valid()) publish();
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [publish]);

  const add = (files: File[], point: Point, space?: BoardDropSpace) => {
    if (current.current.readOnly) return;
    const remaining = BOARD_DROP_QUEUE_LIMIT - queue.current.length;
    setLimitHit(files.length > remaining);
    const selected = files.slice(0, remaining);
    const positions = boardDropPositions(selected, point, space);
    selected.forEach((file, index) => {
      queue.current.push({ id: ++nextId.current, file, point: positions[index]!, error: null });
    });
    publish();
    void run();
  };

  const retry = () => {
    queue.current = queue.current.map(item => ({ ...item, error: null }));
    publish();
    void run();
  };

  return { items, limitHit, add, clear, retry };
}
