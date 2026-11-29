import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {newWorkSkillSchemaValidator} from '/workspace/workspacex/apps/api/src/application/work-eval/machine-schema-validator';
const {parse}=createRequire('/workspace/workspacex/apps/api/package.json')('yaml');
const results=[];
for(const source of ['skills/work-research/risk-assessment/SKILL.md','skills/work-sales/risk-assessment/SKILL.md']){const raw=readFileSync('/workspace/workspacex/'+source,'utf8'),manifest=parse(raw.match(/^---\n([\s\S]*?)\n---/)![1]);for(const field of ['inputSchema','outputSchema'])for(const variant of ['unchanged','diagnostic_remove_summary_in_memory']){const schema=structuredClone(manifest.metadata.work[field]);if(variant!=='unchanged')delete schema.summary;try{newWorkSkillSchemaValidator().compile(schema);results.push({source,version:manifest.version,field,variant,compiled:true});}catch(e){results.push({source,version:manifest.version,field,variant,compiled:false,error:e instanceof Error?e.message:String(e)});}}}
writeFileSync('/tmp/workspacex-r12-s010-diagnostic.json',JSON.stringify({scope:'Read-only source diagnostic; removing summary only in memory does not alter immutable 1.0.0 or qualify a new version',results},null,2)+'\n');console.log(JSON.stringify(results));
