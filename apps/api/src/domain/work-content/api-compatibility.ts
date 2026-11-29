import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/compat-candidates';
export function evaluateCompat(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(input.before.versionId===input.after.versionId)throw Error('VERSIONS_NOT_DISTINCT');
 for(const v of [input.before,input.after]){if(!sourceIds.has(v.sourceId))throw Error('UNKNOWN_SOURCE');for(const object of [v.input,v.output]){if(new Set(object.fields.map(f=>f.id)).size!==object.fields.length)throw Error('DUPLICATE_FIELD');for(const f of object.fields){if(Array.isArray(f.allowedValues)&&new Set(f.allowedValues).size!==f.allowedValues.length)throw Error('DUPLICATE_ENUM_VALUE');if(f.type!==null&&f.type!=='string'&&Array.isArray(f.allowedValues))throw Error('ENUM_TYPE_UNSUPPORTED');}}}
 type Obj=typeof input.before.input;const issues:{direction:string;field:string;reason:string}[]=[],unknowns:{direction:string;field:string;reason:string}[]=[];
 const contained=(left:Obj,right:Obj,direction:string)=>{const l=new Map(left.fields.map(f=>[f.id,f])),r=new Map(right.fields.map(f=>[f.id,f]));const bad=(field:string,reason:string)=>issues.push({direction,field,reason}),unknown=(field:string,reason:string)=>unknowns.push({direction,field,reason});
 if(left.allowUnknownFields===null||right.allowUnknownFields===null)unknown('*','object_openness_unknown');else if(left.allowUnknownFields&&!right.allowUnknownFields)bad('*','additional_fields_rejected');
 for(const f of [...left.fields,...right.fields])if(f.type===null||f.required===null||f.nullable===null||f.allowedValues===null)unknown(f.id,'field_contract_unknown');
 for(const rf of right.fields){const lf=l.get(rf.id);if(rf.required===true&&(!lf||lf.required===false))bad(rf.id,'field_newly_required');if(!lf&&left.allowUnknownFields===true)bad(rf.id,'named_field_restricts_untyped_key');}
 for(const lf of left.fields){const rf=r.get(lf.id);if(!rf){if(right.allowUnknownFields===false)bad(lf.id,'field_not_accepted');continue;}if(lf.type!==null&&rf.type!==null&&lf.type!==rf.type&&!(lf.type==='integer'&&rf.type==='number'))bad(lf.id,'type_not_subset');if(lf.nullable===true&&rf.nullable===false)bad(lf.id,'null_not_accepted');if(lf.type==='string'&&rf.type==='string'&&lf.allowedValues!==null&&rf.allowedValues!==null){const rightValues=rf.allowedValues;if(lf.allowedValues==='any'&&Array.isArray(rightValues)||Array.isArray(lf.allowedValues)&&Array.isArray(rightValues)&&lf.allowedValues.some(v=>!rightValues.includes(v)))bad(lf.id,'enum_not_subset');}}
 };
 contained(input.before.input,input.after.input,'request_old_to_new');contained(input.after.output,input.before.output,'response_new_to_old');
 const status=issues.length?unknowns.length?'breaking_with_unknowns':'breaking_changes':unknowns.length?'needs_contract_data':'compatible_in_supported_subset';
 const markdown='# 声明API版本兼容方向（D038，合成待复核）\n\n只支持顶层对象基础类型/可空/必填/字符串枚举与额外字段声明；不解析代码、任意JSON Schema、ref、嵌套验证或真实客户端。旧请求集合须被新请求接受，新响应集合须被旧响应接受，两个方向不能互换。\n\n'+`版本 ${input.before.versionId} → ${input.after.versionId}；状态 ${status}。\n\n| 方向 | 字段 | 已知不兼容原因 |\n|---|---|---|\n`+issues.map(i=>`| ${i.direction} | ${i.field} | ${i.reason} |`).join('\n')+'\n\n数据缺口：'+(unknowns.map(i=>`${i.direction}:${i.field}:${i.reason}`).join(', ')||'无')+'\n\n仅在支持的声明子集内推演，不等于实际代码测试通过、通用兼容认证或允许发布。不执行代码、不改仓库、不调用真实API、不外联。\n';
 return {issues,unknowns,status,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
