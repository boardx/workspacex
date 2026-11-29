# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: w030-unavailable-journey.spec.ts >> W030 normal member entry persists missing-executor failure, offers no false plan and survives refresh
- Location: e2e/w030-unavailable-journey.spec.ts:9:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByTestId('workflow-banner-failed')
Expected substring: "此流程尚未接通内容处理"
Received string:    "运行失败：「接收需求」阶段未能完成。该阶段重试次数已用尽（共尝试 1 次）最后一次失败：2026-11-29 12:35"
Timeout: 30000ms

Call log:
  - Expect "toContainText" with timeout 30000ms
  - waiting for getByTestId('workflow-banner-failed')
    54 × locator resolved to <div role="alert" data-testid="workflow-banner-failed" class="rounded-lg border border-destructive p-3 text-13">…</div>
       - unexpected value "运行失败：「接收需求」阶段未能完成。该阶段重试次数已用尽（共尝试 1 次）最后一次失败：2026-11-29 12:35"

```

```yaml
- alert:
  - paragraph: 运行失败：「接收需求」阶段未能完成。
  - paragraph: 该阶段重试次数已用尽（共尝试 1 次）
  - paragraph: 最后一次失败：2026-11-29 12:35
```

# Test source

```ts
  1  | import {createRequire} from 'node:module';
  2  | import {resolve} from 'node:path';
  3  | import {test,expect} from '@playwright/test';
  4  | import {agentRole,workflowRuntime,workContent} from '@repo/contracts';
  5  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  6  | import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
  7  | const C=workflowRuntime.workflowRuntime;
  8  | test.setTimeout(180_000);
  9  | test('W030 normal member entry persists missing-executor failure, offers no false plan and survives refresh',async({page,browser},info)=>{
  10 |  await prepareOfficialWorkflowAdmin(page,info);
  11 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{
  12 |  const member=await ctx.newPage();await member.goto('/login');await member.getByTestId('login-email').fill(F.guidedResearchEmail);await member.getByTestId('login-password').fill(F.password);await member.getByTestId('login-submit').click();await expect(member).toHaveURL(/\/home$/);
  13 |  const role=agentRole.operations.listAgentDirectory.out.parse(await read(member,agentRole.operations.listAgentDirectory.path)).items.find(r=>r.avatar?.key==='dh-03-product-manager')!;expect(role).toBeDefined();
  14 |  await member.goto('/agent');await member.getByTestId(`agent-card-${role.agentId}`).click();await member.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();await member.getByTestId('workflow-run-entry').click();await shot(member,info,'R22-W030-real-role-entry');await member.getByTestId('workflow-run-start-prd-to-sprint').click();
  15 |  await member.waitForURL(url=>/^\/workflows\/runs\/[^/]+$/.test(url.pathname));const id=new URL(member.url()).pathname.split('/').at(-1)!;
  16 |  const path=C.getInstance.path.replace(':instanceId',id);await expect.poll(async()=>C.getInstance.out.parse(await read(member,path)).status).toBe('failed');
> 17 |  await expect(member.getByTestId('workflow-banner-failed')).toContainText('此流程尚未接通内容处理');await expect(member.getByTestId('workflow-stage-intake').locator('a[data-testid^="workflow-output-"]')).toHaveCount(0);
     |                                                             ^ Error: expect(locator).toContainText(expected) failed
  18 |  const first=C.getInstance.out.parse(await read(member,path));expect(first).toMatchObject({workflowKey:'prd-to-sprint',definitionVersion:1,initiatorUserId:F.guidedResearchUserId,agentId:role.agentId,agentVersionId:role.versionId});expect(first.openGate).toBeNull();expect(first.effects).toEqual([]);expect(first.stages.find(s=>s.stageId==='intake')?.attempt).toBe(1);
  19 |  const output=workContent.operations.getInstanceOutput.out.parse(await read(member,workContent.operations.getInstanceOutput.path.replace(':instanceId',id)));expect(output.output).toBeNull();expect(output.outcome).toBe('with_holds');
  20 |  await shot(member,info,'R22-W030-honest-failure');await member.reload();await expect(member.getByTestId('workflow-banner-failed')).toContainText('此流程尚未接通内容处理');expect(C.getInstance.out.parse(await read(member,path))).toEqual(first);await shot(member,info,'R22-W030-refresh-same-failure');
  21 |  const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
  22 |  const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();let persisted;
  23 |  try{const member=(await db.query('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2',[F.orgId,F.guidedResearchUserId])).rows[0];expect(member.org_role).not.toBe('admin');const events=(await db.query('SELECT seq,type,data FROM workflow_events WHERE org_id=$1 AND instance_id=$2 ORDER BY seq',[F.orgId,id])).rows;expect(events.find((e:any)=>e.type==='stage_failed').data).toMatchObject({attempt:1,failureKind:'content_not_configured'});expect(events.filter((e:any)=>['gate_opened','stage_output_written','effect_finalized'].includes(e.type))).toEqual([]);persisted={member,events};}finally{await db.end();}
  24 |  await info.attach('R22-W030-unavailable-evidence' ,{contentType:'application/json',body:Buffer.from(JSON.stringify({actor:'synthetic ordinary member',instance:first,output,persisted,refreshSameFailure:true,positiveWorkflowExecution:false,newS067Runtime:false,scope:'Real member UI/API/PG failure persistence; no plan/workitem generation, approval or qualification claimed'},null,2))});
  25 |  }finally{await ctx.close();}
  26 | });
  27 | 
```