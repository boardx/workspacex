"use client";

import * as React from "react";
import {
  ChevronDown,
  Copy,
  FlipHorizontal2,
  LockKeyhole,
  Mic,
  MicOff,
  Speech,
  Video as Camera,
  VideoOff,
  Volume2,
  Users,
} from "lucide-react";
import { playNotificationChime } from "@/lib/workspace-messaging/audio-cues";
import { mediaCaptureError } from "@/lib/workspace-messaging/meeting-device-error";
import { cameraConstraints, captureMeetingTrack, type CameraQuality } from "@/lib/workspace-messaging/meeting-capture";
import type { HuddleSession } from "@/lib/workspace-messaging/meeting-api";
import { RoomSelect } from "./center/room-select";
import { clock, dateKey, type Room } from "./center/schedule";
import { meetingCode } from "./meeting-code";
import { DeviceChooser, Modal, Video } from "./common";
import { MicrophoneMeter } from "./microphone-meter";

export type QuickDirectory = { rooms: Room[]; active: HuddleSession[] };

export interface Intent {
  /** Empty only for a new, independent meeting before the server assigns its room. */
  roomId: string;
  name: string;
  mode: "video" | "audio";
  expectedId?: string;
  planId?: string;
  roomName?: string;
  codeId?: string;
  count?: number;
}

export function Lobby({
  intent: source,
  quickDirectory,
  name,
  ready,
  join,
  close,
}: {
  intent: Intent;
  quickDirectory?: QuickDirectory;
  name: string;
  ready: boolean;
  join: (stream: MediaStream, title: string, record: boolean, mirror: boolean, intent: Intent) => Promise<void>;
  close: () => void;
}) {
  const id = React.useId();
  const quick = !source.roomId;
  const [quickMode, setMode] = React.useState(source.mode);
  const [invite, setInvite] = React.useState(false);
  const [selection, select] = React.useState<{ roomId: string; sessionId?: string }>();
  const rooms = quickDirectory?.rooms ?? [];
  const room = rooms.find((item) => item.roomId === selection?.roomId);
  const session = (roomId: string) => quickDirectory?.active.find((h) => h.active && h.roomId === roomId);
  const active = room && session(room.roomId);
  // Never turn a stale join into a new broadcast, or silently switch to a replacement meeting.
  const stale = !!selection && (!room || selection.sessionId !== active?.huddleId);
  const occupied = !!active && !active.meeting;
  const live = !stale && active?.meeting ? active : undefined;
  const intent: Intent = !quick ? source : {
    roomId: room?.roomId ?? "",
    roomName: room?.name,
    name: live?.title ?? source.name,
    mode: live ? (live.mode === "audio" ? "audio" : "video") : quickMode,
    expectedId: live?.huddleId,
    codeId: live?.planId,
    count: live?.participants.length,
  };
  const mode = intent.mode === "video" ? "视频会议" : "语音会议";
  const readOnly = !!(intent.expectedId || intent.planId);
  const codeId = intent.roomId === intent.expectedId ? undefined : intent.codeId ?? intent.planId ?? intent.expectedId;
  const [stamp] = React.useState(() => {
    const now = new Date();
    return dateKey(now) + " " + clock(now) + ":" + String(now.getSeconds()).padStart(2, "0");
  });
  const defaultTitle = quick ? mode + " " + stamp : (intent.name + " · " + mode).slice(0, 160);
  const [draft, setTitle] = React.useState<string>();
  const title = readOnly ? intent.name : draft ?? defaultTitle;
  const resolvedTitle = title.trim() || (quick && !readOnly ? defaultTitle : "");
  const [record, setRecord] = React.useState(false);
  const [mirror, setMirror] = React.useState(true);
  const [quality, setQuality] = React.useState<CameraQuality>("hd");
  const [adjusting, setAdjusting] = React.useState(false);
  const [copyStatus, setCopyStatus] = React.useState("");
  const [tested, setTested] = React.useState(false);
  const [stream, setStream] = React.useState<MediaStream>();
  const [error, setError] = React.useState("");
  const [deviceErrors, setDeviceErrors] = React.useState({ audio: "", video: "" });
  const [busy, setBusy] = React.useState(false);
  const [device, setDevice] = React.useState<"audioinput" | "videoinput">();
  const tracks = React.useRef(new Map<string, MediaStreamTrack>());
  const mounted = React.useRef(false);
  const [pending, setPending] = React.useState({ audio: false, video: false });
  const requests = React.useRef({ audio: 0, video: 0 });
  React.useEffect(() => {
    mounted.current = true;
    const current = tracks.current;
    const versions = requests.current;
    return () => {
      mounted.current = false;
      ++versions.audio;
      ++versions.video;
      current.forEach((t) => t.stop());
      current.clear();
    };
  }, []);
  const cancelRequest = (kind: "audio" | "video") => {
    ++requests.current[kind];
    setPending((previous) => ({ ...previous, [kind]: false }));
  };
  const toggle = async (kind: "audio" | "video", id?: string) => {
    if (pending[kind]) return;
    const request = ++requests.current[kind];
    setError("");
    setDeviceErrors((previous) => ({ ...previous, [kind]: "" }));
    const current = tracks.current;
    const prev = current.get(kind);
    if (prev && !id) {
      prev.stop();
      current.delete(kind);
      setStream(new MediaStream([...current.values()]));
      return;
    }
    setPending((previous) => ({ ...previous, [kind]: true }));
    try {
      const track = await captureMeetingTrack(kind, id, quality);
      if (!mounted.current || request !== requests.current[kind]) {
        track.stop();
        return;
      }
      prev?.stop();
      setDeviceErrors((previous) => ({ ...previous, [kind]: "" }));
      current.set(kind, track);
      if (quick && kind === "video") setMode("video");
      track.onended = () => {
        if (current.get(kind) !== track || !mounted.current) return;
        current.delete(kind);
        setStream(new MediaStream([...current.values()]));
        setDeviceErrors((previous) => ({
          ...previous,
          [kind]: (kind === "audio" ? "麦克风" : "摄像头") + "已断开，请重新连接。",
        }));
      };
      setStream(new MediaStream([...current.values()]));
    } catch (reason) {
      if (!mounted.current || request !== requests.current[kind]) return;
      setDeviceErrors((previous) => ({ ...previous, [kind]: mediaCaptureError(kind, reason) }));
      if (id) throw reason;
    } finally {
      if (mounted.current && request === requests.current[kind]) {
        setPending((previous) => ({ ...previous, [kind]: false }));
      }
    }
  };
  const mic = stream?.getAudioTracks()[0];
  const cam = stream?.getVideoTracks()[0];
  const chosenTrack = device === "audioinput" ? mic : cam;
  const invalid = !resolvedTitle;
  const requesting = pending.audio || pending.video;
  const changeQuality = async (next: CameraQuality) => {
    if (!cam || adjusting || next === quality) return;
    setAdjusting(true);
    setDeviceErrors((previous) => ({ ...previous, video: "" }));
    try {
      await cam.applyConstraints({ ...cam.getConstraints(), ...cameraConstraints(next) });
      if (tracks.current.get("video") === cam) setQuality(next);
    } catch {
      if (tracks.current.get("video") === cam) {
        setDeviceErrors((previous) => ({ ...previous, video: "当前摄像头无法调整画质，已保留原设置。" }));
      }
    } finally {
      setAdjusting(false);
    }
  };
  const copyCode = async () => {
    if (!codeId) return;
    try {
      await navigator.clipboard.writeText(meetingCode(codeId).replaceAll(" ", ""));
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("请手动复制");
    }
  };
  const blocked = busy || !ready || invalid || requesting || adjusting || occupied || stale;
  const enter = async () => {
    if (blocked) return;
    if (typeof RTCPeerConnection === "undefined") {
      setError("当前环境不支持音视频会议，请使用支持 WebRTC 的浏览器。");
      return;
    }
    setBusy(true);
    setError("");
    let copy: MediaStream | undefined;
    try {
      copy = stream?.clone() ?? new MediaStream();
      await join(copy, resolvedTitle, record, mirror, intent);
    } catch (reason) {
      copy?.getTracks().forEach((t) => t.stop());
      setBusy(false);
      setError(
        reason instanceof Error && reason.message.startsWith("会议")
          ? reason.message
          : !intent.roomId
            ? "未能开始会议，请检查网络后重试。"
            : "入会失败，请确认会议仍在进行且你有访问权限。",
      );
    }
  };
  return (
    <Modal
      title={intent.expectedId ? "入会预览" : intent.planId ? "开始预约会议" : quick ? "快速会议" : "发起" + mode}
      close={() => !busy && close()}
      wide
    >
      <div className="mp-lobby-body" data-testid="meeting-lobby">
        <div>
          <div className="mp-preview">
            {cam && stream ? (
              <Video stream={stream} mirror={mirror} />
            ) : (
              <div className="mp-off-preview">
                <span className="mp-initial">{name.slice(0, 2)}</span>
                <span>{pending.video ? "等待摄像头授权…" : "摄像头已关闭"}</span>
              </div>
            )}
            <span className="mp-self">{name}（我）</span>
            {cam && (
              <button
                type="button"
                className="mp-mirror"
                title="仅镜像自己看到的摄像头画面，不影响其他人或屏幕共享"
                aria-pressed={mirror}
                onClick={() => setMirror((v) => !v)}
              >
                <FlipHorizontal2 size={15} /> 镜像预览
              </button>
            )}
            <div className="mp-device-row">
              <button
                data-testid="lobby-mic"
                disabled={busy || pending.audio}
                aria-label="麦克风"
                title={mic ? "关闭麦克风" : "打开麦克风"}
                aria-pressed={!!mic}
                aria-describedby={deviceErrors.audio ? id + "-audio" : undefined}
                onClick={() => void toggle("audio")}
              >
                {mic ? <Mic /> : <MicOff />}
              </button>
              <button
                data-testid="lobby-cam"
                disabled={busy || pending.video || adjusting}
                aria-label="摄像头"
                title={cam ? "关闭摄像头" : "打开摄像头"}
                aria-pressed={!!cam}
                aria-describedby={deviceErrors.video ? id + "-video" : undefined}
                onClick={() => void toggle("video")}
              >
                {cam ? <Camera /> : <VideoOff />}
              </button>
            </div>
          </div>
          <div className="mp-device-caption">
            <button
              disabled={busy || pending.audio}
              aria-haspopup="dialog"
              title={mic?.label}
              aria-label={"选择麦克风，" + (mic ? "已开启 " + mic.label : "已关闭")}
              onClick={() => setDevice("audioinput")}
            >
              <span>{mic ? mic.label || "麦克风已开" : "选择麦克风 · 已关"}</span> <ChevronDown size={13} />
            </button>
            <button
              disabled={busy || pending.video || adjusting}
              aria-haspopup="dialog"
              title={cam?.label}
              aria-label={"选择摄像头，" + (cam ? "已开启 " + cam.label : "已关闭")}
              onClick={() => setDevice("videoinput")}
            >
              <span>{cam ? cam.label || "摄像头已开" : "选择摄像头 · 已关"}</span> <ChevronDown size={13} />
            </button>
          </div>
          {requesting && (
            <div className="mp-permission" role="status">
              <span>等待浏览器授权，可跳过后在会中开启。</span>
              <button data-testid="lobby-skip-request" onClick={() => {
                if (pending.audio) cancelRequest("audio");
                if (pending.video) cancelRequest("video");
              }}>跳过等待</button>
            </div>
          )}
          {mic && <MicrophoneMeter track={mic} />}
          {(["audio", "video"] as const).map((kind) => deviceErrors[kind] && (
            <p key={kind} className="mp-warning" role="alert" id={id + "-" + kind}>
              {deviceErrors[kind]}{" "}
              {!(kind === "audio" ? mic : cam) && (
                <button disabled={busy || pending[kind]} onClick={() => void toggle(kind)}>
                  重试{kind === "audio" ? "麦克风" : "摄像头"}
                </button>
              )}
            </p>
          ))}
          <div className="mp-privacy">
            <p>入会前仅本机预览，不向其他人发送声音或画面。</p>
            <button disabled={busy} onClick={() => {
              playNotificationChime("system");
              setTested(true);
            }}>
              <Volume2 size={14} />测试扬声器
            </button>
          </div>
          {tested && <p className="mp-audio-help" role="status">听不到提示音？请检查系统声音输出和音量。</p>}
        </div>
        <div className="mp-settings">
          {quick && !readOnly && (
            <div className="mp-quick-mode" role="group" aria-label="会议形式">
              {(["video", "audio"] as const).map((kind) => (
                <button
                  type="button"
                  key={kind}
                  disabled={busy || adjusting || pending.video}
                  data-testid={"quick-" + kind}
                  aria-pressed={quickMode === kind}
                  onClick={() => {
                    setMode(kind);
                    if (kind === "audio" && cam) void toggle("video");
                  }}
                >
                  {kind === "video" ? "视频会议" : "语音会议"}
                </button>
              ))}
            </div>
          )}
          <label>
            会议主题{readOnly ? "（只读）" : !quick && "（必填）"}
            {!readOnly && <span className="mp-title-count">
              {quick && draft === undefined ? "会中可改名" : title.length + "/160"}
            </span>}
            <textarea
              aria-label="会议主题"
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, " "))}
              rows={quick && !readOnly ? 1 : 2}
              placeholder={quick ? defaultTitle : undefined}
              maxLength={160}
              required={!readOnly && !quick}
              aria-invalid={invalid}
              aria-describedby={invalid ? id + "-title" : undefined}
              readOnly={readOnly}
              disabled={busy}
            />
          </label>
          {invalid && <span role="alert" className="mp-warning" id={id + "-title"}>请输入会议主题，不能只填空格。</span>}
          {codeId && (
            <div className="mp-code-copy">
              <p data-testid="lobby-meeting-code" className="mp-meeting-code">会议号　{meetingCode(codeId)}</p>
              <button data-testid="lobby-code-copy" aria-label="复制会议号" onClick={() => void copyCode()}>
                <Copy size={14} /> <span aria-live="polite">{copyStatus || "复制"}</span>
              </button>
            </div>
          )}
          {quick && (rooms.length > 0 || invite) && (
            <div className="mp-quick-invite">
              <button
                type="button"
                data-testid="quick-invite"
                aria-expanded={invite}
                disabled={busy}
                onClick={() => {
                  setInvite(!invite);
                  select(undefined);
                  setCopyStatus("");
                  setError("");
                }}
              >
                <Users size={16} />
                {invite ? "取消关联" : "关联团队会话（可选）"}
                <ChevronDown size={14} />
              </button>
              {invite && (
                <fieldset disabled={busy}>
                  <RoomSelect
                    id="quick-room"
                    rooms={rooms}
                    value={selection?.roomId ?? ""}
                    optional
                    change={(roomId) => {
                      select(roomId ? { roomId, sessionId: session(roomId)?.huddleId } : undefined);
                      setCopyStatus("");
                      setError("");
                    }}
                  />
                  {stale ? (
                    <p role="alert">会话已变化，请重新选择或取消关联。</p>
                  ) : occupied ? (
                    <p role="alert">该会话正在通话中，请选择其他会话或取消关联。</p>
                  ) : live ? (
                    <p role="status">该会话已有会议，{intent.count} 人正在参会。</p>
                  ) : room && (
                    <p role="status">开始后将通知「{room.name}」的其他成员。</p>
                  )}
                </fieldset>
              )}
            </div>
          )}
          {!quick && (
            <div className="mp-setting-line mp-invited">
              <Users size={17} />
              <div>{intent.expectedId ? (intent.count ? intent.count + " 人正在会议中" : "会议进行中") : "开始后通知会话成员"}
                {intent.roomName && <p>{intent.roomName}</p>}
              </div>
            </div>
          )}
          {!quick && intent.mode === "audio" && <p>关闭摄像头也可听会并观看他人视频，入会后可自行开镜。</p>}
          {cam && (
            <label className="mp-setting-line mp-quality">
              <Camera size={18} /> 摄像头画质
              <select data-testid="lobby-video-quality" value={quality}
                disabled={busy || adjusting || pending.video}
                onChange={(e) => void changeQuality(e.target.value === "hd" ? "hd" : "economy")}>
                <option value="hd">优先高清 · 720p</option>
                <option value="economy">节省流量 · 360p</option>
              </select>
            </label>
          )}
          <div className="mp-setting-line">
            <Speech size={18} />
            转录我的发言
            <button
              role="switch"
              data-testid="lobby-record"
              aria-label="转录我的发言"
              aria-checked={record}
              className="mp-switch"
              disabled={busy}
              onClick={() => setRecord((v) => !v)}
            >
              <span />
            </button>
          </div>
          <p>仅在开麦时识别你的发言。云端识别会使用账户额度。参会人可查看并导出逐字稿和报告。</p>
        </div>
      </div>
      {(!ready || error) && (
        <div className="mp-status" role="alert">
          {error || "正在连接会议服务，请检查网络连接…"}
        </div>
      )}
      <footer>
        <span aria-live="polite">
          <LockKeyhole size={14} />
          {!mic && !cam ? "静音且关闭视频入会，会中可开启"
            : (mic ? "开麦" : "静音") + " · " + (cam ? "开启视频" : "关闭视频") + "入会"}
          {record && (mic ? " · 转录已开启" : " · 开麦后转录")}
        </span>
        <button disabled={busy} onClick={close} className="mp-secondary">
          取消
        </button>
        <button
          className="mp-primary"
          data-testid="join-meeting"
          disabled={blocked}
          onClick={() => void enter()}
        >
          {busy ? "正在加入…" : requesting ? "等待设备授权…" : adjusting ? "调整画质中…" : intent.expectedId ? "加入会议" : quick ? "确定开会" : "开始会议"}
        </button>
      </footer>
      {device && (
        <DeviceChooser
          kind={device}
          enabled={!!chosenTrack}
          activeId={chosenTrack?.getSettings().deviceId}
          close={() => {
            cancelRequest(device === "audioinput" ? "audio" : "video");
            setDevice(undefined);
          }}
          change={(id) => toggle(device === "audioinput" ? "audio" : "video", id)}
        />
      )}
    </Modal>
  );
}
