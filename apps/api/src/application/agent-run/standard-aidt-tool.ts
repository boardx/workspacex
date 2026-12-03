import {AidtGuideStage} from "@repo/contracts/aidt-workshop/guide";
import {createHash} from "node:crypto";
import type {z} from "zod";
import {AidtContextSelector} from "@repo/contracts/aidt-run-context";
import {AidtTransitionOutput,type AidtTransitionInput} from "@repo/contracts/standard-aidt-tool";
import type {OrgId} from "../../domain/org-id";
import type {AidtStagesService} from "../aidt-stages/service";
import {aidtEntityThreadId} from "../aidt-stages/entity-thread";
export const STANDARD_AIDT_SERVICE=Symbol("StandardAidtService");
export const AIDT_NATIVE_AGENT_AUTHORITY=Symbol("AidtNativeAgentAuthority");
export interface AidtNativeAgentAuthority {accepts(orgId:OrgId,agentId:string,agentVersionId?:string):Promise<boolean>;}
export interface AidtNativeRunInput {
 shared_audio?:boolean;user_id:string;project_id:string;thread_id:string;message_id:string;message:string;selector:unknown;agent_id:string;agent_version_id:string;
}
export interface AidtNativeRunInputRepository {read(orgId:OrgId,runId:string,attachmentId?:string):Promise<AidtNativeRunInput|undefined>;}
export class StandardAidtService {
 constructor(private inputs:AidtNativeRunInputRepository,private stages:AidtStagesService,private agents:AidtNativeAgentAuthority){}
 async transition(orgId:OrgId,runId:string,args:z.infer<typeof AidtTransitionInput>){
  const facts=await this.inputs.read(orgId,runId);
  if(!facts||!await this.agents.accepts(orgId,facts.agent_id,facts.agent_version_id))throw new Error("AIDT_NATIVE_SCOPE_DENIED");
  const selector=AidtContextSelector.parse(facts.selector);
  if(selector.projectId!==facts.project_id||!selector.entityId)throw new Error("AIDT_NATIVE_SCOPE_DENIED");
  const actor={orgId,userId:facts.user_id,projectId:facts.project_id};
  const stageId=AidtGuideStage.parse(selector.purpose==='summary'?7:selector.stageId);
  if(aidtEntityThreadId(actor,selector.purpose==='summary'?6:stageId,selector.entityId,selector.purpose==='summary'?'report':'stage')!==facts.thread_id)throw new Error("AIDT_NATIVE_SCOPE_DENIED");
  const raw=createHash('sha256').update(JSON.stringify(['aidt-native-turn',runId,facts.message_id])).digest('hex');
  const operationId=raw.slice(0,8)+'-'+raw.slice(8,12)+'-5'+raw.slice(13,16)+'-a'+raw.slice(17,20)+'-'+raw.slice(20,32);
  const {exchanges:_history,...state}=await this.stages.guideNative(actor,stageId,selector.entityId,{...args,operationId,message:facts.message,chatMessageId:facts.message_id,runId});
  return AidtTransitionOutput.parse({applied:true,runId,chatMessageId:facts.message_id,state});
 }
}
