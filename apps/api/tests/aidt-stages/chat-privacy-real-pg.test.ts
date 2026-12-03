import {AidtStagesService} from "../../src/application/aidt-stages/service";
import {PgAidtStageRepository} from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import {audioTranscriptStorage} from "../../src/infrastructure/agent-run/audio-transcript-storage";
import {createHash, randomUUID} from "node:crypto";
import {afterAll, beforeAll, expect, it, vi} from "vitest";
import {authorize} from "../../src/application/identity/authorize";
import {getAttachmentContent} from "../../src/application/chat/get-attachment-content";
import {ThreadNotVisibleError} from "../../src/application/chat/get-thread";
import {discloseDecided, isDisclosed} from "../../src/application/security/permission-filter";
import {aidtEntityThreadId} from "../../src/application/aidt-stages/entity-thread";
import {PgAgentRunRepository} from "../../src/infrastructure/agent-run/pg-agent-run-repository";
import {PgParentRunControlReader} from "../../src/infrastructure/agent-run/pg-parent-run-control";
import {PgToolTraceContext} from "../../src/infrastructure/agent-run/pg-tool-trace-context";
import {PgNativeRunInputs} from "../../src/infrastructure/agent-run/pg-native-run-inputs";
import {PgRunImageInput} from "../../src/infrastructure/agent-run/pg-run-image-input";
import {PgChatRepository} from "../../src/infrastructure/chat/pg-chat-repository";
import {PgChatAttachmentRepository} from "../../src/infrastructure/chat/pg-chat-attachment-repository";
import {PgChatShareRepository} from "../../src/infrastructure/chat/pg-chat-share-repository";
import {PgChatMessageCommandRepository} from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import {PgIdentityRepository} from "../../src/infrastructure/identity/pg-identity-repository";
import {PgDatabase} from "../../src/infrastructure/db/pg-database";
import {appConfig} from "../../src/infrastructure/db/pg-config";
import {createBridgePgFixture} from "../aidt-run-context/support/real-pg-fixture";
import {addChatMessage, addChatThread} from "../support/chat-db";
import {asApp, ensureDatabase, migrateOnce} from "../support/db";
import {FakeObjectStore} from "../support/artifact-fakes";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

it.each([
  {enrollment:"registered",scope:"notes"}, {enrollment:"legacy",scope:"notes"},
  {enrollment:"registered",scope:"photos"}, {enrollment:"registered",scope:"audio"},
] as const)("withdrawing $scope protects a $enrollment thread, including late replies and regrant", async ({enrollment,scope}) => {
  const f = await createBridgePgFixture(db);
  try {
    const {orgId, projectId, studentId} = f;
    const id = randomUUID(), threadId = aidtEntityThreadId(f.actor, 2, id, "stage");
    const record = {version:1, id, code:"U01", topicRevision:f.s1.revision, topic:"校园窗口", goal:"", original:"", adopted:"", guideConfirmed:false};
    const saveConsent = (allow: boolean) => f.save(2, {["interviewRecord:" + id]:JSON.stringify({...record,
      consent:{observedAt:new Date().toISOString(),notes:scope !== "notes" || allow,photos:scope === "photos" ? allow : true,
        audio:scope === "audio" && allow}})}, f.s2.sourceStageRevisions);
    await saveConsent(true);
    const raw = "synthetic original " + randomUUID(), derived = "derived from interview " + randomUUID();
    const ordinaryText = "This new question has no material attached.";
    const chat = new PgChatMessageCommandRepository(db), runs = new PgAgentRunRepository(db), traces = new PgToolTraceContext(db);
    const decision = await authorize({repo:new PgIdentityRepository(db),ids:{next:randomUUID}}, {...f.actor,
      object:{kind:"project",id:projectId},action:"content.renameFile"});
    const page = async (tid = threadId) => {
      const result = discloseDecided(await chat.page(orgId,{projectId,threadId:tid,after:null,limit:100}),decision);
      if (!isDisclosed(result)) throw new Error("Expected the project member's authorized message page");
      return result.payload;
    };
    const post = async (tid: string, text: string) => {
      const messageId = randomUUID();
      await addChatMessage({orgId,id:messageId,threadId:tid,authorId:studentId,body:text});
      return messageId;
    };
    // A pre-rollout entity thread already had a summary before enrollment.
    await addChatThread({orgId,id:threadId,projectId,visibilityScope:"plenary",createdBy:studentId});
    const shares = new PgChatShareRepository(db);
    const tokenHash = createHash("sha256").update(randomUUID()).digest("hex");
    await shares.insert(orgId,{id:randomUUID(),threadId,createdBy:studentId,tokenHash,
      snapshot:{title:"Historical interview export",messages:[{authorKind:"human",text:raw,createdAt:new Date().toISOString(),attachments:[]}]}});
    expect(await shares.findByTokenHash(tokenHash)).not.toBeNull();
    const historical = {summary:derived,summarizedThroughId:null,summarizedThroughAt:null,expectedVersion:0};
    expect(await runs.upsertThreadContextState(orgId,threadId,historical)).toBe(true);
    expect((await runs.readThreadContextState(orgId,threadId))?.summary).toBe(derived);
    if (enrollment === "registered") {
      expect((await f.stages.entityThread(f.actor,{stageId:2,entityId:id,purpose:"stage"})).threadId).toBe(threadId);
      expect(await runs.readThreadContextState(orgId,threadId)).toBeNull();
      expect(await runs.durableMemoryDisabled(orgId,threadId)).toBe(true);
    }
    const agent = await f.publishAgent([]), runId = randomUUID(), inputMessageId = randomUUID();
    await chat.accept(orgId,{actorId:studentId,projectId,threadId,snapshot:agent,selectedAgentId:agent.agentId,runId,
      messageId:inputMessageId,clientMessageId:randomUUID(),text:raw});
    const objects = new FakeObjectStore(), objectKey = randomUUID(), attachment = randomUUID();
    const audio = scope === "audio", name = audio ? "interview-note.wav" : "interview-note.png", mime = audio ? "audio/wav" : "image/png";
    const bytes = audio ? Buffer.from("524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000","hex")
      : Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mP4DwABAQEAG7buVgAAAABJRU5ErkJggg==","base64");
    await objects.putOnce(objectKey,bytes,mime);
    await asApp(orgId,s=>s.query(`INSERT INTO chat_message_attachments(id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[attachment,orgId,threadId,inputMessageId,objectKey,name,mime,bytes.length]));
    const visibility = {repo:new PgIdentityRepository(db),ids:{next:randomUUID},chat:new PgChatRepository(db)};
    const inputs = new PgNativeRunInputs(db,objects,visibility);
    const inputScope = {orgId,parentRunId:runId,attemptId:runId+":0",leaseEpoch:1};
    const attachments = new PgChatAttachmentRepository(db);
    const content = (attachmentId: string) => getAttachmentContent({...visibility,attachments,store:objects},
      {orgId,threadId,attachmentId,userId:studentId});
    const readAttachment = async (attachmentId: string) => {
      const row = discloseDecided(await attachments.findById(orgId,threadId,attachmentId),decision);
      if (!isDisclosed(row)) throw new Error("Expected the project member's authorized attachment lookup");
      return row.payload;
    };
    expect((await readAttachment(attachment))?.storageRef).toBe(objectKey);
    const beforeContent = await content(attachment);
    expect(Buffer.from(beforeContent.bytes)).toEqual(bytes);
    expect(beforeContent.noStore).toBe(enrollment === "registered" ? true : undefined);
    expect((await attachments.listSentByThread(orgId,threadId)).map(row=>row.id)).toEqual([attachment]);
    expect((await inputs.read(inputScope)).manifest.map(item=>item.attachmentId)).toEqual([attachment]);
    const images = new PgRunImageInput(db,objects), imageScope = {threadId,messageId:inputMessageId,actorUserId:studentId};
    if (!audio) {
      expect((await images.list(orgId,imageScope)).map(item=>item.attachmentId)).toEqual([attachment]);
      expect(Buffer.from((await images.read(orgId,imageScope,attachment))!)).toEqual(bytes);
    }
    expect((await runs.claimQueued(orgId,1))[0]?.kind).toBe("executable");
    const now = new Date().toISOString();
    await runs.appendModelDelta(orgId,{runId,seq:0,text:derived});
    expect((await runs.readModelDeltas(orgId,runId,-1)).map(row=>row.text)).toEqual([derived]);
    await runs.appendStep(orgId,{runId,seq:20,kind:"tool_call",status:"succeeded",startedAt:now,endedAt:now,
      inputDigest:null,outputDigest:null,failureCode:null,toolName:"wx_aidt_transition",toolArgsSummary:raw,toolResultSummary:derived,planningNote:null,toolCallId:randomUUID()});
    const before = await page();
    expect(before.privacyEpoch).toBe(enrollment === "registered" ? 0 : undefined);
    expect(before.rows.map(row=>row.text)).toContain(raw);
    expect(JSON.stringify(await traces.recent(orgId,threadId,"next",5))).toContain(derived);
    const beforeCursor = await post(threadId,"Can you explain the evidence?");
    expect((await runs.readThreadHistory(orgId,threadId,beforeCursor,20)).map(row=>row.content)).toContain(raw);
    await post(f.threadId,"An unrelated conversation");
    await saveConsent(false);
    const withdrawn = await page();
    expect(withdrawn.privacyEpoch).toBe(1);
    expect(withdrawn.privacyWatermark).toEqual(expect.any(String));
    expect(withdrawn.rows).toEqual([]);
    expect(await readAttachment(attachment)).toBeNull();
    await expect(content(attachment)).rejects.toBeInstanceOf(ThreadNotVisibleError);
    expect(await attachments.listSentByThread(orgId,threadId)).toEqual([]);
    const authority = new PgParentRunControlReader(db);
    expect(await authority.readCancellation(orgId,runId)).toMatchObject({parentRunId:runId});
    for (const toolName of ["wx_remember","wx_knowledge_read","wx_knowledge_search"]) {
      expect(await authority.withSnapshot({orgId,parentRunId:runId,leaseEpoch:1,attemptId:runId+":0",toolName},
        async value=>value)).toBeNull();
    }
    await runs.storeOutputAwaitingWriteback(orgId,runId,{text:derived,finalStepSeq:21});
    await runs.commitWriteback(orgId,{threadId,runId,inputMessageId,agentId:agent.agentId,text:derived,startedAt:now,
      endedAt:new Date().toISOString(),outputDigest:createHash("sha256").update(derived).digest("hex")});
    const cursor = await post(threadId,ordinaryText);
    expect((await page()).rows.map(row=>row.text)).toEqual([ordinaryText]);
    expect(await traces.recent(orgId,threadId,"next",5)).toEqual([]);
    expect(await runs.readRun(orgId,runId)).toBeNull();
    expect(await runs.readRunTranscriptSteps(orgId,runId)).toBeNull();
    expect(await runs.readModelDeltas(orgId,runId,-1)).toEqual([]);
    expect(await runs.readThreadHistory(orgId,threadId,cursor,20)).toEqual([]);
    expect(await runs.upsertThreadContextState(orgId,threadId,{...historical,expectedVersion:1})).toBe(false);
    await saveConsent(true);
    const regranted = await page();
    expect(regranted).toEqual({...withdrawn,rows:[expect.objectContaining({text:ordinaryText})]});
    expect(await readAttachment(attachment)).toBeNull();
    await expect(content(attachment)).rejects.toBeInstanceOf(ThreadNotVisibleError);
    expect(await shares.findByTokenHash(tokenHash)).toBeNull();
    const newRun = randomUUID(), newMessage = randomUUID(), getBytes = vi.spyOn(objects,"get");
    await chat.accept(orgId,{actorId:studentId,projectId,threadId,snapshot:agent,selectedAgentId:agent.agentId,runId:newRun,
      messageId:newMessage,clientMessageId:randomUUID(),text:"Can you read @"+name+" again?"});
    expect((await inputs.read({...inputScope,parentRunId:newRun,attemptId:newRun+":0"})).files).toEqual([]);
    expect(await images.list(orgId,{...imageScope,messageId:newMessage})).toEqual([]);
    expect(await images.read(orgId,{...imageScope,messageId:newMessage},attachment)).toBeNull();
    expect(getBytes).not.toHaveBeenCalled();
    const newAttachment = randomUUID(), newKey = randomUUID();
    await objects.putOnce(newKey,bytes,mime);
    await asApp(orgId,s=>s.query(`INSERT INTO chat_message_attachments(id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[newAttachment,orgId,threadId,newMessage,newKey,"new-"+name,mime,bytes.length]));
    const pending = randomUUID();
    await attachments.insertAttachment({id:pending,orgId,threadId,filename:"pending-"+name,storageRef:pending,
      createdAt:new Date().toISOString(),uploadedBy:studentId,mime,bytes:bytes.length},()=>objects.putOnce(pending,bytes,mime));
    expect((await readAttachment(pending))?.id).toBe(pending);
    expect((await readAttachment(newAttachment))?.id).toBe(newAttachment);
    for (const readable of [pending,newAttachment]) {
      const result = await content(readable);
      expect(result.noStore).toBe(true);
      expect(Buffer.from(result.bytes)).toEqual(bytes);
    }
    expect((await attachments.listSentByThread(orgId,threadId)).map(row=>row.id)).toEqual([newAttachment]);
    expect((await inputs.read({...inputScope,parentRunId:newRun,attemptId:newRun+":0"})).manifest.map(item=>item.attachmentId)).toEqual([newAttachment]);
    if (!audio) {
      expect((await images.list(orgId,{...imageScope,messageId:newMessage})).map(item=>item.attachmentId)).toEqual([newAttachment]);
      expect(Buffer.from((await images.read(orgId,{...imageScope,messageId:newMessage},newAttachment))!)).toEqual(bytes);
    }
    expect(await runs.readThreadContextState(orgId,threadId)).toBeNull();
    const second = await post(threadId,"New cursor");
    const after = (await runs.readThreadHistory(orgId,threadId,second,20)).map(row=>row.content);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(ordinaryText);
    expect(after[1]).toContain("Can you read @"+name+" again?");
    expect(await runs.durableMemoryDisabled(f.otherOrgId,threadId)).toBe(false);
    expect(await runs.readThreadHistory(f.otherOrgId,threadId,second,20)).toEqual([]);
    expect(await runs.durableMemoryDisabled(orgId,f.threadId)).toBe(false);
    expect((await page(f.threadId)).rows.map(row=>row.text)).toContain("An unrelated conversation");
    expect(await runs.upsertThreadContextState(orgId,f.threadId,{...historical,summary:"Public classroom summary"})).toBe(true);
  } finally { await f.cleanup(); }
});

it("withdrawal of photos alone hides the existing native audio receipt in the current card and its history", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const {orgId,projectId,studentId} = f;
    const id = randomUUID(), runId = randomUUID(), messageId = randomUUID(), attachmentId = randomUUID();
    const threadId = aidtEntityThreadId(f.actor,2,id,"stage");
    await addChatThread({orgId,id:threadId,projectId,visibilityScope:"plenary",createdBy:studentId});
    await addChatMessage({orgId,id:messageId,threadId,authorId:studentId,body:"请转写本次访谈"});
    const agent = await f.publishAgent([]);
    const selector = {schemaVersion:1,purpose:"stage",stageId:2,projectId,entityId:id,stageRevisions:[]};
    const hash = (s:string|Buffer) => createHash("sha256").update(s).digest("hex");
    const selectorHash = hash(JSON.stringify(selector)), sourceHash = hash("source");
    const name = "访谈.wav", text = "我总是先走西门。", objects = new FakeObjectStore();
    const bytes = Buffer.from(JSON.stringify({sourceHash,segments:[{id:"s1",startMs:0,endMs:1000,text}],warnings:[]}));
    const pin = {runId,attachmentId,name,sourceHash,transcriptHash:hash(bytes)};
    await objects.putOnce(audioTranscriptStorage(orgId,runId,attachmentId).prefix+"/transcript.json",bytes,"application/json");
    await asApp(orgId,async s=>{
      await s.query(`INSERT INTO chat_message_attachments(id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes)
        VALUES ($1,$2,$3,$4,$5,$6,'audio/wav',128)`,[attachmentId,orgId,threadId,messageId,randomUUID(),name]);
      await s.query(`INSERT INTO agent_runs(id,org_id,thread_id,input_message_id,agent_id,agent_version_id,skill_version_ids,
        model_provider,model_id,status,skill_scope,aidt_selector_hash) VALUES ($1,$2,$3,$4,$5,$6,'[]','deep-agent','fixture','queued','general',$7)`,
      [runId,orgId,threadId,messageId,agent.agentId,agent.agentVersionId,selectorHash]);
      await s.query(`INSERT INTO aidt_run_context_snapshots(org_id,run_id,project_id,thread_id,input_message_id,requested_by,selector_json,selector_hash,snapshot_json,snapshot_hash)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[orgId,runId,projectId,threadId,messageId,studentId,JSON.stringify(selector),selectorHash,JSON.stringify({schemaVersion:1,selector}),hash("snapshot")]);
    });
    const stages = new AidtStagesService(new PgAidtStageRepository(db,objects),()=>true);
    const consent = {observedAt:new Date().toISOString(),notes:true,photos:true,audio:true,asr:true};
    const record = {version:1,id,code:"U01",topicRevision:f.s1.revision,topic:"校园",goal:"了解出行",original:"怎么走？",adopted:"怎么走？",guideConfirmed:true,consent};
    const transcriptKey = "interviewTranscript:"+id, recordKey = "interviewRecord:"+id;
    const fields = {[recordKey]:JSON.stringify(record),[transcriptKey]:JSON.stringify({sourceKey:"interviewMaterial:"+id+":chat-"+attachmentId,nativeAudio:pin,text,locator:"录音自动转写",checked:false})};
    const save = (expectedRevision:number,fields:Record<string,string>,trusted?:string) => stages.save(f.actor,{projectId,stageId:2,
      operationId:randomUUID(),expectedRevision,sourceStageRevisions:f.s2.sourceStageRevisions,content:{schemaVersion:1,draft:{fields,ideas:[],selectedIdeaId:""}}},false,trusted);
    const original = (await save(f.s2.revision,fields,id)).stage;
    expect((await stages.nativeInterviewTranscript(f.actor,id)).text).toBe(text);
    const withdrawn = (await save(original.revision,{...fields,[recordKey]:JSON.stringify({...record,consent:{...consent,photos:false}})})).stage;
    expect(withdrawn.content.draft.fields[transcriptKey]).toBeUndefined();
    await expect(stages.nativeInterviewTranscript(f.actor,id)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});
    expect((await stages.getRevision(f.actor,2,original.revision)).stage?.content.draft.fields[transcriptKey]).toBeUndefined();
    const regranted = (await save(withdrawn.revision,{...withdrawn.content.draft.fields,[recordKey]:JSON.stringify(record)})).stage;
    expect(regranted.content.draft.fields[transcriptKey]).toBeUndefined();
    await expect(stages.nativeInterviewTranscript(f.actor,id)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});
  } finally { await f.cleanup(); }
});
