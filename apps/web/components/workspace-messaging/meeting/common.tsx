"use client";

import * as React from "react";
import { RefreshCw, X } from "lucide-react";
import { mediaCaptureError } from "@/lib/workspace-messaging/meeting-device-error";

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;
function firstLetters(word: string, count: number) {
  const letters = graphemes
    ? Array.from(graphemes.segment(word), (item) => item.segment)
    : Array.from(word);
  return letters.slice(0, count).join("").toUpperCase();
}

export function initials(displayName: string) {
  const parts = displayName.trim().split(/\s+/);
  if (parts.length > 1) return firstLetters(parts[0]!, 1) + firstLetters(parts.at(-1)!, 1);
  return firstLetters(parts[0]!, 2);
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
  const [scan, rescan] = React.useReducer((v: number) => v + 1, 0);
  const [scanError, setScanError] = React.useState("");
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    const media = navigator.mediaDevices;
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      setOptions(undefined);
      setScanError("");
      setError("");
      try {
        if (!media?.enumerateDevices) throw new DOMException("", "NotSupportedError");
        const all = await media.enumerateDevices();
        if (request !== version) return;
        const choices = all.filter((d) => d.kind === kind && d.deviceId);
        setOptions(choices);
        setId((current) => choices.some((d) => d.deviceId === current) ? current : choices[0]?.deviceId ?? "");
      } catch (reason) {
        if (request !== version) return;
        setOptions([]);
        setScanError(mediaCaptureError(kind === "audioinput" ? "audio" : "video", reason));
      }
    };
    void refresh();
    media?.addEventListener?.("devicechange", refresh);
    return () => {
      mounted.current = false;
      ++version;
      media?.removeEventListener?.("devicechange", refresh);
    };
  }, [kind, scan]);
  const label = kind === "audioinput" ? "麦克风" : "摄像头";
  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      await change(id);
      if (mounted.current) close();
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
                  {o.label || label}
                  {(!o.label || options.some((d) => d.deviceId !== o.deviceId && d.label === o.label)) && " " + (i + 1)}
                  {enabled && o.deviceId === activeId ? "（使用中）" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p role="status">{scanError || "请先连接设备并允许访问" + label + "。若浏览器隐藏设备，请先返回并开启" + label + "。"}</p>
        )}
        <button className="mp-refresh" disabled={busy || !options} onClick={rescan}>
          <RefreshCw size={14} /> 重新检测
        </button>
        {error && <p role="alert">{error}{enabled && " 仍使用原设备。"}</p>}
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
