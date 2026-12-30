"use client";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Box, ChevronDown, History as Past, Phone, Video } from "lucide-react";
import { EditionSwitch } from "@/components/shell/edition-switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MEETING_ALREADY_JOINED, MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import { acquireWorkspaceYjsClient, type WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { listActiveHuddles } from "@/lib/workspace-messaging/api";
import { joinMeeting, leaveMeeting, listMeetings, previewInstantMeeting, type HuddleSession } from "@/lib/workspace-messaging/meeting-api";
import { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { useMeetingSession, type MeetingWindowProps } from "./meeting-session";
import { MeetingTaskProvider } from "./meeting-task-provider";
import { Modal } from "./common";
import { Lobby, type Intent, type QuickDirectory } from "./lobby";
import { History, Report } from "./report";
import { Stage } from "./stage";
import "./base.css";
import "./stage.css";
import "./report.css";

type Mode = "audio" | "video" | "3d";
export function MeetingMenu({
  active,
  start,
  history,
  zh,
  inCall,
}: {
  active: HuddleSession | null;
  start: (mode: Mode) => void;
  history: () => void;
  zh: boolean;
  inCall: boolean;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant={active ? "primary" : "outline"}
          className="h-8 gap-1.5 text-xs"
          data-testid="start-meeting"
        >
          <Video className="h-3.5 w-3.5" aria-hidden />
          {inCall
            ? zh
              ? "返回会议"
              : "Resume"
            : active
              ? (zh ? "加入会议" : "Join") + " (" + active.participants.length + ")"
              : zh
                ? "会议"
                : "Meet"}
          <ChevronDown className="h-3 w-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
        {active || inCall ? (
          <DropdownMenuItem
            data-testid="join-active-meeting"
            onSelect={() => start(active?.mode ?? "video")}
          >
            <Video size={16} />
            {inCall ? (zh ? "返回会议" : "Resume") : zh ? "加入会议" : "Join"}
          </DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem data-testid="start-video" onSelect={() => start("video")}>
              <Video size={16} />
              {zh ? "发起视频会议" : "Start video meeting"}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="start-audio" onSelect={() => start("audio")}>
              <Phone size={16} />
              {zh ? "发起语音会议" : "Start audio meeting"}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="room-start-3d-huddle" onSelect={() => start("3d")}>
              <Box size={16} />
              {zh ? "发起 3D 会议" : "Start 3D meeting"}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="meeting-history" onSelect={history}>
          <Past size={16} />
          {zh ? "历史会议" : "Meeting history"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface MeetingControls {
  open: (intent: Intent) => void;
  history: (roomId: string) => void;
  resume: () => void;
  report: (id: string) => void;
}
interface Props {
  token: string;
  selfId: string;
  name: string;
  local: boolean;
  client: WorkspaceYjsClient | null;
  connected: boolean;
  onShared: (room: string) => void;
  selectLinkedRoom?: (room: string) => void;
  joinSpatial: (invitation: HuddleSession) => Promise<void>;
  quickDirectory?: QuickDirectory;
  beforeJoin?: () => void;
  blocked: boolean;
}

/** Subscribe inside a Suspense boundary so query-only navigation works on the messages page too. */
function MeetingLinks({ onChange }: { onChange: (query: string) => void }) {
  const query = useSearchParams()?.toString() ?? "";
  React.useEffect(() => {
    onChange(query);
  }, [query, onChange]);
  return null;
}

export const Meetings = React.forwardRef<MeetingControls, Props>(function Meetings(
  { token, selfId, name, local, client, connected, onShared, quickDirectory, beforeJoin, blocked, selectLinkedRoom, joinSpatial },
  ref,
) {
  const [intent, setIntent] = React.useState<Intent>();
  const [query, setQuery] = React.useState("");
  const [spatial, setSpatial] = React.useState<HuddleSession>();
  const [joiningSpatial, setJoiningSpatial] = React.useState(false);
  const [history, setHistory] = React.useState("");
  const [report, setReport] = React.useState("");
  const [message, setMessage] = React.useState<string | { endedMeeting: string }>("");
  const [needsCloud, setNeedsCloud] = React.useState(false);
  const host = useMeetingSession();
  const generation = React.useRef(0);
  React.useEffect(() => () => { generation.current++; }, [local, token, client]);
  React.useEffect(() => {
    if (!host) return;
    host.onShared.current = onShared;
    return () => {
      if (host.onShared.current === onShared) host.onShared.current = undefined;
    };
  }, [host, onShared]);
  const open = (next: Intent) => {
    if (host?.roomId) {
      host.resume();
      return;
    }
    if (local || next.roomId.startsWith("local-")) {
      setNeedsCloud(true);
      return;
    }
    if (blocked) {
      setMessage("请先离开正在参加的 3D 会议。");
      return;
    }
    setIntent(next);
  };
  React.useImperativeHandle(ref, () => ({
    open,
    resume: () => host?.resume(),
    report: setReport,
    history: (room) => {
      if (local || room.startsWith("local-")) setNeedsCloud(true);
      else setHistory(room);
    },
  }));
  const link = new URLSearchParams(query);
  const linkedRoom = link.get("room") === link.get("meeting") ? null : link.get("room");
  React.useEffect(() => {
    if (linkedRoom) selectLinkedRoom?.(linkedRoom);
  }, [linkedRoom, selectLinkedRoom]);
  React.useEffect(() => {
    const params = new URLSearchParams(query);
    const roomId = params.get("room"),
      expectedId = params.get("meeting"),
      reportId = params.get("report");
    if (!roomId || (!expectedId && !reportId)) return;
    if (local) {
      setNeedsCloud(true);
      return;
    }
    if (reportId) {
      setReport(reportId);
      return;
    }
    if (host?.roomId) {
      host.resume();
      return;
    }
    if (blocked) {
      setMessage("请先离开正在参加的 3D 会议。");
      return;
    }
    const request = new AbortController();
    setMessage("");
    setSpatial(undefined);
    setIntent(undefined);
    // Standalone invitations carry the full meeting UUID, never just its
    // short display number. They do not require a conversation directory.
    const lookup = roomId === expectedId
      ? previewInstantMeeting(token, expectedId, request.signal)
          .then((item) => ({ items: [item] }))
          .catch((error: unknown) => {
            if (error instanceof ApiError && error.reasonCode === "ROOM_NOT_FOUND") return { items: [] };
            throw error;
          })
      : listActiveHuddles(token, request.signal);
    void lookup
      .then(async ({ items }) => {
        if (request.signal.aborted || host?.roomId) return;
        const meeting = items.find((m) => m.active && m.roomId === roomId && m.huddleId === expectedId);
        if (!meeting) {
          // Only the server's attendee-scoped history can confirm that this invitation ended.
          let ended = false;
          try {
            const past = await listMeetings(token, roomId, request.signal);
            ended = past.some((m) =>
              m.roomId === roomId && m.huddleId === expectedId && !!(m.endedAt || m.interrupted),
            );
          } catch {
            // Missing access and inaccessible history must not disclose meeting details.
          }
          if (request.signal.aborted || host?.roomId) return;
          setMessage(ended && expectedId
            ? { endedMeeting: expectedId }
            : "会议已结束或你没有此会话的访问权限。");
          return;
        }
        if (!meeting.meeting) {
          setSpatial(meeting);
          return;
        }
        setIntent({
          roomId,
          expectedId: meeting.huddleId,
          codeId: meeting.planId ?? meeting.huddleId,
          roomName: meeting.roomName,
          mode: meeting.mode === "audio" ? "audio" : "video",
          name: meeting.title,
          count: meeting.participants.length || undefined,
        });
      })
      .catch(() => {
        if (!request.signal.aborted) setMessage("无法读取邀请，请检查网络并重新打开链接。");
      })
      .finally(() => {
        // Consume just this invitation so clicking the same notification again reopens its preview.
        const url = new URL(window.location.href);
        if (request.signal.aborted || url.searchParams.toString() !== query) return;
        url.searchParams.delete("meeting");
        if (roomId === expectedId) url.searchParams.delete("room");
        window.history.replaceState(null, "", url);
      });
    return () => request.abort();
  }, [local, token, query, blocked, host]);
  async function enter(stream: MediaStream, title: string, record: boolean, mirrorPreview: boolean, intent: Intent) {
    if (!client || !connected || host?.roomId)
      throw new Error("会议服务尚未连接，请稍后重试。");
    beforeJoin?.();
    const gen = generation.current;
    const meeting = await joinMeeting(token, intent.roomId, {
      mode: intent.mode,
      title,
      expectedId: intent.expectedId,
      ...(intent.planId && { planId: intent.planId }),
      ...(!intent.expectedId && { createOnly: true }),
      record,
    }).catch((e: unknown) => {
      if (e instanceof ApiError && e.reasonCode === MEETING_PLAN_CONFLICT)
        throw new Error("会议状态已变化，请返回日程刷新后选择正在进行的会议。");
      if (e instanceof ApiError && intent.planId && (e.reasonCode === MEETING_PLAN_PAST || e.reasonCode === "ROOM_NOT_FOUND"))
        throw new Error("会议预约已过期、已取消或不可访问，请返回日程刷新。");
      if (e instanceof ApiError && e.reasonCode === MEETING_ALREADY_JOINED)
        throw new Error("会议中已有该账号，请从原设备离会后重试。");
      throw e;
    });
    const attached = gen === generation.current && meeting.meeting && host?.attach({
      token,
      Window: MeetingWindow,
      create(finished) {
        // Hold our own lease before the entry page can unmount. The shared
        // transport and room subscription outlive both agenda and chat.
        const lease = acquireWorkspaceYjsClient(token);
        const unsubscribe = lease.client.subscribeRoom(meeting.roomId);
        const release = () => { unsubscribe(); lease.release(); };
        try {
          const call = new MeetingCall(token, selfId, lease.client, meeting, stream, record, finished);
          return { call, client: lease.client, release, mirror: mirrorPreview };
        } catch (error) {
          release();
          throw error;
        }
      },
    });
    if (!attached) {
      stream.getTracks().forEach((t) => t.stop());
      const seat = meeting.participants.find((participant) => participant.userId === selfId);
      if (meeting.meeting && seat)
        await leaveMeeting(token, meeting.roomId, meeting.huddleId, undefined, seat.joinedAt);
      throw new Error("会议已变化，请重新选择会议。");
    }
    setIntent(undefined);
  }
  return (
    <MeetingTaskProvider key={selfId}>
      <React.Suspense fallback={null}>
        <MeetingLinks onChange={setQuery} />
      </React.Suspense>
      {spatial && (
        <Modal title="加入 3D 会议" close={() => !joiningSpatial && setSpatial(undefined)}>
          <p className="mp-copy">{spatial.title}</p>
          <footer>
            <button className="mp-primary" disabled={joiningSpatial} onClick={async () => {
              setJoiningSpatial(true);
              try {
                await joinSpatial(spatial);
              } catch {
                setMessage("未能加入，请确认会议仍在进行且网络连接正常。");
              } finally {
                setSpatial(undefined);
                setJoiningSpatial(false);
              }
            }}>加入会议</button>
          </footer>
        </Modal>
      )}
      {needsCloud && (
        <Dialog open onOpenChange={setNeedsCloud}>
          <DialogContent>
            <DialogTitle>在团队空间开会</DialogTitle>
            <DialogDescription>
              多人会议需要团队账号。请切换到云端后发起会议。本地对话不会随会议发送。
            </DialogDescription>
            <EditionSwitch />
          </DialogContent>
        </Dialog>
      )}
      {message && (
        <Modal title="会议提示" close={() => setMessage("")}>
          <div className="mp-copy">{typeof message === "string" ? message : "会议已结束，你可以查看会后报告。"}</div>
          <footer>
            <button className={typeof message === "string" ? "mp-primary" : "mp-secondary"} onClick={() => setMessage("")}>
              {typeof message === "string" ? "知道了" : "返回会话"}
            </button>
            {typeof message !== "string" && (
              <button className="mp-primary" onClick={() => {
                setReport(message.endedMeeting);
                setMessage("");
              }}>查看会议报告</button>
            )}
          </footer>
        </Modal>
      )}
      {intent && (
        <Lobby
          key={intent.expectedId ?? intent.planId ?? intent.roomId}
          name={name}
          intent={intent}
          quickDirectory={quickDirectory}
          ready={!!client && connected}
          join={enter}
          close={() => setIntent(undefined)}
        />
      )}
      {history && !report && (
        <History token={token} roomId={history} open={setReport} close={() => setHistory("")} />
      )}
      {report && (
        <Report
          key={report}
          selfId={selfId}
          token={token}
          id={report}
          close={() => {
            setHistory("");
            setReport("");
          }}
          shared={onShared}
        />
      )}
    </MeetingTaskProvider>
  );
});


// Pass this view to the root provider only when a call actually starts.
// The shared socket remains the authority for connectivity after navigation.
function MeetingWindow({ selfId, token, live, outcome, mini, minimize, close, shared }: MeetingWindowProps) {
  const client = live?.client;
  const subscribe = React.useCallback((notify: () => void) => client?.onState(notify) ?? (() => {}), [client]);
  const connected = React.useSyncExternalStore(subscribe, () => client?.connectionState === "connected");
  if (live) {
    return <Stage mirror={live.mirror} client={live.client} abandon={close} call={live.call}
      token={token} connected={connected} mini={mini} minimize={minimize} />;
  }
  if (outcome?.report) {
    return <Report selfId={selfId} token={token} id={outcome.report} close={close} shared={shared} />;
  }
  return (
    <Modal title="会议提示" close={close}>
      <p className="mp-copy">{outcome?.reason}</p>
      <footer><button className="mp-primary" onClick={close}>知道了</button></footer>
    </Modal>
  );
}
