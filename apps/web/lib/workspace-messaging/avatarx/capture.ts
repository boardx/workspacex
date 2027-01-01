import type { MeetingCamera } from "../meeting-camera";
import type { AvatarMotion } from "./motion";

type Consumer = { motion: AvatarMotion; report: (value: string) => void };
const sessions = new WeakMap<MeetingCamera, ReturnType<typeof createCapture>>();

export function attachCapture(camera: MeetingCamera, track: MediaStreamTrack, consumer: Consumer) {
  if (camera.snapshot().source !== track || track.readyState !== "live") return;
  let session = sessions.get(camera);
  if (!session || session.track !== track) {
    session?.close();
    session = createCapture(camera, track);
    sessions.set(camera, session);
  }
  return session.attach(consumer);
}

// Only the worker and its private video follow the camera across the lobby/call
// handoff. Never deliver a frame captured for a previous consumer to a new one.
function createCapture(camera: MeetingCamera, track: MediaStreamTrack) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  let worker: Worker | undefined;
  let current: Consumer | undefined;
  let pending: Consumer | undefined;
  let disposed = false;
  let timer: number | undefined;
  let retry: number | undefined;
  let idle: number | undefined;
  let startupDeadline = 0;
  let loadingModel = false;
  let last = 0;
  const unsubscribe = camera.subscribe(() => {
    if (camera.snapshot().source !== track) close();
  });

  function close() {
    if (disposed) return;
    disposed = true;
    sessions.delete(camera);
    unsubscribe();
    clearTimeout(timer);
    clearTimeout(retry);
    clearTimeout(idle);
    worker?.terminate();
    video.pause();
    video.srcObject = null;
    current?.motion.publish();
    current = pending = undefined;
  }
  function fail() {
    if (disposed) return;
    close();
    camera.failTracking(track);
  }
  const visible = () => !document.hidden && !track.muted && track.enabled;

  async function capture() {
    if (disposed || !worker || track.readyState !== "live") return;
    const target = current;
    if (!target || !visible() || video.readyState < 2) {
      timer = window.setTimeout(capture, 250);
      return;
    }
    try {
      last = performance.now();
      const frame = await createImageBitmap(video);
      if (disposed || track.readyState !== "live") return frame.close();
      if (target !== current || !visible()) {
        frame.close();
        timer = window.setTimeout(capture, 100);
        return;
      }
      pending = target;
      worker.postMessage({ frame, sequence: target.motion.nextSequence() }, [frame]);
      timer = window.setTimeout(fail, 8000);
    } catch { fail(); }
  }

  function load(secondAttempt = false) {
    if (disposed) return;
    try {
      const active = worker = new Worker("/meeting-background/face.js");
      let ready = false;
      const unavailable = () => {
        if (disposed || active !== worker) return;
        if (ready || secondAttempt) return fail();
        // One retry shares the same total deadline and does not reacquire the camera.
        active.terminate();
        worker = undefined;
        current?.report("正在重新加载本机动捕…");
        retry = window.setTimeout(() => load(true), 350);
      };
      active.onerror = unavailable;
      active.onmessage = ({ data }) => {
        if (disposed || active !== worker || track.readyState !== "live") return;
        if (data === "unavailable") return unavailable();
        if (data === "loading-model") {
          if (ready) return;
          // The runtime script, codec and model headers arrived. Allow the
          // large WASM transfer to finish without resetting the total budget.
          loadingModel = true;
          clearTimeout(timer);
          timer = window.setTimeout(fail, Math.max(0, startupDeadline - performance.now()));
          current?.report("加载动捕模型中，可先语音参会");
          return;
        }
        clearTimeout(timer);
        if (data === "ready") {
          ready = true;
          return void capture();
        }
        if (current && current === pending) {
          const packet = data instanceof ArrayBuffer && visible() ? data : undefined;
          current.motion.publish(packet);
          current.report(packet ? "本机动捕中" : "未检测到面部，使用语音驱动");
        }
        pending = undefined;
        // Keep at most one frame in flight.
        timer = window.setTimeout(capture, Math.max(0, 1000 / 15 - (performance.now() - last)));
      };
    } catch { fail(); }
  }

  function attach(next: Consumer) {
    clearTimeout(idle);
    current = next;
    next.report(loadingModel ? "加载动捕模型中，可先语音参会" : "正在加载本机动捕…");
    if (!video.srcObject) {
      try {
        video.srcObject = new MediaStream([track]);
        startupDeadline = performance.now() + 75000;
        timer = window.setTimeout(fail, 30000);
        void video.play().catch(fail);
        load();
      } catch { fail(); }
    }
    return () => {
      next.motion.publish();
      if (current !== next) return;
      current = undefined;
      // Allow React to mount the next consumer. Camera stop/replacement
      // closes the worker synchronously via the subscription above.
      idle = window.setTimeout(close, 1500);
    };
  }
  return { track, close, attach };
}
