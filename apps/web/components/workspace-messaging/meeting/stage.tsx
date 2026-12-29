"use client";

import * as React from "react";
import {
  Captions,
  Check,
  ChevronUp,
  Copy,
  Grid2x2,
  Hand,
  LayoutPanelTop,
  LockKeyhole,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Pin,
  PinOff,
  ScreenShareOff,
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
import { DeviceChooser, elapsed, initials, Modal, Video } from "./common";
import { Panels, type Tab } from "./panels";

function Audio({ stream }: { stream: MediaStream }) {
  const ref = React.useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = React.useState(false);
  const play = React.useCallback(() => {
    void ref.current
      ?.play()
      .then(() => setBlocked(false))
      .catch((e) => {
        if (e.name === "NotAllowedError") setBlocked(true);
      });
  }, []);
  React.useEffect(() => {
    const el = ref.current!;
    el.srcObject = stream;
    play();
    return () => {
      el.srcObject = null;
    };
  }, [stream, play]);
  return (
    <>
      <audio ref={ref} autoPlay />
      {blocked && (
        <button className="mp-primary mt-unblock" onClick={play}>
          点击播放会议声音
        </button>
      )}
    </>
  );
}

function Tile({
  p,
  stream,
  mine,
  focus,
  toggle,
  speaking,
}: {
  p: HuddleParticipant;
  stream?: MediaStream;
  mine: boolean;
  focus: boolean;
  toggle: () => void;
  speaking: (id: string) => void;
}) {
  const [voice, setVoice] = React.useState(false);
  React.useEffect(() => {
    setVoice(false);
    if (!stream?.getAudioTracks().length || p.muted || !window.AudioContext) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const samples = new Uint8Array(analyser.fftSize);
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    void context.resume().catch(() => {});
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const loud = samples.some((v) => Math.abs(128 - v) > 11);
      setVoice(loud);
      if (loud) speaking(p.userId);
    }, 240);
    return () => {
      clearInterval(timer);
      source.disconnect();
      void context.close();
    };
  }, [p.muted, p.userId, stream, speaking]);
  return (
    <button
      className={"mt-tile" + (voice ? " speaking" : "")}
      data-testid="meeting-tile"
      aria-pressed={focus}
      aria-label={(focus ? "取消固定 " : "固定 ") + p.displayName}
      onClick={toggle}
    >
      {stream?.getVideoTracks().length ? (
        <Video stream={stream} mirror={mine} share={p.screenSharing} />
      ) : (
        <span className="mp-initial" data-tone={p.seatIndex % 4}>
          {initials(p.displayName)}
        </span>
      )}
      <span className={"mt-pin" + (focus ? " locked" : "")}>
        {focus ? <PinOff size={15} /> : <Pin size={15} />}
      </span>
      <span className="mt-name">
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
          {p.screenSharing ? " · 正在共享" : ""}
        </span>
      </span>
    </button>
  );
}

function Tool({
  label,
  icon,
  click,
  id,
  active,
  off,
  settings,
  disabled,
}: {
  label: string;
  icon: React.ReactNode;
  click: () => void;
  id: string;
  active?: boolean;
  off?: boolean;
  settings?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="mt-tool">
      <button
        disabled={disabled}
        className={active ? "active" : off ? "off" : ""}
        data-testid={id}
        onClick={click}
      >
        {icon}
        {label}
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
function Invite({ id, room, close }: { id: string; room: string; close: () => void }) {
  const link = new URL("/workspace/messages", window.location.href);
  link.searchParams.set("room", room);
  link.searchParams.set("meeting", id);
  const [copied, setCopied] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  return (
    <Modal title="邀请成员" close={close}>
      <div className="mp-copy">
        <p>仅原会话成员可凭链接加入会议。</p>
        <input
          aria-label="会议链接"
          readOnly
          value={link.href}
          onClick={(e) => e.currentTarget.select()}
        />
        {failed && <p>请选中上方链接手动复制。</p>}
      </div>
      <footer>
        <button className="mp-secondary" onClick={close}>
          关闭
        </button>
        <button
          className="mp-primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link.href);
              setCopied(true);
            } catch {
              setFailed(true);
            }
          }}
        >
          {copied ? (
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
  call,
  token,
  mini,
  minimize,
  connected,
  abandon,
  client,
}: {
  client: WorkspaceYjsClient;
  abandon: () => void;
  call: MeetingCall;
  token: string;
  mini: boolean;
  minimize: (v: boolean) => void;
  connected: boolean;
}) {
  const state = React.useSyncExternalStore(call.subscribe, call.snapshot, call.snapshot);
  const { session, media, segments } = state;
  const { selfId } = call;
  const [tab, select] = React.useState<Tab | undefined>(() =>
    window.innerWidth >= 800 ? "转录" : undefined,
  );
  const [dialog, setDialog] = React.useState<
    "end" | "invite" | "consent" | "audioinput" | "videoinput"
  >();
  const [pin, setPin] = React.useState<string>();
  const [speaker, setSpeaker] = React.useState<string>();
  const [view, setView] = React.useState(false);
  const [captions, setCaptions] = React.useState(false);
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
  const people = session.participants;
  const me = people.find((p) => p.userId === selfId);
  const host = (session.hostUserId ?? session.startedByUserId) === selfId;
  const primary =
    people.find((p) => p.userId === pin) ??
    people.find((p) => p.screenSharing) ??
    (view ? (people.find((p) => p.userId === speaker) ?? people[0]) : undefined);
  const live = useLiveCaptions(client, state, selfId, now);
  const remote = live.at(-1);
  const latest = segments.at(-1);
  const caption = state.interim
    ? "我 · " + state.interim
    : remote
      ? remote.name + " · " + remote.text
      : latest && now - Date.parse(session.startedAt) - latest.endMs < 12000
        ? latest.displayName + " · " + latest.text
        : "";
  const invite = () => setDialog("invite");
  const close = () => setDialog(undefined);
  const toggleTab = (t: Tab) => select(tab === t ? undefined : t);
  const toggleMic = () => void call.media.setMic(!media.mic);
  const tile = (p: HuddleParticipant) => {
    const mine = p.userId === selfId;
    return (
      <Tile
        key={p.userId}
        p={mine ? { ...p, cameraOn: media.cam, muted: !media.mic, screenSharing: media.sharing } : p}
        mine={mine}
        stream={mine ? media.local : media.remote.get(p.userId)}
        focus={pin === p.userId}
        toggle={() => setPin(pin === p.userId ? undefined : p.userId)}
        speaking={speaking}
      />
    );
  };
  const recordingStatus = state.asrError
    ? "转录异常"
    : !media.mic
      ? "转录已暂停"
      : state.listening
        ? "转录中"
        : "准备转录…";
  const duration = elapsed(now - Date.parse(session.startedAt));
  const audio = [...media.remote].map(([id, stream]) =>
    stream.getAudioTracks().length ? <Audio key={id} stream={stream} /> : null,
  );
  const error =
    state.notice || (!connected ? "会议连接已中断，正在重连…" : media.error) || state.asrError;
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
      {mini ? (
        <div className="mp-ui mt-mini">
          {audio}
          <button data-testid="resume-meeting" onClick={() => minimize(false)}>
            {session.title} · {duration} · 返回会议
          </button>
          <button aria-label={media.mic ? "静音" : "解除静音"} onClick={toggleMic}>
            {media.mic ? <Mic size={17} /> : <MicOff size={17} />}
          </button>
          {media.sharing && <button onClick={() => void call.media.setShare(false)}>停止共享</button>}
          {state.record && <span>{recordingStatus}</span>}
          {error && <span>{error}</span>}
        </div>
      ) : (
        <Modal full title={session.title} close={() => minimize(true)}>
          <div className="mt-room" data-testid="meeting-stage">
            {audio}
            <div className="mt-content">
              <div className="mt-main">
                <header className="mt-bar">
                  <div className="mt-bar-left">
                    <LockKeyhole size={15} />
                    <b>{session.title}</b>
                    <span className="mt-time">{duration}</span>
                    {state.record && (
                      <button
                        className="mt-rec"
                        data-live={state.listening && !state.asrError}
                        onClick={() => select("转录")}
                      >
                        <i />
                        {recordingStatus}
                      </button>
                    )}
                  </div>
                  <div className="mt-bar-right">
                    <div className="mt-layout">
                      <button
                        aria-label="切换布局"
                        onClick={() => {
                          setPin(undefined);
                          setView(!view);
                        }}
                      >
                        {view ? <Grid2x2 size={16} /> : <LayoutPanelTop size={16} />}
                        <span>{view ? "宫格视图" : "演讲者视图"}</span>
                      </button>
                    </div>
                    <button
                      data-testid="minimize-meeting"
                      aria-label="最小化"
                      onClick={() => minimize(true)}
                    >
                      <Minimize2 size={17} />
                    </button>
                  </div>
                </header>
                {error && (
                  <div className="mp-status" role="alert">
                    {error}{" "}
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
                <div className="mt-canvas">
                  {primary && people.length > 1 ? (
                    <div className="mt-speaker">
                      {tile(primary)}
                      <div className="mt-strip">{people.filter((p) => p !== primary).map(tile)}</div>
                    </div>
                  ) : (
                    <div
                      className="mt-grid"
                      data-count={people.length}
                      style={
                        people.length > 4
                          ? {
                              gridTemplateColumns:
                                "repeat(" + Math.ceil(Math.sqrt(people.length)) + ",minmax(0,1fr))",
                              gridTemplateRows:
                                "repeat(" +
                                Math.ceil(people.length / Math.ceil(Math.sqrt(people.length))) +
                                ",minmax(0,1fr))",
                            }
                          : undefined
                      }
                    >
                      {people.map(tile)}
                    </div>
                  )}
                  {captions && (
                    <div className="mt-captions" aria-live="polite">
                      <span>{caption || "等待已开启转录的成员发言…"}</span>
                    </div>
                  )}
                </div>
              </div>
              {tab && (
                <Panels
                  live={live}
                  state={state}
                  token={token}
                  selfId={selfId}
                  tab={tab}
                  select={select}
                  invite={invite}
                  consent={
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
                  label={media.mic ? "静音" : "解除静音"}
                  icon={media.mic ? <Mic /> : <MicOff />}
                  click={toggleMic}
                  off={!media.mic}
                  settings={() => setDialog("audioinput")}
                />
                <Tool
                  id="meeting-camera"
                  label={media.cam ? "关闭视频" : "开启视频"}
                  icon={media.cam ? <Camera /> : <VideoOff />}
                  click={() => void call.media.setCamera(!media.cam)}
                  off={!media.cam}
                  settings={() => setDialog("videoinput")}
                />
              </div>
              <div>
                <Tool
                  id="meeting-share"
                  label={media.sharing ? "停止共享" : "共享屏幕"}
                  icon={media.sharing ? <ScreenShareOff /> : <MonitorUp />}
                  click={() => void call.media.setShare(!media.sharing)}
                  active={media.sharing}
                />
                <Tool id="meeting-invite" label="邀请" icon={<UserPlus />} click={invite} />
                <Tool
                  id="meeting-members"
                  label={"成员 (" + people.length + ")"}
                  icon={<Users />}
                  click={() => toggleTab("成员")}
                  active={tab === "成员"}
                />
                <Tool
                  id="meeting-chat"
                  label="聊天"
                  icon={<MessageCircle />}
                  click={() => toggleTab("聊天")}
                  active={tab === "聊天"}
                />
                <Tool
                  id="meeting-captions"
                  label="字幕"
                  icon={<Captions />}
                  click={() => setCaptions(!captions)}
                  active={captions}
                />
                <Tool
                  id="meeting-record"
                  label="实时转录"
                  icon={<Speech />}
                  click={() => toggleTab("转录")}
                  active={tab === "转录"}
                />
                <Tool
                  id="meeting-hand"
                  label={me?.handRaised ? "放下" : "举手"}
                  icon={<Hand />}
                  click={() => call.raiseHand()}
                  active={me?.handRaised}
                />
              </div>
              <button className="mt-end" data-testid="meeting-end" onClick={() => setDialog("end")}>
                {host ? "结束" : "离开"}
              </button>
            </footer>
          </div>
          {dialog === "end" && (
            <Modal title={host ? "结束会议？" : "离开会议？"} close={close}>
              <div className="mp-copy">
                <p>
                  {host
                    ? "结束后全体成员将退出，已转录的发言将整理为报告。若仅离开，主持权将交给下一位成员。"
                    : "离开后将停止发送音视频。会议结束后可在历史会议查看报告。"}
                </p>
              </div>
              <footer>
                <button className="mp-secondary" onClick={close}>
                  取消
                </button>
                <button
                  className="mp-secondary"
                  data-testid="meeting-leave"
                  onClick={() => void call.finish("leave")}
                >
                  离开会议
                </button>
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
          {dialog === "invite" && <Invite id={session.huddleId} room={session.roomId} close={close} />}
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
              close={close}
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
