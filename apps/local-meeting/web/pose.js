export async function startPose(deliver) {
  const available = await fetch("/pose-assets/status");
  if (!available.ok) throw new Error("本机尚未安装表情模型，仍可使用声音驱动的纸偶");
  const { FaceLandmarker, FilesetResolver } = await import("/pose-assets/vision_bundle.mjs");
  const files = await FilesetResolver.forVisionTasks("/pose-assets");
  const detector = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/pose-assets/face_landmarker.task" },
    runningMode: "VIDEO", outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
  });
  let stream;
  const preview = document.createElement("video");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      width: { ideal: 320 }, height: { ideal: 240 }, facingMode: "user",
    } });
    preview.srcObject = stream;
    preview.muted = true;
    preview.playsInline = true;
    await preview.play();
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    detector.close();
    throw error;
  }

  let previous = [0, 0, 0, 0, 0];
  let lastSent = performance.now();
  const timer = setInterval(() => {
    if (preview.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const now = performance.now();
    const result = detector.detectForVideo(preview, now);
    const score = (name) => result.faceBlendshapes[0]?.categories.find((value) => value.categoryName === name)?.score ?? 0;
    const matrix = result.facialTransformationMatrixes[0]?.data;
    const tilt = matrix ? Math.max(-100, Math.min(100, Math.atan2(matrix[1], matrix[0]) * 100)) : 0;
    const pose = [
      score("jawOpen") * 100,
      Math.max(score("eyeBlinkLeft"), score("eyeBlinkRight")) * 100,
      tilt,
      score("browInnerUp") * 100,
      Math.max(score("mouthSmileLeft"), score("mouthSmileRight")) * 100,
    ].map(Math.round);
    if (now - lastSent < 400 && pose.every((amount, index) => Math.abs(amount - previous[index]) < 5)) return;
    previous = pose;
    lastSent = now;
    deliver(pose);
  }, 100);
  return () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    preview.srcObject = null;
    detector.close();
  };
}
