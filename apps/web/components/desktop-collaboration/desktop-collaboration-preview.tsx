"use client";

import { useCallback, useState } from "react";
import { ArrowRight, Box, Cloud, FolderKanban, HardDrive, MicOff, Presentation } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { PreviewNavigationProvider } from "@/components/shell/preview-navigation";
import { Button } from "@/components/ui/button";
import { ConversationPreview, messagePreviewEntry, type PreviewState } from "@/components/workspace-messaging/conversation-preview";
import type { PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import type { Identity } from "@/lib/identity";
import { CollaborationRoom, projectBoardName, roomBoards } from "./collaboration-room";

type Workspace = "online" | "local";
export type DesktopPreviewView = "projects" | "messages";
type View = DesktopPreviewView | "room";
type Entry = { from: DesktopPreviewView; invitee?: string };

const previewRoute = "/preview/desktop-collaboration";
const projectName = "台式传感器支架评审";

export function DesktopCollaborationPreview({ onlineIdentity, localIdentity, initialView = "projects", state = "default" }: {
  onlineIdentity: Identity;
  localIdentity: Identity;
  initialView?: DesktopPreviewView;
  state?: PreviewState;
}) {
  const [mode, setMode] = useState<Workspace>("online");
  const [screens, setScreens] = useState<Record<Workspace, View>>({ online: initialView, local: "projects" });
  const [entries, setEntries] = useState<Partial<Record<Workspace, Entry>>>({});
  const [pending, setPending] = useState<Entry | null>(null);
  const [boards, setBoards] = useState(roomBoards);
  const current = screens[mode];
  const currentEntry = entries[mode];
  const identity = mode === "online" ? onlineIdentity : localIdentity;
  const online = mode === "online";

  function goTo(next: View) {
    setPending(null);
    setScreens((previous) => ({ ...previous, [mode]: next }));
  }

  function join() {
    if (!pending) return;
    setEntries((previous) => ({ ...previous, [mode]: pending }));
    goTo("room");
  }

  function switchMode(next: Workspace) {
    setPending(null);
    setMode(next);
  }

  const updateBoard = useCallback((objects: readonly PreviewBoardObject[]) => {
    setBoards((previous) => previous[mode] === objects ? previous : { ...previous, [mode]: objects });
  }, [mode]);

  return (
    <ConversationPreview identity={onlineIdentity} state={state} showFriends
      onEnterSpace={(invitee) => setPending({ from: "messages", invitee })}
      renderShell={({ left, content, unread }) => (
        <PreviewNavigationProvider value={{
          item: messagePreviewEntry,
          afterKey: "chat",
          unread: online ? unread : 0,
          unreadLabel: `${unread} 条未读消息`,
          visibleKeys: online ? ["projects", messagePreviewEntry.key] : ["projects"],
          destinations: {
            projects: { active: current === "projects" || (current === "room" && currentEntry?.from === "projects"), href: previewRoute, open: () => goTo("projects") },
            [messagePreviewEntry.key]: { active: current === "messages" || (current === "room" && currentEntry?.from === "messages"), href: `${previewRoute}?view=messages`, open: () => goTo("messages") },
          },
        }}>
          <AppShell identity={identity} previewRole={null} left={current === "messages" && !pending && online ? left : undefined}>
            <div className="flex h-full min-h-0 flex-col" data-testid="desktop-collaboration-preview">
              <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-2.5 md:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-semibold">WorkspaceX</span>
                  <span className="truncate text-xs text-muted-foreground" data-testid="desktop-workspace-location">
                    {online ? `在线 · ${identity.org.name}` : "本机 · 此设备"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">交互原型</span>
                  <div className="flex gap-1 rounded-control bg-muted p-1" aria-label="工作区">
                    <Button size="sm" variant={online ? "primary" : "ghost"} aria-pressed={online} data-testid="desktop-scope-online" onClick={() => switchMode("online")}><Cloud aria-hidden className="h-4 w-4" />在线</Button>
                    <Button size="sm" variant={online ? "ghost" : "primary"} aria-pressed={!online} data-testid="desktop-scope-local" onClick={() => switchMode("local")}><HardDrive aria-hidden className="h-4 w-4" />本机</Button>
                  </div>
                </div>
              </header>
              {pending ? (
                <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto bg-background p-5" data-testid="desktop-room-prejoin">
                  <section className="w-full max-w-lg rounded-control border border-border bg-card p-6">
                    <span className="inline-flex rounded-control bg-accent p-2 text-accent-foreground"><Presentation aria-hidden className="h-5 w-5" /></span>
                    <h1 className="mt-3 text-xl font-semibold">加入支架评审讨论室</h1>
                    <p className="mt-1 text-sm text-muted-foreground" data-testid="desktop-room-entry-context">
                      {pending.invitee ? `从与 ${pending.invitee} 的私聊进入` : `从${online ? "组织项目" : "本机项目"}进入`}
                    </p>
                    <dl className="my-5 divide-y divide-border border-y border-border text-sm">
                      <div className="flex justify-between gap-3 py-2"><dt>会议白板</dt><dd>{online ? projectBoardName : "本机支架白板"}</dd></div>
                      <div className="flex justify-between gap-3 py-2"><dt>麦克风</dt><dd className="flex items-center gap-1"><MicOff aria-hidden className="h-4 w-4" />默认静音</dd></div>
                      <div className="flex justify-between gap-3 py-2"><dt>摄像头</dt><dd>关闭</dd></div>
                    </dl>
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" data-testid="desktop-room-cancel" onClick={() => setPending(null)}>返回</Button>
                      <Button data-testid="desktop-room-join" onClick={join}>加入空间<ArrowRight aria-hidden className="h-4 w-4" /></Button>
                    </div>
                  </section>
                </div>
              ) : current === "room" ? (
                <div className="min-h-0 flex-1">
                  <CollaborationRoom key={mode} mode={mode} objects={boards[mode]} onObjects={updateBoard} onLeave={() => goTo(currentEntry?.from ?? "projects")} />
                </div>
              ) : current === "messages" && online ? (
                <div className="min-h-0 flex-1">{content}</div>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto bg-background" data-testid="desktop-projects">
                  <div className="mx-auto max-w-5xl space-y-6 px-5 py-8 md:px-8">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-sm text-muted-foreground">{online ? identity.org.name : "此设备"}</p>
                        <h1 className="mt-1 text-2xl font-semibold">{online ? "项目" : "本机项目"}</h1>
                      </div>
                      {online && <Button variant="outline" data-testid="desktop-open-messages" onClick={() => goTo("messages")}>打开消息{unread > 0 && ` · ${unread} 条未读`}</Button>}
                    </div>
                    <article className="overflow-hidden rounded-control border border-border bg-card" data-testid="desktop-project-card">
                      <div className="flex items-start gap-3 border-b border-border p-5">
                        <span className="rounded-control bg-accent p-2 text-accent-foreground"><FolderKanban aria-hidden className="h-5 w-5" /></span>
                        <div>
                          <h2 className="font-semibold">{online ? projectName : "台式传感器支架 · 本机工作区"}</h2>
                          <p className="mt-1 text-sm text-muted-foreground">{online ? "组织项目 · 结构设计组" : "本机项目 · 保存在此设备"}</p>
                        </div>
                      </div>
                      <div className="grid gap-3 p-5 md:grid-cols-2">
                        <div className="flex items-start gap-3 rounded-control border border-border p-4">
                          <Presentation aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                          <div><h3 className="text-sm font-semibold">{online ? projectBoardName : "本机支架白板"}</h3><p className="mt-1 text-xs text-muted-foreground">{boards[mode].length} 个白板对象</p></div>
                        </div>
                        <div className="flex flex-wrap items-start gap-3 rounded-control border border-border p-4">
                          <Box aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                          <div className="min-w-32 flex-1"><h3 className="text-sm font-semibold">支架评审讨论室</h3><p className="mt-1 text-xs text-muted-foreground">{online ? "2D／3D · 共用同一项目白板" : "2D／3D · 本机预览"}</p></div>
                          <Button size="sm" data-testid="desktop-project-enter-space" onClick={() => setPending({ from: "projects" })}>进入协作空间<ArrowRight aria-hidden className="h-4 w-4" /></Button>
                        </div>
                      </div>
                    </article>
                  </div>
                </div>
              )}
            </div>
          </AppShell>
        </PreviewNavigationProvider>
      )}
    />
  );
}
