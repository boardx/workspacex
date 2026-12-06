"use client";

import { useEffect, useRef, useState } from "react";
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
  useEffect(() => () => request.current?.abort(), []);

  async function readSource() {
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
  }

  return (
    <div className="space-y-2 rounded-control border border-border p-3">
      <Button variant="outline" size="sm" disabled={pending} onClick={() => void readSource()}>
        {pending ? (zh ? "正在核对原文…" : "Checking source…") : (zh ? "读取固定版原文" : "Read pinned source")}
      </Button>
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
          <pre tabIndex={0} className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-3 font-mono text-13">{source.text}</pre>
        </section>
      )}
    </div>
  );
}
