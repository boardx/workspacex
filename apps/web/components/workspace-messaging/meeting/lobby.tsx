"use client";

import * as React from "react";
import {
  ChevronDown,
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
import { meetingCode } from "./meeting-code";
import { DeviceChooser, Modal, Video } from "./common";

export interface Intent {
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
  intent,
  name,
  ready,
  join,
  close,
}: {
  intent: Intent;
  name: string;
  ready: boolean;
  join: (stream: MediaStream, title: string, record: boolean, mirror: boolean) => Promise<void>;
  close: () => void;
}) {
  const id = React.useId();
  const mode = intent.mode === "video" ? "视频会议" : "语音会议";
  const readOnly = !!(intent.expectedId || intent.planId);
  const codeId = intent.codeId ?? intent.planId ?? intent.expectedId;
  const [title, setTitle] = React.useState(
    readOnly ? intent.name : (intent.name + " · " + mode).slice(0, 160),
  );
  const [record, setRecord] = React.useState(false);
  const [mirror, setMirror] = React.useState(true);
  const [tested, setTested] = React.useState(false);
  const [stream, setStream] = React.useState<MediaStream>();
  const [error, setError] = React.useState("");
  const [deviceErrors, setDeviceErrors] = React.useState({ audio: "", video: "" });
  const [busy, setBusy] = React.useState(false);
  const [device, setDevice] = React.useState<"audioinput" | "videoinput">();
  const tracks = React.useRef(new Map<string, MediaStreamTrack>());
  const mounted = React.useRef(false);
  const [pending, setPending] = React.useState({ audio: false, video: false });
  React.useEffect(() => {
    mounted.current = true;
    const current = tracks.current;
    return () => {
      mounted.current = false;
      current.forEach((t) => t.stop());
      current.clear();
    };
  }, []);
  const toggle = async (kind: "audio" | "video", id?: string) => {
    if (pending[kind]) return;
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
      const result = await navigator.mediaDevices.getUserMedia({
        [kind]: id ? { deviceId: { exact: id } } : true,
      });
      const [track] = result.getTracks();
      if (!track) throw new Error("Missing capture track");
      if (!mounted.current) {
        track.stop();
        return;
      }
      prev?.stop();
      current.set(kind, track);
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
      if (!mounted.current) return;
      setDeviceErrors((previous) => ({ ...previous, [kind]: mediaCaptureError(kind, reason) }));
      if (id) throw reason;
    } finally {
      if (mounted.current) setPending((previous) => ({ ...previous, [kind]: false }));
    }
  };
  const mic = stream?.getAudioTracks()[0];
  const cam = stream?.getVideoTracks()[0];
  const chosenTrack = device === "audioinput" ? mic : cam;
  const invalid = !title.trim();
  const requesting = pending.audio || pending.video;
  const enter = async () => {
    if (busy || !ready || invalid || requesting) return;
    if (typeof RTCPeerConnection === "undefined") {
      setError("当前环境不支持音视频会议，请使用支持 WebRTC 的浏览器。");
      return;
    }
    setBusy(true);
    setError("");
    const copy = stream?.clone() ?? new MediaStream();
    try {
      await join(copy, title.trim(), record, mirror);
    } catch (reason) {
      copy.getTracks().forEach((t) => t.stop());
      setBusy(false);
      setError(
        reason instanceof Error && reason.message.startsWith("会议")
          ? reason.message
          : "入会失败，请确认会议仍在进行且你是此会话成员。",
      );
    }
  };
  return (
    <Modal
      title={intent.expectedId ? "入会预览" : intent.planId ? "开始预约会议" : "发起" + mode}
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
                disabled={busy || pending.video}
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
              aria-label={"选择麦克风，" + (mic ? "已开启 " + mic.label : "已关闭")}
              onClick={() => setDevice("audioinput")}
            >
              选择麦克风 · {mic ? "已开" : "已关"} <ChevronDown size={13} />
            </button>
            <button
              disabled={busy || pending.video}
              aria-haspopup="dialog"
              aria-label={"选择摄像头，" + (cam ? "已开启 " + cam.label : "已关闭")}
              onClick={() => setDevice("videoinput")}
            >
              选择摄像头 · {cam ? "已开" : "已关"} <ChevronDown size={13} />
            </button>
          </div>
          {deviceErrors.audio && <p className="mp-warning" role="alert" id={id + "-audio"}>{deviceErrors.audio}</p>}
          {deviceErrors.video && <p className="mp-warning" role="alert" id={id + "-video"}>{deviceErrors.video}</p>}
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
          <label>
            会议主题{readOnly ? "（只读）" : "（必填）"}
            <textarea
              aria-label="会议主题"
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, " "))}
              rows={2}
              maxLength={160}
              required={!readOnly}
              aria-invalid={invalid}
              aria-describedby={invalid ? id + "-title" : undefined}
              readOnly={readOnly}
              disabled={busy}
            />
          </label>
          {invalid && <span role="alert" className="mp-warning" id={id + "-title"}>请输入会议主题，不能只填空格。</span>}
          {codeId && <p data-testid="lobby-meeting-code" className="mp-meeting-code">会议号　{meetingCode(codeId)}</p>}
          <div className="mp-setting-line mp-invited">
            <Users size={17} />
            <div>{intent.count ? intent.count + " 人正在会议中" : "开始后通知会话成员"}
              {intent.roomName && <p>{intent.roomName}</p>}
            </div>
          </div>
          {intent.mode === "audio" && <p>关闭摄像头也可听会并观看他人视频，入会后可自行开镜。</p>}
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
        <span>
          <LockKeyhole size={14} />
          {!mic && !cam ? "静音且关闭视频入会，会中可开启" : "仅会话成员可加入"}
        </span>
        <button disabled={busy} onClick={close} className="mp-secondary">
          取消
        </button>
        <button
          className="mp-primary"
          data-testid="join-meeting"
          disabled={busy || !ready || invalid || requesting}
          onClick={() => void enter()}
        >
          {busy ? "正在加入…" : requesting ? "等待设备授权…" : intent.expectedId ? "加入会议" : "开始会议"}
        </button>
      </footer>
      {device && (
        <DeviceChooser
          kind={device}
          enabled={!!chosenTrack}
          activeId={chosenTrack?.getSettings().deviceId}
          close={() => setDevice(undefined)}
          change={(id) => toggle(device === "audioinput" ? "audio" : "video", id)}
        />
      )}
    </Modal>
  );
}
