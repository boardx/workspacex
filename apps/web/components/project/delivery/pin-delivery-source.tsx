"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import { listNonWorkshopMembers } from "@/lib/live-project-collaborators";
import { listProjectArtifacts, listProjectDeliverySourceVersions, pinProjectDeliverySource, type FileNode } from "@/lib/live-files";

export default function PinDeliverySource({ projectId, code, bindingId, zh, onPinned }: {
  projectId: string;
  code: string;
  bindingId: string | null;
  zh: boolean;
  onPinned: () => void;
}) {
  const userId = useOptionalSession()?.session?.userId;
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileNode[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selection, setSelection] = useState<FileNode | null>(null);
  const [versions, setVersions] = useState<readonly number[]>([]);
  const [version, setVersion] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"load" | "pin" | "changed" | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void listNonWorkshopMembers(projectId).then(result => {
      if (!cancelled) setOwnerId(result.members.some(member => member.userId === userId && member.role === "owner") ? userId : null);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, userId]);

  async function loadFiles(next: string | null) {
    setOpen(true);
    setPending(true);
    setFailure(null);
    try {
      const page = await listProjectArtifacts(projectId, { cursor: next, pageSize: 25 });
      setFiles(previous => next ? [...previous, ...page.nodes] : page.nodes);
      setCursor(page.cursor);
    } catch {
      setFailure("load");
    } finally {
      setPending(false);
    }
  }

  async function pick(file: FileNode) {
    setSelection(file);
    setVersion(null);
    setVersions([]);
    setFailure(null);
    setPending(true);
    try {
      setVersions((await listProjectDeliverySourceVersions(projectId, file.artifactId)).versions);
    } catch {
      setFailure("load");
    } finally {
      setPending(false);
    }
  }

  async function confirm() {
    if (!selection || version === null) return;
    setPending(true);
    setFailure(null);
    try {
      await pinProjectDeliverySource({ projectId, deliveryCode: code, artifactId: selection.artifactId, version, expectedBindingId: bindingId });
      setOpen(false);
      onPinned();
    } catch (error) {
      setFailure(error instanceof ApiError && error.reasonCode === "VERSION_CHANGED" ? "changed" : "pin");
    } finally {
      setPending(false);
    }
  }

  if (!userId || ownerId !== userId) return null;
  if (!open) return <Button variant="outline" size="sm" onClick={() => void loadFiles(null)}>
    {bindingId ? (zh ? "更换固定版" : "Replace pinned version") : (zh ? "选择项目成果定版" : "Pin a project output")}
  </Button>;
  return (
    <section aria-label={zh ? "选择项目固定版" : "Choose a pinned project version"} className="space-y-3 rounded-control border border-border p-3">
      <p className="text-13 text-muted-foreground">{zh ? "选择现有项目文件和具体版本。" : "Choose an existing project file and an exact version."}</p>
      <ul className="max-h-52 space-y-1 overflow-auto">
        {files.map(file => <li key={file.artifactId}><Button size="sm" variant="ghost" disabled={pending}
          aria-pressed={selection?.artifactId === file.artifactId} onClick={() => void pick(file)}>{file.name}</Button></li>)}
      </ul>
      {!pending && !failure && files.length === 0 && <p className="text-13 text-muted-foreground">{zh ? "项目还没有可选文件。" : "This project has no available files."}</p>}
      {cursor && <Button size="sm" variant="outline" disabled={pending} onClick={() => void loadFiles(cursor)}>{zh ? "更多文件" : "More files"}</Button>}
      {selection && <div className="flex flex-wrap gap-2">
        {versions.map(row => <Button key={row} size="sm" variant={version === row ? "primary" : "outline"} disabled={pending}
          aria-pressed={version === row} onClick={() => setVersion(row)}>
          {zh ? `版本 ${row}` : `Version ${row}`}
        </Button>)}
      </div>}
      {failure && <p role="alert" className="text-13 text-muted-foreground">{failure === "changed"
        ? (zh ? "此成果已被定为另一版本。请刷新后重试。" : "Someone pinned another version. Refresh and try again.")
        : (zh ? "无法读取或定版。请核对访问权限后重试。" : "Unable to read or pin the source. Check access and try again.")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={pending || version === null} onClick={() => void confirm()}>{zh ? "确认定版" : "Confirm pinned version"}</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>{zh ? "取消" : "Cancel"}</Button>
      </div>
    </section>
  );
}
