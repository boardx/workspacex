"use client";

import * as React from "react";
import { Pencil } from "lucide-react";
import { operations } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import { Modal } from "./common";

export function RenameButton({ open }: { open: () => void }) {
  return (
    <button type="button" className="mp-square mt-rename" data-testid="meeting-rename"
      aria-label="修改会议名称" title="修改会议名称" onClick={open}>
      <Pencil size={16} />
    </button>
  );
}

export function RenameMeeting({
  title,
  save,
  close,
}: {
  title: string;
  save: (title: string) => Promise<void>;
  close: () => void;
}) {
  const form = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const [value, setValue] = React.useState(title);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const disabled = busy || !value.trim() || value.trim() === title;
  React.useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (disabled) return;
    setBusy(true);
    setError("");
    try {
      await save(value.trim());
      close();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 403
        ? "你没有权限修改本次会议名称。"
        : "未能保存会议名称，请重试。");
      setBusy(false);
    }
  }

  return (
    <Modal title="修改会议名称" close={() => { if (!busy) close(); }}>
      <form id={form} className="mp-copy" onSubmit={submit}>
        <input
          ref={input}
          aria-label="会议名称"
          data-testid="meeting-title-input"
          value={value}
          maxLength={operations.renameMeeting.in.shape.title.maxLength ?? undefined}
          disabled={busy}
          onChange={(e) => { setValue(e.target.value); setError(""); }}
        />
        {error && <p role="alert">{error}</p>}
      </form>
      <footer>
        <button className="mp-secondary" disabled={busy} onClick={close}>取消</button>
        <button className="mp-primary" data-testid="meeting-title-save" type="submit" form={form} disabled={disabled}>
          {busy ? "正在保存…" : "保存"}
        </button>
      </footer>
    </Modal>
  );
}
