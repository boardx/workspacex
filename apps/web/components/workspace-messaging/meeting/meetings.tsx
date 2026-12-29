"use client";
import * as React from "react";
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
import { MEETING_ALREADY_JOINED } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { listActiveHuddles } from "@/lib/workspace-messaging/api";
import { joinMeeting, leaveMeeting, type HuddleSession } from "@/lib/workspace-messaging/meeting-api";
import { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { Modal } from "./common";
import { Lobby, type Intent } from "./lobby";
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
                ? "发起会议"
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
              {zh ? "视频会议" : "Video meeting"}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="start-audio" onSelect={() => start("audio")}>
              <Phone size={16} />
              {zh ? "语音会议" : "Audio meeting"}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="room-start-3d-huddle" onSelect={() => start("3d")}>
              <Box size={16} />
              {zh ? "3D 会议" : "3D meeting"}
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
}
interface Props {
  token: string;
  selfId: string;
  name: string;
  local: boolean;
  client: WorkspaceYjsClient | null;
  connected: boolean;
  onRoom: (room: string | null) => void;
  onShared: (room: string) => void;
  beforeJoin: () => void;
  blocked: boolean;
}
export const Meetings = React.forwardRef<MeetingControls, Props>(function Meetings(
  { token, selfId, name, local, client, connected, onRoom, onShared, beforeJoin, blocked },
  ref,
) {
  const [intent, setIntent] = React.useState<Intent>();
  const [history, setHistory] = React.useState("");
  const [report, setReport] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [needsCloud, setNeedsCloud] = React.useState(false);
  const [mini, minimize] = React.useState(false);
  const [call, setCall] = React.useState<MeetingCall>();
  const current = React.useRef<MeetingCall>();
  const generation = React.useRef(0);
  const onRoomRef = React.useRef(onRoom);
  onRoomRef.current = onRoom;
  const abandon = React.useCallback(() => {
    generation.current++;
    const live = current.current;
    current.current = undefined;
    if (!live) return;
    live.abandon();
    setCall(undefined);
    minimize(false);
    onRoomRef.current(null);
  }, []);
  React.useEffect(() => {
    window.addEventListener("pagehide", abandon);
    return () => {
      window.removeEventListener("pagehide", abandon);
      abandon();
    };
  }, [abandon, local, token, client]);
  const open = (next: Intent) => {
    if (current.current) {
      minimize(false);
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
    resume: () => minimize(false),
    history: (room) => {
      if (local || room.startsWith("local-")) setNeedsCloud(true);
      else setHistory(room);
    },
  }));
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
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
    let ignore = false;
    void listActiveHuddles(token)
      .then(({ items }) => {
        if (ignore) return;
        const meeting = items.find((m) => m.roomId === roomId && m.huddleId === expectedId && m.meeting);
        if (!meeting) {
          setMessage("会议已结束或你没有此会话的访问权限。");
          return;
        }
        setIntent({
          roomId,
          expectedId: meeting.huddleId,
          mode: meeting.mode === "audio" ? "audio" : "video",
          name: meeting.title,
          count: meeting.participants.length,
        });
      })
      .catch(() => {
        if (!ignore) setMessage("无法读取邀请，请检查网络并重新打开链接。");
      });
    return () => {
      ignore = true;
    };
  }, [local, token]);
  async function enter(stream: MediaStream, title: string, record: boolean) {
    if (!client || !intent || !connected || current.current)
      throw new Error("会议服务尚未连接，请稍后重试。");
    beforeJoin();
    const gen = generation.current;
    const meeting = await joinMeeting(token, intent.roomId, {
      mode: intent.mode,
      title,
      expectedId: intent.expectedId,
      record,
    }).catch((e: unknown) => {
      if (e instanceof ApiError && e.reasonCode === MEETING_ALREADY_JOINED)
        throw new Error("会议中已有该账号，请从原设备离会后重试。");
      throw e;
    });
    if (gen !== generation.current || !meeting.meeting) {
      stream.getTracks().forEach((t) => t.stop());
      if (meeting.meeting) await leaveMeeting(token, intent.roomId, meeting.huddleId);
      throw new Error("会议已变化，请重新选择会议。");
    }
    const instance = new MeetingCall(token, selfId, client, meeting, stream, record, (id, reason) => {
      if (gen !== generation.current) return;
      current.current = undefined;
      setCall(undefined);
      onRoom(null);
      minimize(false);
      if (reason) setMessage(reason);
      if (id) setReport(id);
    });
    current.current = instance;
    setCall(instance);
    minimize(false);
    onRoom(intent.roomId);
    setIntent(undefined);
  }
  return (
    <>
      {needsCloud && (
        <Dialog open onOpenChange={setNeedsCloud}>
          <DialogContent>
            <DialogTitle>在团队空间开会</DialogTitle>
            <DialogDescription>
              多人会议需要团队账号。请切换到云端，在团队频道或同事会话中发起会议。本地对话不会随会议发送。
            </DialogDescription>
            <EditionSwitch />
          </DialogContent>
        </Dialog>
      )}
      {message && (
        <Modal title="会议提示" close={() => setMessage("")}>
          <div className="mp-copy">{message}</div>
          <footer>
            <button className="mp-primary" onClick={() => setMessage("")}>
              知道了
            </button>
          </footer>
        </Modal>
      )}
      {intent && (
        <Lobby
          name={name}
          intent={intent}
          ready={!!client && connected}
          join={enter}
          close={() => setIntent(undefined)}
        />
      )}
      {call && client && (
        <Stage
          client={client}
          abandon={abandon}
          call={call}
          token={token}
          connected={connected}
          mini={mini}
          minimize={minimize}
        />
      )}
      {history && !report && (
        <History token={token} roomId={history} open={setReport} close={() => setHistory("")} />
      )}
      {report && (
        <Report
          token={token}
          id={report}
          close={() => {
            setHistory("");
            setReport("");
          }}
          shared={onShared}
        />
      )}
    </>
  );
});
