import {PgAidtNativeRunInputRepository} from "../../src/infrastructure/agent-run/pg-aidt-native-run-input-repository";
import "reflect-metadata";
import {randomUUID} from "node:crypto";
import {afterAll,beforeAll,expect,it} from "vitest";
import {PgDatabase} from "../../src/infrastructure/db/pg-database";
import {appConfig} from "../../src/infrastructure/db/pg-config";
import {asApp,ensureDatabase,migrateOnce} from "../support/db";
import {addChatThread} from "../support/chat-db";
import {createBridgePgFixture} from "../aidt-run-context/support/real-pg-fixture";
import {PgAidtNativeAgentRepository} from "../../src/infrastructure/agent/pg-aidt-native-agent-repository";
import {aidtNativeAgentStep} from "../../src/application/agent/aidt-native-agent";
import {aidtEntityThreadId} from "../../src/application/aidt-stages/entity-thread";
import {PgAidtRunContextStore} from "../../src/infrastructure/aidt-run-context/pg-aidt-run-context-store";
import {PgAidtRunContextProvider} from "../../src/infrastructure/aidt-run-context/pg-aidt-run-context-provider";
import {FileSkillStarterPackSource,REPO_SKILL_STARTER_PACK_ROOT} from "../../src/infrastructure/skill/file-skill-starter-pack-source";
import {PgChatMessageCommandRepository,PgPublishedAgentReader} from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import {PgAgentRunRepository} from "../../src/infrastructure/agent-run/pg-agent-run-repository";
import {PgParentRunControlReader} from "../../src/infrastructure/agent-run/pg-parent-run-control";
import {PgNativeSessionOwner} from "../../src/infrastructure/agent-run/pg-native-session-owner";
import {bindNativeInvocation} from "../../src/application/agent-run/native-invocation";
import {ToolExecutionAuthority} from "../../src/application/agent-run/tool-execution-authority";
import {StandardAidtService} from "../../src/application/agent-run/standard-aidt-tool";
import {StandardAidtToolsController} from "../../src/interface/controllers/standard-aidt-tools.controller";
import {PgIdentityRepository} from "../../src/infrastructure/identity/pg-identity-repository";
import {PgChatRepository} from "../../src/infrastructure/chat/pg-chat-repository";
let db:PgDatabase;
beforeAll(async()=>{ensureDatabase();await migrateOnce();db=new PgDatabase(appConfig());});
afterAll(async()=>{await db?.close();});
it.each([
 {scenario:"a short answer",text:"我们研究课前等餐的学生",interpreted:{intent:"answer",answers:[{fieldId:"people",value:"课前等餐的学生"}],reply:"请描述具体场景。"},confirmed:{people:"课前等餐的学生"}},
 {scenario:"a multi-paragraph clarification",text:"小组目前还在讨论，以下是我们需要澄清的问题。\n".repeat(160)+"请解释怎样区分观察和猜测？",interpreted:{intent:"clarify",answers:[],reply:"观察应当来自现场记录。"},confirmed:{}},
])("accepts $scenario in a real managed native run and stores one run-bound guide transition",async({text,interpreted,confirmed})=>{
 const f=await createBridgePgFixture(db);let owner:PgNativeSessionOwner|undefined;let runId:string|undefined;
 const oldKey=process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY;process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY="synthetic-callback-key";
 try {
  const entity=randomUUID(),threadId=aidtEntityThreadId(f.actor,1,entity,"stage");
  await addChatThread({orgId:f.orgId,id:threadId,projectId:f.projectId,visibilityScope:"plenary",createdBy:f.studentId});
  const source=await f.save(1,{["problemEntity:"+entity]:JSON.stringify({id:entity,title:"测试命题",archived:false})});
  await f.mountApprovedSkill("aidt-methods","1.4.2",aidtNativeAgentStep(1).skill,threadId);
  const agents=new PgAidtNativeAgentRepository(db),agentId=(await agents.ensure(f.actor,{threadId,stageId:1}))!;
  const store=new PgAidtRunContextStore(db),contexts=new PgAidtRunContextProvider(db,new FileSkillStarterPackSource(REPO_SKILL_STARTER_PACK_ROOT),store,()=>true,undefined,agents);
  const commands=new PgChatMessageCommandRepository(db,undefined,contexts,agents),runs=new PgAgentRunRepository(db,null,store);
  const snapshot=(await new PgPublishedAgentReader(db).resolvePublished(f.orgId,agentId))!;
  const ordinary=await f.publishAgent(snapshot.skillVersionIds);
  await asApp(f.orgId,s=>s.query("UPDATE agents SET stable_name='synthetic-unmanaged-guide' WHERE org_id=$1 AND id=$2",[f.orgId,ordinary.agentId]));
  const otherSnapshot=(await new PgPublishedAgentReader(db).resolvePublished(f.orgId,ordinary.agentId))!;
  expect(otherSnapshot.skillScope).toBe("agent_pins");
  await expect(commands.accept(f.orgId,{projectId:f.projectId,threadId,actorId:f.studentId,clientMessageId:randomUUID(),text:"非托管 Agent 不能推进",selectedAgentId:ordinary.agentId,
   messageId:"denied-"+randomUUID(),runId:"denied-"+randomUUID(),snapshot:otherSnapshot,
   aidtContext:{schemaVersion:1,purpose:"stage",projectId:f.projectId,stageId:1,entityId:entity,stageRevisions:[{stageId:1,revision:source.revision}]}})).rejects.toThrow("AIDT_CONTEXT_NOT_AVAILABLE");
  runId="native-guide-"+randomUUID();const messageId="student-"+randomUUID();
  await commands.accept(f.orgId,{projectId:f.projectId,threadId,actorId:f.studentId,clientMessageId:randomUUID(),text,selectedAgentId:agentId,messageId,runId,snapshot,
   aidtContext:{schemaVersion:1,purpose:"stage",projectId:f.projectId,stageId:1,entityId:entity,stageRevisions:[{stageId:1,revision:source.revision}]}});
  const claimed=(await runs.claimQueued(f.orgId,1))[0]!;expect(claimed.kind).toBe("executable");
  const seq=Number((await asApp(f.orgId,s=>s.query<{seq:number}>("SELECT COALESCE(max(seq),-1)+1 AS seq FROM agent_run_steps WHERE org_id=$1 AND run_id=$2",[f.orgId,runId]))).rows[0]!.seq);
  const now=new Date().toISOString();await runs.appendStep(f.orgId,{runId,seq,kind:"context_built",status:"succeeded",startedAt:now,endedAt:now,inputDigest:null,outputDigest:null,failureCode:null,toolName:null,toolArgsSummary:null,toolResultSummary:null,planningNote:null,toolCallId:null});
  const reader=new PgParentRunControlReader(db),context={orgId:f.orgId,parentRunId:runId,attemptId:runId+":"+(seq-1),leaseEpoch:1};
  owner=new PgNativeSessionOwner(db,reader,{create:async()=>({sessionId:randomUUID(),token:"a".repeat(64),expiresAt:Date.now()+3600000}),destroy:async()=>{}},"b".repeat(64));
  const bound=await bindNativeInvocation(owner,{modelProvider:"deep-agent",modelId:snapshot.modelId,system:"",user:text,orgId:f.orgId,runId,executionAttemptId:context.attemptId,executionLeaseEpoch:1,
   skills:await runs.readPinnedSkills(f.orgId,snapshot.skillVersionIds),aidtGuideNative:true,onSkillActivity:async()=>{},onRemoteRunStarted:async()=>{}});
  expect((await owner.resolve(bound.input.nativeSession!.bindingId,context)).interruptOn.wx_aidt_transition).toBe(false);
  const stepInfo=await contexts.prepareNativeGuide(f.orgId,runId);expect(stepInfo?.fields.some(field=>field.id==="people")).toBe(true);
  const authority=new ToolExecutionAuthority(reader,runs,{hasGrant:async()=>false} as never);
  const bridge=new StandardAidtService(new PgAidtNativeRunInputRepository(db),f.stages,agents);
  const controller=new StandardAidtToolsController(bridge,authority,runs,new PgIdentityRepository(db),{next:randomUUID},new PgChatRepository(db));
  const toolArgs={expectedRevision:stepInfo!.state.revision,expectedArtifactRevision:stepInfo!.state.artifactRevision,interpreted};
  const body={orgId:f.orgId,attemptId:context.attemptId,leaseEpoch:1,toolCallId:"call-one",toolName:"wx_aidt_transition",toolArgs};
  const result=await controller.invoke("synthetic-callback-key",runId,body);
  expect(result.state.confirmed).toEqual(confirmed);expect(result.state.exchanges).toBeUndefined();
  expect(result.state.revision).toBe(stepInfo!.state.revision+1);
  if(interpreted.intent==="clarify") expect(result.state.artifactRevision).toBe(stepInfo!.state.artifactRevision);
  expect((await controller.invoke("synthetic-callback-key",runId,body)).state.revision).toBe(result.state.revision);
  await expect(controller.invoke("synthetic-callback-key",runId,{...body,orgId:f.otherOrgId})).rejects.toMatchObject({status:403});
  await expect(controller.invoke("synthetic-callback-key",runId,{...body,toolArgs:{...toolArgs,message:"forged"}})).rejects.toMatchObject({status:400});
  const messages=await asApp(f.orgId,s=>s.query<{id:string;body:string}>("SELECT id,body FROM chat_messages WHERE org_id=$1 AND thread_id=$2",[f.orgId,threadId]));
  expect(messages.rows).toEqual([{id:messageId,body:text}]);
  await asApp(f.orgId,s=>s.query("UPDATE agent_runs SET lease_expires_at=now()-interval '1 second' WHERE org_id=$1 AND id=$2",[f.orgId,runId]));
  await expect(controller.invoke("synthetic-callback-key",runId,body)).rejects.toMatchObject({status:403});
 } finally {if(owner&&runId)await owner.releaseForRun(f.orgId,runId);if(oldKey===undefined)delete process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY;else process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY=oldKey;await f.cleanup();}
});
