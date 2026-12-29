/** Preserve the browser's reason without displaying raw device or permission details. */
export function mediaCaptureError(kind: "audio" | "video", error: unknown): string {
  const label = kind === "audio" ? "麦克风" : "摄像头";
  const name = error && typeof error === "object" && "name" in error ? error.name : undefined;
  switch (name) {
    case "NotSupportedError":
      return window.isSecureContext === false
        ? "请使用 HTTPS 安全连接后再开启" + label + "。"
        : "当前浏览器不支持访问" + label + "，请更换支持音视频的浏览器。";
    case "AbortError":
      return label + "启动中断，请重新连接设备后重试。";
    case "NotAllowedError":
    case "SecurityError":
      return `未获${label}权限。请在浏览器的站点设置和系统隐私设置中允许访问后重试。`;
    case "NotFoundError":
    case "OverconstrainedError":
      return `找不到${label}。请重新连接或选择其他设备。`;
    case "NotReadableError":
      return `${label}可能被占用。请关闭其他正在使用它的应用后重试。`;
    default:
      return `无法开启${label}。请检查设备连接和访问权限后重试。`;
  }
}
