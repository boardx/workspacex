"use client";

import * as React from "react";
import {
  ChevronDown,
  LockKeyhole,
  Mic,
  MicOff,
  Speech,
  Video as Camera,
  VideoOff,
  Users,
} from "lucide-react";
import { DeviceChooser, Modal, Video } from "./common";

export interface Intent {
  roomId: string;
  name: string;
  mode: "video" | "audio";
  expectedId?: string;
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
  join: (stream: MediaStream, title: string, record: boolean) => Promise<void>;
  close: () => void;
}) {
  const [title, setTitle] = React.useState(
    intent.expectedId
      ? intent.name
      : intent.name + " · " + (intent.mode === "video" ? "视频会议" : "语音会议"),
  );
  const [record, setRecord] = React.useState(false);
  const [stream, setStream] = React.useState<MediaStream>();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [device, setDevice] = React.useState<"audioinput" | "videoinput">();
  const tracks = React.useRef(new Map<string, MediaStreamTrack>());
  const mounted = React.useRef(false);
  const pending = React.useRef(new Set<string>());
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
    if (pending.current.has(kind)) return;
    setError("");
    const current = tracks.current;
    const prev = current.get(kind);
    if (prev && !id) {
      prev.stop();
      current.delete(kind);
      setStream(new MediaStream([...current.values()]));
      return;
    }
    pending.current.add(kind);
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
        setError("设备已断开，请重新连接。");
      };
      setStream(new MediaStream([...current.values()]));
    } catch {
      setError((kind === "audio" ? "麦克风" : "摄像头") + "不可用，请检查权限或先以旁听模式加入。");
      if (id) throw new Error("device unavailable");
    } finally {
      pending.current.delete(kind);
    }
  };
  const mic = !!stream?.getAudioTracks().length;
  const cam = !!stream?.getVideoTracks().length;
  const enter = async () => {
    if (busy || !ready) return;
    if (pending.current.size) {
      setError("请先完成设备授权。");
      return;
    }
    if (typeof RTCPeerConnection === "undefined") {
      setError("当前环境不支持音视频会议，请使用支持 WebRTC 的浏览器。");
      return;
    }
    setBusy(true);
    setError("");
    const copy = stream?.clone() ?? new MediaStream();
    try {
      await join(copy, title.trim(), record);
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
      title={intent.expectedId ? "加入会议" : intent.mode === "video" ? "发起视频会议" : "发起语音会议"}
      close={() => !busy && close()}
      wide
    >
      <div className="mp-lobby-body" data-testid="meeting-lobby">
        <div>
          <div className="mp-preview">
            {cam && stream ? (
              <Video stream={stream} mirror />
            ) : (
              <span className="mp-initial">{name.slice(0, 2)}</span>
            )}
            <span className="mp-self">{name}（我）</span>
            <div className="mp-device-row">
              <button
                data-testid="lobby-mic"
                disabled={busy}
                aria-label={mic ? "关闭麦克风" : "打开麦克风"}
                aria-pressed={mic}
                onClick={() => void toggle("audio")}
              >
                {mic ? <Mic /> : <MicOff />}
              </button>
              <button
                data-testid="lobby-cam"
                disabled={busy}
                aria-label={cam ? "关闭摄像头" : "打开摄像头"}
                aria-pressed={cam}
                onClick={() => void toggle("video")}
              >
                {cam ? <Camera /> : <VideoOff />}
              </button>
            </div>
          </div>
          <div className="mp-device-caption">
            <button disabled={busy} onClick={() => setDevice("audioinput")}>
              麦克风{mic ? "已开" : "已关"} <ChevronDown size={13} />
            </button>
            <button disabled={busy} onClick={() => setDevice("videoinput")}>
              摄像头{cam ? "已开" : "已关"} <ChevronDown size={13} />
            </button>
          </div>
        </div>
        <div className="mp-settings">
          <label>
            会议主题
            <input
              aria-label="会议主题"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              readOnly={!!intent.expectedId}
            />
          </label>
          <div className="mp-setting-line mp-invited">
            <Users size={17} />
            {intent.count ? intent.count + " 人正在会议中" : "邀请范围为当前会话"}
          </div>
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
          {mic || cam ? "仅会话成员可加入" : "当前将以旁听模式加入"}
        </span>
        <button disabled={busy} onClick={close} className="mp-secondary">
          取消
        </button>
        <button
          className="mp-primary"
          data-testid="join-meeting"
          disabled={busy || !ready || !title.trim()}
          onClick={() => void enter()}
        >
          {busy ? "正在加入…" : intent.expectedId ? "加入会议" : "开始会议"}
        </button>
      </footer>
      {device && (
        <DeviceChooser
          kind={device}
          close={() => setDevice(undefined)}
          change={(id) => toggle(device === "audioinput" ? "audio" : "video", id)}
        />
      )}
    </Modal>
  );
}
