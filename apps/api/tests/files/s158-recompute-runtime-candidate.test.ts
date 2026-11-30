/** Existing HTTP trial-run + immutable imported package + actual execution + honest G0–G5 refusal.
 * Controlled script-generating model and L2 process sandbox; no native/L1/model-quality claim. */
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {ensureDatabase,migrateOnce,seedOrg,addOrgMember,asApp,resetOrgs} from '../support/db';
import {importWorkPack} from '../work-skill/support/catalog-fixture';
import {AGENT_RUN_STORE,type AgentRunStore,type ModelCallPort} from '../../src/application/agent-run/ports';
import {SKILL_TRIAL_RUN_STORE,type SkillTrialRunStore} from '../../src/application/skill/trial-run-async-ports';
import {OBJECT_STORE,type ObjectStore} from '../../src/application/artifact/ports';
import {executeQueuedTrialRuns} from '../../src/application/skill/execute-trial-run';
import {executeScript} from '../../../skill-sandbox/src/execute-script';
import {toOrgId} from '../../src/domain/org-id';
import {DataValidationRecomputeInput,DataValidationRecomputeOutput} from '@repo/contracts/data-validation-recompute';
const org='s158-recompute-'+randomUUID(),root=resolve(process.cwd(),'../..');
let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string,versionId:string,skillId:string;
const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});
const records:unknown[]=[];
const cases = [
  ["match", null], ["mismatch", null], ["unverifiable", "definition-missing"],
  ["unverifiable", "definition-unreadable"], ["unverifiable", "unit-mismatch"],
  ["unverifiable", "window-mismatch"], ["unverifiable", "snapshot-mismatch"],
  ["unverifiable", "observation-missing"], ["unverifiable", "definition-mismatch"],
] as const;

function input(index: number) {
  const window = ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"];
  const ref = "synthetic-raw-counts@1";
  const unit = "items";
  const rows = [["north", 7], ["south", 11]];
  const sha256 = createHash("sha256").update(JSON.stringify([ref, unit, window, rows])).digest("hex");
  return DataValidationRecomputeInput.parse({
    syntheticOnly: true,
    claim: { definitionRef: "synthetic-order-count@1", value: index === 1 ? 19 : 18, unit, window },
    definition: index === 2 ? { status: "missing" } : index === 3 ? { status: "unreadable" } : {
      status: "synthetic-fixture", ref: index === 8 ? "different-definition@1" : "synthetic-order-count@1",
      unit, window, groups: ["north", "south"],
    },
    snapshot: index === 7 ? null : {
      ref, sha256, unit: index === 4 ? "dollars" : unit,
      window: index === 5 ? [window[0], "2026-01-09T00:00:00Z"] : window,
      rows: index === 6 ? [["north", 8], ["south", 11]] : rows,
    },
  });
}
beforeAll(async()=>{await ensureDatabase();await migrateOnce();await seedOrg({orgId:org,projectId:'p-'+org});await addOrgMember(org,'member','consultant',null);await addOrgMember(org,'other','consultant',null);await addOrgMember(org,'admin','admin',null);Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0',KERNEL_SKILL_TRIALRUN_AUTOSTART:'0',SKILL_STARTER_PACK_ROOT:resolve(root,'skills/starter-packs')});app=await(await import('../../src/main')).createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl();const imported=await importWorkPack(base,`admin:${org}`,'work-data-validation','0.2.0');if(imported.versionIds.length!==1||imported.skillIds.length!==1)throw Error('S158_IMPORT_COORDINATE_COUNT');versionId=imported.versionIds[0]!;skillId=imported.skillIds[0]!;},180_000);
afterAll(async()=>{if(process.env.WORK_STACK_R58_EVIDENCE){mkdirSync(process.env.WORK_STACK_R58_EVIDENCE,{recursive:true});writeFileSync(resolve(process.env.WORK_STACK_R58_EVIDENCE,'s158-recompute-runtime.json'),JSON.stringify({scope:'HTTP trial-run runtime, controlled generator, real L2 process, PG and immutable ObjectStore; no G5 success or L1/network isolation claim',versionId,skillId,records},null,2)+'\n');}await app?.close();await resetOrgs(org);});
it('exact imported 0.2.0 package executes through existing queued Skill runtime and persists different artifacts',async()=>{
 const sourcePack=JSON.parse(readFileSync(resolve(root,'skills/starter-packs/work-data-validation/0.2.0.json'),'utf8'));const sourceScript=sourcePack.skills[0].files.find((f:{path:string})=>f.path==='scripts/recompute.cjs');
 const runs=app.get<AgentRunStore>(AGENT_RUN_STORE),store=app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE),objects=app.get<ObjectStore>(OBJECT_STORE);const loaded=await runs.readPinnedSkills(toOrgId(org),[versionId]);expect(loaded).toHaveLength(1);expect(loaded[0]!.package?.files.find(f=>f.path==='scripts/recompute.cjs')).toEqual(sourceScript);expect(loaded[0]!.content).toContain('version: 2.0.0');
 const outputs=[];
 for (const [index, [status, reason]] of cases.entries()) {const request=input(index);const response=await fetch(`${base}/skill-versions/${versionId}/trial-run`,{method:'POST',headers:headers(),body:JSON.stringify({versionId,sampleInput:JSON.stringify(request)})});expect(response.status,await response.clone().text()).toBe(201);const {asyncTaskId}=await response.json();expect((await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId}))?.status).toBe('queued');
 const script=`const fs=require('node:fs'),p=require('node:path');const source=p.join(process.env.SKILL_SANDBOX_INPUT_DIR,'scripts/recompute.cjs');const result=require(source).recompute(${JSON.stringify(request)});fs.writeFileSync(p.join(process.env.SKILL_SANDBOX_OUT_DIR,'validation-report.json'),JSON.stringify(result));`;
 const controlledGenerator={complete:async(call:{system:string})=>{expect(call.system).toContain('synthetic independent sum recomputation candidate');return {text:'```run_script\n'+script+'\n```',tokens:0};}} as ModelCallPort;
 let sandboxCalls=0;await executeQueuedTrialRuns({store,runs,objects,model:controlledGenerator,sandbox:{run:async call=>{sandboxCalls++;expect(call.inputFiles?.find(f=>f.name==='scripts/recompute.cjs')?.contentBase64).toBe(sourceScript.contentBase64);return executeScript(call);}},modelProvider:'controlled-test-generator',modelId:'synthetic-no-charge',log:()=>undefined},{orgId:toOrgId(org)});expect(sandboxCalls).toBe(1);
 const row=await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId});expect(row?.status,row?.failureStderr??'').toBe('succeeded');expect(row?.versionId).toBe(versionId);expect(row?.artifacts).toHaveLength(1);const bytes=await objects.get(row!.artifacts[0]!.objectKey);expect(bytes).toBeTruthy();const result=DataValidationRecomputeOutput.parse(JSON.parse(Buffer.from(bytes!).toString()));expect(result).toMatchObject({status, reason, recomputedValue:index<2?18:null,difference:index<2?index:null});if(index<2)expect(result.snapshotSha256).toBe(request.snapshot?.sha256);expect((await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers('other')})).status).toBe(404);const first=await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json();expect(await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json()).toEqual(first);outputs.push(result);records.push({asyncTaskId,row,readback:first,sha256:createHash('sha256').update(bytes!).digest('hex'),result,loadedScriptDigest:sourceScript.digest});}
 expect(outputs[0]).not.toEqual(outputs[1]);
}, 60_000);
