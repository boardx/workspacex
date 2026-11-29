import {draftReconciliation} from '../src/domain/work-content/reconciliation-draft';
/** Offline component samples, not role installation or product acceptance. */
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {draftPolicyOptions,draftGrantProgram} from '../src/domain/work-content/policy-program-drafts';
import {draftControlWorkpaper,draftEnterpriseRiskRegister} from '../src/domain/work-content/governance-drafts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const dir=resolve(root,'docs/testing/work-stack-effects-2026-10-01/roles/local-components');mkdirSync(dir,{recursive:true});
const cases=JSON.parse(readFileSync(resolve(root,'docs/testing/work-stack-effects-2026-10-01/roles/next-role-cases.json'),'utf8')).cases as {roleRef:string;originalId:string;input:unknown;expectedArtifact:string}[];
const outputs=[];
for(const [roleRef,run] of [['D032',draftReconciliation],['D061',draftPolicyOptions],['D062',draftGrantProgram],['D063',draftControlWorkpaper],['D064',draftEnterpriseRiskRegister]] as const){
 const entry=cases.find(c=>c.roleRef===roleRef)!;const output=run(entry.input);const file=resolve(dir,entry.expectedArtifact);writeFileSync(file,output.markdown);
 const bytes=readFileSync(file);if(createHash('sha256').update(bytes).digest('hex')!==output.contentHash)throw Error('local_component_readback_mismatch');
 writeFileSync(resolve(dir,`${roleRef}.json`),JSON.stringify({originalId:entry.originalId,input:entry.input,output,scope:'LOCAL_DOMAIN_COMPONENT_ONLY; no role UI, installed Skill, workflow or native artifact-store evidence'},null,2)+'\n');
 outputs.push({roleRef,artifact:entry.expectedArtifact,contentHash:output.contentHash,readback:'local-filesystem-only'});
}
const sources=['packages/contracts/src/reconciliation-candidates.ts','apps/api/src/domain/work-content/reconciliation-draft.ts','apps/api/tests/work-content/reconciliation-draft.test.ts','apps/api/src/domain/work-content/policy-program-drafts.ts','apps/api/tests/work-content/policy-program-drafts.test.ts','apps/api/src/domain/work-content/governance-drafts.ts','apps/api/tests/work-content/governance-drafts.test.ts','docs/testing/work-stack-effects-2026-10-01/roles/next-role-cases.json'];
writeFileSync(resolve(dir,'source-hashes.json'),JSON.stringify({scope:'local domain kernels, not end-to-end role completion',sources:Object.fromEntries(sources.map(p=>[p,createHash('sha256').update(readFileSync(resolve(root,p))).digest('hex')])),outputs},null,2)+'\n');
console.log(JSON.stringify(outputs));
