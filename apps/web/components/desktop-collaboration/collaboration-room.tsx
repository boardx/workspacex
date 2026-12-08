"use client";

import { useCallback, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, Box, Hand, Mic, MicOff, MousePointer2, Presentation, Scan, StickyNote, UsersRound, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BoardFabricSurface, type BoardPreviewTool, type PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";

const RoomScene = dynamic(() => import("./room-scene").then((module) => module.RoomScene), {
  ssr: false,
  loading: () => <div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">正在载入 3D 空间…</div>,
});

export const projectBoardName = "支架评审白板";

export const roomBoards: Record<"online" | "local", readonly PreviewBoardObject[]> = {
  online: [
    { id: "online-review-1", kind: "sticky", label: "确认底板孔距", x: 90, y: 100, width: 180, height: 140, fill: "#F8D76E" },
    { id: "online-review-2", kind: "sticky", label: "壳体开孔需要再验证", x: 310, y: 116, width: 180, height: 140, fill: "#BBDDF8" },
    { id: "online-review-3", kind: "sticky", label: "周五前完成设计复核", x: 530, y: 105, width: 180, height: 140, fill: "#CDEBD7" },
  ],
  local: [
    { id: "local-review-1", kind: "sticky", label: "独立检查底板尺寸", x: 95, y: 105, width: 180, height: 140, fill: "#D9CDF7" },
    { id: "local-review-2", kind: "sticky", label: "加入讨论前检查麦克风", x: 320, y: 119, width: 180, height: 140, fill: "#CDEBD7" },
  ],
};

const onlineColors = ["#44867c", "#a5665e", "#4c5d8a", "#cc9956"];
const localColors = ["#44867c"];
const noop = () => {};

export function CollaborationRoom({
  mode, objects, onObjects, onLeave,
}: {
  mode: "online" | "local";
  objects: readonly PreviewBoardObject[];
  onObjects: (objects: readonly PreviewBoardObject[]) => void;
  onLeave: () => void;
}) {
  const [view, setView] = useState<"2d" | "3d">("2d");
  const [tool, setTool] = useState<BoardPreviewTool>("select");
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(1);
  const [muted, setMuted] = useState(true);
  const [raised, setRaised] = useState(false);
  const [draft, setDraft] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [selectedNote, setSelectedNote] = useState<{ id: string; nonce: number } | null>(null);
  const [roomMessages, setRoomMessages] = useState<{ id: string; text: string }[]>([]);
  const names = mode === "online" ? ["林可（我）", "林安", "陈宁", "周一诺"] : ["林可（我）"];
  const title = mode === "local" ? "本机支架白板" : projectBoardName;
  const showWhiteboard = useCallback(() => setView("2d"), []);

  function editNote(note: PreviewBoardObject) {
    setNoteId(note.id);
    setNoteDraft(note.label);
    setTool("select");
    setSelectedNote((previous) => ({ id: note.id, nonce: (previous?.nonce ?? 0) + 1 }));
  }

  function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = noteDraft.trim();
    if (!label) return;
    if (noteId) {
      onObjects(objects.map((note) => note.id === noteId ? { ...note, label } : note));
    } else {
      const bottom = Math.max(40, ...objects.map((note) => note.y + note.height));
      const id = crypto.randomUUID();
      onObjects([...objects, { id, kind: "sticky", label, x: 90, y: bottom + 32, width: 180, height: 140, fill: "#F8D76E" }]);
      setNoteId(id);
      setFit((signal) => signal + 1);
    }
  }

  function sendRoomMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const id = crypto.randomUUID();
    setRoomMessages((messages) => [...messages, { id, text }]);
    setDraft("");
  }

  return (
    <section className="flex h-full min-h-0 flex-col" data-testid="desktop-collaboration-room">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">支架评审讨论室</h2>
          <p className="text-xs text-muted-foreground" data-testid="desktop-room-board-count">{title} · {objects.length} 个白板对象</p>
        </div>
        <div className="flex gap-1 rounded-control bg-muted p-1" aria-label="空间视图">
          <Button variant={view === "2d" ? "primary" : "ghost"} size="sm" aria-pressed={view === "2d"} data-testid="desktop-room-view-2d" onClick={showWhiteboard}>
            <Presentation aria-hidden className="h-4 w-4" />2D 白板
          </Button>
          <Button variant={view === "3d" ? "primary" : "ghost"} size="sm" aria-pressed={view === "3d"} data-testid="desktop-room-view-3d" onClick={() => setView("3d")}>
            <Box aria-hidden className="h-4 w-4" />3D 空间
          </Button>
        </div>
        <Button variant="outline" size="sm" data-testid="desktop-board-notes" aria-expanded={showNotes} onClick={() => setShowNotes((value) => !value)}><StickyNote aria-hidden className="h-4 w-4" />白板便签</Button>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="relative min-h-64 overflow-hidden bg-muted">
          {view === "2d" ? <>
            <BoardFabricSurface tool={tool} initialObjects={objects} externalObjects={objects} zoom={zoom} fitSignal={fit} selectionRequest={selectedNote}
              onZoomChange={setZoom} onSelectionChange={noop} onObjectsChange={onObjects} />
            <div className="absolute left-3 top-3 flex gap-1 rounded-control border border-border bg-card p-1">
              <Button variant={tool === "select" ? "secondary" : "ghost"} size="icon" aria-label="选择对象" aria-pressed={tool === "select"} data-testid="desktop-board-select" onClick={() => setTool("select")}><MousePointer2 aria-hidden className="h-4 w-4" /></Button>
              <Button variant={tool === "sticky" ? "secondary" : "ghost"} size="icon" aria-label="添加便签" aria-pressed={tool === "sticky"} data-testid="desktop-board-sticky" onClick={() => setTool("sticky")}><StickyNote aria-hidden className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label="适应白板" data-testid="desktop-board-fit" onClick={() => setFit((signal) => signal + 1)}><Scan aria-hidden className="h-4 w-4" /></Button>
            </div>
            {tool === "sticky" && <p className="pointer-events-none absolute bottom-3 left-3 rounded-control border border-border bg-card px-3 py-2 text-xs text-muted-foreground" role="status">点击白板空白处放置便签</p>}
          </> : <>
            <RoomScene objects={objects} colors={mode === "online" ? onlineColors : localColors} onFallback={showWhiteboard} />
            <Button className="absolute right-3 top-3" variant="outline" size="sm" data-testid="desktop-room-focus-board" onClick={showWhiteboard}><Presentation aria-hidden className="h-4 w-4" />聚焦同一块白板</Button>
          </>}
          {showNotes && (
            <section className="absolute bottom-3 right-3 z-10 flex max-h-[calc(100%-3.5rem)] w-[min(21rem,calc(100%-1.5rem))] flex-col gap-3 overflow-y-auto rounded-control border border-border bg-card p-3 shadow-xl" aria-label="白板便签" data-testid="desktop-shared-board-notes">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{title}</h3>
                <Button variant="ghost" size="icon" aria-label="关闭便签面板" data-testid="desktop-close-board-notes" onClick={() => setShowNotes(false)}><X aria-hidden className="h-4 w-4" /></Button>
              </div>
              <ul className="space-y-1" aria-label="白板对象">
                {objects.map((note) => <li key={note.id}>
                  <Button variant={noteId === note.id ? "secondary" : "ghost"} type="button" className="h-auto w-full justify-start whitespace-normal text-left"
                    data-testid={`desktop-shared-note-${note.id}`} aria-pressed={noteId === note.id} onClick={() => editNote(note)}>{note.label}</Button>
                </li>)}
              </ul>
              <form className="flex flex-col gap-2 border-t border-border pt-3" onSubmit={saveNote}>
                <label htmlFor="desktop-note-text" className="text-xs font-medium">{noteId ? "编辑便签" : "新增便签"}</label>
                <Input id="desktop-note-text" data-testid="desktop-shared-note-editor" maxLength={72} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} />
                <div className="flex justify-end gap-2">
                  {noteId && <Button type="button" variant="ghost" size="sm" data-testid="desktop-new-board-note" onClick={() => { setNoteId(null); setNoteDraft(""); }}>新建便签</Button>}
                  <Button size="sm" type="submit" disabled={!noteDraft.trim()} data-testid="desktop-save-board-note">{noteId ? "保存修改" : "添加"}</Button>
                </div>
              </form>
            </section>
          )}
        </div>
        <aside className="hidden min-h-0 flex-col border-l border-border bg-panel lg:flex" aria-label="参与者和房间聊天">
          <div className="shrink-0 border-b border-border p-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><UsersRound aria-hidden className="h-4 w-4" />参与者</h3>
            <ul className="mt-3 space-y-2" data-testid="desktop-room-members">
              {names.map((name, index) => (
                <li key={name} className="flex items-center gap-2 text-sm">
                  <Avatar initials={name.slice(0, 1)} size="sm" />
                  <span className="flex-1">{name}</span>
                  {index === 0 && (muted || raised) && <span className="text-xs text-muted-foreground">{raised ? "举手" : "静音"}</span>}
                  {index === 1 && <span className="text-xs text-muted-foreground">发言中</span>}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
            <h3 className="text-sm font-semibold">房间聊天</h3>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto py-3 text-sm" role="log" aria-label="房间消息" data-testid="desktop-room-chat-log">
              {mode === "online" && <p><span className="font-medium">林安：</span>先一起确认白板上的三项。</p>}
              {roomMessages.map((message) => <p key={message.id} className="break-words"><span className="font-medium">我：</span>{message.text}</p>)}
            </div>
            <form className="flex shrink-0 gap-1" onSubmit={sendRoomMessage}>
              <Input aria-label="房间消息" placeholder="房间消息" data-testid="desktop-room-chat-input" maxLength={4000} value={draft} onChange={(event) => setDraft(event.target.value)} />
              <Button size="sm" type="submit" data-testid="desktop-room-chat-send" disabled={!draft.trim()}>发送</Button>
            </form>
          </div>
        </aside>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-3">
        <Button variant="outline" size="sm" data-testid="desktop-room-mic" aria-pressed={!muted} onClick={() => setMuted((value) => !value)}>
          {muted ? <MicOff aria-hidden className="h-4 w-4" /> : <Mic aria-hidden className="h-4 w-4" />}{muted ? "取消静音" : "静音"}
        </Button>
        <Button variant={raised ? "secondary" : "outline"} size="sm" data-testid="desktop-room-hand" aria-pressed={raised} onClick={() => setRaised((value) => !value)}>
          <Hand aria-hidden className="h-4 w-4" />{raised ? "放下手" : "举手"}
        </Button>
        <span className="text-xs text-muted-foreground">摄像头关闭</span>
        <Button className="ml-auto" variant="outline" size="sm" data-testid="desktop-room-leave" onClick={onLeave}><ArrowLeft aria-hidden className="h-4 w-4" />离开空间</Button>
      </footer>
    </section>
  );
}
