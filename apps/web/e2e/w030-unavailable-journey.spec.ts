import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {test,expect} from '@playwright/test';
import {agentRole,workflowRuntime,workContent} from '@repo/contracts';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
const C=workflowRuntime.workflowRuntime;
test.setTimeout(180_000);
test('W030 normal member entry persists missing-executor failure, offers no false plan and survives refresh',async({page,browser},info)=>{
 await prepareOfficialWorkflowAdmin(page,info);
 const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{
 const member=await ctx.newPage();await member.goto('/login');await member.getByTestId('login-email').fill(F.guidedResearchEmail);await member.getByTestId('login-password').fill(F.password);await member.getByTestId('login-submit').click();await expect(member).toHaveURL(/\/home$/);
 const role=agentRole.operations.listAgentDirectory.out.parse(await read(member,agentRole.operations.listAgentDirectory.path)).items.find(r=>r.avatar?.key==='dh-03-product-manager')!;expect(role).toBeDefined();
 await member.goto('/agent');await member.getByTestId(`agent-card-${role.agentId}`).click();await member.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();await member.getByTestId('workflow-run-entry').click();await shot(member,info,'R22-W030-real-role-entry');await member.getByTestId('workflow-run-start-prd-to-sprint').click();
 await member.waitForURL(url=>/^\/workflows\/runs\/[^/]+$/.test(url.pathname));const id=new URL(member.url()).pathname.split('/').at(-1)!;
 const path=C.getInstance.path.replace(':instanceId',id);await expect.poll(async()=>C.getInstance.out.parse(await read(member,path)).status).toBe('failed');
 await expect(member.getByTestId('workflow-banner-failed')).toContainText('此流程尚未接通内容处理');await expect(member.getByTestId('workflow-stage-intake').locator('a[data-testid^="workflow-output-"]')).toHaveCount(0);
 const first=C.getInstance.out.parse(await read(member,path));expect(first).toMatchObject({workflowKey:'prd-to-sprint',definitionVersion:1,initiatorUserId:F.guidedResearchUserId,agentId:role.agentId,agentVersionId:role.versionId});expect(first.openGate).toBeNull();expect(first.effects).toEqual([]);expect(first.stages.find(s=>s.stageId==='intake')?.attempt).toBe(1);
 const output=workContent.operations.getInstanceOutput.out.parse(await read(member,workContent.operations.getInstanceOutput.path.replace(':instanceId',id)));expect(output.output).toBeNull();expect(output.outcome).toBe('with_holds');
 await shot(member,info,'R22-W030-honest-failure');await member.reload();await expect(member.getByTestId('workflow-banner-failed')).toContainText('此流程尚未接通内容处理');expect(C.getInstance.out.parse(await read(member,path))).toEqual(first);await shot(member,info,'R22-W030-refresh-same-failure');
 const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
 const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();let persisted;
 try{const member=(await db.query('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2',[F.orgId,F.guidedResearchUserId])).rows[0];expect(member.org_role).not.toBe('admin');const events=(await db.query('SELECT seq,type,data FROM workflow_events WHERE org_id=$1 AND instance_id=$2 ORDER BY seq',[F.orgId,id])).rows;expect(events.find((e:any)=>e.type==='stage_failed').data).toMatchObject({attempt:1,failureKind:'content_not_configured'});expect(events.filter((e:any)=>['gate_opened','stage_output_written','effect_finalized'].includes(e.type))).toEqual([]);persisted={member,events};}finally{await db.end();}
 await info.attach('R22-W030-unavailable-evidence' ,{contentType:'application/json',body:Buffer.from(JSON.stringify({actor:'synthetic ordinary member',instance:first,output,persisted,refreshSameFailure:true,positiveWorkflowExecution:false,newS067Runtime:false,scope:'Real member UI/API/PG failure persistence; no plan/workitem generation, approval or qualification claimed'},null,2))});
 }finally{await ctx.close();}
});
