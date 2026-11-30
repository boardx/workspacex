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
import {StatusUpdateCandidateInput,StatusUpdateCandidateOutput} from '@repo/contracts/status-update-candidate';
const org='s007-status-'+randomUUID(),root=resolve(process.cwd(),'../..');
let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string,versionId:string,skillId:string;
const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});
const records:unknown[]=[];
const cases = [
  ["yellow", "SR-A7", null, 1],
  ["red", "SR-A6", null, 1],
  ["needs-human-judgment", "SR-A4", "no-due-date", null],
  ["unknown", "SR-A1", "stale-evidence", null],
  ["unknown", "SR-A0", "not-materialized", null],
  ["yellow", "SR-A2", null, null],
  ["green", "SR-A3", null, null],
  ["needs-human-judgment", "SR-A5", "tolerance-not-configured", null],
  ["green", "SR-A8", null, 0],
] as const;

function input(index: number) {
  const id = "synthetic-action-1";
  return StatusUpdateCandidateInput.parse({
    syntheticOnly: true,
    asOf: "2026-01-13",
    holidays: ["2026-01-12"],
    toleranceWorkingDays: index === 7 ? null : index === 1 ? 0 : 1,
    item: index === 3 ? { state: "no-evidence", id, stale: true }
      : index === 4 ? { state: "proposal", id }
      : {
        state: "snapshot", id, evidenceRef: "synthetic-task@1",
        status: index === 5 || index === 6 ? "done" : "in_progress",
        dueAt: index === 2 ? null : index === 8 ? "2026-01-13" : "2026-01-09",
        needsOwner: false, findings: index === 5 ? ["closure-unverified"] : [],
      },
  });
}
beforeAll(async()=>{await ensureDatabase();await migrateOnce();await seedOrg({orgId:org,projectId:'p-'+org});await addOrgMember(org,'member','consultant',null);await addOrgMember(org,'other','consultant',null);await addOrgMember(org,'admin','admin',null);Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0',KERNEL_SKILL_TRIALRUN_AUTOSTART:'0',SKILL_STARTER_PACK_ROOT:resolve(root,'skills/starter-packs')});app=await(await import('../../src/main')).createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl();const imported=await importWorkPack(base,`admin:${org}`,'work-status-update','0.1.0');if(imported.versionIds.length!==1||imported.skillIds.length!==1)throw Error('S007_IMPORT_COORDINATE_COUNT');versionId=imported.versionIds[0]!;skillId=imported.skillIds[0]!;},180_000);
afterAll(async()=>{if(process.env.WORK_STACK_R64_EVIDENCE){mkdirSync(process.env.WORK_STACK_R64_EVIDENCE,{recursive:true});writeFileSync(resolve(process.env.WORK_STACK_R64_EVIDENCE,'s007-status-runtime.json'),JSON.stringify({scope:'HTTP trial-run runtime, controlled generator, real L2 process, PG and immutable ObjectStore; no G5 success or L1/network isolation claim',versionId,skillId,records},null,2)+'\n');}await app?.close();await resetOrgs(org);});
it('exact imported 0.1.0 package executes through existing queued Skill runtime and persists different artifacts',async()=>{
 const sourcePack=JSON.parse(readFileSync(resolve(root,'skills/starter-packs/work-status-update/0.1.0.json'),'utf8'));const sourceScript=sourcePack.skills[0].files.find((f:{path:string})=>f.path==='scripts/status.cjs');
 const runs=app.get<AgentRunStore>(AGENT_RUN_STORE),store=app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE),objects=app.get<ObjectStore>(OBJECT_STORE);const loaded=await runs.readPinnedSkills(toOrgId(org),[versionId]);expect(loaded).toHaveLength(1);expect(loaded[0]!.package?.files.find(f=>f.path==='scripts/status.cjs')).toEqual(sourceScript);expect(loaded[0]!.content).toContain('version: 1.0.1');
 const outputs=[];
 for (const [index, [status, ruleId, reason, lateWorkingDays]] of cases.entries()) {const request=input(index);const response=await fetch(`${base}/skill-versions/${versionId}/trial-run`,{method:'POST',headers:headers(),body:JSON.stringify({versionId,sampleInput:JSON.stringify(request)})});expect(response.status,await response.clone().text()).toBe(201);const {asyncTaskId}=await response.json();expect((await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId}))?.status).toBe('queued');
 const script=`const fs=require('node:fs'),p=require('node:path');const source=p.join(process.env.SKILL_SANDBOX_INPUT_DIR,'scripts/status.cjs');const result=require(source).statusUpdate(${JSON.stringify(request)});fs.writeFileSync(p.join(process.env.SKILL_SANDBOX_OUT_DIR,'status-report.json'),JSON.stringify(result));`;
 const controlledGenerator={complete:async(call:{system:string})=>{expect(call.system).toContain('synthetic action-item status candidate');return {text:'```run_script\n'+script+'\n```',tokens:0};}} as ModelCallPort;
 let sandboxCalls=0;await executeQueuedTrialRuns({store,runs,objects,model:controlledGenerator,sandbox:{run:async call=>{sandboxCalls++;expect(call.inputFiles?.find(f=>f.name==='scripts/status.cjs')?.contentBase64).toBe(sourceScript.contentBase64);return executeScript(call);}},modelProvider:'controlled-test-generator',modelId:'synthetic-no-charge',log:()=>undefined},{orgId:toOrgId(org)});expect(sandboxCalls).toBe(1);
 const row=await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId});expect(row?.status,row?.failureStderr??'').toBe('succeeded');expect(row?.versionId).toBe(versionId);expect(row?.artifacts).toHaveLength(1);const bytes=await objects.get(row!.artifacts[0]!.objectKey);expect(bytes).toBeTruthy();const result=StatusUpdateCandidateOutput.parse(JSON.parse(Buffer.from(bytes!).toString()));expect(result).toMatchObject({status,ruleId,reason,lateWorkingDays,evidenceRef:request.item.state==='snapshot'?request.item.evidenceRef:null});expect((await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers('other')})).status).toBe(404);const first=await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json();expect(await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json()).toEqual(first);outputs.push(result);records.push({asyncTaskId,row,readback:first,sha256:createHash('sha256').update(bytes!).digest('hex'),result,loadedScriptDigest:sourceScript.digest});}
 expect(outputs[0]).not.toEqual(outputs[1]);
}, 60_000);
