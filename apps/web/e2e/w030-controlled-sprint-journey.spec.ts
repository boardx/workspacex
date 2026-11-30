import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {workflowRuntime as C,WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import * as W from '@repo/contracts/work-content';
import {controlledSprintDefinition} from '../../api/src/domain/work-content/controlled-sprint-definition';
import {project as P} from '@repo/contracts';
import * as S from '@repo/contracts/controlled-sprint';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {prepareOfficialWorkflowAdmin,workflowJourneyShot as shot} from './support/workflow-browser-journey';
async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
const output=(id:string)=>W.operations.getInstanceOutput.path.replace(':instanceId',id),projection=(id:string)=>C.getInstance.path.replace(':instanceId',id);
async function dbFacts(){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT id FROM workflow_instances WHERE org_id=$1 AND initiator_user_id=$2 AND workflow_key='problem-to-prd' AND definition_version=3 AND status='succeeded' ORDER BY created_at DESC LIMIT 1",[F.orgId,F.guidedResearchUserId])).rows[0]?.id as string|undefined;}finally{await db.end();}}
const fixtureReceipt=S.CarryoverReceiptRef.extend({
 projectId:z.string().min(1),window:z.object({start:z.string().date(),end:z.string().date()}).strict(),
}).strict();
async function carryoverFixture(){
 const path=process.env.W030_CARRYOVER_FIXTURE_RECEIPT;
 if(!path)return null;
 if(!/^\/tmp\/wsx-w030-carryover\.[a-zA-Z0-9]+\/receipt\.json$/u.test(path))throw Error('Unexpected W030 fixture receipt path');
 return fixtureReceipt.parse(JSON.parse(await readFile(path,'utf8')));
}
test.setTimeout(240_000);
test('W030 controlled native Sprint draft from approved exact PRD persists after existing review and reopens; invalid source refuses',async({page,browser},info)=>{
 const carryover=await carryoverFixture();
 await prepareOfficialWorkflowAdmin(page,info);expect((await api(page,C.publishDefinitionVersion.path.replace(':key','prd-to-sprint'),'POST',controlledSprintDefinition())).status).toBe(201);
 const fixture=await browser.newContext({baseURL:info.project.use.baseURL});let projectId:string;
 try{const p=await fixture.newPage();await p.goto('/login');await p.getByTestId('login-email').fill(F.email);await p.getByTestId('login-password').fill(F.password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);
 if(carryover){projectId=carryover.projectId;}else{
 const created=await api(p,P.operations.createProject.path,'POST',{orgId:F.orgId,name:'R25 Sprint synthetic member workspace',kind:'workshop',blueprintVersionId:null});expect(created.status,JSON.stringify(created.body)).toBe(201);projectId=P.operations.createProject.out.pick({id:true,kind:true,status:true}).parse(created.body).id;
 const member=await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId),'POST',{projectId,subject:{kind:'orgUser',ref:F.guidedResearchUserId},projectRole:'member',isHost:false});expect(member.status).toBe(201);
 }
 const members=P.operations.listProjectMembers.out.parse((await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId))).body);expect(members.members?.find(m=>m.userId===F.guidedResearchUserId)).toMatchObject({projectRole:'member',isHost:false});
 }finally{await fixture.close();}
 const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{
 page=await ctx.newPage();await page.goto('/login');await page.getByTestId('login-email').fill(F.guidedResearchEmail);await page.getByTestId('login-password').fill(F.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
 const sourceId=await dbFacts();expect(sourceId).toBeTruthy();const original=W.operations.getInstanceOutput.out.parse((await api(page,output(sourceId!))).body);expect(original.prdApproval?.status).toBe('approved_current');
 if(carryover)expect(original.sprintCarryoverProjectId).toBe(projectId!);
 await page.goto(`/workflows/runs/${sourceId}/result`);const entry=page.getByTestId('controlled-sprint-entry');await expect(entry).toBeVisible();await page.getByTestId('sprint-project').selectOption(projectId!);await page.getByTestId('sprint-goal').fill('R25 synthetic capacity draft');await page.getByTestId('sprint-start').fill(carryover?.window.start??'2026-11-01');await page.getByTestId('sprint-end').fill(carryover?.window.end??'2026-11-14');for(const r of W.PrdArtifact.parse(original.output).requirements)await page.getByTestId('sprint-hours-'+r.id).fill('4');await page.getByTestId('sprint-synthetic').check();
 if(carryover){
  await entry.getByLabel('试运行 ID').fill(carryover.trialRunId);
  await entry.getByLabel('Skill 版本 ID').fill(carryover.versionId);
  await entry.getByLabel('产物 SHA256').fill(carryover.expectedSha256);
 }
 await shot(page,info,'R25-sprint-declared-input');await page.getByTestId('sprint-submit').click();await expect(page).toHaveURL(/\/workflows\/runs\/[^/]+$/);
 const id=decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!);const read=async()=>WorkflowInstanceProjection.parse((await api(page,projection(id))).body);await expect.poll(async()=>(await read()).status).toBe('awaiting_gate_decision');expect((await api(page,S.read.path.replace(':instanceId',id))).status).toBe(409);
 const drawer=page.getByTestId('workflow-approval-drawer');await expect(drawer.getByTestId('workflow-approval-preview')).toContainText('R25 synthetic capacity draft');if(carryover)await expect(drawer.getByTestId('workflow-approval-preview')).toContainText('仅结转已超上限');await shot(page,info,'R25-sprint-awaits-existing-review');await drawer.getByTestId('workflow-approve').click();await drawer.getByTestId('workflow-approve-confirm').click();await expect.poll(async()=>(await read()).status).toBe('succeeded');await page.getByTestId('sprint-proposal-link').click();await expect(page.getByTestId('sprint-saved-markdown')).toContainText('R25 synthetic capacity draft');const saved=S.View.parse((await api(page,S.read.path.replace(':instanceId',id))).body);expect(saved.proposal.boardWrite).toBe(false);
 if(carryover){
  expect(saved.proposal.carryoverPressure).toMatchObject({
   basis:'SYNTHETIC_CARRYOVER_ONLY',window:carryover.window,
   receipt:{trialRunId:carryover.trialRunId,versionId:carryover.versionId,sha256:carryover.expectedSha256},
   remainingPersonDays:4,committedLoadLimitPersonDays:3,
  });
  await expect(page.getByTestId('sprint-saved-markdown')).toContainText('仅结转已超上限');
 }
 expect(saved.proposal.source.reference.versionId).toBe(original.file!.versionId);await shot(page,info,'R25-sprint-native-file-readback');await page.reload();await expect(page.getByTestId('sprint-file-receipt')).toContainText(saved.file.contentHash);expect((await api(page,S.read.path.replace(':instanceId',id))).body).toEqual(saved);await shot(page,info,'R25-sprint-refresh-same-version');
 const bad=await api(page,C.startInstance.path.replace(':key','prd-to-sprint'),'POST',{version:2,agentId:(await read()).agentId,requestId:crypto.randomUUID(),input:{sourceInstanceId:sourceId,reference:{artifactId:original.file!.artifactId,versionId:original.file!.versionId,contentHash:'0'.repeat(64)},projectId:projectId!,syntheticOnly:true,goal:'invalid reference',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:[{id:'i',requirementId:W.PrdArtifact.parse(original.output).requirements[0]!.id,estimateHours:4}]}});expect(bad.status).toBe(201);await expect.poll(async()=>WorkflowInstanceProjection.parse((await api(page,projection(bad.body.instanceId))).body).status).toBe('failed');expect((await api(page,S.read.path.replace(':instanceId',bad.body.instanceId))).status).toBe(409);
 if(carryover){
  const wrongWindow=await api(page,C.startInstance.path.replace(':key','prd-to-sprint'),'POST',{
   version:2,agentId:(await read()).agentId,requestId:crypto.randomUUID(),input:{
    sourceInstanceId:sourceId,reference:{artifactId:original.file!.artifactId,versionId:original.file!.versionId,contentHash:original.file!.contentHash},
    projectId:projectId!,syntheticOnly:true,goal:'wrong carryover window',start:'2026-11-01',end:'2026-11-14',capacityHours:20,
    carryoverReceipt:{trialRunId:carryover.trialRunId,versionId:carryover.versionId,expectedSha256:carryover.expectedSha256},
    items:[{id:'i',requirementId:W.PrdArtifact.parse(original.output).requirements[0]!.id,estimateHours:4}],
   },
  });
  expect(wrongWindow.status).toBe(201);
  const wrongId=C.startInstance.out.parse(wrongWindow.body).instanceId;
  await expect.poll(async()=>WorkflowInstanceProjection.parse((await api(page,projection(wrongId))).body).status).toBe('failed');
  expect((await api(page,S.read.path.replace(':instanceId',wrongId))).status).toBe(409);
 }
 await info.attach('r25-controlled-sprint-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({sourceId,instanceId:id,saved,invalidInstanceId:bad.body.instanceId,refreshSameFile:true,carryoverFixture:!!carryover,scope:'real browser/API/PG/native file; historical W029 controlled model, synthetic declared estimates; no qualified W030 Skills, prototype, real team confirmation or board write'},null,2))});
 }finally{await ctx.close();}
});
