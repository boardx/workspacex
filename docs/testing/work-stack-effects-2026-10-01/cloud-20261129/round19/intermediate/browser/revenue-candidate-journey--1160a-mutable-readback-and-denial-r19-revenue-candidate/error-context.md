# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: revenue-candidate-journey.spec.ts >> D045 candidate: independent revenue funnel forecasts, changed declared input and explicit unknown, immutable readback and denial
- Location: e2e/revenue-candidate-journey.spec.ts:12:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByTestId('candidate-error')
Expected substring: "SUPPORT_CANDIDATE_DENIED"
Received string:    "REVENUE_CANDIDATE_DENIED"
Timeout: 30000ms

Call log:
  - Expect "toContainText" with timeout 30000ms
  - waiting for getByTestId('candidate-error')
    61 × locator resolved to <p role="alert" data-testid="candidate-error">REVENUE_CANDIDATE_DENIED</p>
       - unexpected value "REVENUE_CANDIDATE_DENIED"

```

```yaml
- alert: REVENUE_CANDIDATE_DENIED
```

# Test source

```ts
  1  | import {test,expect,type Page} from '@playwright/test';
  2  | import {createRequire} from 'node:module';
  3  | import {resolve} from 'node:path';
  4  | import * as C from '@repo/contracts/revenue-candidates';
  5  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  6  | import {workflowJourneyShot as shot} from './support/workflow-browser-journey';
  7  | async function login(p:Page,email:string=F.memberEmail,password:string=F.memberPassword){await p.goto('/login');await p.getByTestId('login-email').fill(email);await p.getByTestId('login-password').fill(password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);}
  8  | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  9  | async function read(p:Page,versionId?:string){const id=versionId??new URL(p.url()).searchParams.get('versionId');expect(id).toBeTruthy();const r=await api(p,C.operations.read.path.replace(':projectId',F.projectId).replace(':versionId',id!));expect(r.status).toBe(200);return C.Receipt.parse(r.body);}
  10 | async function facts(role:string){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT e.actor_id,e.detail,v.id AS version_id,v.creator_kind,v.agent_run_id,a.project_id,a.source FROM provenance_events e JOIN artifact_versions v ON v.org_id=e.org_id AND v.id=e.detail->>'versionId' JOIN artifacts a ON a.org_id=v.org_id AND a.id=v.artifact_id WHERE e.org_id=$1 AND e.detail->>'action'='revenue-candidate-computed' AND e.detail->>'roleRef'=$2 ORDER BY e.at",[F.orgId,role])).rows;}finally{await db.end();}}
  11 | test.setTimeout(180_000);
  12 | test('D045 candidate: independent revenue funnel forecasts, changed declared input and explicit unknown, immutable readback and denial',async({page,browser},info)=>{
  13 |  const role='D045';await login(page);await page.goto('/agent');await page.getByTestId('revenue-entry').click();await expect(page.getByTestId('governance-candidate')).toBeVisible();await page.getByTestId('candidate-project').click();await page.getByRole('menuitemradio',{name:F.projectName,exact:true}).click();
  14 |  const save=async()=>{await page.getByTestId('candidate-run').click();await expect(page).toHaveURL(/versionId=/);await expect(page.getByTestId('candidate-saved')).toBeVisible();return read(page);};
  15 |  const first=await save();expect(first.run.executor).toEqual(C.executor);expect(first.run.actorId).toBe(F.memberUserId);expect(first.run.markdown).toContain('5000 | declared-snapshot-only');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-01-business-result');await page.reload();await expect(page.getByTestId('candidate-markdown')).toHaveText(first.run.markdown);expect(await read(page)).toEqual(first);await shot(page,info,'D045-02-refresh-same-version');
  16 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('revenue-value').fill('7500');const corrected=await save();expect(corrected.run.markdown).toContain('7500 | declared-snapshot-only');expect(corrected.versionId).not.toBe(first.versionId);expect(corrected.run.markdownDigest).not.toBe(first.run.markdownDigest);await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-03-changed-dates');
  17 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('revenue-unknown').click();await page.getByRole('menuitemradio',{name:'未知',exact:true}).click();const negative=await save();expect(negative.run.markdown).toContain('unknown-incomplete');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-04-explicit-unknown');
  18 |  const before=await facts(role);expect(before).toHaveLength(3);expect(before.every((r:{creator_kind:string;agent_run_id:unknown})=>r.creator_kind==='user'&&r.agent_run_id===null)).toBe(true);const refused=await api(page,C.operations.create.path.replace(':projectId',F.projectId),'POST',{...first.run.input,sourceProjectId:F.projectId+'-foreign'});expect(refused.status).toBe(403);expect(await facts(role)).toEqual(before);
> 19 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{const admin=await ctx.newPage();await login(admin,F.adminEmail,F.adminPassword);await admin.goto(`/work-stack/revenue?projectId=${F.projectId}&versionId=${first.versionId}`);await expect(admin.getByTestId('candidate-error')).toContainText('SUPPORT_CANDIDATE_DENIED');await expect(admin.getByTestId('candidate-saved')).toHaveCount(0);await shot(admin,info,'D045-05-project-denial');}finally{await ctx.close();}
     |                                                                                                                                                                                                                                                                                                              ^ Error: expect(locator).toContainText(expected) failed
  20 |  expect(await read(page,first.versionId)).toEqual(first);await info.attach('candidate-controlled-journey-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:role,originalId:'human/45',candidateOnly:true,officialAgentInstalled:false,qualifiedSkill:false,nativeAgentSession:false,first,corrected,negative,refused,audits:before,refreshSameVersion:true,scope:'real browser/API/PG/ArtifactStore; supplied synthetic opportunity snapshot only; no CRM access/mutation or outbound action'},null,2))});
  21 | });
  22 | 
```