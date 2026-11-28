/** D005 boundary only: deliberately does not grant tools or register sales workflows. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {expect,test} from '@playwright/test';
import {agentRole,workflowRuntime} from '@repo/contracts';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
const profile=(id:string)=>agentRole.operations.getAgentDirectoryProfile.path.replace(':agentId',id);
async function persistedFacts(agentId:string){
 expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
 const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');
 const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});
 await db.connect();try{
 const role=(await db.query('SELECT id,org_id,published_version_id,tool_whitelist FROM agents WHERE org_id=$1 AND id=$2',[F.orgId,agentId])).rows[0];
 const wallets=(await db.query("SELECT owner_id,balance::text FROM credit_wallets WHERE owner_type='user' AND owner_id=$1",[F.guidedResearchUserId])).rows;
 const executions=(await db.query('SELECT count(*)::int AS n FROM mcp_tool_executions WHERE org_id=$1',[F.orgId])).rows[0].n;
 return {role,wallets,executions};
 }finally{await db.end();}
}
test.setTimeout(300_000);
test('D005 has no authorized CRM tools; member boundary and refresh preserve the gap',async({page,browser},info)=>{
 await prepareOfficialWorkflowAdmin(page,info);
 const directory=agentRole.operations.listAgentDirectory.out.parse(await read(page,agentRole.operations.listAgentDirectory.path));
 const role=directory.items.find(r=>r.avatar?.key==='dh-05-sales-representative');expect(role).toBeDefined();
 const adminPath=agentRole.operations.getAgentRoleAdmin.path.replace(':agentId',role!.agentId);
 const admin=agentRole.operations.getAgentRoleAdmin.out.parse(await read(page,adminPath));
 const factsBefore=await persistedFacts(role!.agentId);expect(factsBefore.role.tool_whitelist).toEqual([]);expect(factsBefore.wallets).toEqual([{owner_id:F.guidedResearchUserId,balance:'20000.00'}]);
 expect(admin.toolPolicy).toEqual(['crm.read']);
 expect(admin.capabilityReadiness).toEqual(expect.arrayContaining([expect.objectContaining({category:'crm.read',status:'unknown',grantedToolNames:[],isWrite:false})]));
 expect(admin.capabilityReadiness.flatMap(r=>r.grantedToolNames)).toEqual([]);
 const context=await browser.newContext({baseURL:info.project.use.baseURL});const member=await context.newPage();
 try{
 await member.goto('/login');await member.getByTestId('login-email').fill(F.guidedResearchEmail);await member.getByTestId('login-password').fill(F.password);await member.getByTestId('login-submit').click();await expect(member).toHaveURL(/\/home$/);
 const before=agentRole.operations.getAgentDirectoryProfile.out.parse(await read(member,profile(role!.agentId)));
 await member.goto('/agent');await member.getByTestId(`agent-card-${role!.agentId}`).click();await member.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();await expect(member.getByTestId('agent-detail-name')).toContainText('销售代表');
 const path=workflowRuntime.workflowRuntime.listRunnableWorkflows.path.replace(':agentId',role!.agentId);
 const runnable=workflowRuntime.workflowRuntime.listRunnableWorkflows.out.parse(await read(member,path));expect(runnable.items).toEqual([]);
 const denied=await member.evaluate(async path=>{const r=await fetch(`/__fullstack_api${path}`,{headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`}});return {status:r.status,body:await r.json()};},adminPath);expect(denied.status).toBe(403);
 await member.reload();await expect(member.getByTestId('agent-detail-name')).toContainText('销售代表');expect(await read(member,profile(role!.agentId))).toEqual(before);
 const foreignContext=await browser.newContext({baseURL:info.project.use.baseURL});
 const owner=await foreignContext.newPage();
 try{
 await owner.goto('/login');await owner.getByTestId('login-email').fill(F.workflowRunsEmail);await owner.getByTestId('login-password').fill(F.workflowRunsPassword);await owner.getByTestId('login-submit').click();await expect(owner).toHaveURL(/\/home$/);
 const owned=workflowRuntime.workflowRuntime.listMyInstances.out.parse(await read(owner,workflowRuntime.workflowRuntime.listMyInstances.path));
 expect(owned.items).toHaveLength(2);expect(owned.items.every(item=>item.goal===F.workflowRunsGoal)).toBe(true);
 await owner.goto(`/workflows/runs?projectId=${encodeURIComponent(F.workflowRunsProjectId)}`);
 await expect(owner.getByTestId('workflow-run-list')).toContainText(F.workflowRunsGoal);
 await info.attach('r4-foreign-synthetic-records-exist',{contentType:'application/json',body:Buffer.from(JSON.stringify(owned,null,2))});
 }finally{await foreignContext.close();}
 const foreign=await member.evaluate(async path=>{const r=await fetch(`/__fullstack_api${path}`,{headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`}});return {status:r.status,body:await r.json()};},workflowRuntime.workflowRuntime.getInstance.path.replace(':instanceId',F.workflowRunsInstanceId));
 expect([403,404]).toContain(foreign.status);expect(JSON.stringify(foreign.body)).not.toContain(F.workflowRunsGoal);
 const factsAfter=await persistedFacts(role!.agentId);expect(factsAfter).toEqual(factsBefore);expect(factsAfter.executions).toBe(0);
 await shot(member,info,'r4-D005-no-authorized-tools');
 await info.attach('r4-boundary',{contentType:'application/json',body:Buffer.from(JSON.stringify({admin,before,runnable,denied,foreign,factsBefore,factsAfter,fullD005McpChain:false},null,2))});
 }finally{await context.close();}
});
