"use client";

import * as React from "react";
import { MeetingDisplayName } from "@repo/contracts/workspace-messaging";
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
import { meetingAccess } from "./meeting-link";
import { meetingCode } from "./meeting-code";
import { DeviceChooser, initials, Modal } from "./common";
import { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { MeetingVideo } from "./meeting-video";
import { BackgroundOptions } from "./background-options";
import { MicrophoneMeter } from "./microphone-meter";

export type QuickDirectory = { rooms: Room[]; active: HuddleSession[] };

export interface Intent {
  /** Empty only for a new, independent meeting before the server assigns its room. */
  roomId: string;
  name: string;
  mode: "video" | "audio";
  meetingDisplayName?: string;
  expectedId?: string;
  planId?: string;
  roomName?: string;
  codeId?: string;
  count?: number;
}

export function Lobby({
  intent: source,
  guestLogin,
  quickDirectory,
  name,
  ready,
  join,
  close,
}: {
  intent: Intent;
  guestLogin?: string;
  quickDirectory?: QuickDirectory;
  name: string;
  ready: boolean;
  join: (stream: MediaStream, title: string, record: boolean, mirror: boolean, intent: Intent, camera?: MeetingCamera) => Promise<void>;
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
  const codeId = intent.codeId ?? intent.planId ?? intent.expectedId;
  const [stamp] = React.useState(() => {
    const now = new Date();
    return dateKey(now) + " " + clock(now) + ":" + String(now.getSeconds()).padStart(2, "0");
  });
  // Meeting invitations can leave a private channel or DM. Keep its name out of the default title.
  const defaultTitle = mode + " " + stamp;
  const [draft, setTitle] = React.useState<string>();
  const title = readOnly ? intent.name : draft ?? defaultTitle;
  const resolvedTitle = title.trim() || (quick && !readOnly ? defaultTitle : "");
  const [nameDraft, setNameDraft] = React.useState<string>();
  const customName = nameDraft?.trim();
  const parsedName = customName && customName !== name ? MeetingDisplayName.safeParse(customName) : undefined;
  const invalidName = parsedName?.success === false;
  const previewName = parsedName?.success ? parsedName.data : name;
  const [record, setRecord] = React.useState(false);
  const [mirror, setMirror] = React.useState(true);
  const [quality, setQuality] = React.useState<CameraQuality>("hd");
  const [adjusting, setAdjusting] = React.useState(false);
  const [copyStatus, setCopyStatus] = React.useState("");
  const [tested, setTested] = React.useState(false);
  const [camera] = React.useState(() => new MeetingCamera());
  const video = React.useSyncExternalStore(camera.subscribe, camera.snapshot, camera.snapshot);
  const [mic, setMic] = React.useState<MediaStreamTrack>();
  const [micError, setMicError] = React.useState("");
  const [qualityError, setQualityError] = React.useState("");
  const [error, setError] = React.useState("");
  const deviceErrors = { audio: micError, video: video.error || qualityError };
  const [busy, setBusy] = React.useState(false);
  const [device, setDevice] = React.useState<"audioinput" | "videoinput">();
  const microphone = React.useRef<MediaStreamTrack>();
  const [micPending, setMicPending] = React.useState(false);
  const pending = { audio: micPending, video: !!video.pending };
  const audioRequest = React.useRef(0);
  React.useEffect(() => () => {
    ++audioRequest.current;
    microphone.current?.stop();
    camera.releasePreview();
  }, [camera]);
  const cancelRequest = (kind: "audio" | "video") => {
    if (kind === "video") return camera.cancel();
    ++audioRequest.current;
    setMicPending(false);
  };
  const toggle = async (kind: "audio" | "video", id?: string) => {
    if (pending[kind]) return;
    setError("");
    if (kind === "video") {
      setQualityError("");
      await camera.setCamera(!video.source || !!id, id, quality);
      if (quick && camera.snapshot().source) setMode("video");
      return;
    }
    const request = ++audioRequest.current;
    setMicError("");
    const prev = microphone.current;
    if (prev && !id) {
      prev.stop();
      microphone.current = undefined;
      setMic(undefined);
      return;
    }
    setMicPending(true);
    try {
      const track = await captureMeetingTrack("audio", id);
      if (request !== audioRequest.current) {
        track.stop();
        return;
      }
      prev?.stop();
      setMicError("");
      microphone.current = track;
      track.onended = () => {
        if (microphone.current !== track) return;
        microphone.current = undefined;
        setMic(undefined);
        setMicError("麦克风已断开，请重新连接。");
      };
      setMic(track);
    } catch (reason) {
      if (request !== audioRequest.current) return;
      setMicError(mediaCaptureError("audio", reason));
      if (id) throw reason;
    } finally {
      if (request === audioRequest.current) setMicPending(false);
    }
  };
  const cam = video.source;
  const chosenTrack = device === "audioinput" ? mic : cam;
  const invalid = !resolvedTitle;
  const requesting = pending.audio || pending.video;
  const changeQuality = async (next: CameraQuality) => {
    if (!cam || adjusting || next === quality) return;
    setAdjusting(true);
    setQualityError("");
    try {
      await cam.applyConstraints({ ...cam.getConstraints(), ...cameraConstraints(next) });
      if (camera.snapshot().source === cam) setQuality(next);
    } catch {
      if (camera.snapshot().source === cam) {
        setQualityError("当前摄像头无法调整画质，已保留原设置。");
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
  const blocked = busy || !ready || invalid || invalidName || requesting || adjusting || occupied || stale;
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
      // The live compositor owns its source, so cloning the canvas track alone
      // would freeze on unmount. Hand over the camera only after a successful join.
      copy = mic ? new MediaStream([mic]).clone() : new MediaStream();
      const entry = parsedName?.success ? { ...intent, meetingDisplayName: parsedName.data } : intent;
      if (cam || video.background.kind !== "none") await join(copy, resolvedTitle, record, mirror, entry, camera);
      else await join(copy, resolvedTitle, record, mirror, entry);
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
            {video.track ? (
              <MeetingVideo track={video.track} mirror={mirror} mine share={false} />
            ) : (
              <div className="mp-off-preview">
                <span className="mp-initial">{initials(previewName)}</span>
                <span>{video.pending === "camera" ? "等待摄像头授权…" : "摄像头已关闭"}</span>
              </div>
            )}
            <span className="mp-self">{previewName}（我）</span>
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
          {(micPending || video.pending === "camera") && (
            <div className="mp-permission" role="status">
              <span>等待浏览器授权，可跳过后在会中开启。</span>
              <button data-testid="lobby-skip-request" onClick={() => {
                if (pending.audio) cancelRequest("audio");
                if (video.pending === "camera") cancelRequest("video");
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
          <BackgroundOptions camera={camera} disabled={busy || adjusting} />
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
          <div className="mp-name-field">
            <label htmlFor={id + "-name"}>会议称呼</label>
            {nameDraft !== undefined && nameDraft !== name
              ? <button type="button" disabled={busy} onClick={() => setNameDraft(undefined)}>恢复默认</button>
              : <span>仅本次会议</span>}
            <input
              id={id + "-name"}
              data-testid="meeting-display-name"
              autoComplete="off"
              maxLength={MeetingDisplayName.maxLength ?? undefined}
              value={nameDraft ?? name}
              placeholder={name}
              disabled={busy}
              aria-invalid={invalidName}
              aria-describedby={invalidName ? id + "-name-error" : undefined}
              onChange={(event) => setNameDraft(event.target.value)}
            />
            {invalidName && <span role="alert" className="mp-warning" id={id + "-name-error"}>
              请使用可见文字，或恢复默认称呼。
            </span>}
          </div>
          {quick && !room && <p>{meetingAccess}，不会自动发送邀请。</p>}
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
          {guestLogin ? <div className="mg-identity">
            <strong>以 {previewName} 加入会议</strong>
            <p>访客可参与音视频和屏幕共享。需要转录自己的发言或查看会后报告，请先登录。</p>
            <a href={guestLogin} data-testid="guest-login">登录参会</a>
          </div> : <>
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
          <p>仅在开麦时识别你的发言。云端识别会使用账户额度。登录参会后可查看并导出逐字稿和报告。</p>
          </>}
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
          {busy ? "正在加入…" : video.pending === "background" ? "准备背景中…" : requesting ? "等待设备授权…" : adjusting ? "调整画质中…" : intent.expectedId ? "加入会议" : quick ? "确定开会" : "开始会议"}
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
