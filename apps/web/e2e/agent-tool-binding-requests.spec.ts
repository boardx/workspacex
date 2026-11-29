/** Product admin UI binding request; no role authorization or D005 tool execution claim. */
import {expect,test,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {agentRole,agentRuntime as C} from '@repo/contracts';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
const TOOL='mcp:crm-readonly.lookup_account';
async function login(page:Page,email:string,password:string){await page.goto('/login');await page.getByTestId('login-email').fill(email);await page.getByTestId('login-password').fill(password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);}
async function facts(agentId:string){
 const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
 const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{
 const agent=(await db.query('SELECT id,published_version_id,tool_whitelist FROM agents WHERE org_id=$1 AND id=$2',[F.orgId,agentId])).rows[0];
 const audit=(await db.query("SELECT type,actor_id,target_id,detail FROM provenance_events WHERE org_id=$1 AND target_id=$2 AND detail->>'action'='tool-bindings-requested' ORDER BY at",[F.orgId,agentId])).rows;
 const calls=(await db.query('SELECT count(*)::int AS n FROM mcp_tool_executions WHERE org_id=$1',[F.orgId])).rows[0].n;return {agent,audit,calls};
 }finally{await db.end();}
}
async function startFixture(){
 const child=spawn('pnpm',['--filter','@repo/api','exec','tsx','scripts/start-work-stack-binding-fixture.ts'],{cwd:resolve(process.cwd(),'../..'),env:{...process.env,SYNTHETIC_BINDING_ORG:F.orgId,SYNTHETIC_BINDING_REGISTRAR:F.adminUserId},detached:true,stdio:['ignore','pipe','pipe']});let output='',errors='';
 child.stderr.on('data',b=>{errors+=String(b);});
 const ready=await new Promise<{serverId:string;endpoint:string}>((done,fail)=>{const timer=setTimeout(()=>fail(Error('fixture readiness timeout: '+errors)),30_000);child.stdout.on('data',b=>{output+=String(b);const line=output.split('\n').find(l=>l.startsWith('binding-fixture-ready:'));if(line){clearTimeout(timer);done(JSON.parse(line.slice('binding-fixture-ready:'.length)));}});child.once('exit',code=>{clearTimeout(timer);fail(Error(`fixture exited ${code}: ${errors}`));});});
 return {ready,stop(){try{process.kill(-child.pid!,'SIGTERM');}catch{}},log:()=>output+'\n'+errors};
}
test.setTimeout(300_000);
test('D005 admin saves a pending read-only binding; refresh, ordinary-member denial and no permission issuance',async({page,browser},info)=>{
 await prepareOfficialWorkflowAdmin(page,info);
 const directory=agentRole.operations.listAgentDirectory.out.parse(await read(page,agentRole.operations.listAgentDirectory.path));const role=directory.items.find(r=>r.avatar?.key==='dh-05-sales-representative');expect(role).toBeDefined();
 await page.goto(`/org-admin/agent/${role!.agentId}`);const panel=page.getByTestId('agent-tool-bindings');await expect(panel).toBeVisible();await expect(panel.getByTestId('agent-tool-bindings-empty')).toBeVisible();await expect(panel.getByTestId('agent-tool-bindings-save')).toBeDisabled();await shot(page,info,'r6b-01-empty-tools');
 const fixture=await startFixture();
 try{
 // Explicit synthetic precondition: existing server-review API with a different,
 // real logged-in admin. This does not countersign the role binding request.
 const reviewerContext=await browser.newContext({baseURL:info.project.use.baseURL});const reviewer=await reviewerContext.newPage();
 try{
  await login(reviewer,F.feedbackAdminEmail,F.feedbackAdminPassword);
  const review=await reviewer.evaluate(async input=>{const r=await fetch('/__fullstack_api/mcp-servers/mcp-crm-readonly/review',{method:'POST',headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},body:JSON.stringify(input)});return {status:r.status,body:await r.json()};},{serverId:'mcp-crm-readonly',verdict:'放行',reason:'Isolated synthetic read-only configuration precondition',authScope:'需人工确认每次',grantedToolIds:[TOOL]});expect(review.status).toBe(200);await info.attach('r6b-existing-server-review-precondition',{contentType:'application/json',body:Buffer.from(JSON.stringify(review,null,2))});
 }finally{await reviewerContext.close();}
 await page.reload();await expect(panel.getByTestId(`agent-tool-binding-${TOOL}`)).toBeEnabled();const before=await facts(role!.agentId);expect(before.agent.tool_whitelist).toEqual([]);
 await panel.getByTestId(`agent-tool-binding-${TOOL}`).check();await panel.getByTestId('agent-tool-bindings-save').click();await expect(panel.getByTestId('agent-tool-bindings-notice')).toContainText('尚未获执行授权');await expect(panel.getByTestId('agent-tool-binding-records')).toContainText('越权申请待确认');await shot(page,info,'r6b-02-pending-request');
 const saved=await facts(role!.agentId);expect(saved.agent.tool_whitelist).toEqual([{toolFullName:TOOL,state:'越权申请待确认',elevationDecision:null}]);expect(saved.agent.published_version_id).toBe(before.agent.published_version_id);expect(saved.audit).toHaveLength(1);expect(saved.audit[0]).toMatchObject({actor_id:F.adminUserId,detail:{effectiveAuthorizationIssued:false}});expect(saved.calls).toBe(0);
 await page.reload();await expect(panel.getByTestId(`agent-tool-binding-${TOOL}`)).toBeChecked();await expect(panel.getByTestId('agent-tool-binding-records')).toContainText('越权申请待确认');expect(await facts(role!.agentId)).toEqual(saved);await shot(page,info,'r6b-03-reloaded-request');
 const memberContext=await browser.newContext({baseURL:info.project.use.baseURL});const member=await memberContext.newPage();try{
  await login(member,F.memberEmail,F.memberPassword);await member.goto(`/org-admin/agent/${role!.agentId}`);await expect(member.getByTestId('agent-tool-bindings-save')).toHaveCount(0);
  const refused=await member.evaluate(async input=>{const r=await fetch(`/__fullstack_api${input.path}`,{method:'PUT',headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},body:JSON.stringify(input.body)});return {status:r.status,body:await r.json()};},{path:C.operations.setToolWhitelist.path.replace(':agentId',role!.agentId),body:{agentId:role!.agentId,entries:[]}});expect(refused.status).toBe(403);expect(refused.body).toMatchObject({reasonCode:'ROLE_INSUFFICIENT'});expect(await facts(role!.agentId)).toEqual(saved);await shot(member,info,'r6b-04-member-cannot-edit');await info.attach('r6b-binding-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({before,saved,refused,fullD005CrmChain:false,fixture:fixture.ready},null,2))});
 }finally{await memberContext.close();}
 }finally{await info.attach('r6b-fixture-log',{contentType:'text/plain',body:Buffer.from(fixture.log())});fixture.stop();}
});
