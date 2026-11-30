import type {WorkflowDefinitionVersionInput} from '@repo/contracts/workflow-runtime';
import {PRODUCT_LINE_WORKFLOWS,toRuntimeDefinition} from './product-workflow-definitions';
export function controlledSprintDefinition():WorkflowDefinitionVersionInput{
 const old=toRuntimeDefinition(PRODUCT_LINE_WORKFLOWS.find(w=>w.workflowId==='W030')!);
 return {key:old.key,version:2,graphRef:'prd-to-sprint:2',title:'W030 受控Sprint草案（非完整验收）',inputSchema:{type:'object',additionalProperties:false,required:['sourceInstanceId','reference','projectId','syntheticOnly','goal','start','end','capacityHours','items'],properties:{carryoverReceipt:{type:'object',additionalProperties:false,required:['trialRunId','versionId','expectedSha256'],properties:{trialRunId:{type:'string',minLength:1,maxLength:160},versionId:{type:'string',minLength:1,maxLength:160},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}}},sourceInstanceId:{type:'string',minLength:1},reference:{type:'object',additionalProperties:false,required:['artifactId','versionId','contentHash'],properties:{artifactId:{type:'string'},versionId:{type:'string'},contentHash:{type:'string'}}},projectId:{type:'string'},syntheticOnly:{const:true},goal:{type:'string',minLength:1},start:{type:'string'},end:{type:'string'},capacityHours:{type:'number',exclusiveMinimum:0},items:{type:'array',minItems:1,items:{type:'object',additionalProperties:false,required:['id','requirementId','estimateHours'],properties:{id:{type:'string'},requirementId:{type:'string'},estimateHours:{type:['number','null']}}}}}},stages:[
 {stageId:'intake',title:'核对已批准的精确PRD版本',skills:[],capabilityCategories:['project.read'],sideEffect:'read',humanGate:null,maxAttempts:1},
 {stageId:'planning',title:'声明估时的受控草案计算（非Skill执行）',skills:[],capabilityCategories:[],sideEffect:'none',humanGate:null,maxAttempts:1},
 {...old.stages.find(s=>s.stageId==='plan_gate')!,title:'审阅受控草案'},
 {stageId:'publish_plan',title:'保存受控Sprint草案文件',skills:[],capabilityCategories:['artifact.write'],sideEffect:'write',humanGate:null,maxAttempts:1},
 ]};
}
