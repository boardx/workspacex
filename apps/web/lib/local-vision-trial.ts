import { isCloudWebRuntime } from "./model-routing-policy";

type TrialResult = { text?: string; imageUrl?: string };
type TrialMessage = TrialResult & { modelId: string; error?: string };

const OCR = "pp-ocrv5-mobile";
const MAX_BYTES = 8 * 1024 * 1024;

/** One dedicated worker per trial. Termination also stops synchronous WASM inference. */
export async function runLocalVisionTrial(
  modelId: string,
  imageDataUrl: string,
  signal: AbortSignal,
): Promise<TrialResult> {
  signal.throwIfAborted();
  if (isCloudWebRuntime() || typeof Worker === "undefined" ||
    !["127.0.0.1", "localhost"].includes(window.location.hostname)) throw new Error("VISION_OFFLINE");
  if (![OCR, "u2netp", "depth-anything-v2-small"].includes(modelId)) throw new Error("VISION_FAILED");
  const payload = /^data:image\/(?:png|jpeg|webp);base64,/i.exec(imageDataUrl);
  if (!payload || imageDataUrl.length - payload[0].length > 4 * Math.ceil(MAX_BYTES / 3)) {
    throw new Error("VISION_INPUT");
  }

  let worker: Worker;
  try {
    worker = new Worker("/local-vision/infer.js", { type: "module" });
  } catch {
    throw new Error("VISION_OFFLINE");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    const result = await new Promise<TrialMessage>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(new Error("VISION_TIMEOUT")), 90_000);
      worker.onmessage = event => resolve(event.data);
      worker.onerror = () => reject(new Error("VISION_OFFLINE"));
      worker.onmessageerror = () => reject(new Error("VISION_FAILED"));
      worker.postMessage({ modelId, imageDataUrl });
    });
    if (result?.modelId !== modelId) throw new Error("VISION_FAILED");
    if (result.error) throw new Error(result.error);
    if (modelId === OCR) {
      if (typeof result.text !== "string" || !result.text.trim()) throw new Error("VISION_NO_TEXT");
      return { text: result.text.trim() };
    }
    if (typeof result.imageUrl !== "string" || !result.imageUrl.startsWith("data:image/png;base64,")) {
      throw new Error("VISION_FAILED");
    }
    const image = new Image();
    image.src = result.imageUrl;
    await image.decode().catch(() => { throw new Error("VISION_FAILED"); });
    signal.throwIfAborted();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("VISION_FAILED");
    return { imageUrl: result.imageUrl };
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}
