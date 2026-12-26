"use client";

import * as React from "react";
import { Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { apiBaseUrl } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import type { AidtSyncAuthorization } from "../lib/aidt-offline-staging";
import { cloudProgress, desktopAidtSync, DesktopSyncHttpError, type DesktopSnapshot } from "../lib/aidt-desktop-sync";

export function AidtDesktopSync({ auth }: { auth: AidtSyncAuthorization }) {
  const en = useI18n().locale === "en";
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<DesktopSnapshot>();
  const [selected, setSelected] = React.useState("");
  const [matches, setMatches] = React.useState(false);
  const [error, setError] = React.useState("");
  const requestRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => { requestRef.current?.abort(); }, [auth]);

  const local = snapshot?.local.find((ws) => ws.id === selected);
  const cloud = snapshot?.cloud.find((ws) => ws.workshopId === selected);
  const remoteOnly = snapshot?.cloud.filter((ws) => !snapshot.local.some((l) => l.id === ws.workshopId));
  const workshops = [
    ...(snapshot?.local ?? []),
    ...(remoteOnly ?? []).map((ws) => ({ id: ws.workshopId, title: ws.title, teamName: ws.teamName })),
  ];

  async function run(id: string, action: "read" | "upload" | "restore" = "read") {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    const sync = desktopAidtSync(auth, apiBaseUrl(), (url, init) => fetch(url, { ...init, signal: request.signal }));
    setBusy(true);
    setError("");
    setMatches(false);
    setSelected(id);
    try {
      if (action === "upload") await sync.sync(id, cloud?.revision ?? 0);
      if (action === "restore" && cloud) await sync.restore(id, cloud.revision);
      const latest = await sync.list();
      const verified = id ? (await sync.check(id, latest)).matches : false;
      if (request.signal.aborted) return;
      setSnapshot(latest);
      setMatches(verified);
      if (action !== "read" && !verified) throw new Error("mismatch");
    } catch (e) {
      if (request.signal.aborted) return;
      const errors: Record<string, string> = {
        auth: en ? "Sign in again to sync." : "授权已失效，请重新登录。",
        size: en ? "This group exceeds the cloud upload limit." : "小组超过云端上传限制，未完成同步。",
        conflict: en ? "A newer revision exists. Refresh before retrying." : "版本已变化，请刷新后重新核对。",
        mismatch: en ? "The copies differ. Refresh to verify." : "回读内容与本地不一致，请刷新核对。",
        scope: en ? "Unable to verify cloud account and organization." : "未能确认当前账号和组织的云端数据。",
        invalid: en ? "Could not verify group data." : "无法验证小组内容，请刷新重试。",
      };
      const detail = errors[e instanceof Error ? e.message : ""] ??
        (en ? "Unable to verify sync. Check the network and retry." : "无法确认同步状态，请检查网络后刷新重试。");
      setError(e instanceof DesktopSyncHttpError ? `${detail} (HTTP ${e.status})` : detail);
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  function progress(ws: { confirmedCount: number; reportConfirmed: boolean }) {
    return `${ws.confirmedCount}/6 · ${ws.reportConfirmed
      ? (en ? "Report archived" : "报告已归档") : (en ? "Report pending" : "报告未归档")}`;
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      setOpen(next);
      if (next) void run("");
      else {
        requestRef.current?.abort();
        setSnapshot(undefined);
      }
    }}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" data-testid="aidt-desktop-sync">
          <Cloud aria-hidden className="h-3.5 w-3.5" />{en ? "Cloud sync" : "云同步"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{en ? "AIDT group sync" : "AIDT 小组云同步"}</DialogTitle>
        <DialogDescription>
          {en ? "Choose a group to compare with your cloud account in this organization. Uploads include the selected group’s members and work. The project roster, cover and tags stay on this device."
            : "选择小组，核对当前组织下你账号的云端版本。点击上传时只同步所选小组的成员和工作坊内容，项目级名单、封面和标签保留在本机。"}
        </DialogDescription>
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {workshops.map((ws) => (
            <button key={ws.id} type="button" aria-pressed={selected === ws.id}
              className="rounded-control border border-border px-3 py-2 text-left text-13 transition-colors hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
              disabled={busy} onClick={() => void run(ws.id)}>
              <strong className="block truncate">{ws.title}</strong>
              {ws.teamName && <span className="block truncate">{ws.teamName}</span>}
              <span className="text-11 text-muted-foreground">{ws.id}</span>
            </button>
          ))}
        </div>
        {selected && !busy && !error && (
          <div className="space-y-1 text-13">
            <div>{en ? "Local" : "本机"} · {local ? progress(local) : "—"}</div>
            <div>{en ? "Cloud" : "云端"} · {cloud ? `r${cloud.revision} · ${progress(cloudProgress(cloud))}` : "—"}</div>
            {local && cloud && (
              <p role="status" className="font-medium">
                {matches ? (en ? "Group data matches the cloud copy." : "小组信息、步骤、成果和报告与云端一致。")
                  : (en ? "Copies differ. Uploading creates a new cloud revision." : "两端内容不同，上传将以本机内容更新云端版本。")}
              </p>
            )}
          </div>
        )}
        {busy && <p role="status">{en ? "Checking…" : "正在核对…"}</p>}
        {error && <p role="alert" className="text-13 text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" disabled={busy} onClick={() => void run(selected)}>
            {en ? "Refresh from cloud" : "刷新云端数据"}
          </Button>
          {!busy && !error && !matches && !cloud?.isConflictCopy && (local || cloud) && (
            <Button size="sm" variant="primary" onClick={() => void run(selected, local ? "upload" : "restore")}>
              {local ? cloud ? (en ? "Upload as new revision" : "提交本地为新修订")
                : (en ? "Upload selected group" : "仅上传所选小组")
                : (en ? "Restore to this Mac" : "恢复到本机")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
