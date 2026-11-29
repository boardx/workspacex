# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: credit-candidate-journey.spec.ts >> D051 candidate: independent debt-service coverage and covenant headroom, changed declared input and explicit unknown, immutable readback and denial
- Location: e2e/credit-candidate-journey.spec.ts:13:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByTestId('candidate-error')
Expected substring: "PROCESS_CANDIDATE_DENIED"
Received string:    "CREDIT_CANDIDATE_DENIED"
Timeout: 30000ms

Call log:
  - Expect "toContainText" with timeout 30000ms
  - waiting for getByTestId('candidate-error')
    61 × locator resolved to <p role="alert" data-testid="candidate-error">CREDIT_CANDIDATE_DENIED</p>
       - unexpected value "CREDIT_CANDIDATE_DENIED"

```

```yaml
- alert: CREDIT_CANDIDATE_DENIED
```

# Test source

```ts
  1  | import {ensureCandidateProjectMember} from './support/candidate-project-member';
  2  | import {test,expect,type Page} from '@playwright/test';
  3  | import {createRequire} from 'node:module';
  4  | import {resolve} from 'node:path';
  5  | import * as C from '@repo/contracts/credit-candidates';
  6  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  7  | import {workflowJourneyShot as shot} from './support/workflow-browser-journey';
  8  | async function login(p:Page,email:string=F.memberEmail,password:string=F.memberPassword){await p.goto('/login');await p.getByTestId('login-email').fill(email);await p.getByTestId('login-password').fill(password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);}
  9  | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  10 | async function read(p:Page,versionId?:string){const id=versionId??new URL(p.url()).searchParams.get('versionId');expect(id).toBeTruthy();const r=await api(p,C.operations.read.path.replace(':projectId',F.projectId).replace(':versionId',id!));expect(r.status).toBe(200);return C.Receipt.parse(r.body);}
  11 | async function facts(role:string){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT e.actor_id,e.detail,v.id AS version_id,v.creator_kind,v.agent_run_id,a.project_id,a.source FROM provenance_events e JOIN artifact_versions v ON v.org_id=e.org_id AND v.id=e.detail->>'versionId' JOIN artifacts a ON a.org_id=v.org_id AND a.id=v.artifact_id WHERE e.org_id=$1 AND e.detail->>'action'='credit-candidate-computed' AND e.detail->>'roleRef'=$2 ORDER BY e.at",[F.orgId,role])).rows;}finally{await db.end();}}
  12 | test.setTimeout(180_000);
  13 | test('D051 candidate: independent debt-service coverage and covenant headroom, changed declared input and explicit unknown, immutable readback and denial',async({page,browser},info)=>{
  14 |  await ensureCandidateProjectMember(browser,info);
  15 |  const role='D051';await login(page);await page.goto('/agent');await page.getByTestId('credit-entry').click();await expect(page.getByTestId('governance-candidate')).toBeVisible();await page.getByTestId('candidate-project').click();await page.getByRole('menuitemradio',{name:F.projectName,exact:true}).click();
  16 |  const save=async()=>{await page.getByTestId('candidate-run').click();await expect(page).toHaveURL(/versionId=/);await expect(page.getByTestId('candidate-saved')).toBeVisible();return read(page);};
  17 |  const first=await save();expect(first.run.executor).toEqual(C.executor);expect(first.run.actorId).toBe(F.memberUserId);expect(first.run.markdown).toContain('| year-1 | 120 | 1.2 | 130 | -10 | declared-covenant-shortfall |');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D051-01-business-result');await page.reload();await expect(page.getByTestId('candidate-markdown')).toHaveText(first.run.markdown);expect(await read(page)).toEqual(first);await shot(page,info,'D051-02-refresh-same-version');
  18 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('credit-value').fill('180');const corrected=await save();expect(corrected.run.markdown).toContain('| year-1 | 150 | 1.5 | 130 | 20 | declared-covenant-met |');expect(corrected.versionId).not.toBe(first.versionId);expect(corrected.run.markdownDigest).not.toBe(first.run.markdownDigest);await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D051-03-changed-business-input');
  19 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('credit-value').fill('');const negative=await save();expect(negative.run.input.periods[0]!.operatingCash).toBeNull();expect(negative.run.markdown).toContain('| year-1 | 未知 | 未知 | 130 | 未知 | unknown |');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D051-04-explicit-unknown');
  20 |  const before=await facts(role);expect(before).toHaveLength(3);expect(before.every((r:{creator_kind:string;agent_run_id:unknown})=>r.creator_kind==='user'&&r.agent_run_id===null)).toBe(true);const refused=await api(page,C.operations.create.path.replace(':projectId',F.projectId),'POST',{...first.run.input,sourceProjectId:F.projectId+'-foreign'});expect(refused.status).toBe(403);expect(await facts(role)).toEqual(before);
> 21 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{const admin=await ctx.newPage();await login(admin,F.adminEmail,F.adminPassword);await admin.goto(`/work-stack/credit?projectId=${F.projectId}&versionId=${first.versionId}`);await expect(admin.getByTestId('candidate-error')).toContainText('PROCESS_CANDIDATE_DENIED');await expect(admin.getByTestId('candidate-saved')).toHaveCount(0);await shot(admin,info,'D051-05-project-denial');}finally{await ctx.close();}
     |                                                                                                                                                                                                                                                                                                             ^ Error: expect(locator).toContainText(expected) failed
  22 |  expect(await read(page,first.versionId)).toEqual(first);await info.attach('candidate-controlled-journey-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:role,originalId:'human/51',candidateOnly:true,officialAgentInstalled:false,qualifiedSkill:false,nativeAgentSession:false,first,corrected,negative,refused,audits:before,refreshSameVersion:true,scope:'real browser/API/PG/ArtifactStore; supplied synthetic cash/debt/declared covenant arithmetic only; no rating, underwriting approval or actual financial source verification'},null,2))});
  23 | });
  24 | 
```