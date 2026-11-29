import type {WorkflowDefinitionVersionInput} from '@repo/contracts/workflow-runtime';
import {PRODUCT_LINE_WORKFLOWS,toRuntimeDefinition} from './product-workflow-definitions';
/** Opt-in human text revision, never auto-published or a replacement for S067 execution. */
export function prdRevisionDefinition():WorkflowDefinitionVersionInput{
 const source=toRuntimeDefinition(PRODUCT_LINE_WORKFLOWS.find(w=>w.workflowId==='W029')!);
 return {key:source.key,version:3,graphRef:'problem-to-prd:3',title:'W029 用户文字修订与版本重审',inputSchema:{type:'object',additionalProperties:false,required:['sourceInstanceId','expectedVersionId','expectedHeadVersion','title','requirementTexts'],properties:{sourceInstanceId:{type:'string',minLength:1},expectedVersionId:{type:'string',minLength:1},expectedHeadVersion:{type:'integer',minimum:1},title:{type:'string',minLength:1,maxLength:500},requirementTexts:{type:'array',minItems:1,maxItems:200,items:{type:'object',additionalProperties:false,required:['id','text'],properties:{id:{type:'string',minLength:1},text:{type:'string',minLength:1,maxLength:5000}}}}}},stages:[
 {stageId:'edit',title:'保存用户修订版本（尚未批准）',skills:[],capabilityCategories:['artifact.write'],sideEffect:'write',humanGate:null,maxAttempts:1},
 {...source.stages.find(s=>s.stageId==='prd_gate')!,title:'审阅并批准这一文件版本'},
 {stageId:'persist',title:'核验批准版本回执',skills:[],capabilityCategories:['artifact.write'],sideEffect:'write',humanGate:null,maxAttempts:1},
 ]};
}
