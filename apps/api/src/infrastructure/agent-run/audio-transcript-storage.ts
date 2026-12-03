import { createHash } from "node:crypto";
import { AudioTranscribed } from "@repo/contracts/standard-audio-tools";
import type { ObjectStore } from "../../application/artifact/ports";
import type { NativeInterviewAudio } from "@repo/contracts/aidt-workshop/aidt-interviews";

const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
export function audioTranscriptStorage(orgId: string, runId: string, attachmentId: string) {
  const requestKey = hash(JSON.stringify({attachmentId}));
  return {requestKey, prefix:"audio-transcription/" + hash(orgId) + "/" + hash(runId) + "/" + requestKey};
}
export async function readNativeTranscript(store: ObjectStore, orgId:string, pin:NativeInterviewAudio) {
  const {prefix} = audioTranscriptStorage(orgId,pin.runId,pin.attachmentId);
  const bytes = await store.get(prefix + "/transcript.json");
  if (!bytes || hash(bytes) !== pin.transcriptHash) return null;
  const parsed = AudioTranscribed.omit({sha256:true,workspacePath:true}).safeParse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
  return parsed.success && parsed.data.sourceHash === pin.sourceHash
    ? parsed.data.segments.map(segment => segment.text).filter(Boolean).join("\n") : null;
}
