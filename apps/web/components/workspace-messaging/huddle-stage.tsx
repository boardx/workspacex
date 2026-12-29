"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  Box,
  Captions,
  FileText,
  Hand,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Presentation,
  Smile,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BoardFabricSurface,
  type BoardPreviewTool,
} from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import { cn } from "@/lib/utils";
import type { HuddleSession, HuddleTheme } from "@/lib/workspace-messaging/api";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { useWorkspaceYjsEvent, useYjsHuddleWhiteboard, useYjsSharedNotes } from "@/lib/workspace-messaging/use-workspace-yjs";
import { WebRtcVoiceMesh } from "@/lib/workspace-messaging/webrtc-voice-mesh";
import { computeSpatialAudioGain } from "@/lib/workspace-messaging/audio-cues";
import type { SpatialReactionBurst } from "./spatial-meeting-scene";
import { HuddleVideo, useHuddleVideo } from "./huddle-video";
import { UserPresenceAvatar } from "./presence-badge";
import { WorkspaceXButterflyLoader } from "@/components/shell/workspacex-butterfly-loader";

const SpatialMeetingScene = dynamic(
  () => import("./spatial-meeting-scene").then((m) => m.SpatialMeetingScene),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="flex h-full flex-col items-center justify-center gap-3 bg-background/80">
        <WorkspaceXButterflyLoader size="md" showProgressTrack />
        <span className="text-xs text-muted-foreground">正在载入 3D 空间会议室…</span>
      </div>
    ),
  },
);

const HUDDLE_EMOJIS = ["👏", "🎉", "❤️", "👍", "😂", "🔥"] as const;
const noop = () => {};

/**
 * Zoom + 3D Spatial Huddle Stage:
 * - Switches seamlessly between 3D Spatial Room, 2D Shared Whiteboard, and Zoom Participant Grid
 * - Real Web Audio mic level detection (graceful fallback when mic unavailable)
 * - Independent local and remote camera / screen share tracks
 * - Yjs-synced reaction bursts, seat positions, shared whiteboard, and Y.Text meeting notes
 */
export function HuddleStage({
  session,
  selfUserId,
  yjsClient,
  onUpdateMe,
  onLeave,
  onMinimize,
  onGenerateMeetingRecap,
}: {
  session: HuddleSession;
  selfUserId: string;
  yjsClient: WorkspaceYjsClient | null;
  onUpdateMe: (patch: {
    muted?: boolean;
    cameraOn?: boolean;
    screenSharing?: boolean;
    handRaised?: boolean;
    speaking?: boolean;
    seatIndex?: number;
    mode?: "audio" | "video" | "3d";
    theme?: HuddleTheme;
  }) => Promise<void>;
  onLeave: () => Promise<void>;
  onMinimize: () => void;
  onGenerateMeetingRecap?: (notesText: string) => Promise<void>;
}) {
  const [stageView, setStageView] = React.useState<"3d" | "2d" | "grid">(session.mode === "3d" ? "3d" : "grid");
  const [boardTool, setBoardTool] = React.useState<BoardPreviewTool>("select");
  const [zoom, setZoom] = React.useState(1);
  const [showNotes, setShowNotes] = React.useState(false);
  const [showReactions, setShowReactions] = React.useState(false);
  const [reactions, setReactions] = React.useState<SpatialReactionBurst[]>([]);
  const [audioLevel, setAudioLevel] = React.useState(0);
  const [mediaNotice, setMediaNotice] = React.useState<string | null>(null);
  const [aiFacilitatorEnabled, setAiFacilitatorEnabled] = React.useState(true);
  const [captionsOn, setCaptionsOn] = React.useState(false);
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [recapBusy, setRecapBusy] = React.useState(false);

  React.useEffect(() => {
    if (!mediaNotice) return;
    const timer = setTimeout(() => setMediaNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [mediaNotice]);

  // Live Zoom-style meeting duration timer
  React.useEffect(() => {
    const startMs = Date.parse(session.startedAt) || Date.now();
    const update = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [session.startedAt]);

  const formattedElapsed = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const effectiveParticipants = React.useMemo(() => {
    if (!aiFacilitatorEnabled) return session.participants;
    const usedSeats = new Set(session.participants.map((p) => p.seatIndex));
    let aiSeat = 3;
    if (usedSeats.has(aiSeat)) {
      for (let i = 0; i < 8; i++) {
        if (!usedSeats.has(i)) { aiSeat = i; break; }
      }
    }
    return [
      ...session.participants,
      {
        userId: "wsx-ai-facilitator",
        displayName: "✨ AI 记录员",
        avatarUrl: null,
        color: "#0ea5e9",
        muted: !captionsOn,
        cameraOn: false,
        screenSharing: false,
        handRaised: false,
        speaking: captionsOn || recapBusy,
        seatIndex: aiSeat,
        joinedAt: session.startedAt,
      },
    ];
  }, [session.participants, session.startedAt, aiFacilitatorEnabled, captionsOn, recapBusy]);

  const micStreamRef = React.useRef<MediaStream | null>(null);
  const micRequest = React.useRef<symbol | null>(null);
  const { local, remote, toggle } = useHuddleVideo(
    session, selfUserId, yjsClient, onUpdateMe, () => setStageView("grid"), setMediaNotice,
  );

  const { text: sharedNotes, updateText: setSharedNotes } = useYjsSharedNotes(yjsClient, session.roomId);
  const { objects: boardObjects, setBoardObjects } = useYjsHuddleWhiteboard(yjsClient, session.roomId);

  const me = session.participants.find((p) => p.userId === selfUserId);
  const muted = me?.muted ?? true;
  const cameraOn = !!local.camera;
  const screenSharing = !!local.screen;
  const shares = session.participants.flatMap((p) => {
    const stream = p.userId === selfUserId ? local.screen : remote.get(p.userId)?.screen;
    return stream ? [{ user: p, stream }] : [];
  });
  const handRaised = me?.handRaised ?? false;
  const mySeat = me?.seatIndex ?? 0;

  // Listen to Yjs reaction bursts from peers
  useWorkspaceYjsEvent(yjsClient, (event) => {
    if (event.type === "huddle-signal" && event.roomId === session.roomId && event.signalType === "reaction") {
      const emoji = typeof event.payload.emoji === "string" ? event.payload.emoji : "👏";
      const burst: SpatialReactionBurst = {
        id: `${event.fromUserId}-${Date.now()}-${Math.random()}`,
        userId: event.fromUserId,
        emoji,
        createdAt: Date.now(),
      };
      setReactions((prev) => [...prev.slice(-12), burst]);
    }
  });

  // Expire reaction bursts after 3 seconds
  React.useEffect(() => {
    if (reactions.length === 0) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const cutoff = Date.now() - 3_000;
      setReactions((prev) => prev.filter((r) => r.createdAt > cutoff));
    }, 500);
    return () => clearInterval(timer);
  }, [reactions.length]);

  // Clean up local media tracks on unmount
  React.useEffect(() => {
    return () => {
      micRequest.current = null;
      if (micRafRef.current !== null) {
        cancelAnimationFrame(micRafRef.current);
        micRafRef.current = null;
      }
      void micAudioCtxRef.current?.close().catch(() => {});
      micAudioCtxRef.current = null;
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    };
  }, []);

  const micAudioCtxRef = React.useRef<AudioContext | null>(null);
  const micRafRef = React.useRef<number | null>(null);
  const voiceMeshRef = React.useRef<WebRtcVoiceMesh | null>(null);

  // Connect real multi-party WebRtcVoiceMesh for 3D Huddle audio & keep peers synced
  React.useEffect(() => {
    if (!yjsClient) return;
    let active = true;
    const mesh = new WebRtcVoiceMesh(
      session.roomId,
      selfUserId,
      yjsClient,
      (speaking) => {
        if (active) void onUpdateMe({ speaking });
      },
    );
    const unsub = mesh.subscribe((st) => {
      setAudioLevel(st.audioLevel);
      if (st.errorMessage) setMediaNotice(st.errorMessage);
    });
    voiceMeshRef.current = mesh;
    const peerIds = session.participants.map((p) => p.userId).filter((id) => id !== selfUserId);
    void mesh.join(peerIds, { startMuted: muted });
    return () => {
      active = false;
      unsub();
      voiceMeshRef.current = null;
      mesh.leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.roomId, selfUserId, yjsClient]);

  const participantKey = session.participants.map((p) => p.userId).sort().join(",");
  React.useEffect(() => {
    if (!voiceMeshRef.current) return;
    const peerIds = session.participants.map((p) => p.userId).filter((id) => id !== selfUserId);
    voiceMeshRef.current.syncPeers(peerIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantKey, selfUserId]);

  const stopMicMeter = () => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micAudioCtxRef.current) {
      void micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    micStreamRef.current?.getAudioTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
  };

  // Mic toggle backed by WebRtcVoiceMesh (with local Web Audio meter fallback when mesh is unavailable)
  const toggleMic = async () => {
    const request = Symbol();
    micRequest.current = request;
    const nextMuted = !muted;
    setMediaNotice(null);
    if (voiceMeshRef.current) {
      await voiceMeshRef.current.setMuted(nextMuted);
      if (request !== micRequest.current) return;
      if (nextMuted) setAudioLevel(0);
      await onUpdateMe({ muted: nextMuted, speaking: !nextMuted });
      return;
    }
    if (!nextMuted && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        stopMicMeter();
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (request !== micRequest.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        micStreamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          micAudioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const sample = () => {
            if (!micStreamRef.current || micAudioCtxRef.current !== ctx) {
              return;
            }
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            setAudioLevel(Math.min(100, Math.round(avg * 1.4)));
            micRafRef.current = requestAnimationFrame(sample);
          };
          micRafRef.current = requestAnimationFrame(sample);
        }
      } catch {
        if (request === micRequest.current) setMediaNotice("无法打开麦克风，请检查设备和浏览器权限。");
        return;
      }
    } else if (nextMuted) {
      stopMicMeter();
      setAudioLevel(0);
    }
    await onUpdateMe({ muted: nextMuted, speaking: !nextMuted });
  };

  const sendReaction = (emoji: string) => {
    const burst: SpatialReactionBurst = {
      id: `${selfUserId}-${Date.now()}`,
      userId: selfUserId,
      emoji,
      createdAt: Date.now(),
    };
    setReactions((prev) => [...prev.slice(-12), burst]);
    yjsClient?.sendHuddleSignal(session.roomId, "reaction", { emoji });
    setShowReactions(false);
  };

  return (
    <section
      data-testid="workspace-huddle-stage"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      {/* Top Huddle Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-success animate-pulse" aria-hidden />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-foreground">{session.title}</h2>
            <p className="text-[11px] text-muted-foreground">
              {session.participants.length} 人在线 · {formattedElapsed} · Yjs 空间同步
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
          <Button
            type="button"
            size="sm"
            variant={stageView === "3d" ? "primary" : "ghost"}
            className="h-7 gap-1 px-2.5 text-xs"
            data-testid="huddle-view-3d"
            onClick={() => {
              setStageView("3d");
              void onUpdateMe({ mode: "3d" });
            }}
          >
            <Box className="h-3.5 w-3.5" aria-hidden />3D 空间
          </Button>
          <Button
            type="button"
            size="sm"
            variant={stageView === "2d" ? "primary" : "ghost"}
            className="h-7 gap-1 px-2.5 text-xs"
            data-testid="huddle-view-2d"
            onClick={() => setStageView("2d")}
          >
            <Presentation className="h-3.5 w-3.5" aria-hidden />共享白板
          </Button>
          <Button
            type="button"
            size="sm"
            variant={stageView === "grid" ? "primary" : "ghost"}
            className="h-7 gap-1 px-2.5 text-xs"
            data-testid="huddle-view-grid"
            onClick={() => {
              setStageView("grid");
              void onUpdateMe({ mode: "video" });
            }}
          >
            <Users className="h-3.5 w-3.5" aria-hidden />会议宫格
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={aiFacilitatorEnabled ? "secondary" : "outline"}
            className="h-7 gap-1 text-xs"
            onClick={() => setAiFacilitatorEnabled((v) => !v)}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />AI 助手入席
          </Button>
          <Button
            type="button"
            size="sm"
            variant={captionsOn ? "primary" : "outline"}
            className="h-7 gap-1 text-xs"
            onClick={() => setCaptionsOn((v) => !v)}
          >
            <Captions className="h-3.5 w-3.5" aria-hidden />{captionsOn ? "实时字幕开" : "实时字幕"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={showNotes ? "secondary" : "outline"}
            className="h-7 gap-1 text-xs"
            onClick={() => setShowNotes((v) => !v)}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden />协作纪要
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => {
            if (cameraOn || screenSharing) {
              void onUpdateMe({ cameraOn: false, screenSharing: false }).catch(() => {});
            }
            onMinimize();
          }}>
            收起回到聊天
          </Button>
        </div>
      </header>

      {/* Stage Area */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative min-h-72 overflow-hidden bg-muted/30">
          {stageView === "3d" && (
            <SpatialMeetingScene
              objects={boardObjects}
              participants={effectiveParticipants}
              selfUserId={selfUserId}
              theme={session.theme}
              reactions={reactions}
              onSelectSeat={(seatIndex) => {
                void onUpdateMe({ seatIndex });
                yjsClient?.sendHuddleSignal(session.roomId, "seat", { seatIndex });
              }}
              onChangeTheme={(theme) => void onUpdateMe({ theme })}
              onFallbackTo2D={() => setStageView("2d")}
            />
          )}

          {stageView === "2d" && (
            <div className="relative h-full w-full">
              <BoardFabricSurface
                tool={boardTool}
                initialObjects={boardObjects}
                externalObjects={boardObjects}
                zoom={zoom}
                fitSignal={0}
                selectionRequest={null}
                onZoomChange={setZoom}
                onSelectionChange={noop}
                onObjectsChange={setBoardObjects}
              />
              <div className="absolute left-3 top-3 flex gap-1 rounded-lg border border-border bg-card p-1 shadow-sm">
                <Button size="sm" variant={boardTool === "select" ? "secondary" : "ghost"} className="h-7 text-xs" onClick={() => setBoardTool("select")}>
                  选择
                </Button>
                <Button size="sm" variant={boardTool === "sticky" ? "secondary" : "ghost"} className="h-7 text-xs" onClick={() => setBoardTool("sticky")}>
                  便签
                </Button>
              </div>
            </div>
          )}

          {stageView === "grid" && (
            <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-4">
              {shares.map(({ user, stream }) => (
                <div key={user.userId} className="relative min-h-56 flex-1 overflow-hidden rounded-xl bg-black">
                  <HuddleVideo stream={stream} source="screen" name={user.displayName} />
                  <span className="absolute left-3 top-3 rounded-md bg-black/70 px-2 py-0.5 text-xs text-white">
                    {user.userId === selfUserId ? "正在共享屏幕" : user.displayName + " 正在共享屏幕"}
                  </span>
                </div>
              ))}
              <div className={cn("grid gap-3", shares.length
                ? "shrink-0 auto-cols-[minmax(14rem,18rem)] grid-flow-col justify-[safe_center] overflow-x-auto"
                : "flex-1 auto-rows-fr grid-cols-1",
                !shares.length && session.participants.length > 1 && "sm:grid-cols-2",
                !shares.length && session.participants.length > 4 && "lg:grid-cols-3",
              )}>
                {session.participants.map((p) => {
                  const spatial = computeSpatialAudioGain(mySeat, p.seatIndex);
                  const isSelf = p.userId === selfUserId;
                  const camera = isSelf ? local.camera : remote.get(p.userId)?.camera;
                  return (
                    <div
                      key={p.userId}
                      className={cn(
                        "relative flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-xl border",
                        shares.length ? "h-36" : "min-h-48",
                        camera ? "bg-black text-white" : "bg-card",
                        p.speaking && !p.muted ? "border-success ring-2 ring-success/30" : "border-border",
                      )}
                    >
                      {camera ? (
                        <HuddleVideo stream={camera} source="camera" name={p.displayName} />
                      ) : (
                        <UserPresenceAvatar
                          userId={p.userId}
                          displayName={p.displayName}
                          avatarUrl={p.avatarUrl}
                          presence="in_huddle"
                          size="lg"
                        />
                      )}
                      <div className={cn(camera ? "absolute bottom-2 left-2 max-w-[90%] rounded-md bg-black/70 px-2 py-1" : "mt-2.5")}>
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{p.displayName}{isSelf ? " (我)" : ""}</span>
                          {p.handRaised && <span title="举手">✋</span>}
                        </div>
                        <div className={cn("mt-1 flex items-center gap-2 text-[11px]", !camera && "text-muted-foreground")}>
                          <span>座位 #{p.seatIndex + 1}</span>
                          {!isSelf && (
                            <span className="inline-flex items-center gap-0.5" title="3D 空间音频衰减增益">
                              <Volume2 className="h-3 w-3" />{Math.round(spatial.gain * 100)}%
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "absolute right-2.5 top-2.5 rounded-full p-1",
                          camera ? "bg-black/70 text-white" : p.muted ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success",
                        )}
                      >
                        {p.muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Floating 2D Reaction Overlay */}
          {stageView !== "3d" && reactions.length > 0 && (
            <div className="pointer-events-none absolute bottom-4 right-4 flex gap-1.5">
              {reactions.slice(-5).map((r) => (
                <span key={r.id} className="animate-bounce text-2xl drop-shadow">
                  {r.emoji}
                </span>
              ))}
            </div>
          )}

          {mediaNotice && (
            <p role="status" className="absolute bottom-3 left-3 rounded-lg border border-border bg-popover px-3 py-1.5 text-xs text-muted-foreground shadow">
              {mediaNotice}
            </p>
          )}
        </div>

        {/* Y.Text Live Collaborative Meeting Notes Drawer + AI Meeting Scribe */}
        {showNotes && (
          <aside className="flex w-full flex-col border-l border-border bg-panel p-3 lg:w-80">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">实时共享会议纪要（Yjs Y.Text）</h3>
              {onGenerateMeetingRecap && (
                <Button
                  type="button"
                  size="sm"
                  className="h-6 gap-1 px-2 text-[11px]"
                  disabled={recapBusy}
                  onClick={() => {
                    setRecapBusy(true);
                    void onGenerateMeetingRecap(sharedNotes).finally(() => setRecapBusy(false));
                  }}
                >
                  <Sparkles className="h-3 w-3" />{recapBusy ? "生成中…" : "AI 纪要"}
                </Button>
              )}
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground">所有参会者输入实时合并，一键生成 AI 决议与待办。</p>
            <textarea
              value={sharedNotes}
              onChange={(e) => setSharedNotes(e.target.value)}
              placeholder="记录本次会议议程、决策与行动项…"
              className="min-h-48 flex-1 resize-none rounded-lg border border-border bg-background p-2.5 text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus:border-primary"
            />
          </aside>
        )}
      </div>

      {/* Bottom Zoom-Style Control Dock */}
      <footer className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border bg-card px-4 py-2.5">
        <Button
          type="button"
          size="sm"
          variant={muted ? "outline" : "primary"}
          onClick={() => void toggleMic()}
          data-testid="huddle-toggle-mic"
          className="gap-1.5"
        >
          {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          <span>{muted ? "取消静音" : `静音 ${audioLevel > 5 ? `(${audioLevel}%)` : ""}`}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={cameraOn ? "primary" : "outline"}
          onClick={() => void toggle("camera")}
          className="gap-1.5"
        >
          {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          <span>{cameraOn ? "关闭镜头" : "开启镜头"}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={screenSharing ? "primary" : "outline"}
          onClick={() => void toggle("screen")}
          className="gap-1.5"
        >
          <MonitorUp className="h-4 w-4" />
          <span>{screenSharing ? "停止共享" : "共享屏幕"}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={handRaised ? "secondary" : "outline"}
          onClick={() => void onUpdateMe({ handRaised: !handRaised })}
          className="gap-1.5"
        >
          <Hand className="h-4 w-4" />
          <span>{handRaised ? "放下举手" : "举手发言"}</span>
        </Button>

        <div className="relative">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowReactions((v) => !v)}
            className="gap-1.5"
          >
            <Smile className="h-4 w-4" />回应
          </Button>
          {showReactions && (
            <div className="absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 gap-1 rounded-full border border-border bg-popover px-2.5 py-1 shadow-lg">
              {HUDDLE_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => sendReaction(em)}
                  className="rounded-full p-1 text-lg transition-transform hover:scale-125 hover:bg-muted"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={() => void onLeave()}
          data-testid="huddle-leave"
          className="ml-2 gap-1.5"
        >
          <PhoneOff className="h-4 w-4" />离开会议
        </Button>
      </footer>
    </section>
  );
}
