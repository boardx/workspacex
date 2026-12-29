"use client";

import * as React from "react";
import type { HuddleSession } from "@/lib/workspace-messaging/api";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import {
  HuddleVideoMesh,
  type GridStreams,
  type GridSource,
} from "@/lib/workspace-messaging/huddle-video-mesh";

type Update = (patch: { cameraOn?: boolean; screenSharing?: boolean }) => Promise<void>;

function stop(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

// The stage owns capture. Switching tabs only mounts/unmounts the video sinks.
export function useHuddleVideo(
  session: HuddleSession,
  selfId: string,
  client: WorkspaceYjsClient | null,
  update: Update,
  showGrid: () => void,
  notice: (message: string | null) => void,
) {
  const { roomId, huddleId } = session;
  const [local, setLocal] = React.useState<GridStreams>({});
  const [remote, setRemote] = React.useState<ReadonlyMap<string, GridStreams>>(new Map());
  const capture = React.useRef<GridStreams>({});
  const pending = React.useRef(new Set<GridSource>());
  const mesh = React.useRef<HuddleVideoMesh>();
  const callbacks = React.useRef({ update, showGrid, notice });
  callbacks.current = { update, showGrid, notice };
  const lifetime = React.useRef(0);

  React.useEffect(() => {
    const streams = capture.current;
    const requests = pending.current;
    const generation = lifetime.current;
    return () => {
      lifetime.current = generation + 1;
      requests.clear();
      stop(streams.camera);
      stop(streams.screen);
      delete streams.camera;
      delete streams.screen;
    };
  }, []);

  React.useEffect(() => {
    setRemote(new Map());
    if (!client) return;
    const transport = new HuddleVideoMesh({
      roomId,
      huddleId,
      selfId,
      client,
      onChange: setRemote,
      onError: notice,
    });
    mesh.current = transport;
    // A tab can close without React unmounting the stage. Notify the paired
    // instance before the socket goes away, without leaving for every tab.
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) transport.close();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      transport.close();
      mesh.current = undefined;
    };
  }, [roomId, huddleId, selfId, client, notice]);

  React.useEffect(() => {
    const members = session.participants.map((p) => p.userId);
    mesh.current?.syncPeers(members.includes(selfId) ? members : []);
  }, [session.participants, client, roomId, huddleId, selfId]);

  React.useEffect(() => {
    mesh.current?.setTrack("camera", local.camera?.getVideoTracks()[0] ?? null);
    mesh.current?.setTrack("screen", local.screen?.getVideoTracks()[0] ?? null);
  }, [client, roomId, huddleId, selfId, local]);

  // Order status writes. The browser can end a share before its start request resolves.
  const writes = React.useRef(Promise.resolve());
  function announce(source: GridSource, enabled: boolean) {
    const patch = source === "camera" ? { cameraOn: enabled } : { screenSharing: enabled };
    const generation = lifetime.current;
    const send = callbacks.current.update;
    writes.current = writes.current
      .then(() => {
        if (generation === lifetime.current) return send(patch);
      })
      .catch(() => {
        if (generation !== lifetime.current) return;
        callbacks.current.notice("未能同步视频状态，请检查网络后重试。");
      });
  }

  function release(source: GridSource, stream: MediaStream) {
    if (capture.current[source] !== stream) return;
    delete capture.current[source];
    stop(stream);
    setLocal({ ...capture.current });
    announce(source, false);
  }

  async function toggle(source: GridSource) {
    const screen = source === "screen";
    const streams = capture.current;
    const current = streams[source];
    if (pending.current.has(source)) return;
    notice(null);
    if (current) return release(source, current);
    const generation = lifetime.current;
    pending.current.add(source);
    try {
      const stream = screen
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (generation !== lifetime.current || !track || track.readyState !== "live") {
        stop(stream);
        if (generation === lifetime.current)
          notice(screen ? "共享已结束，请重新选择窗口。" : "摄像头不可用，请重试。");
        return;
      }
      track.addEventListener("ended", () => release(source, stream), { once: true });
      streams[source] = stream;
      setLocal({ ...streams });
      callbacks.current.showGrid();
      announce(source, true);
    } catch {
      if (generation === lifetime.current) {
        notice(
          screen
            ? "未开始共享，请选择窗口或检查屏幕录制权限。"
            : "无法打开摄像头，请检查设备和浏览器权限。",
        );
      }
    } finally {
      if (generation === lifetime.current) pending.current.delete(source);
    }
  }

  return { local, remote, toggle };
}

export function HuddleVideo({
  stream,
  source,
  name,
}: {
  stream: MediaStream;
  source: GridSource;
  name: string;
}) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [retry, setRetry] = React.useState(0);
  const [state, setState] = React.useState<"loading" | "playing" | "blocked">("loading");
  React.useEffect(() => {
    const video = ref.current!;
    video.srcObject = stream;
    setState("loading");
    let active = true;
    void video.play().catch(() => {
      if (active) setState("blocked");
    });
    return () => {
      active = false;
      video.srcObject = null;
    };
  }, [stream, retry]);

  const screen = source === "screen";
  return (
    <>
      <video
        ref={ref}
        data-testid={screen ? "huddle-screen-video" : "huddle-camera-video"}
        aria-label={name + (screen ? "的共享屏幕" : "的摄像头")}
        autoPlay
        playsInline
        muted
        onPlaying={() => setState("playing")}
        onError={() => setState("blocked")}
        className="absolute inset-0 h-full w-full object-contain"
      />
      {state !== "playing" && (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center bg-muted text-sm text-muted-foreground"
        >
          {state === "loading" ? (
            "正在加载画面…"
          ) : (
            <button
              type="button"
              className="rounded-md border bg-card px-3 py-2 text-foreground"
              onClick={() => setRetry((n) => n + 1)}
            >
              点击播放
            </button>
          )}
        </div>
      )}
    </>
  );
}
