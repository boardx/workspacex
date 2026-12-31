// Dedicated, short-lived worker. Only model data moves across the loopback gateway.
import * as ort from "./vendor/ort.wasm.min.mjs";
import { recognize } from "./ocr.js";

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("./vendor/", self.location.href).href;
ort.env.logLevel = "error";

async function weights(model, part) {
  const response = await fetch(`/_core/models/vision-trial/${model}/${part}`, {
    method: "POST",
    headers: { "x-workspacex-local-trial": "1" },
    cache: "no-store", mode: "same-origin", credentials: "omit", redirect: "error",
  }).catch(() => { throw new Error("VISION_OFFLINE"); });
  if (response.status === 404) throw new Error("VISION_NOT_INSTALLED");
  if (!response.ok || response.headers.get("x-workspacex-local-trial") !== "1") {
    throw new Error("VISION_OFFLINE");
  }
  return part === "dict" ? response.text() : response.arrayBuffer();
}

function context(width, height) {
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("VISION_OFFLINE");
  return ctx;
}

async function decode(url) {
  const [prefix, data] = url.split(",");
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: prefix.slice(5, -7) }));
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    if (!width || !height) throw new Error("VISION_INPUT");
    const source = context(width, height);
    source.drawImage(bitmap, 0, 0, width, height);
    return source.canvas;
  } finally {
    bitmap.close();
  }
}

// Use the installed packs' ImageNet normalization. Paddle uses BGR, with a
// separate [-1,1] normalization for its text recognizer.
function tensor(canvas, part) {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
  const size = width * height;
  const floats = new Float32Array(size * 3);
  for (let ch = 0; ch < 3; ch++) {
    const source = part === "model" ? ch : 2 - ch;
    const mean = part === "rec" ? 0.5 : [0.485, 0.456, 0.406][ch];
    const std = part === "rec" ? 0.5 : [0.229, 0.224, 0.225][ch];
    for (let i = 0; i < size; i++) {
      floats[ch * size + i] = (data[i * 4 + source] / 255 - mean) / std;
    }
  }
  return new ort.Tensor("float32", floats, [1, 3, height, width]);
}

async function withModel(id, part, callback) {
  const session = await ort.InferenceSession.create(await weights(id, part), {
    executionProviders: ["wasm"], logSeverityLevel: 3,
  });
  try {
    const [input] = session.inputNames;
    const [output] = session.outputNames;
    return await callback(async canvas => {
      const result = await session.run({ [input]: tensor(canvas, part) }, [output]);
      const { data, dims } = result[output];
      if (!data.length || !data.every(Number.isFinite)) throw new Error("VISION_FAILED");
      return { data, dims };
    });
  } finally {
    await session.release();
  }
}

async function render(id, source) {
  const cutout = id === "u2netp";
  // U²-NetP requires 320² with letterboxing. Depth Anything uses 14px patches
  // and supports dynamic sizes; cap the long edge for this short CPU probe.
  const scale = (cutout ? 320 : 336) / Math.max(source.width, source.height);
  const size = n => cutout ? Math.max(1, Math.round(n * scale)) : 14 * Math.max(1, Math.round(n * scale / 14));
  const width = size(source.width);
  const height = size(source.height);
  const input = context(cutout ? 320 : width, cutout ? 320 : height);
  const dx = Math.floor((input.canvas.width - width) / 2);
  const dy = Math.floor((input.canvas.height - height) / 2);
  input.drawImage(source, dx, dy, width, height);
  const { data, dims } = await withModel(id, "model", run => run(input.canvas));
  if (dims.at(-1) !== input.canvas.width || dims.at(-2) !== input.canvas.height ||
      data.length !== input.canvas.width * input.canvas.height) throw new Error("VISION_FAILED");

  let min = Infinity, max = -Infinity;
  for (const n of data) {
    min = Math.min(min, n);
    max = Math.max(max, n);
  }
  if (max - min < 1e-6) throw new Error("VISION_FAILED");
  const map = input.createImageData(input.canvas.width, input.canvas.height);
  for (let i = 0; i < data.length; i++) {
    const value = (data[i] - min) * 255 / (max - min);
    map.data[i * 4] = map.data[i * 4 + 1] = map.data[i * 4 + 2] = value;
    map.data[i * 4 + 3] = cutout ? value : 255;
  }
  input.putImageData(map, 0, 0);
  const out = context(source.width, source.height);
  if (cutout) {
    out.drawImage(source, 0, 0);
    out.globalCompositeOperation = "destination-in";
  }
  out.drawImage(input.canvas, dx, dy, width, height, 0, 0, source.width, source.height);
  const png = await out.canvas.convertToBlob({ type: "image/png" });
  return { imageUrl: new FileReaderSync().readAsDataURL(png) };
}

self.onmessage = async ({ data: { modelId, imageDataUrl } }) => {
  try {
    if (!["u2netp", "depth-anything-v2-small", "pp-ocrv5-mobile"].includes(modelId)) {
      throw new Error("VISION_FAILED");
    }
    const image = await decode(imageDataUrl).catch(() => { throw new Error("VISION_INPUT"); });
    const result = modelId === "pp-ocrv5-mobile"
      ? { text: await recognize(image, context, weights.bind(null, modelId), withModel.bind(null, modelId)) }
      : await render(modelId, image);
    self.postMessage({ modelId, ...result });
  } catch (error) {
    self.postMessage({ modelId, error: /^VISION_[A-Z_]+$/.test(error?.message) ? error.message : "VISION_FAILED" });
  }
};
