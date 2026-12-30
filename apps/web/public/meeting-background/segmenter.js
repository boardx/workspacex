// Dedicated classic worker. The SDK's Wasm loader uses importScripts.
importScripts("./vendor/vision_bundle.js");

const modelWidth = 256, modelHeight = 144;
const sample = new OffscreenCanvas(modelWidth, modelHeight);
const input = sample.getContext("2d");
const mask = new ImageData(modelWidth, modelHeight);
const composite = new OffscreenCanvas(1, 1);
const output = composite.getContext("2d");
const soft = new OffscreenCanvas(1, 1);
const blur = soft.getContext("2d");
let segmenter, image;

async function initialize(background) {
  image = background;
  const files = await Vision.FilesetResolver.forVisionTasks("./vendor/wasm");
  segmenter = await Vision.ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: "./selfie_landscape.tflite", delegate: "CPU" },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

function prepare(width, height) {
  if (width === composite.width && height === composite.height) return;
  composite.width = width;
  composite.height = height;
  // Work at a lower resolution for blur. Downsampling also softens pixels
  // on browsers that implement OffscreenCanvas but lack the filter property.
  const divisor = image ? 1 : ("filter" in blur ? 5 : 30);
  soft.width = Math.max(1, Math.round(width / divisor));
  soft.height = Math.max(1, Math.round(height / divisor));
  if (!image) {
    blur.filter = "blur(4px)";
    return;
  }
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  blur.fillStyle = "#343a46";
  blur.fillRect(0, 0, width, height);
  blur.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function processFrame(frame) {
  const { width, height } = frame;
  prepare(width, height);
  input.drawImage(frame, 0, 0, modelWidth, modelHeight);
  let maskWritten = false;
  segmenter.segmentForVideo(sample, performance.now(), ({ confidenceMasks }) => {
    // SelfieSegmenter has a single foreground probability channel.
    const scores = confidenceMasks[0].getAsFloat32Array();
    if (scores.length !== modelWidth * modelHeight) throw new Error("Unexpected mask size");
    for (let i = 0; i < scores.length; i++) {
      // Smooth the outline, omitting low-confidence background pixels.
      const v = Math.min(1, Math.max(0, (scores[i] - 0.38) / 0.42));
      mask.data[4 * i + 3] = 255 * v * v * (3 - 2 * v);
    }
    input.putImageData(mask, 0, 0);
    maskWritten = true;
  });
  // A frame without a mask must never use the opaque input as its alpha map.
  if (!maskWritten) throw new Error("Missing mask");
  if (!image) {
    blur.drawImage(frame, -10, -10, soft.width + 20, soft.height + 20);
  }
  output.globalCompositeOperation = "copy";
  output.drawImage(sample, 0, 0, width, height);
  output.globalCompositeOperation = "source-in";
  output.drawImage(frame, 0, 0, width, height);
  output.globalCompositeOperation = "destination-over";
  output.drawImage(soft, 0, 0, width, height);
  return composite.transferToImageBitmap();
}

self.onmessage = async ({ data }) => {
  try {
    if ("background" in data) {
      await initialize(data.background);
      self.postMessage({ ready: true });
    } else {
      const result = processFrame(data.frame);
      self.postMessage({ result }, [result]);
    }
  } catch {
    self.postMessage({ failed: true });
  } finally {
    data.frame?.close();
  }
};
