"use client";

import * as React from "react";
import { X } from "lucide-react";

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
  change,
  close,
}: {
  kind: "audioinput" | "videoinput";
  change: (id: string) => Promise<void>;
  close: () => void;
}) {
  const [options, setOptions] = React.useState<MediaDeviceInfo[]>([]);
  const [id, setId] = React.useState("");
  const [error, setError] = React.useState(false);
  React.useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((all) => {
        const choices = all.filter((d) => d.kind === kind && d.deviceId);
        setOptions(choices);
        setId(choices[0]?.deviceId ?? "");
      })
      .catch(() => setError(true));
  }, [kind]);
  const label = kind === "audioinput" ? "麦克风" : "摄像头";
  return (
    <Modal title={"切换" + label} close={close}>
      <div className="mp-copy mp-devices">
        {options.length ? (
          <label>
            {label}
            <select value={id} onChange={(e) => setId(e.target.value)}>
              {options.map((o, i) => (
                <option key={o.deviceId} value={o.deviceId}>
                  {o.label || label + (i + 1)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>请先连接设备并允许访问{label}。</p>
        )}
        {error && <p role="alert">切换失败，请检查系统权限或选择其他设备。</p>}
      </div>
      <footer>
        <button className="mp-secondary" onClick={close}>
          取消
        </button>
        <button
          className="mp-primary"
          disabled={!id}
          onClick={() =>
            void change(id)
              .then(close)
              .catch(() => setError(true))
          }
        >
          切换并开启
        </button>
      </footer>
    </Modal>
  );
}
