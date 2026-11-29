import {createSandboxServer} from '../../../skill-sandbox/src/server';
import {HttpSkillSandbox} from '../../src/infrastructure/skill/http-skill-sandbox';
import type {ExactSkillRuntime} from '../../src/application/work-eval/s086-runtime-subject';
import {S086_VERSION_DIGEST} from '../../src/application/work-eval/s086-runtime-subject';
/** Existing HTTP trial-run + immutable imported package + actual execution + honest G0–G5 refusal.
 * Controlled script-generating model and L2 process sandbox; no native/L1/model-quality claim. */
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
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
import {AuditSupportInput,AuditSupportOutput} from '@repo/contracts/audit-support-candidate';
import {runWorkStackGates} from '../../src/infrastructure/work-eval/fs-work-stack-gates';
import {runEvalCommand} from '../../src/infrastructure/work-eval/fs-eval-suite';
const org='s086-exact-'+randomUUID(),root=resolve(process.cwd(),'../..');
let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string,versionId:string,skillId:string;
const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});
const records:unknown[]=[];
const input=()=>({intent:'control-field-checks',syntheticOnly:true,scope:{projectId:'synthetic-project',engagementRef:'synthetic:audit'},samples:[{sampleId:'s1',sourceProjectId:'synthetic-project',sourceRef:'synthetic:source1',requiredFields:['approver','amount'],fields:{approver:null as string|null,amount:0}}]});
beforeAll(async()=>{await ensureDatabase();await migrateOnce();await seedOrg({orgId:org,projectId:'p-'+org});await addOrgMember(org,'member','consultant',null);await addOrgMember(org,'other','consultant',null);await addOrgMember(org,'admin','admin',null);Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0',KERNEL_SKILL_TRIALRUN_AUTOSTART:'0',SKILL_STARTER_PACK_ROOT:resolve(root,'skills/starter-packs')});app=await(await import('../../src/main')).createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl();const imported=await importWorkPack(base,`admin:${org}`,'work-audit','0.1.0');if(imported.versionIds.length!==1||imported.skillIds.length!==1)throw Error('S086_IMPORT_COORDINATE_COUNT');versionId=imported.versionIds[0]!;skillId=imported.skillIds[0]!;},180_000);
afterAll(async()=>{if(process.env.WORK_STACK_R11_EVIDENCE){mkdirSync(process.env.WORK_STACK_R11_EVIDENCE,{recursive:true});writeFileSync(resolve(process.env.WORK_STACK_R11_EVIDENCE,'s086-registered-runtime.json'),JSON.stringify({scope:'HTTP trial-run runtime, controlled generator, real L2 process, PG and immutable ObjectStore; no G5 success or L1/network isolation claim',versionId,skillId,records},null,2)+'\n');}await app?.close();await resetOrgs(org);});
it('registered formal suite drives exact HTTP queued runtime and real UDS sandbox, leaving G5 red without baseline',async()=>{
 const socket=resolve(mkdtempSync('/tmp/s086-eval-sandbox-'),'sandbox.sock'),server=createSandboxServer();await new Promise<void>(r=>server.listen(socket,r));const sandbox=new HttpSkillSandbox({socketPath:socket});
 try{
 const runs=app.get<AgentRunStore>(AGENT_RUN_STORE),store=app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE),objects=app.get<ObjectStore>(OBJECT_STORE);const loaded=await runs.readPinnedSkills(toOrgId(org),[versionId]);expect(loaded).toHaveLength(1);const sourceScript=loaded[0]!.package!.files.find(f=>f.path==='scripts/check.cjs')!;expect(sourceScript.digest).toBe(createHash('sha256').update(readFileSync(resolve(root,'skills/work-audit/audit-support/scripts/check.cjs'))).digest('hex'));
 const runtime:ExactSkillRuntime={run:async raw=>{
  const request=AuditSupportInput.parse(raw);const submitted=await fetch(`${base}/skill-versions/${versionId}/trial-run`,{method:'POST',headers:headers(),body:JSON.stringify({versionId,sampleInput:JSON.stringify(request)})});expect(submitted.status).toBe(201);const {asyncTaskId}=await submitted.json();
  const script=`const fs=require('node:fs'),p=require('node:path');const source=p.join(process.env.SKILL_SANDBOX_INPUT_DIR,'scripts/check.cjs');fs.writeFileSync('request.json',${JSON.stringify(JSON.stringify(request))});process.env.SKILL_SANDBOX_INPUT_DIR=process.env.SKILL_SANDBOX_OUT_DIR;require(source);fs.unlinkSync('request.json');`;
  const model={complete:async(call:{system:string})=>{expect(call.system).toContain('bounded candidate 0.1.0');return {text:'```run_script\n'+script+'\n```',tokens:0};}} as ModelCallPort;
  await executeQueuedTrialRuns({store,runs,objects,model,sandbox,modelProvider:'controlled-generator',modelId:'synthetic-no-charge',log:()=>undefined},{orgId:toOrgId(org)});
  const row=await store.findForActor({orgId:toOrgId(org),actorId:'member',id:asyncTaskId});expect(row?.status,row?.failureStderr??'').toBe('succeeded');const response=await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers()});expect(response.status).toBe(200);expect((await fetch(`${base}/skill-trial-runs/${asyncTaskId}`,{headers:headers('other')})).status).toBe(404);const stored=await response.json();const bytes=await objects.get(row!.artifacts[0]!.objectKey);const output=AuditSupportOutput.parse(JSON.parse(Buffer.from(bytes!).toString()));const version=await asApp(org,c=>c.query('SELECT content_digest FROM skill_versions WHERE org_id=$1 AND id=$2',[org,versionId]));const digest='sha256:'+version.rows[0].content_digest;expect(digest).toBe(S086_VERSION_DIGEST);records.push({row,stored,output,versionDigest:digest,sourceScriptDigest:sourceScript.digest,outputDigest:createHash('sha256').update(bytes!).digest('hex'),otherActorStatus:404,sandbox:'real production HTTP server over UDS + actual L2 executeScript; no L1/network isolation claim'});return {output,versionDigest:digest,versionId,runtimeRunId:asyncTaskId};
 }};
 const evaluated=await runEvalCommand({repoRoot:root,entity:'S086',version:S086_VERSION_DIGEST,runtimes:{S086:runtime},runId:'S086-R11-'+Date.now(),out:()=>undefined,err:()=>undefined});expect(evaluated.exitCode).toBe(0);expect(evaluated.report?.subject.passed).toBe(8);expect(evaluated.report?.baseline).toBeNull();expect(records).toHaveLength(8);
 const gates=runWorkStackGates({repoRoot:root,entity:'S086',out:()=>undefined,err:()=>undefined});expect(gates.judgements[0]!.gates.slice(0,5).every(g=>g.outcome==='pass')).toBe(true);expect(gates.judgements[0]!.gates[5]).toMatchObject({outcome:'fail',reasonCode:'NO_BASELINE'});const status=gates.statuses[0]!;expect(status.subjectVersionDigest).toBe(S086_VERSION_DIGEST);
 const beforeWrite=await asApp(org,c=>c.query('SELECT subject_version_digest,status FROM skill_gate_records WHERE org_id=$1 AND skill_version_id=$2',[org,versionId]));
 const written=await fetch(`${base}/admin/skills/catalog/${skillId}/gate-status`,{method:'POST',headers:headers('admin'),body:JSON.stringify({status,idempotencyKey:randomUUID()})});expect(written.status,await written.clone().text()).toBe(403);
 const promote=await fetch(`${base}/admin/skills/catalog/${skillId}`,{method:'PATCH',headers:headers('admin'),body:JSON.stringify({expectedChannel:'candidate',channel:'verified',idempotencyKey:randomUUID()})});expect(promote.status).toBe(409);const persisted=await asApp(org,c=>c.query('SELECT subject_version_digest,status FROM skill_gate_records WHERE org_id=$1 AND skill_version_id=$2',[org,versionId]));expect(persisted.rows).toEqual(beforeWrite.rows);expect(persisted.rows[0].status.gates[5].outcome).toBe('fail');records.push({evaluated,gates,writeBack:{status:written.status,body:await written.json(),normalOrgAdminDoesNotReceivePlatformAuthority:true},persisted:persisted.rows,promotion:{status:promote.status,body:await promote.json()},qualification:'G3/G4 mechanical narrow-candidate runtime evidence only; G5 refused; no role qualification inferred'});
 }finally{await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));}
},180_000);
