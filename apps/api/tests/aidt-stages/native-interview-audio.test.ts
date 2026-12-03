import { randomUUID, createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { aidtEntityThreadId } from "../../src/application/aidt-stages/entity-thread";
import { AidtInterviewAudio, type AudioInput } from "../../src/application/agent-run/aidt-interview-audio";
import { toOrgId } from "../../src/domain/org-id";
import { readAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import type { AudioContext } from "../../src/application/agent-run/standard-audio-tools";
import { readNativeTranscript } from "../../src/infrastructure/agent-run/audio-transcript-storage";
import { discloseGuideStage, liveGuideEvidence } from "../../src/application/aidt-stages/guide-evidence";
import type { StageTransaction } from "../../src/application/aidt-stages/ports";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { AidtStagesService } from "../../src/application/aidt-stages/service";

function fixture() {
  const id = randomUUID(), orgId = toOrgId("org"), actor = { orgId, userId:"student", projectId:"project" };
  const source = { attachmentId:"audio1", filename:"访谈.wav" } as AudioInput;
  const ctx = { orgId, parentRunId:"run" } as AudioContext;
  const consent = { notes:true, audio:true, asr:true, photos:false, observedAt:new Date().toISOString() };
  const record = { version:1, id, code:"U01", topicRevision:1, topic:"通行", goal:"了解通行", original:"以前怎么走？", adopted:"以前怎么走？", guideConfirmed:true, consent };
  const draft = { fields:{["interviewRecord:"+id]: JSON.stringify(record)}, ideas:[], selectedIdeaId:"" };
  const stage = { stageId:2,projectId:"project",revision:1, sourceStageRevisions:[], content:{schemaVersion:1, draft} } as unknown as SharedStageValue;
  const run = { user_id:actor.userId, project_id:actor.projectId, thread_id:aidtEntityThreadId(actor,2,id,"stage"), message_id:"m", message:"请转写", agent_id:"agent", agent_version_id:"1",
    selector:{schemaVersion:1, purpose:"stage", stageId:2, entityId:id, projectId:actor.projectId, stageRevisions:[]} };
  const stages = { get: vi.fn(async () => ({stage})), save: vi.fn<AidtStagesService["save"]>() };
  const bridge = new AidtInterviewAudio({ read: async () => run, hasSharedAudio:async()=>true }, { accepts:async()=>true }, stages as unknown as AidtStagesService);
  return { bridge, stages, record, stage, ctx, source, id };
}
describe("native interview recording attachment", () => {
  it("binds the entire ASR text and original to the selected interview without marking it as human-reviewed", async () => {
    const f = fixture(), text = "绕路。".repeat(800) + "最后从西门进入。";
    const attach = await f.bridge.prepare(f.ctx, f.source);
    const payload = {sourceHash:"1".repeat(64), segments:[{id:"1",startMs:0,endMs:2000,text}], warnings:[]};
    const original = Buffer.from(JSON.stringify(payload));
    const sha256 = createHash("sha256").update(original).digest("hex");
    await attach!({ ...payload, sha256, workspacePath:"/workspace/test" });
    const fields = f.stages.save.mock.calls[0]![1].content.draft.fields;
    const excerpt = readAidtInterviewTranscript(fields, f.id)!;
    expect(excerpt).toMatchObject({ checked:false, nativeAudio:{attachmentId:"audio1",name:"访谈.wav",runId:"run"} });
    expect(excerpt.text.length).toBeLessThan(text.length);
    const saved = {...f.stage,content:{...f.stage.content,draft:{...f.stage.content.draft,fields}}};
    const tx = {evidence:{nativeTranscript:async()=>text}} as unknown as StageTransaction;
    expect(await liveGuideEvidence(tx,saved,f.id)).toBeTruthy();
    const revoked = {...saved, revision:2, content:{...saved.content,draft:{...saved.content.draft,
      fields:{...fields,["interviewRecord:"+f.id]:JSON.stringify({...f.record,consent:{...f.record.consent,asr:false}})}}}};
    const historical = await discloseGuideStage(tx,saved,revoked);
    expect(readAidtInterviewTranscript(historical.content.draft.fields,f.id)).toBeNull();
    expect(await liveGuideEvidence(tx,revoked,f.id)).toBeNull();
    expect(await readNativeTranscript({get:async()=>original} as unknown as ObjectStore, "org", excerpt.nativeAudio!)).toEqual(text);
  });
  it("rechecks consent after transcription and before linking its receipt", async () => {
    const f = fixture(), attach = await f.bridge.prepare(f.ctx, f.source);
    f.stage.content.draft.fields["interviewRecord:"+f.id] = JSON.stringify({...f.record, consent:null});
    await expect(attach!({ segments:[{id:"1",startMs:0,endMs:1,text:"原话"}], warnings:[],sha256:"0".repeat(64),sourceHash:"1".repeat(64),workspacePath:"/workspace/test" })).rejects.toThrow("AIDT_AUDIO_CONSENT_REQUIRED");
    expect(f.stages.save).not.toHaveBeenCalled();
  });
});
