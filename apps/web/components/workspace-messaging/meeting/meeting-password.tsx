import { useCallback, useEffect, useId, useRef, useState } from "react";
import { LockKeyhole } from "lucide-react";
import {
  MeetingPassword,
  MEETING_PASSWORD_INVALID,
  MEETING_PASSWORD_REQUIRED,
  MEETING_PASSWORD_THROTTLED,
} from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";

export function meetingPasswordProblem(reason: unknown) {
  if (!(reason instanceof ApiError)) return;
  switch (reason.reasonCode) {
    case MEETING_PASSWORD_REQUIRED:
      return "请输入入会密码，可向主持人索取。";
    case MEETING_PASSWORD_INVALID:
      return "入会密码错误，请重新输入。";
    case MEETING_PASSWORD_THROTTLED:
      return "密码尝试次数过多，请稍后再试。";
  }
}

type Purpose = "create" | "edit" | "join" | "launch";

// Keep the secret in the input until submit. Never put it in a preview,
// appointment draft, URL, diagnostic message or invitation.
export function useMeetingPassword(purpose: Purpose, required = false, avatarV2 = false) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [revealed, reveal] = useState(false);
  const [caps, setCaps] = useState(false);
  const focus = () => field.current?.focus();
  const [enabled, enable] = useState(required);
  const [filled, setFilled] = useState(false);
  const [error, fail] = useState("");
  const [replacementCleared, setReplacementCleared] = useState(false);
  const canSet = purpose === "create" || purpose === "edit";
  const preserve = purpose === "edit" && required;
  const visible = enabled && purpose !== "launch";
  const canLeaveBlank = preserve && !replacementCleared;
  const problem = replacementCleared && !filled
    ? "新密码已清空，请重新输入或选择保留原密码。"
    : error;
  const clear = useCallback(() => {
    if (field.current) field.current.value = "";
    reveal(false);
    setCaps(false);
    setFilled(false);
    fail("");
  }, []);
  // A cleared replacement must not silently become an instruction to keep the old password.
  const clearDraft = useCallback(() => {
    if (preserve && field.current?.value) setReplacementCleared(true);
    clear();
  }, [clear, preserve]);
  useEffect(() => {
    window.addEventListener("pagehide", clearDraft);
    return () => window.removeEventListener("pagehide", clearDraft);
  }, [clearDraft]);

  function validate(raw: string) {
    setFilled(!!raw);
    const valid = !raw || MeetingPassword.safeParse(raw).success;
    fail(valid ? "" : "请使用 4 至 32 个可见字符。");
  }
  function read() {
    if (!visible) return preserve ? null : undefined;
    const raw = field.current?.value ?? "";
    if (canLeaveBlank && !raw) return undefined;
    if (replacementCleared && !raw) return false;
    const parsed = MeetingPassword.safeParse(raw);
    if (parsed.success) return parsed.data;
    fail("请输入 4 至 32 个可见字符。");
    return false;
  }
  function reject(reason: unknown) {
    const message = meetingPasswordProblem(reason);
    if (!message || purpose !== "join") return false;
    enable(true);
    clear();
    fail(message);
    if (avatarV2) requestAnimationFrame(focus);
    return true;
  }

  function render(busy: boolean) {
    if (purpose === "launch") return required ? <p>本场已设置入会密码，主持人可直接开始。</p> : null;
    if (!canSet && !visible) return null;
    const hint = canSet
      ? "请单独告知参会人，邀请中不会包含密码。"
      : "请向主持人索取入会密码。";
    return (
      <div className="mp-password">
        <div className="mp-setting-line">
          <LockKeyhole size={16} />
          {canSet ? "设置入会密码" : <label htmlFor={id}>入会密码</label>}
          {canSet && (
            <button type="button" role="switch" className="mp-switch" data-testid="meeting-password-toggle"
              aria-label="设置入会密码" aria-checked={enabled} disabled={busy}
              onClick={() => { clear(); setReplacementCleared(false); enable(!enabled); if (avatarV2 && !enabled) requestAnimationFrame(focus); }}>
              <span />
            </button>
          )}
        </div>
        {visible && (
          <>
            <div className={avatarV2 ? "ax-password" : undefined}>
            <input id={id} type={revealed ? "text" : "password"}
              autoCapitalize={avatarV2 ? "none" : undefined} spellCheck={avatarV2 ? false : undefined}
              onKeyUp={avatarV2 ? e => setCaps(e.getModifierState("CapsLock")) : undefined}
              onBlur={() => setCaps(false)} data-testid="meeting-password" aria-label="入会密码"
              ref={field} required={!canLeaveBlank} disabled={busy} autoComplete={canSet ? "new-password" : "off"}
              placeholder={replacementCleared ? "请重新输入新密码" : preserve ? "留空保留原密码" : canSet ? "4 至 32 个字符" : "请输入入会密码"}
              aria-invalid={!!problem} aria-describedby={id + "-hint"} onChange={(e) => validate(e.target.value)} />
            {avatarV2 && <button type="button" disabled={busy} aria-pressed={revealed} aria-label="显示入会密码"
              onClick={() => reveal(v => !v)}>{revealed ? "隐藏" : "显示"}</button>}
            </div>
            {avatarV2 && caps && <p role="status">大写锁定已开启</p>}
            {problem ? (
              <p role="alert" className="mp-warning" id={id + "-hint"} data-testid="meeting-password-error">{problem}</p>
            ) : <p id={id + "-hint"}>{hint}</p>}
            {replacementCleared && (
              <button type="button" className="mc-next" disabled={busy} data-testid="meeting-password-keep"
                onClick={() => { clear(); setReplacementCleared(false); }}>
                保留原密码
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  return {
    clearDraft, read, reject, render, enabled, focus,
    dirty: enabled !== required || filled || replacementCleared,
    blocked: visible && (!!problem || (!canLeaveBlank && !filled)),
  };
}
