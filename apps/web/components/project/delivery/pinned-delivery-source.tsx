"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { listChatBoardTargets } from "@/lib/chat-board-targets";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { readPinnedProjectText, type PinnedProjectText } from "@/lib/live-files";

export default function PinnedDeliverySource({ projectId, bindingId, version, zh, onSource }: {
  projectId: string;
  bindingId: string;
  version: number;
  zh: boolean;
  onSource: (source: string | null) => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [source, setSource] = useState<PinnedProjectText | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"changed" | "integrity" | "unavailable" | null>(null);
  const [boardId, setBoardId] = useState<string | null>(null);
  const text = source?.kind === "text" ? source.text : null;
  const pendingEvidence = /^evidence: pending$/m.test(text ?? "");
  const linkedBoard = /^whiteboard: ([0-9a-f-]{36})$/mi.exec(text ?? "")?.[1];
  useEffect(() => {
    setBoardId(null);
    if (!linkedBoard) return;
    let active = true;
    void listChatBoardTargets(projectId).then(targets => {
      if (active && targets.some(target => target.id === linkedBoard)) setBoardId(linkedBoard);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [linkedBoard, projectId]);

  const readSource = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailure(null);
    setSource(null);
    onSource(null);
    try {
      const result = await readPinnedProjectText(projectId, bindingId, version, controller.signal);
      if (!controller.signal.aborted) {
        setSource(result);
        onSource(result.kind === "text" ? result.text : null);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const reason = error instanceof ApiError ? error.reasonCode : null;
      setFailure(reason === "VERSION_CHANGED" ? "changed" : reason === "INTEGRITY_CHECK_FAILED" ? "integrity" : "unavailable");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }, [projectId, bindingId, version, onSource]);
  useEffect(() => {
    void readSource();
    return () => request.current?.abort();
  }, [readSource]);
  const report = text?.replace(/^evidence: pending\r?\n?/m, "").replace(/^whiteboard: [^\n]*\n?/mi, "").replace(/^```canvas[ \t]*\r?\n[\s\S]*?^```[ \t]*$/m, "").trim();

  return (
    <div className="space-y-2 rounded-control border border-border p-3">
      <Button variant="outline" size="sm" disabled={pending} onClick={() => void readSource()}>
        {pending ? (zh ? "正在核对原文…" : "Checking source…") : (zh ? "读取固定版原文" : "Read pinned source")}
      </Button>
      {pendingEvidence && <p className="text-13 font-semibold">{zh ? "待补证" : "Evidence pending"}</p>}
      {boardId && <Button asChild variant="outline" size="sm">
        <Link href={`/studio/board/${encodeURIComponent(boardId)}?projectId=${encodeURIComponent(projectId)}`}>
          {zh ? "打开可编辑项目白板" : "Open editable project whiteboard"}
        </Link>
      </Button>}
      {failure && <p role="alert" className="text-13 text-muted-foreground">
        {failure === "changed"
          ? (zh ? "固定版已更新。请刷新成果页后重新打开。" : "The pinned version changed. Refresh this deliverable before reopening it.")
          : failure === "integrity"
            ? (zh ? "原文完整性校验失败。请联系成果负责人核对。" : "The source failed its integrity check. Ask the deliverable owner to review it.")
            : (zh ? "暂时无法读取该版本。请核对项目访问权限后重试。" : "This version could not be read. Check your project access and try again.")}
      </p>}
      {source?.kind === "unsupported" && <p role="status" className="text-13 text-muted-foreground">
        {zh ? "这里可预览 64 KB 以内的 Markdown 和纯文本。其他格式请从原始交付入口打开。" : "Preview supports Markdown and plain text up to 64 KB. Open other formats from their original delivery entry."}
      </p>}
      {source?.kind === "text" && (
        <section aria-label={zh ? "固定版原文" : "Pinned source"} className="space-y-2">
          <p className="text-13 text-muted-foreground">{zh ? `已核验版本 ${source.version}` : `Verified version ${source.version}`}</p>
          <pre tabIndex={0} className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-3 font-mono text-13">{report || source.text}</pre>
        </section>
      )}
    </div>
  );
}
