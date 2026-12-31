// Only this same-origin worker sees camera pixels. No frame queue, recording or remote inference.
importScripts("./vendor/vision_bundle.js");

let detector, codec;
async function initialize() {
  const files = await Vision.FilesetResolver.forVisionTasks("./vendor/wasm");
  const bytes = await (await fetch("./avatarx.wasm")).arrayBuffer();
  codec = (await WebAssembly.instantiate(bytes)).instance.exports;
  detector = await Vision.FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "./face_landmarker.task", delegate: "CPU" },
    runningMode: "VIDEO", numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
  self.postMessage("ready");
}

self.onmessage = ({ data: { frame, sequence } }) => {
  try {
    const result = detector.detectForVideo(frame, performance.now());
    const m = result.facialTransformationMatrixes[0]?.data;
    const scores = result.faceBlendshapes[0]?.categories;
    if (!m || scores?.length !== 52) return self.postMessage(null);
    const input = new Float32Array(codec.memory.buffer, codec.INPUT.value, 55);
    // Column-major transform, YXZ Euler angles.
    input[0] = Math.atan2(m[8], m[10]);
    input[1] = Math.atan2(-m[9], Math.hypot(m[8], m[10]));
    input[2] = Math.atan2(m[1], m[5]);
    for (let i = 0; i < 52; ++i) input[3 + i] = scores[i].score;
    const size = codec.pack(sequence);
    const packet = codec.memory.buffer.slice(codec.OUTPUT.value, codec.OUTPUT.value + size);
    self.postMessage(packet, [packet]);
  } catch {
    self.postMessage("unavailable");
  } finally {
    frame.close();
  }
};
initialize().catch(() => self.postMessage("unavailable"));
