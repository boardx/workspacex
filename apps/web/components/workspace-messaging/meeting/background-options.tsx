"use client";

import * as React from "react";
import { Ban, Check, ImagePlus, LoaderCircle, UserRound, VideoOff } from "lucide-react";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { Modal } from "./common";
import { MeetingVideo } from "./meeting-video";
import "./background-options.css";

export function BackgroundOptions({ camera, disabled }: { camera: MeetingCamera; disabled?: boolean }) {
  const { background, track, pending, warning } = React.useSyncExternalStore(
    camera.subscribe, camera.snapshot, camera.snapshot,
  );
  const picker = React.useRef<HTMLInputElement>(null);
  const [thumbnail, setThumbnail] = React.useState<string>();
  React.useEffect(() => {
    if (background.kind !== "image") return setThumbnail(undefined);
    const url = URL.createObjectURL(background.file);
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [background]);

  return (
    <div className="mp-background" role="group" aria-label="视频背景">
      <div className="mp-background-choices">
        <button
          type="button" data-testid="background-none"
          disabled={disabled || !!pending} aria-pressed={background.kind === "none"}
          onClick={() => void camera.setBackground({ kind: "none" })}
        >
          <Ban size={15} /> 原画
        </button>
        <button
          type="button" data-testid="background-blur"
          disabled={disabled || !!pending} aria-pressed={background.kind === "blur"}
          onClick={() => { if (background.kind !== "blur") void camera.setBackground({ kind: "blur" }); }}
        >
          <span className="mp-background-blur"><UserRound size={15} /></span> 背景虚化
        </button>
        <button
          type="button" data-testid="background-image"
          disabled={disabled || !!pending} aria-pressed={background.kind === "image"}
          onClick={() => picker.current?.click()}
          title={background.kind === "image" ? "更换背景图片" : "选择本机图片 · JPG、PNG、WebP · 最大 8 MB"}
        >
          {thumbnail ? <span className="mp-background-thumbnail" style={{ backgroundImage: "url(" + thumbnail + ")" }} />
            : <ImagePlus size={16} />}
          {background.kind === "image" ? "更换图片" : "自定义"}
        </button>
      </div>
      <input
        ref={picker} hidden type="file" data-testid="background-file" aria-label="选择背景图片"
        accept="image/jpeg,image/png,image/webp" disabled={disabled || !!pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void camera.setBackground({ kind: "image", file });
        }}
      />
      {pending === "background" ? (
        <div className="mp-background-note" role="status">
          <LoaderCircle className="mp-spin" size={14} /> 正在准备视频背景…
          <button type="button" onClick={() => void camera.setCamera(false)}>取消并关闭视频</button>
        </div>
      ) : warning ? (
        <div className="mp-warning" role="alert">{warning}</div>
      ) : background.kind !== "none" && (
        <div className="mp-background-note" aria-live="polite">
          <Check size={14} /> {track ? "背景已在本机处理" : "开启摄像头时应用"}
          {background.kind === "image" && " · 原图不会上传"}
        </div>
      )}
    </div>
  );
}

export function BackgroundDialog({
  camera, mirror, sharing, close,
}: {
  camera: MeetingCamera;
  mirror: boolean;
  sharing: boolean;
  close: () => void;
}) {
  const { track, pending, error } = React.useSyncExternalStore(camera.subscribe, camera.snapshot, camera.snapshot);
  return (
    <Modal title="视频背景" close={close}>
      <div className="mp-background-body">
        <div className="mp-preview">
          {track && !sharing ? (
            <MeetingVideo track={track} mine share={false} mirror={mirror} />
          ) : (
            <span className="mp-background-placeholder">
              <VideoOff size={24} />
              {sharing ? "正在共享屏幕，停止共享后恢复镜头" : pending ? "正在准备画面…" : "摄像头已关闭"}
            </span>
          )}
        </div>
        <BackgroundOptions camera={camera} />
        {error && <div className="mp-warning" role="alert">{error}</div>}
        <p>仅更改摄像头画面，不影响屏幕共享。支持 8 MB 以内的 JPG、PNG 或 WebP 图片。</p>
      </div>
      <footer>
        <span>{track && !sharing ? "更改将立即对参会人可见" : "选择背景不会打开摄像头"}</span>
        <button type="button" className="mp-primary" onClick={close}>完成</button>
      </footer>
    </Modal>
  );
}
