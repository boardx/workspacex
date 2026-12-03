import { createHash } from "node:crypto";
import type { z } from "zod";
import { StageDraft } from "@repo/contracts/aidt-stages";
import { AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { hasAidtInterviewSyntheticAsr } from "@repo/contracts/aidt-test-research";
import { aidtInterviewMaterialKey, isAidtInterviewArchived, readAidtInterviews, readAidtInterviewTranscript, writeAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import type { NativeInputManifest } from "@repo/contracts/native-session-binding";
import type { AudioTranscribed } from "@repo/contracts/standard-audio-tools";
import { aidtEntityThreadId } from "../aidt-stages/entity-thread";
import type { AidtStagesService } from "../aidt-stages/service";
import type { AudioContext } from "./standard-audio-tools";
import type { AidtNativeAgentAuthority, AidtNativeRunInputRepository } from "./standard-aidt-tool";

export type AudioInput = z.infer<typeof NativeInputManifest>[number];
export class AidtInterviewAudio {
  constructor(private inputs: AidtNativeRunInputRepository, private agents: AidtNativeAgentAuthority,
    private stages: AidtStagesService) {}

  async prepare(context: AudioContext, source: AudioInput) {
    const run = await this.inputs.read(context.orgId, context.parentRunId, source.attachmentId);
    if (!run) return;
    const selector = AidtContextSelector.safeParse(run.selector);
    if (!selector.success || selector.data.purpose !== "stage" || selector.data.stageId !== 2
      || /^合成音频转写请求：[a-f0-9-]{36}$/u.test(run.message.split(/\r?\n/u)[1] ?? "")) return;
    const id = selector.data.entityId;
    const actor = { orgId: context.orgId, userId: run.user_id, projectId: run.project_id };
    if (!id || selector.data.projectId !== actor.projectId || aidtEntityThreadId(actor, 2, id, "stage") !== run.thread_id
      || !await this.agents.accepts(actor.orgId, run.agent_id, run.agent_version_id)) throw new Error("AIDT_NATIVE_SCOPE_DENIED");
    const read = async (facts: typeof run | undefined) => {
      if (!facts?.shared_audio || facts.message_id !== run.message_id || facts.thread_id !== run.thread_id || facts.user_id !== actor.userId)
        throw new Error("AIDT_AUDIO_SOURCE_DENIED");
      const stage = (await this.stages.get(actor, 2)).stage;
      const fields = stage?.content.draft.fields;
      const interview = fields && readAidtInterviews(fields).find(card => card.id === id);
      if (!stage || !fields || !interview?.guideConfirmed || !interview.consent?.notes || !interview.consent.audio || !interview.consent.asr
        || interview.kind === "observation" || hasAidtInterviewSyntheticAsr(fields, id) || isAidtInterviewArchived(fields, id))
        throw new Error("AIDT_AUDIO_CONSENT_REQUIRED");
      return stage;
    };
    const initial = await read(run);
    const key = aidtInterviewMaterialKey(id, "chat-" + source.attachmentId);
    const prior = initial.content.draft.fields["interviewTranscript:" + id];
    return async (receipt: z.infer<typeof AudioTranscribed>) => {
      const full = receipt.segments.map(segment => segment.text).filter(Boolean).join("\n");
      if (!full.trim()) throw new Error("AIDT_AUDIO_NO_RECOGNIZED_SPEECH");
      const stage = await read(await this.inputs.read(context.orgId, context.parentRunId, source.attachmentId));
      const draft = stage.content.draft;
      if (readAidtInterviewTranscript(draft.fields, id)?.nativeAudio?.transcriptHash === receipt.sha256 && readAidtInterviewTranscript(draft.fields,id)?.sourceKey === key) return;
      if (draft.fields["interviewTranscript:" + id] !== prior) throw new Error("AIDT_AUDIO_SOURCE_CHANGED");
      const next = writeAidtInterviewTranscript(draft, id, { sourceKey: key, nativeAudio: {
        runId:context.parentRunId, attachmentId:source.attachmentId, name:source.filename,
        sourceHash:receipt.sourceHash, transcriptHash:receipt.sha256,
      }, locator:"录音自动转写", text:full.slice(0,1700), checked:false }, actor.projectId);
      const digest = createHash("sha256").update(context.parentRunId + ":" + source.attachmentId).digest("hex");
      const operationId = [digest.slice(0,8),digest.slice(8,12),"5"+digest.slice(13,16),"a"+digest.slice(17,20),digest.slice(20,32)].join("-");
      await this.stages.save(actor, { projectId: actor.projectId, stageId: 2, operationId,
        expectedRevision: stage.revision, sourceStageRevisions: stage.sourceStageRevisions, content: { schemaVersion: 1, draft: StageDraft.parse(next) } }, true, id);
    };
  }
}
