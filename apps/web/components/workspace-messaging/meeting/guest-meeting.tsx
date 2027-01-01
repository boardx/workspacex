"use client";

import * as React from "react";
import { Video } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { leaveMeeting } from "@/lib/workspace-messaging/meeting-api";
import { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { Landscape } from "./center/artwork";
import { Lobby } from "./lobby";
import { meetingPasswordProblem } from "./meeting-password";
import { Stage } from "./stage";
import { liveInvitation } from "./meeting-link";
import { meetingCode } from "./meeting-code";
import { joinGuestMeeting, requestGuestPass, type GuestPass } from "./guest-pass";
import "./base.css";
import "./stage.css";
import "./guest.css";

type Active = { call: MeetingCall; client: WorkspaceYjsClient; mirror: boolean };
type Reference = { value: string; attempt: number };
type Departure = { kind: "left" | "ended" | "disconnected"; number: string; link: string };
const home = "/workspace/meetings";

function previewError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return "尝试次数过多，请稍后再试。";
    if (error.status === 409) return "有多场会议使用此号码，请使用邀请链接。";
    if ([400, 403, 404, 410].includes(error.status)) return "会议不存在或已结束，请向发起人确认会议号。";
  }
  return "暂时无法连接会议，请检查网络后重试。";
}

export function GuestMeeting({ query }: { query: string }) {
  const [text, edit] = React.useState("");
  const [lookup, search] = React.useState<Reference | null>(() => {
    const params = new URLSearchParams(query);
    if (!["invite", "meeting", "room"].some((key) => params.has(key))) return null;
    return { value: new URL(home + "?" + query, window.location.origin).href, attempt: 0 };
  });
  const [error, fail] = React.useState("");
  const [pass, preview] = React.useState<GuestPass>();
  const [departure, setDeparture] = React.useState<Departure>();
  const [live, show] = React.useState<Active>();
  const [mini, minimize] = React.useState(false);
  const current = React.useRef<Active>();
  const joining = React.useRef(false);
  const mounted = React.useRef(false);
  const waiting = !!lookup && !pass && !error && !live;
  const retry = (value: string) => {
    fail("");
    setDeparture(undefined);
    preview(undefined);
    search((prev) => ({ value, attempt: (prev?.attempt ?? 0) + 1 }));
  };

  React.useEffect(() => {
    if (!lookup) return;
    const abort = new AbortController();
    const timeout = window.setTimeout(() => {
      abort.abort();
      fail("读取邀请超时，请检查网络后重试。");
    }, 15000);
    void requestGuestPass(lookup.value, abort.signal).then((result) => {
      if (abort.signal.aborted) return;
      if ("pass" in result) preview(result.pass);
      else fail(result.error);
    }).catch((reason) => {
      if (!abort.signal.aborted) fail(previewError(reason));
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      abort.abort();
    };
  }, [lookup]);

  // The pass and the signaling client belong only to this page. In particular
  // neither is installed in SessionProvider, browser storage or the URL.
  const dispose = React.useCallback(() => {
    const active = current.current;
    current.current = undefined;
    active?.call.abandon();
    active?.client.dispose();
  }, []);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      dispose();
    };
  }, [dispose]);

  const closePreview = () => {
    if (joining.current) return;
    preview(undefined);
    search(null);
    fail("");
  };
  const leave = (kind: Departure["kind"], meeting: GuestPass["meeting"]) => {
    show(undefined);
    search(null);
    preview(undefined);
    edit("");
    setDeparture({ kind, number: meetingCode(meeting.planId ?? meeting.huddleId), link: liveInvitation(meeting) });
  };
  const join: React.ComponentProps<typeof Lobby>["join"] = async (stream, _title, _record, mirror, intent, camera) => {
    if (!pass || current.current || joining.current) throw new Error("会议状态已变更，请重新加入。");
    joining.current = true;
    const { token, userId, meeting } = pass;
    const id = meeting.huddleId;
    try {
      const joined = await joinGuestMeeting(pass, intent);
      const client = new WorkspaceYjsClient(token);
      try {
        if (!mounted.current || !!joined.distributedVoice !== !!intent.distributedVoice ||
            (intent.distributedVoice && joined.mode !== intent.mode) || !!joined.avatarV2 !== !!pass.meeting.avatarV2 || !joined.standalone || joined.huddleId !== id || joined.roomId !== id)
          throw new Error("会议已变化，请重新打开邀请。");
        const call = new MeetingCall(token, userId, client, joined, stream, false, (report, reason) => {
          if (current.current?.client !== client) return;
          current.current = undefined;
          client.dispose();
          leave(report ? "ended" : reason ? "disconnected" : "left", joined);
        }, camera, intent.avatarPreset, intent.voiceDesk);
        client.connect();
        current.current = { call, client, mirror };
        show(current.current);
        minimize(false);
      } catch (reason) {
        client.dispose();
        const seat = joined.participants.find((p) => p.userId === userId);
        if (seat) await leaveMeeting(token, id, id, undefined, seat.joinedAt).catch(() => {});
        throw reason;
      }
    } catch (reason) {
      if (meetingPasswordProblem(reason)) throw reason;
      if (reason instanceof ApiError && [401, 403, 404, 410].includes(reason.status)) {
        throw new Error("会议已结束或预览已过期，请关闭预览后重新打开邀请。");
      }
      throw reason;
    } finally {
      joining.current = false;
    }
  };

  const invitation = pass ? new URL(liveInvitation(pass.meeting)).pathname.slice("/m/".length) : "";
  const login = "/login?next=" + encodeURIComponent(invitation ? home + "?invite=" + invitation : home);
  return (
    <main className="mg-page" data-testid="guest-meeting">
      <section className="mg-card">
        <div className="mg-brand"><Landscape /><strong><Video size={22} /> WorkspaceX 会议</strong></div>
        {live ? <div className="mg-form">
          <h1>{pass?.meeting.title}</h1>
          <button className="mg-join" onClick={() => minimize(false)}>返回会议</button>
        </div> : departure ? <div className="mg-form" data-testid="guest-departure" aria-live="polite">
          <h1>{departure.kind === "ended" ? "会议已结束"
            : departure.kind === "disconnected" ? "会议连接已断开" : "你已离开会议"}</h1>
          <p>会议号 {departure.number}</p>
          <p>麦克风、摄像头和屏幕共享均已关闭。</p>
          {departure.kind !== "ended" && (
            <button className="mg-join" onClick={() => retry(departure.link)}>重新加入</button>
          )}
          <a className={departure.kind === "ended" ? "mg-join" : undefined} href={home}>加入其他会议</a>
        </div> : <form className="mg-form" onSubmit={(e) => {
          e.preventDefault();
          if (!waiting && text.trim()) retry(text.trim());
        }}>
          <h1>加入会议</h1>
          <p>无需登录，确认入会前可以预览设备。</p>
          <input aria-label="会议号或邀请链接" data-testid="guest-code" placeholder="输入 9 位会议号或粘贴邀请链接"
            autoComplete="off" maxLength={1500} value={text} disabled={waiting}
            onChange={(e) => { edit(e.target.value); fail(""); search(null); }} />
          {error && <p className="mg-error" role="alert">{error} {lookup && (
            <button type="button" onClick={() => retry(lookup.value)}>重试</button>
          )}</p>}
          <button className="mg-join" data-testid="guest-preview" disabled={waiting || !text.trim()}>
            {waiting ? "正在读取邀请…" : "预览并加入"}
          </button>
          <a href={login}>登录 WorkspaceX</a>
        </form>}
      </section>
      {pass && !live && <Lobby name={pass.displayName} guestLogin={login} ready close={closePreview} join={join}
        intent={{ roomId: pass.meeting.huddleId, expectedId: pass.meeting.huddleId, codeId: pass.meeting.planId,
          distributedVoice: pass.meeting.distributedVoice, avatarV2: pass.meeting.avatarV2, passwordRequired: pass.meeting.passwordRequired, name: pass.meeting.title, mode: pass.meeting.mode === "audio" ? "audio" : "video" }} />}
      {pass && live && <GuestStage live={live} token={pass.token} mini={mini} minimize={minimize}
        abandon={() => { dispose(); leave("left", pass.meeting); }} />}
    </main>
  );
}

function GuestStage({ live, token, mini, minimize, abandon }: {
  live: Active; token: string; mini: boolean; minimize: (value: boolean) => void; abandon: () => void;
}) {
  const subscribe = React.useCallback((notify: () => void) => live.client.onState(notify), [live]);
  const connected = React.useSyncExternalStore(subscribe, () => live.client.connectionState === "connected");
  return <Stage {...live} guest token={token} connected={connected} mini={mini} minimize={minimize} abandon={abandon} />;
}
