import {PgAidtNativeRunInputRepository} from "../../src/infrastructure/agent-run/pg-aidt-native-run-input-repository";
import {StandardAidtToolsController} from "../../src/interface/controllers/standard-aidt-tools.controller";
import {describe,it,expect,vi} from "vitest";
import {StandardAidtService} from "../../src/application/agent-run/standard-aidt-tool";
import {AidtTransitionInput} from "@repo/contracts/standard-aidt-tool";
import type {DatabasePort} from "../../src/application/ports/database.port";
import type {AidtStagesService} from "../../src/application/aidt-stages/service";
import {toOrgId} from "../../src/domain/org-id";
import {aidtEntityThreadId} from "../../src/application/aidt-stages/entity-thread";
const orgId=toOrgId("org-test"),actor={orgId,userId:"student",projectId:"project"};
function setup(accepted=true){
 const row={user_id:actor.userId,project_id:actor.projectId,thread_id:aidtEntityThreadId(actor,4,"idea-a","stage"),message_id:"message-real",message:"真实的本轮学生发言",agent_id:"managed-agent",agent_version_id:"pinned-version",selector:{schemaVersion:1,purpose:"stage",projectId:actor.projectId,stageId:4,entityId:"idea-a",stageRevisions:[]}};
 const state={stageId:4,revision:2,artifactRevision:3,phase:"collecting",currentField:null,proposal:null,confirmed:{},waitingFor:null};
 const guideNative=vi.fn().mockResolvedValue(state);
 const query=vi.fn().mockImplementation(async()=>({rows:[row]}));
 const db={withTenant:async(_org:unknown,fn:(s:unknown)=>unknown)=>fn({query})} as unknown as DatabasePort;
 const accepts=vi.fn().mockResolvedValue(accepted);
 return {row,guideNative,query,accepts,service:new StandardAidtService(new PgAidtNativeRunInputRepository(db),{guideNative} as unknown as AidtStagesService,{accepts})};
}
const args={expectedRevision:1,expectedArtifactRevision:2,interpreted:{intent:"answer" as const,answers:[],reply:"请继续。"}};
describe("authorized native AIDT bridge",()=>{
 it("binds actor, message and entity to the accepted run, with one deterministic receipt",async()=>{
  const f=setup();const a=await f.service.transition(orgId,"run-real",args);await f.service.transition(orgId,"run-real",args);
  expect(a).toMatchObject({applied:true,runId:"run-real",chatMessageId:"message-real"});
  expect(f.guideNative.mock.calls[0]).toEqual([actor,4,"idea-a",expect.objectContaining({message:f.row.message,chatMessageId:"message-real",runId:"run-real",expectedRevision:1,expectedArtifactRevision:2})]);
  expect(f.guideNative.mock.calls[0]![3].operationId).toBe(f.guideNative.mock.calls[1]![3].operationId);
  expect(f.query.mock.calls[0]![1]).toEqual([orgId,"run-real",null]);
  expect(f.accepts).toHaveBeenCalledWith(orgId,"managed-agent","pinned-version");
 });
 it("refuses switched agents and cross-entity snapshot/thread mismatches",async()=>{
  const other=setup(false);await expect(other.service.transition(orgId,"run-real",args)).rejects.toThrow("SCOPE_DENIED");expect(other.guideNative).not.toHaveBeenCalled();
  const wrong=setup();wrong.row.selector.entityId="other-entity";await expect(wrong.service.transition(orgId,"run-real",args)).rejects.toThrow("SCOPE_DENIED");expect(wrong.guideNative).not.toHaveBeenCalled();
 });
 it("refuses callbacks before transition on bad internal authentication or denied lease authority",async()=>{
  const old=process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY;process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY="synthetic-test-key";
  try {
   const transition=vi.fn(),check=vi.fn().mockResolvedValue({allowed:false,reason:"lease_lost"});
   const controller=new StandardAidtToolsController({transition} as never,{check} as never,{} as never,{} as never,{} as never,{} as never);
   const input={orgId:"org-test",attemptId:"attempt-real",leaseEpoch:2,toolCallId:"tool-real",toolName:"wx_aidt_transition",toolArgs:args};
   await expect(controller.invoke("wrong-key","run-real",input)).rejects.toMatchObject({status:401});
   expect(check).not.toHaveBeenCalled();
   await expect(controller.invoke("synthetic-test-key","run-real",input)).rejects.toMatchObject({status:403});
   expect(check).toHaveBeenCalledWith(expect.objectContaining({parentRunId:"run-real",attemptId:"attempt-real",leaseEpoch:2}));
   expect(transition).not.toHaveBeenCalled();
  } finally {if(old===undefined)delete process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY;else process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY=old;}
 });
 it("does not accept model-supplied identity, text or formal round confirmation",()=>{
  expect(AidtTransitionInput.safeParse({...args,message:"forged"}).success).toBe(false);
  expect(AidtTransitionInput.safeParse({...args,entityId:"other"}).success).toBe(false);
  expect(AidtTransitionInput.safeParse({...args,interpreted:{...args.interpreted,roundAction:"confirmRound"}}).success).toBe(false);
 });
});
