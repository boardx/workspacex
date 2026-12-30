/** Capture a single frame. Never fall back to a different source after a user declines sharing. */
export async function captureFeedback(signal: AbortSignal): Promise<HTMLCanvasElement> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    // Mobile browsers and some desktop webviews have no screen picker. Render the visible page only.
    const { default: html2canvas } = await import("html2canvas");
    signal.throwIfAborted();
    return html2canvas(document.documentElement, {
      x: window.scrollX,
      y: window.scrollY,
      width: window.innerWidth,
      height: window.innerHeight,
      scale: Math.min(window.devicePixelRatio, 2),
      logging: false,
      useCORS: true,
      onclone(doc) {
        doc.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input => { input.value = ""; });
      },
    });
  }

  const options = { video: true, audio: false, preferCurrentTab: true };
  const stream = await navigator.mediaDevices.getDisplayMedia(options);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  try {
    signal.throwIfAborted();
    video.srcObject = stream;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => finish(new Error("Screenshot timed out")), 10000);
      const abort = () => finish(signal.reason);
      function finish(error?: unknown) {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      }
      signal.addEventListener("abort", abort);
      video.play().then(() => finish(), finish);
    });
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error("Empty screenshot");
    context.drawImage(video, 0, 0);
    return canvas;
  } finally {
    stream.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }
}

export type CaptureArea = { x: number; y: number; width: number; height: number };

/** Only encode the selected pixels. Area coordinates are fractions of the displayed image. */
export async function screenshotFile(frame: HTMLCanvasElement, area: CaptureArea | null): Promise<File> {
  let image = frame;
  if (area) {
    image = document.createElement("canvas");
    const x = Math.round(area.x * frame.width);
    const y = Math.round(area.y * frame.height);
    image.width = Math.round((area.x + area.width) * frame.width) - x;
    image.height = Math.round((area.y + area.height) * frame.height) - y;
    const context = image.getContext("2d");
    if (!context || !image.width || !image.height) throw new Error("Empty selection");
    context.drawImage(frame, x, y, image.width, image.height, 0, 0, image.width, image.height);
  }
  const blob = await new Promise<Blob | null>(resolve => image.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode screenshot");
  return new File([blob], `feedback-${Date.now()}.png`, { type: blob.type });
}
