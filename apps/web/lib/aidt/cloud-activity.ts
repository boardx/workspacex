import type { CloudStepState } from "./cloud-aidt-store";
import { CloudActionError } from "./cloud-personas";

// The browser can return an immediate workshop instead of an async model job.
// Keep the original discussion and its own photos together. Excerpts are not AI output.
export function archiveDiscussion(step: CloudStepState, payload: Record<string, unknown>, en: boolean) {
  const transcript = typeof payload.transcript === "string" ? payload.transcript.trim() : "";
  const requested = new Set(Array.isArray(payload.roundPhotoIds) ? payload.roundPhotoIds : []);
  const photos = step.boardPhotos.filter(p => requested.has(p.id));
  if (!transcript && !photos.length) {
    throw new CloudActionError(422, "EMPTY_DISCUSSION", en
      ? "Add a recording transcript, notes or a photo for this round."
      : "本轮还没有内容，请补充转写、文字要点或白板照片。");
  }
  const title = typeof payload.activityTitle === "string" && payload.activityTitle.trim()
    ? payload.activityTitle.trim() : en ? "Group discussion" : "小组讨论";
  const durationSeconds = typeof payload.durationSeconds === "number" && Number.isFinite(payload.durationSeconds)
    ? Math.max(0, Math.round(payload.durationSeconds)) : 0;
  const summary = [
    ...(transcript ? [en ? "Discussion excerpts" : "本轮讨论摘录",
      ...transcript.split(/[\r\n]+/).slice(0, 8).map(line =>
        "- " + (line.length > 180 ? line.slice(0, 180) + "…" : line))] : []),
    ...(photos.length ? [en ? `Photos saved (not analyzed): ${photos.length}` : `已保存 ${photos.length} 张照片，未识别图片内容。`] : []),
  ].join("\n");
  const timestamp = new Date().toISOString();
  step.activityLogs.push({
    id: crypto.randomUUID(), title, transcript, summary, durationSeconds, timestamp,
    photoIds: photos.map(p => p.id), aiPowered: false,
  });
  step.notes.push({ value: title, reply: summary, timestamp, aiPowered: false });
}
