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
import { MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import { acquireWorkspaceYjsClient, WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { listActiveHuddles } from "@/lib/workspace-messaging/api";
import { joinMeeting, leaveMeeting, listMeetings, previewInstantMeeting, type HuddleSession } from "@/lib/workspace-messaging/meeting-api";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { useMeetingSession, type MeetingWindowProps } from "./meeting-session";
import { MeetingTaskProvider } from "./meeting-task-provider";
import { isMeetingId, isMeetingPreview, readTicket } from "./meeting-link";
import { InvitationProblem, type InviteFailure } from "./invitation-problem";
import { Modal } from "./common";
import { Lobby, type Intent, type JoinIntent } from "./lobby";
import { joinGuestMeeting, previewGuest } from "./guest-pass";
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
  beforeJoin?: () => void;
  blocked: boolean;
}

// A local membership can add access to the original conversation. Otherwise
// resolve only the meeting UUID. Never select a room supplied by a guest link.
async function findInvitation(
  token: string, id: string, roomId: string | null, ticket: boolean, signal: AbortSignal,
) {
  const canPreview = isMeetingId(id) && (!roomId || isMeetingId(roomId));
  if (roomId !== id) {
    try {
      const { items } = await listActiveHuddles(token, signal);
      const local = items.find((m) => m.active && m.huddleId === id && (!ticket || m.meeting));
      if (local) return !roomId || local.standalone || local.roomId === roomId ? local : undefined;
    } catch (error) {
      if (signal.aborted || !canPreview || (error instanceof ApiError && error.status === 401)) throw error;
    }
  }
  if (!canPreview || signal.aborted) return;
  try {
    const preview = await previewInstantMeeting(token, id, signal);
    if (preview.huddleId === id && isMeetingPreview(preview)) return preview;
  } catch (error) {
    if (!(error instanceof ApiError && (error.status === 404 || error.reasonCode === "ROOM_NOT_FOUND"))) throw error;
  }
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
  { token, selfId, name, local, client, connected, onShared, beforeJoin, blocked, selectLinkedRoom, joinSpatial },
  ref,
) {
  const [intent, setIntent] = React.useState<Intent>();
  const [problem, setProblem] = React.useState<InviteFailure>();
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const [query, setQuery] = React.useState("");
  const [spatial, setSpatial] = React.useState<HuddleSession>();
  const [joiningSpatial, setJoiningSpatial] = React.useState(false);
  const [history, setHistory] = React.useState("");
  const [report, setReport] = React.useState("");
  const [message, setMessage] = React.useState<string | { endedMeeting: string }>("");
  const [needsCloud, setNeedsCloud] = React.useState(false);
  const host = useMeetingSession();
  const generation = React.useRef(0);
  React.useEffect(() => {
    const invalidate = () => { generation.current++; };
    window.addEventListener("pagehide", invalidate);
    return () => {
      invalidate();
      window.removeEventListener("pagehide", invalidate);
    };
  }, [local, token, client]);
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
  const consume = React.useCallback((keepRoom = false) => {
    const url = new URL(window.location.href);
    if (url.searchParams.toString() !== query) return;
    if (!keepRoom) url.searchParams.delete("room");
    url.searchParams.delete("meeting");
    url.searchParams.delete("invite");
    window.history.replaceState(null, "", url);
  }, [query]);
  const link = new URLSearchParams(query);
  const linkedRoom = link.has("invite") || link.has("meeting") ? null : link.get("room");
  React.useEffect(() => {
    if (linkedRoom) selectLinkedRoom?.(linkedRoom);
  }, [linkedRoom, selectLinkedRoom]);
  React.useEffect(() => {
    const params = new URLSearchParams(query);
    const ticket = readTicket(params.get("invite") ?? "");
    const reportId = params.get("report");
    const expectedId = ticket?.id ?? params.get("meeting");
    const roomId = ticket ? (ticket.standalone ? ticket.id : null) : params.get("room")?.replace(/\\$/, "");
    if (!params.has("invite") && !expectedId && !reportId) return;
    if ((params.has("invite") && (!ticket || params.has("meeting") || params.has("room") || reportId)) ||
        ["invite", "meeting", "room"].some((key) => params.getAll(key).length > 1)) {
      setProblem("invalid");
      return;
    }
    if (!ticket && (!roomId || (!expectedId && !reportId))) return;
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
    setProblem(undefined);
    if (!expectedId) return;
    void findInvitation(token, expectedId, roomId ?? null, !!ticket, request.signal)
      .then(async (meeting) => {
        if (request.signal.aborted || host?.roomId) return;
        if (!meeting) {
          // Only an attendee's own history can confirm that a meeting ended.
          let ended = false;
          try {
            const past = await listMeetings(token, undefined, request.signal);
            ended = past.some((m) =>
              (!roomId || m.roomId === roomId || m.standalone) && m.huddleId === expectedId && !!(m.endedAt || m.interrupted),
            );
          } catch {
            // Missing access and inaccessible history must not disclose meeting details.
          }
          if (request.signal.aborted || host?.roomId) return;
          if (ended && expectedId) {
            consume();
            setMessage({ endedMeeting: expectedId });
          } else setProblem("access");
          return;
        }
        consume(!meeting.standalone);
        if (!meeting.standalone) selectLinkedRoom?.(meeting.roomId);
        if (!meeting.meeting) {
          setSpatial(meeting);
          return;
        }
        setIntent({
          roomId: meeting.roomId,
          expectedId: meeting.huddleId,
          codeId: meeting.planId ?? meeting.huddleId,
          passwordRequired: meeting.passwordRequired,
          avatarV2: meeting.avatarV2,
          distributedVoice: meeting.distributedVoice,
          roomName: meeting.roomName,
          mode: meeting.mode === "audio" ? "audio" : "video",
          name: meeting.title,
          count: meeting.participants.length || undefined,
        });
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        const status = error instanceof ApiError ? error.status : 0;
        setProblem(status === 401 ? "login" : status === 403 || status === 404 ? "access" :
          status === 400 ? "invalid" : "network");
      });
    return () => request.abort();
  }, [local, token, query, blocked, host, attempt, consume, selectLinkedRoom]);
  async function enter(stream: MediaStream, title: string, record: boolean, mirrorPreview: boolean, intent: JoinIntent, camera?: MeetingCamera) {
    if (!client || !connected || host?.roomId)
      throw new Error("会议服务尚未连接，请稍后重试。");
    beforeJoin?.();
    const gen = generation.current;
    const preview = intent.asGuest && intent.expectedId ? await previewGuest({ previewId: intent.expectedId }) : undefined;
    if (intent.asGuest && (!preview?.pass || gen !== generation.current))
      throw new Error("会议已变化，请重新打开邀请。");
    const guest = preview?.pass;
    const seatToken = guest?.token ?? token;
    const seatId = guest?.userId ?? selfId;
    const meeting = guest ? await joinGuestMeeting(guest, intent) : await joinMeeting(token, intent.roomId, {
      mode: intent.mode,
      ...(intent.distributedVoice && { distributedVoice: true }),
      ...(intent.avatarV2 && { avatarV2: true }),
      meetingDisplayName: intent.meetingDisplayName,
      ...(intent.password && { password: intent.password }),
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
      throw e;
    });
    const matches = !!meeting.distributedVoice === !!intent.distributedVoice &&
      (!intent.distributedVoice || meeting.mode === intent.mode) && !!meeting.avatarV2 === !!intent.avatarV2 &&
      (!guest || (isMeetingPreview(meeting) && guest.meeting.huddleId === meeting.huddleId));
    const attached = gen === generation.current && meeting.meeting && matches && host?.attach({
      token,
      Window: MeetingWindow,
      create(finished) {
        // The meeting has a seat-scoped connection independent of chat.
        // A room subscription belongs solely to the message timeline.
        const lease = acquireWorkspaceYjsClient(seatToken);
        const { release } = lease;
        try {
          if (guest) {
            const devices: [camera?: MeetingCamera, preset?: string, voiceDesk?: boolean] =
              intent.distributedVoice ? [undefined, undefined, intent.voiceDesk] : intent.avatarV2 ? [undefined, intent.avatarPreset] : [];
            const call = new MeetingCall(guest.token, guest.userId, lease.client, meeting, stream, false,
              (report, reason) => finished(undefined, report ? "会议已结束。" : reason), ...devices);
            return { guestToken: guest.token, call, client: lease.client, release, mirror: mirrorPreview };
          }
          const call = new MeetingCall(token, selfId, lease.client, meeting, stream, record, finished, camera, intent.avatarPreset, intent.voiceDesk);
          const reconnect = (nextToken: string, linkedRoomId?: string) => {
            // The app can reuse a token across organizations. Never reattach
            // a meeting to a cached socket authenticated for an old workspace.
            const fresh = new WorkspaceYjsClient(nextToken);
            fresh.connect();
            call.rebind(nextToken, fresh, linkedRoomId);
            return { client: fresh, release: () => fresh.dispose() };
          };
          return { call, client: lease.client, release, mirror: mirrorPreview, reconnect };
        } catch (error) {
          release();
          throw error;
        }
      },
    });
    if (!attached) {
      stream.getTracks().forEach((t) => t.stop());
      const seat = meeting.participants.find((participant) => participant.userId === seatId);
      if (meeting.meeting && seat)
        await leaveMeeting(seatToken, meeting.roomId, meeting.huddleId, undefined, seat.joinedAt);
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
            <DialogTitle>登录后开会</DialogTitle>
            <DialogDescription>
              请切换到云端并登录后使用会议。本地对话不会随会议发送。
            </DialogDescription>
            <EditionSwitch />
          </DialogContent>
        </Dialog>
      )}
      {problem && (
        <InvitationProblem problem={problem} retry={retry} close={() => {
          setProblem(undefined);
          consume();
        }} />
      )}
      {message && (
        <Modal title="会议提示" close={() => setMessage("")}>
          <div className="mp-copy">{typeof message === "string" ? message : "会议已结束，你可以查看会后报告。"}</div>
          <footer>
            <button className={typeof message === "string" ? "mp-primary" : "mp-secondary"} onClick={() => setMessage("")}>
              {typeof message === "string" ? "知道了" : "关闭"}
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
      guest={!!live.guestToken} token={live.guestToken ?? token} connected={connected} mini={mini} minimize={minimize} />;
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
