import { DATABASE_PORT, type DatabasePort } from "../../src/application/ports/database.port";
import { TASK_REPOSITORY, type TaskRepository } from "../../src/application/board/ports";
import { IDENTITY_REPOSITORY, type IdentityRepository } from "../../src/application/identity/ports";
import { prepareSyntheticActionItemStatus, readActionItemStatusSnapshot } from "../../src/application/work-content/prepare-action-item-status";
/** Existing HTTP trial-run + immutable imported package + actual execution + honest G0–G5 refusal.
 * Controlled script-generating model and L2 process sandbox; no native/L1/model-quality claim. */
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {ensureDatabase,migrateOnce,seedOrg,addOrgMember,addProjectMember,resetOrgs} from '../support/db';
import {importWorkPack} from '../work-skill/support/catalog-fixture';
import {AGENT_RUN_STORE,type AgentRunStore,type ModelCallPort} from '../../src/application/agent-run/ports';
import {SKILL_TRIAL_RUN_STORE,type SkillTrialRunStore} from '../../src/application/skill/trial-run-async-ports';
import {OBJECT_STORE,type ObjectStore} from '../../src/application/artifact/ports';
import {executeQueuedTrialRuns} from '../../src/application/skill/execute-trial-run';
import {executeScript} from '../../../skill-sandbox/src/execute-script';
import {toOrgId} from '../../src/domain/org-id';
import {StatusUpdateCandidateInput,StatusUpdateCandidateOutput} from '@repo/contracts/status-update-candidate';
const org='s007-board-'+randomUUID(),root=resolve(process.cwd(),'../..');
let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string,versionId:string,skillId:string;
const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});
const records:unknown[]=[];
beforeAll(async()=>{await ensureDatabase();await migrateOnce();await seedOrg({orgId:org,projectId:'p-'+org});await addOrgMember(org,'member','consultant',null);await addOrgMember(org,'other','consultant',null);await addOrgMember(org,'admin','admin',null);await addProjectMember(org,'p-'+org,'member','facilitator',null);Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0',KERNEL_SKILL_TRIALRUN_AUTOSTART:'0',SKILL_STARTER_PACK_ROOT:resolve(root,'skills/starter-packs')});app=await(await import('../../src/main')).createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl();const imported=await importWorkPack(base,`admin:${org}`,'work-status-update','0.1.0');if(imported.versionIds.length!==1||imported.skillIds.length!==1)throw Error('S007_IMPORT_COORDINATE_COUNT');versionId=imported.versionIds[0]!;skillId=imported.skillIds[0]!;},180_000);
afterAll(async()=>{if(process.env.WORK_STACK_R66_EVIDENCE){mkdirSync(process.env.WORK_STACK_R66_EVIDENCE,{recursive:true});writeFileSync(resolve(process.env.WORK_STACK_R66_EVIDENCE,'s007-board-runtime.json'),JSON.stringify({scope:'HTTP trial-run runtime, controlled generator, real L2 process, PG and immutable ObjectStore; no G5 success or L1/network isolation claim',versionId,skillId,records},null,2)+'\n');}await app?.close();await resetOrgs(org);});
it("runs S007 on authorized board facts and refuses inaccessible or stale snapshots", async () => {
 const deps = {
   db: app.get<DatabasePort>(DATABASE_PORT), tasks: app.get<TaskRepository>(TASK_REPOSITORY),
   identity: app.get<IdentityRepository>(IDENTITY_REPOSITORY),
 };
 const request = { orgId: toOrgId(org), userId: "member", projectId: "p-"+org, now: new Date("2026-01-13T16:00:00Z") };
 const create = async (dueAt: string | null) => {
   const response = await fetch(`${base}/tasks`, {
     method: "POST", headers: headers(), body: JSON.stringify({
       projectId: request.projectId, title: "Synthetic follow-up", ownerUserId: "member", status: "todo", dueAt,
     }),
   });
   expect(response.status, await response.clone().text()).toBe(201);
   return (await response.json()).id as string;
 };
 const tasks = [await create("2026-01-09T16:00:00Z"), await create(null)];
 const visible = await fetch(`${base}/tasks?scope=project&projectId=${request.projectId}`, { headers: headers() });
 expect(visible.status).toBe(200);
 expect((await visible.json()).cards.map((card: { id: string }) => card.id)).toEqual(expect.arrayContaining(tasks));
 const denied = await fetch(`${base}/tasks?scope=project&projectId=${request.projectId}`, { headers: headers("other") });
 expect(denied.status).toBe(403);
 const prepared = [];
 for (const taskId of tasks) {
   const visibleRequest = { ...request, taskId };
   const snapshot = await readActionItemStatusSnapshot(deps, visibleRequest);
   if (snapshot.status !== "read") throw new Error("expected visible board snapshot");
   const pinned = { ...visibleRequest, expectedSha256: snapshot.source.sha256, holidays: ["2026-01-12"], toleranceWorkingDays: 0 };
   const ready = await prepareSyntheticActionItemStatus(deps, pinned);
   if (ready.status !== "ready") throw new Error("expected prepared source");
   expect(await prepareSyntheticActionItemStatus(deps, { ...pinned, userId: "other" })).toEqual({ status: "unavailable" });
   prepared.push(ready);
 }
 const changed = await fetch(`${base}/tasks/${tasks[0]}/status`, {
   method: "PATCH", headers: headers(), body: JSON.stringify({ toStatus: "in_progress" }),
 });
 expect(changed.status, await changed.clone().text()).toBe(200);
 expect(await prepareSyntheticActionItemStatus(deps, {
   ...request, taskId: tasks[0]!, expectedSha256: prepared[0]!.source.sha256, holidays: [], toleranceWorkingDays: 0,
 })).toEqual({ status: "stale" });
 records.push({ board: {visible: visible.status, denied: denied.status, stale: true}, sources: prepared.map(item => item.source) });

 const sourcePack=JSON.parse(readFileSync(resolve(root,'skills/starter-packs/work-status-update/0.1.0.json'),'utf8'));const sourceScript=sourcePack.skills[0].files.find((f:{path:string})=>f.path==='scripts/status.cjs');
 const runs=app.get<AgentRunStore>(AGENT_RUN_STORE),store=app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE),objects=app.get<ObjectStore>(OBJECT_STORE);const loaded=await runs.readPinnedSkills(toOrgId(org),[versionId]);expect(loaded).toHaveLength(1);expect(loaded[0]!.package?.files.find(f=>f.path==='scripts/status.cjs')).toEqual(sourceScript);expect(loaded[0]!.content).toContain('version: 1.0.1');
 const outputs=[];
 for (const [index, source] of prepared.entries()) {const request=StatusUpdateCandidateInput.parse(source.input);const response=await fetch(`${base}/skill-versions/${versionId}/trial-run`,{method:'POST',headers:headers(),body:JSON.stringify({versionId,sampleInput:JSON.stringify(request)})});expect(response.status,await response.clone().text()).toBe(201);const {asyncTaskId}=await response.json();expect((await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId}))?.status).toBe('queued');
 const script=`const fs=require('node:fs'),p=require('node:path');const source=p.join(process.env.SKILL_SANDBOX_INPUT_DIR,'scripts/status.cjs');const result=require(source).statusUpdate(${JSON.stringify(request)});fs.writeFileSync(p.join(process.env.SKILL_SANDBOX_OUT_DIR,'status-report.json'),JSON.stringify(result));`;
 const controlledGenerator={complete:async(call:{system:string})=>{expect(call.system).toContain('synthetic action-item status candidate');return {text:'```run_script\n'+script+'\n```',tokens:0};}} as ModelCallPort;
 let sandboxCalls=0;await executeQueuedTrialRuns({store,runs,objects,model:controlledGenerator,sandbox:{run:async call=>{sandboxCalls++;expect(call.inputFiles?.find(f=>f.name==='scripts/status.cjs')?.contentBase64).toBe(sourceScript.contentBase64);return executeScript(call);}},modelProvider:'controlled-test-generator',modelId:'synthetic-no-charge',log:()=>undefined},{orgId:toOrgId(org)});expect(sandboxCalls).toBe(1);
 const row=await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId});expect(row?.status,row?.failureStderr??'').toBe('succeeded');expect(row?.versionId).toBe(versionId);expect(row?.artifacts).toHaveLength(1);const bytes=await objects.get(row!.artifacts[0]!.objectKey);expect(bytes).toBeTruthy();const result=StatusUpdateCandidateOutput.parse(JSON.parse(Buffer.from(bytes!).toString()));expect(result).toMatchObject(index===0
 ? {status:"red",ruleId:"SR-A6",lateWorkingDays:1,evidenceRef:"sha256:"+source.source.sha256}
 : {status:"needs-human-judgment",ruleId:"SR-A4",reason:"no-due-date",evidenceRef:"sha256:"+source.source.sha256});expect((await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers('other')})).status).toBe(404);const first=await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json();expect(await(await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()})).json()).toEqual(first);outputs.push(result);records.push({asyncTaskId,row,readback:first,sha256:createHash('sha256').update(bytes!).digest('hex'),result,loadedScriptDigest:sourceScript.digest});}
 expect(outputs[0]).not.toEqual(outputs[1]);
}, 60_000);

it("refuses to promote the exact S007 Board candidate without a passing G5 record", async () => {
  const response = await fetch(`${base}/admin/skills/catalog/${skillId}`, {
    method: "PATCH",
    headers: headers("admin"),
    body: JSON.stringify({ channel: "verified", expectedChannel: "candidate", idempotencyKey: randomUUID() }),
  });
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(409);
  expect(body.code).toBe("WORK_EVAL_G5_NOT_PASSED");
  const db = app.get<DatabasePort>(DATABASE_PORT);
  const channel = await db.withTenant(toOrgId(org), async session => (await session.query<{ channel: string }>(
    "SELECT channel FROM skill_catalog_entries WHERE org_id=$1 AND skill_id=$2", [org, skillId],
  )).rows[0]?.channel);
  expect(channel).toBe("candidate");
  records.push({ versionId, status: response.status, code: body.code, channel });
});
