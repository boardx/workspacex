import type { WhiteboardFileMetadata } from "@repo/contracts/whiteboard-file";

const formats = {
  pdf: { label: "PDF", kind: "pdf", mime: "application/pdf" },
  docx: { label: "Word", kind: "word", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  pptx: { label: "PPT", kind: "slides", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  doc: { label: "Word", kind: "download", mime: "application/msword" },
  ppt: { label: "PPT", kind: "download", mime: "application/vnd.ms-powerpoint" },
  mp4: { label: "视频", kind: "video", mime: "video/mp4" },
  webm: { label: "视频", kind: "video", mime: "video/webm" },
  mov: { label: "视频", kind: "video", mime: "video/quicktime" },
  mp3: { label: "音频", kind: "audio", mime: "audio/mpeg" },
  m4a: { label: "音频", kind: "audio", mime: "audio/mp4" },
  wav: { label: "音频", kind: "audio", mime: "audio/wav" },
  ogg: { label: "音频", kind: "audio", mime: "audio/ogg" },
  oga: { label: "音频", kind: "audio", mime: "audio/ogg" },
  txt: { label: "文本", kind: "text", mime: "text/plain" },
} as const;

const generic = { label: "文件", kind: "download", mime: "application/octet-stream" } as const;

export function boardFilePreviewFormat({ fileName, mimeType }: Pick<WhiteboardFileMetadata, "fileName" | "mimeType">) {
  const extension = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();
  if ((mimeType === generic.mime || mimeType === "application/zip") && fileName.includes(".") && Object.hasOwn(formats, extension)) {
    return formats[extension as keyof typeof formats];
  }
  if (mimeType === "audio/x-wav") return formats.wav;
  if (mimeType === "audio/x-m4a") return formats.m4a;
  return Object.values(formats).find(format => format.mime === mimeType) ?? generic;
}
