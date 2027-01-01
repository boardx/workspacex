export type CameraQuality = "hd" | "economy";

// A high-DPI desktop otherwise gets encoded at native resolution once per
// peer. Bound the source before fan-out. The picker still allows a window
// or monitor, while supporting browsers omit this meeting tab.
export const meetingScreenCapture = {
  audio: false,
  selfBrowserSurface: "exclude",
  video: {
    displaySurface: "browser",
    width: { max: 1600 },
    height: { max: 900 },
    frameRate: { ideal: 24, max: 24 },
  },
} satisfies DisplayMediaStreamOptions & { selfBrowserSurface: "exclude" };

export function cameraConstraints(quality: CameraQuality) {
  // Avoid exact video constraints. Low-resolution and virtual cameras should
  // still work, and actual decoded size is shown separately in the preview.
  const hd = quality === "hd";
  return {
    width: { ideal: hd ? 1280 : 640 },
    height: { ideal: hd ? 720 : 360 },
    frameRate: { ideal: hd ? 24 : 15 },
  };
}

export function cameraQuality(track: MediaStreamTrack): CameraQuality {
  const width = track.getConstraints?.().width;
  return typeof width === "object" && width.ideal === cameraConstraints("economy").width.ideal
    ? "economy" : "hd";
}

const voice: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
};

// A soft getUserMedia constraint can be ignored when the input changes.
// Retry once on that same track. Never reopen the microphone, block join or
// discard a working input on a browser that cannot provide native AEC.
export async function ensureMeetingEchoCancellation(track: MediaStreamTrack) {
  try {
    if (track.getSettings?.().echoCancellation !== false || !track.applyConstraints) return;
    await track.applyConstraints({ ...voice, ...track.getConstraints?.(), echoCancellation: { exact: true } });
  } catch {
    // The outgoing speech processor still attenuates residual speaker pickup.
  }
}

export async function captureMeetingTrack(
  kind: "audio" | "video",
  id?: string,
  quality: CameraQuality = "hd",
): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotSupportedError");
  const stream = await navigator.mediaDevices.getUserMedia({
    [kind]: {
      ...(kind === "audio" ? voice : cameraConstraints(quality)),
      ...(id ? { deviceId: { exact: id } } : {}),
    },
  });
  return takeCaptureTrack(stream, kind);
}

/** Never let a secondary, disabled or stale capture outlive its request. */
export function takeCaptureTrack(stream: MediaStream, kind: "audio" | "video"): MediaStreamTrack {
  const tracks = stream.getTracks();
  const track = tracks.find((t) => t.kind === kind && t.readyState === "live" && t.enabled);
  for (const other of tracks) if (other !== track) other.stop();
  if (!track) throw new DOMException("", "AbortError");
  return track;
}
