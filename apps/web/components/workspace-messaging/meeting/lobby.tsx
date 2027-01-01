"use client";

import * as React from "react";
import { MEETING_ALREADY_JOINED, MeetingDisplayName } from "@repo/contracts/workspace-messaging";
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
import { ApiError } from "@/lib/api-client";
import { mediaCaptureError } from "@/lib/workspace-messaging/meeting-device-error";
import { cameraConstraints, captureMeetingTrack, type CameraQuality } from "@/lib/workspace-messaging/meeting-capture";
import { clock, dateKey } from "./center/schedule";
import { useMeetingPassword } from "./meeting-password";
import { meetingAccess } from "./meeting-link";
import { meetingCode } from "./meeting-code";
import { DeviceChooser, initials, Modal } from "./common";
import { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { MeetingVideo } from "./meeting-video";
import { BackgroundOptions } from "./background-options";
import { MicrophoneMeter } from "./microphone-meter";

const AvatarPreview = React.lazy(() => import("./avatar-preview"));

export interface Intent {
  /** Empty for an independent meeting before the server assigns its live room. */
  roomId: string;
  name: string;
  mode: "video" | "audio";
  avatarV2?: true;
  distributedVoice?: true;
  meetingDisplayName?: string;
  passwordRequired?: boolean;
  expectedId?: string;
  planId?: string;
  roomName?: string;
  /** Only offered when creating from a conversation. No invitation by default. */
  inviteRoomId?: string;
  codeId?: string;
  count?: number;
}

export type JoinIntent = Intent & { password?: string; asGuest?: true; avatarPreset?: string; voiceDesk?: boolean };

export function Lobby({
  intent: source,
  guestLogin,
  name,
  ready,
  join,
  close,
}: {
  intent: Intent;
  guestLogin?: string;
  name: string;
  ready: boolean;
  join: (stream: MediaStream, title: string, record: boolean, mirror: boolean, intent: JoinIntent, camera?: MeetingCamera) => Promise<void>;
  close: () => void;
}) {
  const id = React.useId();
  const quick = !source.roomId && !source.planId;
  const [useVoice, setUseVoice] = React.useState(false);
  const [consent, setConsent] = React.useState(false);
  const [volunteer, setVolunteer] = React.useState(false);
  const [quickMode, setMode] = React.useState(source.mode);
  const { inviteRoomId, ...base } = source;
  const [inviting, setInviting] = React.useState(false);
  const eligible = quick && !source.expectedId && !source.avatarV2 && !inviting;
  const distributed = !!source.distributedVoice || (eligible && useVoice);
  const voiceOnly = distributed && quickMode === "audio";
  const intent: Intent = quick ? {
    ...base, ...(distributed && { distributedVoice: true as const }),
    mode: quickMode, roomId: inviting && inviteRoomId ? inviteRoomId : "",
  } : base;
  const password = useMeetingPassword(
    intent.expectedId ? "join" : intent.planId ? "launch" : "create",
    intent.passwordRequired,
    intent.avatarV2,
  );
  const [preset, setPreset] = React.useState("architect");
  const mode = distributed ? (voiceOnly ? "分布式语音会议" : "分布式视频会议") : intent.avatarV2 ? "数字人会议" : intent.mode === "video" ? "视频会议" : "语音会议";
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
  const [quality, setQuality] = React.useState<CameraQuality>(source.avatarV2 ? "economy" : "hd");
  const [adjusting, setAdjusting] = React.useState(false);
  const [copyStatus, setCopyStatus] = React.useState("");
  const codeText = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!copyStatus || !intent.avatarV2) return;
    const timer = setTimeout(() => setCopyStatus(""), 2800);
    return () => clearTimeout(timer);
  }, [copyStatus, intent.avatarV2]);
  const [tested, setTested] = React.useState(false);
  const [camera] = React.useState(() => new MeetingCamera());
  const video = React.useSyncExternalStore(camera.subscribe, camera.snapshot, camera.snapshot);
  const [mic, setMic] = React.useState<MediaStreamTrack>();
  const [micError, setMicError] = React.useState("");
  const [qualityError, setQualityError] = React.useState("");
  const [error, setError] = React.useState("");
  const [duplicate, setDuplicate] = React.useState(false);
  const deviceErrors = { audio: micError, video: video.error || qualityError };
  const [joining, setJoining] = React.useState<"account" | "guest">();
  const busy = !!joining;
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
      if (voiceOnly) return;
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
      if (codeText.current) window.getSelection()?.selectAllChildren(codeText.current);
      setCopyStatus("请手动复制");
    }
  };
  const blocked = (distributed && !consent) || busy || !ready || invalid || invalidName || requesting || adjusting || password.blocked;
  const enter = async (asGuest = false) => {
    if (blocked) return;
    if (typeof RTCPeerConnection === "undefined") {
      setError(intent.expectedId
        ? "当前浏览器不支持音视频会议，请用 Safari 或 Chrome 打开邀请链接。"
        : "当前浏览器不支持音视频会议，请用 Safari 或 Chrome 打开会议页面。");
      return;
    }
    const secret = password.read();
    if (secret === false) return;
    setJoining(asGuest ? "guest" : "account");
    setError("");
    let copy: MediaStream | undefined;
    try {
      // The live compositor owns its source, so cloning the canvas track alone
      // would freeze on unmount. Hand over the camera only after a successful join.
      copy = mic && !asGuest ? new MediaStream([mic]).clone() : new MediaStream();
      const entry = {
        ...intent,
        ...(distributed && { voiceDesk: volunteer }),
        ...(intent.avatarV2 && { avatarPreset: preset }),
        ...(parsedName?.success && { meetingDisplayName: parsedName.data }),
        ...(secret && { password: secret }),
      };
      if (asGuest) await join(copy, resolvedTitle, false, mirror, { ...entry, asGuest: true });
      else if (distributed) await join(copy, resolvedTitle, false, mirror, entry, !voiceOnly && cam ? camera : undefined);
      else if (cam || video.background.kind !== "none") await join(copy, resolvedTitle, record, mirror, entry, camera);
      else await join(copy, resolvedTitle, record, mirror, entry);
    } catch (reason) {
      copy?.getTracks().forEach((t) => t.stop());
      setJoining(undefined);
      if (intent.expectedId && !guestLogin && !asGuest && reason instanceof ApiError && reason.reasonCode === MEETING_ALREADY_JOINED) {
        setDuplicate(true);
        return;
      }
      if (!asGuest) setDuplicate(false);
      if (password.reject(reason)) return;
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
      title={intent.avatarV2 ? (intent.expectedId ? "加入数字人会议 · V2" : "快速会议 V2") : intent.expectedId ? "入会预览" : intent.planId ? "开始预约会议" : quick ? "快速会议" : "发起" + mode}
      close={() => !busy && close()}
      wide
    >
      <div className="mp-lobby-body" data-testid="meeting-lobby" data-avatar={intent.avatarV2}>
        <div>
          <div className="mp-preview">
            {intent.avatarV2 ? (
              <React.Suspense fallback={<span className="mp-initial">{initials(previewName)}</span>}>
                <AvatarPreview mic={!!mic} camera={camera} preset={preset} name={previewName} />
              </React.Suspense>
            ) : video.track ? (
              <MeetingVideo track={video.track} mirror={mirror} mine share={false} />
            ) : (
              <div className="mp-off-preview">
                <span className="mp-initial">{initials(previewName)}</span>
                <span>{video.pending === "camera" ? "等待摄像头授权…" : "摄像头已关闭"}</span>
              </div>
            )}
            <span className="mp-self" title={previewName}>{previewName}（我）</span>
            {!intent.avatarV2 && cam && (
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
                {intent.avatarV2 && (mic ? "静音" : "开麦")}
              </button>
              {!voiceOnly && <button
                data-testid="lobby-cam"
                disabled={busy || pending.video || adjusting}
                aria-label={intent.avatarV2 ? "本机表情捕捉" : "摄像头"}
                title={intent.avatarV2 ? (cam ? "关闭表情捕捉" : "开启本机表情捕捉") : cam ? "关闭摄像头" : "打开摄像头"}
                aria-pressed={!!cam}
                aria-describedby={deviceErrors.video ? id + "-video" : undefined}
                onClick={() => void toggle("video")}
              >
                {cam ? <Camera /> : <VideoOff />}
                {intent.avatarV2 && (cam ? "关闭动捕" : "开启动捕")}
              </button>}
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
            {!voiceOnly && <button
              disabled={busy || pending.video || adjusting}
              aria-haspopup="dialog"
              title={cam?.label}
              aria-label={"选择摄像头，" + (cam ? "已开启 " + cam.label : "已关闭")}
              onClick={() => setDevice("videoinput")}
            >
              <span>{cam ? cam.label || "摄像头已开" : "选择摄像头 · 已关"}</span> <ChevronDown size={13} />
            </button>}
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
          {(["audio", "video"] as const).map((kind) => !(voiceOnly && kind === "video") && deviceErrors[kind] && (
            <p key={kind} className="mp-warning" role="alert" id={id + "-" + kind}>
              {deviceErrors[kind]}{" "}
              {!(kind === "audio" ? mic : cam) && (
                <button disabled={busy || pending[kind]} onClick={() => void toggle(kind)}>
                  重试{kind === "audio" ? "麦克风" : "摄像头"}
                </button>
              )}
            </p>
          ))}
          {intent.avatarV2 ? (
            <React.Suspense fallback={null}>
              <AvatarPreview preset={preset} select={setPreset} disabled={busy} />
            </React.Suspense>
          ) : !distributed && <BackgroundOptions camera={camera} disabled={busy || adjusting} />}
          <div className="mp-privacy">
            <p>{intent.avatarV2
              ? "摄像头仅在本机捕捉表情，入会后只发送动作参数。关闭摄像头时，发言可驱动口型。"
              : "入会前仅本机预览，不向其他人发送声音或画面。"}</p>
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
          {quick && !readOnly && !intent.avatarV2 && (
            <div className="mp-quick-mode" role="group" aria-label="会议形式">
              {(["video", "audio"] as const).map((kind) => (
                <button
                  type="button"
                  key={kind}
                  disabled={busy || adjusting || pending.video}
                  data-testid={"quick-" + kind}
                  aria-pressed={quickMode === kind}
                  onClick={() => {
                    setConsent(false); setVolunteer(false);
                    setMode(kind);
                    if (kind === "audio" && cam) void toggle("video");
                  }}
                >
                  {kind === "video" ? "视频会议" : "语音会议"}
                </button>
              ))}
            </div>
          )}
          {eligible && <label className="mp-setting-line">
            <input type="checkbox" data-testid="lobby-distributed-voice" checked={useVoice}
              disabled={busy || requesting || (quickMode === "audio" && !!cam)} onChange={e => {
                setUseVoice(e.target.checked); setRecord(false); setConsent(false); setVolunteer(false);
              }} />
            {quickMode === "video" ? "分布式视频（实验） · 不使用服务器中继" : "分布式语音（实验）"}
          </label>}
          {distributed && <fieldset disabled={busy} className="mp-voice-consent">
            <legend>{voiceOnly ? "仅语音 · 不使用服务器中继" : "优先保障语音，其次是共享画面和摄像头"}</legend>
            {!voiceOnly && <p>摄像头直连。共享可由其他参会设备协助转发。网络拥堵时会降低画质或暂停画面，恢复后自动继续。</p>}
            <p>优先直连。需要分组时，混音设备可以听到并转发你的语音。没有可用路径时可能无法通话。</p>
            <label><input type="checkbox" data-testid="voice-consent" checked={consent}
              onChange={e => { setConsent(e.target.checked); setVolunteer(false); }} />
              {voiceOnly ? "同意由参会设备处理我的语音" : "同意由参会设备处理我的语音和共享画面"}</label>
            <label><input type="checkbox" data-testid="voice-volunteer" checked={volunteer}
              disabled={!consent} onChange={e => setVolunteer(e.target.checked)} />
              允许本机承担混音{!voiceOnly && "和共享转发"}（会增加带宽和耗电）</label>
          </fieldset>}
          {intent.avatarV2 && readOnly ? <div className="ax-guest-title">
            <span>会议主题</span>
            <strong>{title}</strong>
          </div> : <label>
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
          </label>}
          {intent.avatarV2 && !readOnly && draft !== undefined && draft !== defaultTitle && (
            <button type="button" className="ax-restore" disabled={busy} onClick={() => setTitle(undefined)}>恢复默认主题</button>
          )}
          {invalid && <span role="alert" className="mp-warning" id={id + "-title"}>请输入会议主题，不能只填空格。</span>}
          {codeId && (
            <div className="mp-code-copy">
              <p data-testid="lobby-meeting-code" className="mp-meeting-code">会议号　{intent.avatarV2
                ? <bdi ref={codeText}>{meetingCode(codeId)}</bdi> : meetingCode(codeId)}</p>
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
              onFocus={intent.avatarV2 && nameDraft === undefined ? e => e.currentTarget.select() : undefined}
              onBlur={intent.avatarV2 ? () => {
                if (nameDraft !== undefined) setNameDraft(nameDraft.trim() || undefined);
              } : undefined}
              onKeyDown={intent.avatarV2 && password.enabled ? e => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  password.focus();
                }
              } : undefined}
              onChange={(event) => setNameDraft(event.target.value)}
            />
            {invalidName && <span role="alert" className="mp-warning" id={id + "-name-error"}>
              请使用可见文字，或恢复默认称呼。
            </span>}
          </div>
          {intent.avatarV2 && intent.expectedId && !password.enabled &&
            <p className="ax-access">本场免密码，确认后即可入会。</p>}
          {password.render(busy)}
          {!intent.expectedId && !intent.roomId && !password.enabled && <p>{meetingAccess}，不会自动发送邀请。</p>}
          {quick && !distributed && inviteRoomId && (
            <div className="mp-setting-line mp-invited">
              <Users size={17} />
              <div>邀请当前会话成员<p>{source.name}</p></div>
              <button type="button" role="switch" data-testid="lobby-invite-conversation"
                aria-label="邀请当前会话成员" aria-checked={inviting} className="mp-switch"
                disabled={busy} onClick={() => setInviting((value) => !value)}>
                <span />
              </button>
            </div>
          )}
          {!quick && intent.roomId && (
            <div className="mp-setting-line mp-invited">
              <Users size={17} />
              <div>{intent.expectedId ? (intent.count ? intent.count + " 人正在会议中" : "会议进行中") : "开始后通知会话成员"}
                {intent.roomName && <p>{intent.roomName}</p>}
              </div>
            </div>
          )}
          {!distributed && !quick && intent.mode === "audio" && <p>关闭摄像头也可听会并观看他人视频，入会后可自行开镜。</p>}
          {!intent.avatarV2 && cam && (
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
            <p>{distributed ? (voiceOnly ? "本场仅支持语音和举手。" : "本场支持语音、视频和屏幕共享，不开启转录。") : intent.avatarV2
              ? "访客可使用数字人、语音和屏幕共享。摄像头画面保留在本机，转录和会后报告需要登录。"
              : "访客可参与音视频和屏幕共享。需要转录自己的发言或查看会后报告，请先登录。"}</p>
            <a href={guestLogin} data-testid="guest-login">登录参会</a>
          </div> : !distributed && <>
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
        {duplicate ? <div className="mp-duplicate" role="alert">
          该账号已在会中。访客入会时麦克风和摄像头关闭，不开启转录，不影响原设备。
        </div> : <span aria-live="polite">
          <LockKeyhole size={14} />
          {voiceOnly ? (mic ? "开麦加入语音会议" : "静音加入，可在会中开麦")
            : intent.avatarV2 && password.blocked ? (intent.expectedId ? "请先输入有效的入会密码" : "请设置 4 至 32 位入会密码")
            : intent.avatarV2 ? (mic ? "开麦" : "静音") + (cam ? " · 表情捕捉已开启" : " · 表情捕捉已关闭")
            : !mic && !cam ? "静音且关闭视频入会，会中可开启"
            : (mic ? "开麦" : "静音") + " · " + (cam ? "开启视频" : "关闭视频") + "入会"}
          {!distributed && record && (mic ? " · 转录已开启" : " · 开麦后转录")}
        </span>}
        <button disabled={busy} onClick={close} className="mp-secondary">
          取消
        </button>
        <button
          className={duplicate ? "mp-secondary" : "mp-primary"}
          data-testid="join-meeting"
          disabled={blocked}
          onClick={() => void enter()}
        >
          {joining === "account" ? "正在加入…" : duplicate ? "账号重试" : video.pending === "background" ? "准备背景中…" : requesting ? "等待设备授权…" : adjusting ? "调整画质中…" : intent.expectedId ? "加入会议" : intent.avatarV2 ? "创建并加入" : quick ? "确定开会" : "开始会议"}
        </button>
        {duplicate && (
          <button className="mp-primary" type="button" data-testid="join-as-guest" disabled={blocked} onClick={() => void enter(true)}>
            {joining === "guest" ? "正在加入…" : "以访客身份加入"}
          </button>
        )}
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
