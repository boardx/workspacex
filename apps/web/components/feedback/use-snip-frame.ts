"use client";

import * as React from "react";
import { captureFeedback, freezeFeedback, type CaptureArea, type SnipFrame } from "./capture-feedback";
import type { Mark } from "./snip-marks";
import type { Output } from "./snip-toolbar";

function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function useSnipFrame(onAttach: (file: File) => void, onError: () => void) {
  const [frame, setFrame] = React.useState<SnipFrame | null>(null);
  const [saving, setSaving] = React.useState<Output | null>(null);
  const [notice, setNotice] = React.useState<"copied" | "copyFailed" | "saved" | null>(null);
  const session = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    freezeFeedback(signal).then(result => {
      if (!signal.aborted) setFrame(result);
    }).catch(() => { if (!signal.aborted) onError(); });
    return () => controller.abort();
  }, [onError]);

  React.useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function output(action: Output, area: CaptureArea, marks: readonly Mark[], preview: HTMLCanvasElement | null) {
    const signal = session.current?.signal;
    if (!frame || !signal || signal.aborted || saving) return;
    setSaving(action);
    setNotice(null);
    try {
      if (action === "copy") {
        if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("Clipboard unavailable");
        // Safari needs the clipboard call in the original click, before toBlob finishes.
        const png = captureFeedback(area, signal, frame, marks, preview);
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        if (!signal.aborted) setNotice("copied");
        return;
      }
      const file = await captureFeedback(area, signal, frame, marks, preview);
      if (signal.aborted) return;
      if (action === "save") {
        download(file);
        setNotice("saved");
      } else {
        onAttach(file);
      }
    } catch {
      if (signal.aborted) return;
      if (action === "copy") setNotice("copyFailed");
      else onError();
    } finally {
      if (!signal.aborted) setSaving(null);
    }
  }
  return { frame, saving, notice, output };
}
