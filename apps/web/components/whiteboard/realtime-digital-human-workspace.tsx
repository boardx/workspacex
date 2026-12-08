"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, PhoneOff, Volume2, VolumeX } from "lucide-react";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";
import { Button } from "@/components/ui/button";
import { LiveBoard } from "./live-board";
import { describeOmniStartFailure, openOmniConversation, type OmniConversationHandle } from "@/lib/live-omni-conversation";

export function RealtimeDigitalHumanWorkspace({ boardId, returnTo }: { boardId: string; returnTo?: string }): JSX.Element {
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>([]);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [avatarState, setAvatarState] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [liveStatus, setLiveStatus] = useState<"idle" | "connecting" | "live">("idle");
  const [liveError, setLiveError] = useState<string | null>(null);
  const [userTranscript, setUserTranscript] = useState("");
  const [assistantTranscript, setAssistantTranscript] = useState("");
  const liveHandle = useRef<OmniConversationHandle | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const handle = liveHandle.current;
      liveHandle.current = null;
      if (handle) void handle.stop();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const speak = useCallback((text: string) => {
    if (!speechEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "zh-CN";
    utterance.onstart = () => setAvatarState("speaking");
    utterance.onend = () => setAvatarState("idle");
    utterance.onerror = () => setAvatarState("idle");
    window.speechSynthesis.speak(utterance);
  }, [speechEnabled]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setAvatarState("idle");
  }, []);

  const stateLabel = liveStatus === "connecting" ? "正在连接" : liveStatus === "idle" && avatarState === "idle" ? "通话未开始" :
    { idle: "通话已连接", listening: "正在聆听", thinking: "正在思考", speaking: "正在回答" }[avatarState];

  const toggleLiveConversation = useCallback(async () => {
    if (liveHandle.current) {
      const handle = liveHandle.current;
      liveHandle.current = null;
      await handle.stop();
      setLiveStatus("idle");
      setAvatarState("idle");
      return;
    }
    setLiveError(null);
    setLiveStatus("connecting");
    stopSpeech();
    try {
      const handle = await openOmniConversation(boardId, {
        onReady: () => {
          if (!mounted.current) return;
          setUserTranscript("");
          setAssistantTranscript("");
          setLiveStatus("live");
        },
        onUserSpeech: (speaking) => setAvatarState(speaking ? "listening" : "thinking"),
        onUserTranscript: (text, final) => setUserTranscript((current) => final ? text : text || current),
        onAssistantTranscript: (text, final) => setAssistantTranscript((current) => final ? text : `${current}${text}`),
        onAssistantAudio: (speaking) => setAvatarState(speaking ? "speaking" : "idle"),
        onError: (message) => { setLiveError(message); setAvatarState("idle"); },
        onClosed: () => { liveHandle.current = null; setLiveStatus("idle"); setAvatarState("idle"); },
      });
      if (!mounted.current) await handle.stop();
      else liveHandle.current = handle;
    } catch (error) {
      setLiveStatus("idle");
      setAvatarState("idle");
      setLiveError(describeOmniStartFailure(error));
    }
  }, [boardId, stopSpeech]);

  return (
    <div className="grid min-h-svh min-w-0 bg-background lg:h-svh lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="h-[48svh] min-h-72 min-w-0 lg:h-auto"><LiveBoard boardId={boardId} onSelectionChange={setSelectedObjectIds} /></div>
      <aside className="flex min-h-0 min-w-0 flex-col border-t border-border bg-card lg:border-l lg:border-t-0" data-testid="realtime-digital-human-panel">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h1 className="text-16 font-semibold">白板语音协作</h1>
            {returnTo && <Link href={returnTo} className="text-12 text-primary underline">返回项目室</Link>}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { stopSpeech(); setSpeechEnabled((value) => !value); }}
            aria-label={speechEnabled ? "关闭语音播报" : "开启语音播报"}
          >
            {speechEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>
        </header>
        <div className="flex items-center gap-3 border-b border-border bg-accent/40 px-4 py-3" data-testid="digital-human-avatar" data-state={avatarState}>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-card text-primary"><Mic aria-hidden className="size-4" /></span>
          <div>
            <p className="text-14 font-semibold">WorkspaceX 数字人</p>
            <p className="text-12 text-muted-foreground" role="status">{stateLabel}</p>
          </div>
          {selectedObjectIds.length > 0 && <p className="ml-auto text-12 text-muted-foreground">已选 {selectedObjectIds.length} 项</p>}
        </div>
        <section className="space-y-2 border-b border-border px-4 py-3" aria-label="实时语音通话">
          <Button className="w-full" variant={liveStatus === "live" ? "destructive" : "primary"} onClick={() => void toggleLiveConversation()} disabled={liveStatus === "connecting"}>
            {liveStatus === "live" ? <PhoneOff className="mr-2 h-4 w-4" /> : <Mic className="mr-2 h-4 w-4" />}
            {liveStatus === "connecting" ? "正在连接…" : liveStatus === "live" ? "结束实时通话" : liveError ? "重试实时对话" : "开始实时对话"}
          </Button>
          {liveStatus === "live" && <p className="text-12 text-muted-foreground">你可以随时打断。通话转写在当前页面查看。</p>}
          {userTranscript ? <p className="text-12"><span className="font-medium">你：</span>{userTranscript}</p> : null}
          {assistantTranscript ? <p className="text-12"><span className="font-medium">数字人：</span>{assistantTranscript}</p> : null}
          {liveError && <div className="rounded-md border border-border bg-muted/40 p-3 text-12" role="alert">
            <p className="font-medium">{liveError}</p>
            <p className="mt-1 text-muted-foreground">{returnTo ? "回到项目室，可把任务转为文字并共享给组员。" : "你可以在下方继续输入文字。"}</p>
            {returnTo && <Link href={returnTo} className="mt-2 inline-block text-primary underline">回项目室交代任务</Link>}
          </div>}
        </section>
        <div className="min-h-64 flex-1 overflow-auto">
          <CopilotKitV2Panel
            realtimeContext={{ boardId, selectedObjectIds }}
            onAssistantText={speak}
            onRunStateChange={({ isRunning }) => setAvatarState((current) => isRunning ? "thinking" : current === "thinking" ? "idle" : current)}
            onVoiceStateChange={(state) => setAvatarState(state)}
          />
        </div>
        <div className="border-t border-border px-4 py-2">
          <Button size="sm" variant="ghost" className="w-full" onClick={stopSpeech}>只停止说话，任务继续</Button>
        </div>
      </aside>
    </div>
  );
}
