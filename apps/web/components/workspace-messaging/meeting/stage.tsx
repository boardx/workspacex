"use client";

import * as React from "react";
import { meetingSuccessor } from "@repo/contracts/workspace-messaging";
import {
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Grid2x2,
  Hand,
  Images,
  LayoutPanelTop,
  ShieldCheck,
  UserRoundPen,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Pin,
  PinOff,
  ScreenShareOff,
  Settings2,
  Speech,
  UserPlus,
  Users,
  Video as Camera,
  VideoOff,
} from "lucide-react";
import type { HuddleParticipant } from "@/lib/workspace-messaging/meeting-api";
import { useLiveCaptions } from "./use-live-captions";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { DeviceChooser, elapsed, initials, Modal } from "./common";
import { MiniMeeting } from "./mini-meeting";
import { BackgroundDialog } from "./background-options";
import { MeetingVideo } from "./meeting-video";
import { meetingCode } from "./meeting-code";
import { liveInvitation, meetingAccess, protectedMeetingAccess } from "./meeting-link";
import { RenameButton, RenameMeeting } from "./rename-meeting";
import { Panels, type Tab } from "./panels";

import { MeetingPlayback } from "./meeting-audio";
import { StageVoiceMeter } from "./stage-voice-meter";
import { CaptionBar, FullScreenButton, PresentationTools, useStageView } from "./stage-controls";
import { useChatDraft } from "./meeting-chat";

import { AvatarTile, useFaceCapture } from "./avatar-tile";

const ChangeAvatar = React.lazy(() => import("./avatar-preview").then(module => ({ default: module.ChangeAvatar })));

function Tile({
  p,
  stream,
  share,
  mine,
  mirror,
  focus,
  toggle,
  speaking,
  meter,
  media,
  primary,
  zoom,
  paused,
  subscribeCamera,
  host,
}: {
  p: HuddleParticipant;
  stream?: MediaStream;
  share: boolean;
  mine: boolean;
  mirror: boolean;
  focus: boolean;
  toggle: () => void;
  speaking: (id: string) => void;
  meter: StageVoiceMeter;
  media: MeetingCall["media"];
  primary: boolean;
  zoom: number;
  paused?: boolean;
  subscribeCamera: boolean;
  host: boolean;
}) {
  const [voice, setVoice] = React.useState(false);
  const tile = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const target = tile.current;
    if (!target || !subscribeCamera || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) media.setCameraVisible(p.userId, entry.isIntersecting);
    });
    observer.observe(target);
    return () => { observer.disconnect(); media.setCameraVisible(p.userId, true); };
  }, [media, p.userId, subscribeCamera]);
  const stopped = !mine && !share && !p.cameraOn && !!p.cameraVersion;
  const video = stopped ? undefined : stream?.getVideoTracks()[0];
  const mic = share || p.muted ? undefined : stream?.getAudioTracks()[0];
  React.useEffect(() => {
    setVoice(false);
    if (!mic) return;
    let active = false;
    return meter.watch(mic, (loud) => {
      if (loud !== active) {
        active = loud;
        setVoice(loud);
      }
      if (loud) speaking(p.userId);
    });
  }, [meter, mic, p.userId, speaking]);
  return (
    <div
      className={"mt-tile" + (voice ? " speaking" : "")}
      ref={tile}
      data-testid="meeting-tile"
      data-self={mine}
      data-primary={primary}
      data-sharing={share}
    >
      {!share && media.avatar ? (
        <AvatarTile motion={media.avatar} id={p.userId} name={p.displayName} speaking={voice} />
      ) : paused ? (
        <span className="mt-video-status" role="status">{share ? "共享画面" : "视频"}已暂停，语音优先</span>
      ) : video || p.cameraOn || share ? (
        <div className="mt-media" data-zoomed={zoom > 100}
          role={zoom > 100 ? "region" : undefined} aria-label={zoom > 100 ? "共享画面，使用方向键滚动查看" : undefined}
          tabIndex={zoom > 100 ? 0 : undefined} style={{ "--mt-zoom": zoom + "%" } as React.CSSProperties}>
          <MeetingVideo media={media} userId={p.userId} track={video} mine={mine} mirror={mirror} share={share} />
        </div>
      ) : (
        <span className="mp-initial" data-tone={p.seatIndex % 4}>
          {initials(p.displayName)}
        </span>
      )}
      <button
        className="mt-focus"
        aria-pressed={focus}
        aria-label={(focus ? "取消固定 " : "固定 ") + p.displayName + (share ? "的共享画面" : "")}
        title={focus ? "取消固定" : share ? "查看共享画面" : media.avatar ? "放大并固定数字人" : "放大并固定视频"}
        onClick={toggle}
      >
        <span className={"mt-pin" + (focus ? " locked" : "")}>
          {focus ? <PinOff size={15} /> : <Pin size={15} />}
        </span>
      </button>
      <span className="mt-name">
        {share && <b>共享中</b>}
        {p.handRaised && <Hand size={15} />}{" "}
        {p.muted ? (
          <MicOff size={15} />
        ) : voice ? (
          <span className="mt-wave">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <Mic size={15} />
        )}
        <span>
          {p.displayName}
          {mine ? "（我）" : ""}
        </span>
        {host && <small>主持人</small>}
      </span>
    </div>
  );
}

function Tool({
  label,
  hands,
  icon,
  click,
  id,
  active,
  off,
  settings,
  disabled,
  shortcut,
}: {
  shortcut?: string;
  label: string;
  hands?: number;
  icon: React.ReactNode;
  click: () => void;
  id: string;
  active?: boolean;
  off?: boolean;
  settings?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className={id === "meeting-background" ? "mt-tool mt-background-tool" : "mt-tool"}>
      <button
        disabled={disabled}
        className={(id === "meeting-share" ? "mt-share " : "") + (active ? "active" : off ? "off" : "")}
        data-testid={id}
        title={shortcut ? label + " (" + shortcut + ")" : id === "meeting-members" ? "成员 (Alt+P)" : id === "meeting-captions" ? "字幕 (Alt+C)" : undefined}
        aria-keyshortcuts={shortcut ?? (id === "meeting-members" ? "Alt+P" : id === "meeting-captions" ? "Alt+C" : undefined)}
        aria-pressed={active}
        onClick={click}
      >
        {icon}
        {label}
        {!!hands && <span className="mt-hands" aria-label={hands + " 人举手"}>{hands}</span>}
      </button>
      {settings && (
        <button
          className="mt-caret"
          aria-label={id === "meeting-mic" ? "切换麦克风" : "切换摄像头"}
          onClick={settings}
        >
          <ChevronUp size={13} />
        </button>
      )}
    </div>
  );
}
function Invite({ link, code, title, standalone, passwordRequired, close, avatarV2 }: {
  avatarV2?: boolean;
  link: string; code: string; title: string; standalone?: boolean; passwordRequired?: boolean; close: () => void;
}) {
  const access = passwordRequired ? protectedMeetingAccess : meetingAccess;
  type CopyKind = "link" | "text" | "code";
  const [copied, setCopied] = React.useState<CopyKind>();
  const [failed, setFailed] = React.useState<string>();
  const invitation = [
    title.replace(/[\r\n]+/g, " "), ...(avatarV2 ? ["数字人会议 V2 · 可免登录加入"] : []),
    "会议号 " + code, access, link,
  ].join("\n");
  const copy = async (kind: CopyKind) => {
    setFailed(undefined);
    const value = kind === "code" ? code.replaceAll(" ", "") : kind === "link" ? link : invitation;
    setCopied(undefined);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
    } catch {
      setFailed(value);
    }
  };
  return (
    <Modal title="邀请成员" close={close}>
      <div className="mp-copy">
        <strong>{title}</strong>
        <p>{access}。{!standalone && "仅原会话成员可以查看会话消息。"}</p>
        <div className="mt-code">
          <span>会议号 <b>{code}</b></span>
          <button className="mp-secondary" data-testid="meeting-copy-code" onClick={() => void copy("code")}>
            {copied === "code" ? <Check size={15} /> : <Copy size={15} />}
            {copied === "code" ? "已复制" : "复制会议号"}
          </button>
        </div>
        <input
          aria-label="会议链接"
          readOnly
          value={link}
          onClick={(e) => e.currentTarget.select()}
        />
        {failed && (avatarV2 ? <>
          <p role="status">无法访问剪贴板，请手动复制下方内容。</p>
          <textarea aria-label="手动复制内容" className="ax-copy" readOnly value={failed}
            rows={failed === invitation ? 5 : 2} onFocus={e => e.currentTarget.select()} />
        </> : <p>无法访问剪贴板，请选中链接手动复制。</p>)}
        {avatarV2 && copied && <span role="status" className="ax-copied">
          {copied === "code" ? "会议号" : copied === "link" ? "链接" : "邀请文字"}已复制到剪贴板
        </span>}
      </div>
      <footer>
        <button className="mp-secondary" onClick={close}>
          关闭
        </button>
        <button className="mp-secondary" onClick={() => void copy("text")}>
          {copied === "text" ? "邀请已复制" : "复制邀请文字"}
        </button>
        <button className="mp-primary" onClick={() => void copy("link")}>
          {copied === "link" ? (
            <>
              <Check size={15} />
              已复制
            </>
          ) : (
            <>
              <Copy size={15} />
              复制邀请链接
            </>
          )}
        </button>
      </footer>
    </Modal>
  );
}

export function Stage({
  guest = false,
  call,
  mirror,
  token,
  mini,
  minimize,
  connected,
  abandon,
  client,
}: {
  client: WorkspaceYjsClient;
  guest?: boolean;
  abandon: () => void;
  call: MeetingCall;
  mirror: boolean;
  token: string;
  mini: boolean;
  minimize: (v: boolean) => void;
  connected: boolean;
}) {
  const state = React.useSyncExternalStore(call.subscribe, call.snapshot, call.snapshot);
  const { session, media, segments } = state;
  const { selfId } = call;
  const visuals = !session.distributedVoice || session.mode === "video";
  const capture = useFaceCapture(call.media.avatar, media.cam ? call.media.camera : undefined);
  const [tab, select] = React.useState<Tab | undefined>(() =>
    !session.distributedVoice && !session.avatarV2 && !guest && window.innerWidth >= 960 ? "转录" : undefined,
  );
  React.useEffect(() => {
    if (session.standalone && tab === "聊天") select(guest ? "成员" : "转录");
  }, [guest, session.standalone, tab]);
  const [dialog, setDialog] = React.useState<
    "end" | "invite" | "consent" | "audioinput" | "videoinput" | "devices" | "avatar" | "rename" | "background"
  >();
  const [audioControls, setAudioControls] = React.useState<HTMLDivElement | null>(null);
  const draft = useChatDraft(token, session.roomId);
  const [speaker, setSpeaker] = React.useState<string>();
  const [meter] = React.useState(() => new StageVoiceMeter());
  const [captions, setCaptions] = React.useState(state.record);
  const [autoHidden, setAutoHidden] = React.useState(false);
  const [now, setNow] = React.useState(Date.now);
  const lastSpeaker = React.useRef(0);
  const speaking = React.useCallback((id: string) => {
    if (Date.now() - lastSpeaker.current > 1800) {
      lastSpeaker.current = Date.now();
      setSpeaker(id);
    }
  }, []);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const people = session.participants.map((p) =>
    p.userId === selfId ? { ...p, cameraOn: media.cam, muted: !media.mic, screenSharing: media.sharing } : p,
  );
  const me = people.find((p) => p.userId === selfId);
  const hostId = session.hostUserId ?? session.startedByUserId;
  const host = hostId === selfId;
  const successor = meetingSuccessor(people, selfId);
  const raised = people.filter((p) => p.handRaised).length;
  // Rendering a shared monitor inside that same monitor creates a capture loop.
  // Opt in per track and only affect the local layout, never the transmitted track.
  const screenTrack = media.sharing ? media.localScreen?.getVideoTracks()[0] : undefined;
  const monitor = screenTrack?.getSettings?.().displaySurface === "monitor" ? screenTrack : undefined;
  const [preview, setPreview] = React.useState<MediaStreamTrack>();
  React.useEffect(() => setPreview(undefined), [monitor]);
  const hidden = !!monitor && preview !== monitor;
  const layout = useStageView(people, speaker, hidden ? selfId : undefined);
  const { screens: sharing, presenter, focused, primary, pin, togglePin, tileCount } = layout;
  const otherPresenter = sharing.find((p) => p.userId !== selfId);
  const presenting = media.sharing || !!presenter;
  const picking = (session.avatarV2 || session.distributedVoice) && !!media.screenPending;
  const shareUnavailable = (session.avatarV2 || session.distributedVoice) && !media.sharing && !picking &&
    typeof navigator.mediaDevices?.getDisplayMedia !== "function";
  const [retryAt, setRetryAt] = React.useState(0);
  const [restored, setRestored] = React.useState(false);
  const disconnected = React.useRef(!connected);
  React.useEffect(() => {
    if (!session.avatarV2) return;
    if (!connected) {
      disconnected.current = true;
      setRestored(false);
    } else if (disconnected.current) {
      disconnected.current = false;
      setRestored(true);
      const timer = setTimeout(() => setRestored(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [connected, session.avatarV2]);
  // Never discard unfinished messages or switch away from active controls.
  const showingPanel = tab !== "转录" || !presenting || !autoHidden;
  const openTab = showingPanel ? tab : undefined;
  const wasHost = React.useRef(host);
  const [handoff, setHandoff] = React.useState(false);
  React.useEffect(() => {
    if (host && !wasHost.current) setHandoff(true);
    if (!host && wasHost.current) setDialog((current) => current === "rename" ? undefined : current);
    wasHost.current = host;
  }, [host]);
  React.useEffect(() => {
    setAutoHidden(presenting);
  }, [presenting]);
  const nextView = focused ? "宫格视图" : presenter ? "共享视图" : "演讲者视图";
  const live = useLiveCaptions(client, state, selfId, now);
  const remote = live.at(-1);
  const latest = segments.at(-1);
  const caption = state.interim
    ? { name: "我", text: state.interim }
    : remote ?? (latest && now - Date.parse(session.startedAt) - latest.endMs < 5000
      ? { name: latest.displayName, text: latest.text } : null);
  const invite = () => setDialog("invite");
  const close = () => setDialog(undefined);
  const changeTab = (t?: Tab) => {
    setAutoHidden(false);
    select(t);
  };
  const toggleTab = (t: Tab) => changeTab(openTab === t ? undefined : t);
  const toggleMic = () => void call.media.setMic(!media.mic);
  const tile = (p: HuddleParticipant, share: boolean) => {
    const mine = p.userId === selfId;
    const camera = mine ? media.local : media.remote.get(p.userId);
    const screen = mine ? media.localScreen : media.remoteScreens?.get(p.userId);
    const legacy = !share && media.legacyScreenIds?.has(p.userId);
    return (
      <Tile
        key={(share ? "screen:" : "camera:") + p.userId}
        p={legacy ? { ...p, cameraOn: false } : p}
        share={share}
        host={hostId === p.userId}
        primary={focused && primary === p && share === !!layout.viewing}
        media={call.media}
        mine={mine}
        mirror={mirror}
        stream={share ? screen : camera}
        subscribeCamera={!!session.distributedVoice && visuals && !mine && !share}
        paused={media.pausedVisuals?.get(p.userId)?.[share ? "screen" : "camera"]}
        focus={(share ? layout.screenPin : pin) === p.userId}
        toggle={() => togglePin(p.userId, share)}
        zoom={share && p.userId === layout.viewing ? layout.zoom : 100}
        speaking={speaking}
        meter={meter}
      />
    );
  };
  const recordingStatus = state.asrError
    ? "我的转录异常"
    : !media.mic
      ? "我的转录已暂停"
      : state.listening
        ? "转录中"
        : "准备转录…";
  const duration = elapsed(now - Date.parse(session.startedAt));
  const audio = <MeetingPlayback selfId={selfId} people={people} media={media} controls={audioControls} />;
  const micAction = media.mic ? "静音" : media.deviceErrors?.mic ? "重试开麦" : "解除静音";
  const toggleCamera = () => void call.media.setCamera(!media.cam && !media.cameraPending);
  const avatarState = capture || (media.mic ? "语音驱动" : "已静音");
  const camAction = session.avatarV2
    ? media.cameraPending ? "取消授权" : media.cam ? "关闭动捕" : media.deviceErrors?.cam ? "重试动捕" : "开启动捕"
    : media.cameraPending ? "取消视频" : !media.cam && media.deviceErrors?.cam ? "重试开镜" : media.cam ? "关闭视频" : "开启视频";
  const mediaInterrupted = session.avatarV2 && media.allPeersInterrupted;
  const error = [
    state.notice || (!connected ? "会议连接已中断，正在重连…" : media.error),
    connected && mediaInterrupted && "语音、形象和共享连接中断，请重试。",
    media.deviceErrors?.mic, media.deviceErrors?.cam, state.asrError,
  ].filter(Boolean).join(" ");
  if (state.closing || state.ended)
    return (
      <Modal title="正在离开会议" close={() => {}}>
        <div className="mp-copy" role="status">
          {state.closing ? "已关闭音视频，正在保存最后的发言…" : state.notice}
        </div>
        {state.ended && !state.closing && (
          <footer>
            {state.unsaved > 0 && (
              <button className="mp-secondary" onClick={() => call.retryFinish(true)}>
                放弃未同步发言
              </button>
            )}
            {!state.unsaved && (
              <button className="mp-secondary" onClick={abandon}>
                仅退出本机
              </button>
            )}
            <button className="mp-primary" onClick={() => call.retryFinish()}>
              重试
            </button>
          </footer>
        )}
      </Modal>
    );
  return (
    <>
      {audio}
      {mini ? (
        <MiniMeeting call={call} media={media} people={people} mirror={mirror} pin={pin}
          presenter={monitor && presenter?.userId === selfId ? otherPresenter : presenter}>
          <button className="mt-resume" data-testid="resume-meeting" aria-label="返回会议" onClick={() => minimize(false)}>
            <b title={session.title}>{session.title}</b>
            <small>{duration} · 返回会议</small>
          </button>
          {raised > 0 && <span role="status">{raised} 人举手</span>}
          <button aria-label={micAction} title={micAction} onClick={toggleMic}>
            {media.mic ? <Mic size={17} /> : <MicOff size={17} />}
          </button>
          {visuals && <button aria-label={camAction} title={camAction} onClick={toggleCamera}>
            {media.cam ? <Camera size={17} /> : <VideoOff size={17} />}
          </button>}
          {media.sharing && (
            <button className="mt-stop" onClick={() => void call.media.setShare(false)}>
              停止我的共享
            </button>
          )}
          {state.record && <span>{recordingStatus}</span>}
          {state.hostNotice && <span role="status">{state.hostNotice}</span>}
          {error && <span role="alert">{error}</span>}
        </MiniMeeting>
      ) : (
        <Modal full title={session.title} close={() => minimize(true)}>
          <div ref={setAudioControls} className="mt-room" data-avatar={session.avatarV2} data-testid="meeting-stage" onKeyDown={(e) => {
            if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.nativeEvent.isComposing || dialog ||
                (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select")))) return;
            if (session.avatarV2 && e.code === "KeyM") toggleMic();
            else if (session.avatarV2 && e.code === "KeyI") invite();
            else if (session.avatarV2 && e.code === "KeyS" && media.sharing) void call.media.setShare(false);
            else if (session.avatarV2 && layout.viewing && ["Equal", "Minus", "Digit0"].includes(e.code)) {
              layout.setZoom(z => e.code === "Digit0" ? 100 : Math.min(300, Math.max(100, z + (e.code === "Equal" ? 25 : -25))));
            }
            else if (e.code === "KeyV") layout.toggleLayout();
            else if (e.code === "KeyC") setCaptions(!captions);
            else if (e.code === "KeyP") toggleTab("成员");
            else return;
            e.preventDefault();
          }}>
            <header className="mt-bar">
              <div className="mt-bar-left">
                <ShieldCheck size={19} />
                {session.avatarV2 && <button className="ax-version" type="button" data-testid="meeting-avatar"
                  aria-haspopup="dialog" aria-label={"更换数字人形象，" + avatarState}
                  title={"更换数字人形象 · " + avatarState} onClick={() => setDialog("avatar")}>
                  <UserRoundPen /><span role="status">{avatarState}</span>
                </button>}
                {session.distributedVoice && <span data-testid="voice-route" role="status">
                  {visuals && "分布式视频 · "}{media.voiceStatus?.role === "desk" ? "本机正在混音" : media.voiceStatus?.role === "leaf"
                    ? "分组语音" : media.voiceStatus?.receiving ? "语音直连" : "分布式语音"}
                </span>}
                <b title={session.title}>{session.title}</b>
                {host && <RenameButton open={() => setDialog("rename")} />}
                <button
                  type="button"
                  className="mt-number"
                  data-testid="stage-meeting-code"
                  onClick={() => setDialog("invite")}
                  title="查看会议号和邀请链接"
                >
                  <span>会议号</span>{meetingCode(session.planId ?? session.huddleId)}
                  <ChevronDown size={13} />
                </button>
                <span className="mt-time">{duration}</span>
                {state.record && (
                  <button
                    className="mt-rec"
                    data-live={state.listening && !state.asrError}
                    onClick={() => changeTab("转录")}
                  >
                    <i />
                    {recordingStatus}
                  </button>
                )}
              </div>
              <div className="mt-bar-right">
                <button className="mt-devices" aria-label="设备设置" onClick={() => setDialog("devices")}>
                  <Settings2 />
                </button>
                <div className="mt-layout">
                  <button
                    aria-label={"切换到" + nextView}
                    title={"切换到" + nextView + " (Alt+V)"}
                    aria-keyshortcuts="Alt+V"
                    disabled={tileCount < 2}
                    onClick={layout.toggleLayout}
                  >
                    {focused ? <Grid2x2 size={16} /> : <LayoutPanelTop size={16} />}
                    <span>{nextView === "演讲者视图" ? "发言人视图" : nextView}</span>
                  </button>
                </div>
                <FullScreenButton />
                <button
                  data-testid="minimize-meeting"
                  aria-label="最小化"
                  onClick={() => minimize(true)}
                >
                  <Minimize2 size={17} />
                </button>
              </div>
            </header>
            <div className="mt-content">
              <div className="mt-main">
                {state.hostNotice && <div className="mp-status" role="status">{state.hostNotice}</div>}
                {handoff && host && (
                  <div className="mp-status" role="status">
                    你已接任主持人，可以结束全体会议。 <button onClick={() => setHandoff(false)}>知道了</button>
                  </div>
                )}
                {media.voiceStatus?.suspended && (
                  <button className="mp-status" type="button" onClick={() => call.media.retryConnections()}>点击恢复本机声音</button>
                )}
                {error && (
                  <div className="mp-status" role="alert">
                    {error}{" "}
                    {session.distributedVoice && (media.voiceStatus?.error || call.serviceReconnecting || !connected) && (
                      <button type="button" disabled={now < retryAt} onClick={() => {
                        setRetryAt(Date.now() + 5000);
                        if (call.serviceReconnecting) call.retryService();
                        else if (!connected) client.reconnectNow();
                        if (media.voiceStatus?.error || media.allPeersInterrupted) call.media.retryConnections();
                      }}>{now < retryAt ? "正在重试…" : "重新连接"}</button>
                    )}
                    {session.avatarV2 && (!connected || call.serviceReconnecting || mediaInterrupted) && (
                      <button type="button" disabled={now < retryAt} onClick={() => {
                        setRetryAt(Date.now() + 5000);
                        if (!connected) client.reconnectNow();
                        else {
                          if (call.serviceReconnecting) call.retryService();
                          if (mediaInterrupted) call.media.retryConnections();
                        }
                      }}>{now < retryAt ? "正在重试…" : "立即重连"}</button>
                    )}
                    {state.asrError && state.record && media.mic && (
                      <button onClick={() => call.retryAsr()}>重试转录</button>
                    )}
                  </div>
                )}
                {!!state.unsaved && (
                  <div className="mp-status">
                    {state.unsaved} 条发言等待同步{" "}
                    <button onClick={() => void call.flush()}>重试</button>
                  </div>
                )}
                {restored && !error && <div className="ax-restored" role="status">会议服务连接已恢复</div>}
                {picking && <div className="mp-status" role="status">正在选择共享内容。仅共享画面，不发送系统声音。</div>}
                {presenting && (
                  <div className="mt-sharing" data-testid="meeting-sharing">
                    <MonitorUp size={17} />
                    <span role="status">
                      {media.sharing
                        ? (monitor ? "正在共享整个屏幕" : "正在共享屏幕") + (session.avatarV2
                          ? " · 仅画面" + (hidden ? " · 本机预览已隐藏" : "")
                          : media.cam ? "，摄像头已开启" : "，摄像头已关闭")
                        : sharing.length === 1 && presenter ? presenter.displayName + " 正在共享屏幕" : sharing.length + " 人正在共享屏幕"}
                    </span>
                    <PresentationTools layout={layout} avatarV2={session.avatarV2}
                      preview={monitor && {
                        visible: !hidden,
                        toggle: () => {
                          setPreview(hidden ? monitor : undefined);
                          if (hidden) layout.choose(selfId);
                        },
                      }}
                      hasCamera={!!primary?.cameraOn && !media.legacyScreenIds?.has(primary.userId)} />
                    {media.sharing && (
                      <button onClick={() => void call.media.setShare(false)}>停止我的共享</button>
                    )}
                  </div>
                )}
                <div className="mt-canvas">
                    {/* Keep the same video elements mounted when pinning or changing layout. */}
                    <div
                      className={focused ? "mt-speaker" : "mt-grid"}
                      data-count={tileCount}
                      data-solo={layout.solo && !!layout.viewing}
                      style={
                        focused ? {
                          "--mt-peers": Math.min(tileCount - 1, 6),
                          "--mt-bands": Math.ceil((tileCount - 1) / 6),
                        } as React.CSSProperties : tileCount > 4
                          ? {
                              gridTemplateColumns:
                                "repeat(" + Math.ceil(Math.sqrt(tileCount)) + ",minmax(0,1fr))",
                              gridTemplateRows:
                                "repeat(" +
                                Math.ceil(tileCount / Math.ceil(Math.sqrt(tileCount))) +
                                ",minmax(0,1fr))",
                            }
                          : undefined
                      }
                    >
                      {people.map((p) => tile(p, false))}
                      {sharing.map((p) => tile(p, true))}
                    </div>
                </div>
                {captions && (
                  <CaptionBar>
                    {caption ? <><b>{caption.name}</b><span>{caption.text}</span></> : "等待已开启转录的成员发言…"}
                  </CaptionBar>
                )}
              </div>
              {tab && (
                <Panels
                  hidden={!showingPanel}
                  draft={draft}
                  pin={pin}
                  togglePin={tileCount > 1 ? togglePin : undefined}
                  participants={people}
                  moderate={host ? (device, targets) => call.moderate(device, targets) : undefined}
                  live={live}
                  state={state}
                  token={token}
                  selfId={selfId}
                  tab={tab}
                  select={changeTab}
                  invite={invite}
                  consent={guest || session.distributedVoice ? null :
                    <button
                      className="mt-consent"
                      disabled={state.busy}
                      data-testid="meeting-consent"
                      onClick={() => (state.record ? void call.toggleRecord() : setDialog("consent"))}
                    >
                      {state.record ? "停止转录我的发言" : "开启我的转录"}
                    </button>
                  }
                />
              )}
            </div>
            <footer className="mt-toolbar">
              <div>
                <Tool
                  id="meeting-mic"
                  shortcut={session.avatarV2 ? "Alt+M" : undefined}
                  label={micAction}
                  icon={media.mic ? <Mic /> : <MicOff />}
                  click={toggleMic}
                  off={!media.mic}
                  settings={() => setDialog("audioinput")}
                />
                {visuals && <Tool
                  id="meeting-camera"
                  label={camAction}
                  icon={media.cam ? <Camera /> : <VideoOff />}
                  click={toggleCamera}
                  off={!media.cam}
                  settings={media.cameraPending ? undefined : () => setDialog("videoinput")}
                />}
                {!session.distributedVoice && !session.avatarV2 && <Tool
                  id="meeting-background"
                  label="视频背景"
                  icon={<Images />}
                  click={() => setDialog("background")}
                  active={!!media.background && media.background !== "none"}
                />}
              </div>
              <div>
                {visuals && <Tool
                  id="meeting-share"
                  disabled={shareUnavailable}
                  shortcut={session.avatarV2 && media.sharing ? "Alt+S" : undefined}
                  label={picking ? "取消等待" : shareUnavailable ? "不支持共享" : media.sharing ? (otherPresenter ? "停止我的共享" : "停止共享") : presenter ? "同时共享" : "共享屏幕"}
                  icon={media.sharing ? <ScreenShareOff /> : <MonitorUp />}
                  click={() => void call.media.setShare(!media.sharing && !picking)}
                  active={media.sharing}
                />}
                <Tool id="meeting-invite" shortcut={session.avatarV2 ? "Alt+I" : undefined} label="邀请" icon={<UserPlus />} click={invite} />
                <Tool
                  id="meeting-members"
                  label={"成员 (" + people.length + ")"}
                  hands={raised}
                  icon={<Users />}
                  click={() => toggleTab("成员")}
                  active={openTab === "成员"}
                />
                {!session.standalone && (
                  <Tool
                    id="meeting-chat"
                    label="聊天"
                    icon={<MessageCircle />}
                    click={() => toggleTab("聊天")}
                    active={openTab === "聊天"}
                  />
                )}
                {!session.distributedVoice && <Tool
                  id="meeting-captions"
                  label="字幕"
                  icon={<Captions />}
                  click={() => setCaptions(!captions)}
                  active={captions}
                />}
                {!session.distributedVoice && !guest && <Tool
                  id="meeting-record"
                  label="实时转录"
                  icon={<Speech />}
                  click={() => toggleTab("转录")}
                  active={openTab === "转录" || openTab === "纪要"}
                />}
                <Tool
                  id="meeting-hand"
                  label={me?.handRaised ? "取消举手" : "举手"}
                  icon={<Hand />}
                  click={() => call.raiseHand()}
                  active={me?.handRaised}
                />
              </div>
              <button className="mt-end" data-testid="meeting-end" onClick={() => setDialog("end")}>
                {host ? "结束会议" : "离开会议"}
              </button>
            </footer>
          </div>
          {dialog === "end" && (
            <Modal title={host ? "结束会议？" : "离开会议？"} close={close}>
              <div className="mp-copy" data-avatar-exit={session.avatarV2}>
                {session.avatarV2 && <>
                  <strong>{session.title}</strong>
                  <p>{people.length} 人参会 · 已进行 {duration}</p>
                  {media.sharing && <p role="status">你正在共享屏幕，退出后将立即停止共享。</p>}
                </>}
                <p>
                  {host
                    ? successor
                      ? "仅离开时，预计由 " + successor.displayName + " 接任主持人。结束会议将让全体 " + people.length + " 人退出，并整理已转录的发言。"
                      : session.avatarV2 ? "没有其他登录成员可以接任主持人。结束后所有人将退出会议。" : "你是最后一位登录参会的成员。离开后会议将结束，并整理已转录的发言。"
                    : guest ? "离开后将关闭麦克风、摄像头和屏幕共享。本次访客身份将失效。"
                      : "离开后将停止发送音视频和共享屏幕。会议结束后可在历史会议查看报告。"}
                </p>
              </div>
              <footer>
                <button className="mp-secondary" onClick={close}>
                  留在会议
                </button>
                {(!session.avatarV2 || !host || successor) && <button
                  className="mp-secondary"
                  data-testid="meeting-leave"
                  onClick={() => void call.finish("leave")}
                >
                  {host ? "仅我离开" : "离开会议"}
                </button>}
                {host && (
                  <button
                    data-testid="end-for-all"
                    className="mp-danger"
                    onClick={() => void call.finish("end")}
                  >
                    结束所有人会议
                  </button>
                )}
              </footer>
            </Modal>
          )}
          {dialog === "invite" && (
            <Invite avatarV2={session.avatarV2} link={liveInvitation(session)} code={meetingCode(session.planId ?? session.huddleId)}
              standalone={session.standalone} passwordRequired={session.passwordRequired} title={session.title} close={close} />
          )}
          {dialog === "rename" && (
            <RenameMeeting title={session.title} save={(title) => call.rename(title)} close={close} />
          )}
          {dialog === "background" && (
            <BackgroundDialog camera={call.media.camera} mirror={mirror} close={close} />
          )}
          {dialog === "avatar" && call.media.avatar && (
            <React.Suspense fallback={<Modal title="正在载入形象" close={close}><div className="mp-copy" role="status">正在准备预览…</div></Modal>}>
              <ChangeAvatar motion={call.media.avatar} name={me?.displayName ?? "我"} close={close} />
            </React.Suspense>
          )}
          {dialog === "devices" && (
            <Modal title="设备设置" close={close}>
              <div className="mp-copy mt-device-actions">
                <button className="mp-secondary" onClick={() => setDialog("audioinput")}>切换麦克风</button>
                <button className="mp-secondary" disabled={media.cameraPending} onClick={() => setDialog("videoinput")}>切换摄像头</button>
                {session.avatarV2 && <button className="mp-secondary" onClick={() => setDialog("avatar")}>更换数字人形象</button>}
                {!session.avatarV2 && <button className="mp-secondary" onClick={() => setDialog("background")}>视频背景</button>}
              </div>
            </Modal>
          )}
          {dialog === "consent" && (
            <Modal title="转录我的发言" close={close}>
              <div className="mp-copy">
                <p>
                  仅在开麦时识别你的发言。云端识别会使用账户额度。参会人可以查看和导出逐字稿与报告，你可以随时停止转录。
                </p>
              </div>
              <footer>
                <button className="mp-secondary" onClick={close}>
                  取消
                </button>
                <button
                  className="mp-primary"
                  onClick={() => {
                    close();
                    void call.toggleRecord();
                  }}
                >
                  同意并开启
                </button>
              </footer>
            </Modal>
          )}
          {(dialog === "audioinput" || dialog === "videoinput") && (
            <DeviceChooser
              kind={dialog}
              enabled={dialog === "audioinput" ? media.mic : media.cam}
              activeId={call.media.deviceId(dialog === "audioinput" ? "mic" : "cam")}
              close={() => {
                if (dialog === "videoinput" && media.cameraPending) call.media.camera.cancel();
                close();
              }}
              change={(id) =>
                dialog === "audioinput" ? call.media.setMic(true, id) : call.media.setCamera(true, id)
              }
            />
          )}
        </Modal>
      )}
    </>
  );
}
