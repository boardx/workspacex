# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: revenue-candidate-journey.spec.ts >> D045 candidate: independent revenue funnel forecasts, changed declared input and explicit unknown, immutable readback and denial
- Location: e2e/revenue-candidate-journey.spec.ts:12:5

# Error details

```
Test timeout of 180000ms exceeded.
```

```
Error: locator.click: Test timeout of 180000ms exceeded.
Call log:
  - waiting for getByRole('menuitemradio', { name: 'Fullstack sentinel project 0o-819de444-4926848e38a0', exact: true })

```

# Page snapshot

```yaml
- generic:
  - alert
  - generic:
    - link:
      - /url: "#wsx-main-content"
      - text: 跳到主要内容
    - generic:
      - navigation "主导航":
        - generic:
          - button:
            - generic: o
        - generic:
          - generic:
            - link:
              - /url: /home
            - link:
              - /url: /chat
          - generic:
            - link:
              - /url: /aidt
            - link:
              - /url: /projects
          - generic:
            - link:
              - /url: /studio/board
            - link:
              - /url: /research
            - link:
              - /url: /itv
            - link:
              - /url: /rec
            - link:
              - /url: /studio/survey
            - link:
              - /url: /studio/design-workbench
            - link:
              - /url: /studio/feedback-drafts
          - generic:
            - link:
              - /url: /brain
        - generic:
          - generic:
            - button
            - generic: 0 条未读
          - button
          - button:
            - generic: F
    - generic:
      - generic:
        - main:
          - main:
            - link:
              - /url: /agent
              - text: 返回数字人目录
            - heading [level=1]: 收入漏斗与预测 · D045 候选试运行
            - paragraph: 仅处理声明的合成数据，尚未安装官方角色或通过 Skill 资格。不连接外部服务、不改CRM或LMS、不外发。
            - generic:
              - generic:
                - text: 保存到项目
                - button [expanded]:
                  - generic: 请选择…
              - paragraph: 声明合成商机：USD开放10000分、已赢2000分，EUR逾期3000分。快照11月29日，截止12月31日。币种独立，不换汇；概率是声明假设。
              - generic:
                - text: 开放商机概率（基点，0–10000）
                - spinbutton: "5000"
              - generic:
                - text: 关键依据
                - button:
                  - generic: 明确声明
              - button [disabled]: 运行并保存
  - menu "保存到项目" [active] [ref=f2e1]:
    - group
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
> 13 |  const role='D045';await login(page);await page.goto('/agent');await page.getByTestId('revenue-entry').click();await expect(page.getByTestId('governance-candidate')).toBeVisible();await page.getByTestId('candidate-project').click();await page.getByRole('menuitemradio',{name:F.projectName,exact:true}).click();
     |                                                                                                                                                                                                                                                                                                               ^ Error: locator.click: Test timeout of 180000ms exceeded.
  14 |  const save=async()=>{await page.getByTestId('candidate-run').click();await expect(page).toHaveURL(/versionId=/);await expect(page.getByTestId('candidate-saved')).toBeVisible();return read(page);};
  15 |  const first=await save();expect(first.run.executor).toEqual(C.executor);expect(first.run.actorId).toBe(F.memberUserId);expect(first.run.markdown).toContain('5000 | declared-snapshot-only');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-01-business-result');await page.reload();await expect(page.getByTestId('candidate-markdown')).toHaveText(first.run.markdown);expect(await read(page)).toEqual(first);await shot(page,info,'D045-02-refresh-same-version');
  16 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('revenue-value').fill('7500');const corrected=await save();expect(corrected.run.markdown).toContain('7500 | declared-snapshot-only');expect(corrected.versionId).not.toBe(first.versionId);expect(corrected.run.markdownDigest).not.toBe(first.run.markdownDigest);await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-03-changed-dates');
  17 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('revenue-value').fill('');const negative=await save();expect(negative.run.input.opportunities[0]!.probabilityBps).toBeNull();expect(negative.run.markdown).toContain('unknown-incomplete');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D045-04-explicit-unknown');
  18 |  const before=await facts(role);expect(before).toHaveLength(3);expect(before.every((r:{creator_kind:string;agent_run_id:unknown})=>r.creator_kind==='user'&&r.agent_run_id===null)).toBe(true);const refused=await api(page,C.operations.create.path.replace(':projectId',F.projectId),'POST',{...first.run.input,sourceProjectId:F.projectId+'-foreign'});expect(refused.status).toBe(403);expect(await facts(role)).toEqual(before);
  19 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{const admin=await ctx.newPage();await login(admin,F.adminEmail,F.adminPassword);await admin.goto(`/work-stack/revenue?projectId=${F.projectId}&versionId=${first.versionId}`);await expect(admin.getByTestId('candidate-error')).toContainText('REVENUE_CANDIDATE_DENIED');await expect(admin.getByTestId('candidate-saved')).toHaveCount(0);await shot(admin,info,'D045-05-project-denial');}finally{await ctx.close();}
  20 |  expect(await read(page,first.versionId)).toEqual(first);await info.attach('candidate-controlled-journey-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:role,originalId:'human/45',candidateOnly:true,officialAgentInstalled:false,qualifiedSkill:false,nativeAgentSession:false,first,corrected,negative,refused,audits:before,refreshSameVersion:true,scope:'real browser/API/PG/ArtifactStore; supplied synthetic opportunity snapshot only; no CRM access/mutation or outbound action'},null,2))});
  21 | });
  22 | 
```