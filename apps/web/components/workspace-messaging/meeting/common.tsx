"use client";

import * as React from "react";
import { X } from "lucide-react";
import { mediaCaptureError } from "@/lib/workspace-messaging/meeting-device-error";

export function initials(displayName: string) {
  const parts = displayName.trim().split(/\s+/);
  if (parts.length > 1) return ((parts[0]?.[0] ?? "") + (parts.at(-1)?.[0] ?? "")).toUpperCase();
  return displayName.slice(0, 2).toUpperCase();
}

export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

// Native top layer keeps focus, including nested confirmations and full-screen calls.
export function Modal({
  title,
  close,
  children,
  full = false,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  full?: boolean;
  wide?: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"mp-ui " + (full ? "mp-full" : wide ? "mp-dialog mp-lobby" : "mp-dialog")}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      {full ? (
        children
      ) : (
        <section>
          <header>
            <h2>{title}</h2>
            <button type="button" aria-label="关闭" className="mp-square" onClick={close}>
              <X size={18} />
            </button>
          </header>
          {children}
        </section>
      )}
    </dialog>
  );
}

export function Video({
  stream,
  mirror,
  share,
}: {
  stream: MediaStream;
  mirror?: boolean;
  share?: boolean;
}) {
  const video = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const node = video.current!;
    node.srcObject = stream;
    return () => {
      node.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      ref={video}
      autoPlay
      playsInline
      muted
      className={"mp-video" + (share ? " share" : mirror ? " mirror" : "")}
    />
  );
}

export function DeviceChooser({
  kind,
  activeId,
  enabled = !!activeId,
  change,
  close,
}: {
  kind: "audioinput" | "videoinput";
  activeId?: string;
  enabled?: boolean;
  change: (id: string) => Promise<void>;
  close: () => void;
}) {
  const [options, setOptions] = React.useState<MediaDeviceInfo[]>();
  const [id, setId] = React.useState(activeId ?? "");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    const media = navigator.mediaDevices;
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      try {
        const all = await media.enumerateDevices();
        if (request !== version) return;
        const choices = all.filter((d) => d.kind === kind && d.deviceId);
        setOptions(choices);
        setId((current) => choices.some((d) => d.deviceId === current) ? current : choices[0]?.deviceId ?? "");
      } catch {
        if (request === version) setOptions([]);
      }
    };
    void refresh();
    media?.addEventListener?.("devicechange", refresh);
    return () => {
      ++version;
      media?.removeEventListener?.("devicechange", refresh);
    };
  }, [kind]);
  const label = kind === "audioinput" ? "麦克风" : "摄像头";
  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      await change(id);
      close();
    } catch (reason) {
      setError(mediaCaptureError(kind === "audioinput" ? "audio" : "video", reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={(enabled ? "切换" : "选择") + label} close={close}>
      <div className="mp-copy mp-devices">
        {!options ? (
          <p role="status">正在查找设备…</p>
        ) : options.length ? (
          <label>
            {label}
            <select value={id} disabled={busy} onChange={(e) => { setId(e.target.value); setError(""); }}>
              {options.map((o, i) => (
                <option key={o.deviceId} value={o.deviceId}>
                  {o.label || label + (i + 1)}{enabled && o.deviceId === activeId ? "（使用中）" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>请先连接设备并允许访问{label}。</p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button className="mp-secondary" onClick={close}>
          取消
        </button>
        <button
          className="mp-primary"
          disabled={!options?.length || !id || busy || (enabled && id === activeId)}
          onClick={() => void apply()}
        >
          {busy ? "正在连接…" : enabled ? "切换" + label : "开启" + label}
        </button>
      </footer>
    </Modal>
  );
}
