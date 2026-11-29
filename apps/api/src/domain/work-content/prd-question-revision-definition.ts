import {prdRevisionDefinition} from './prd-revision-definition';
/** New opt-in manual revision version; never rewrites published Skill pins or the existing v3 contract. */
export function prdQuestionRevisionDefinition(){
 const base=prdRevisionDefinition(),schema=structuredClone(base.inputSchema) as {required:string[];properties:Record<string,unknown>};
 schema.required.push('openQuestions');schema.properties.openQuestions={type:'array',maxItems:100,items:{type:'object',additionalProperties:false,required:['id','blocking','text'],properties:{id:{type:'string',minLength:1,maxLength:200},blocking:{type:'boolean'},text:{type:'string',minLength:1,maxLength:1000}}}};
 return {...base,version:4,graphRef:'problem-to-prd:4',title:'W029 用户问题与文件版本重审（非S067执行）',inputSchema:schema};
}
