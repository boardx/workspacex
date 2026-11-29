# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: project-creation-audit-read-journey.spec.ts >> ordinary project member sees honest missing creation record and real new record; read/reload has no backfill and foreign reader refuses
- Location: e2e/project-creation-audit-read-journey.spec.ts:12:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByTestId('project-creation-audit')
Expected substring: "缺少原始创建审计记录"
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toContainText" with timeout 30000ms
  - waiting for getByTestId('project-creation-audit')

```

```yaml
- alert
- link "跳到主要内容":
  - /url: "#wsx-main-content"
- navigation "主导航":
  - button "组织菜单，当前：org org-fullstack-q5-8b4e0d3c-5f9641849ffc"
  - link "首页":
    - /url: /home
  - link "对话":
    - /url: /chat
  - link "AIDT":
    - /url: /aidt
  - link "项目":
    - /url: /projects
  - link "Board":
    - /url: /studio/board
  - link "研究":
    - /url: /research
  - link "访谈":
    - /url: /itv
  - link "录音":
    - /url: /rec
  - link "问卷":
    - /url: /studio/survey
  - link "设计":
    - /url: /studio/design-workbench
  - link "反馈草稿":
    - /url: /studio/feedback-drafts
  - link "大脑":
    - /url: /brain
  - button "任务提醒，0 条未读":
    - img
  - text: 0 条未读
  - button "提交反馈"
  - button "个人菜单"
- main:
  - link "全部项目":
    - /url: /projects
  - heading "需要邀请才能进入的项目" [level=1]
  - text: 视角
  - link "引导师":
    - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&as=facilitator"
  - link "组长":
    - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&as=groupLead"
  - link "组员":
    - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&as=member"
  - link "观察者":
    - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&as=observer"
  - navigation "项目标签":
    - link "概览":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&as=facilitator"
    - link "研究洞察":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=research&as=facilitator"
    - link "项目筹备":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=prep&as=facilitator"
    - link "现场协作":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=live&as=facilitator"
    - link "成果沉淀":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=results&as=facilitator"
    - link "待办":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=todo&as=facilitator"
    - link "设置":
      - /url: "?org=org-fullstack-q5-8b4e0d3c-5f9641849ffc&tab=settings&as=facilitator"
  - text: 引导师 视角 同一个界面，你有全部权限：各组对话、原始转写、切环节与介入。 可发言 全场控制
  - heading "你还不在这个项目里" [level=2]
  - paragraph: 项目是受邀才能进入的空间：只有被项目负责人加入后，才能看到项目内的对话、材料与产出。请向负责人索取邀请。
  - paragraph: 项目 project-fullstack-q5-8b4e0d3c-5f9641849ffc · NO_PROJECT_ROLE
  - link "回到我的项目":
    - /url: /projects
```

# Test source

```ts
  1  | import {test,expect,type Page} from '@playwright/test';
  2  | import {project as P} from '@repo/contracts';
  3  | import * as C from '@repo/contracts/project-creation-audit';
  4  | import {createRequire} from 'node:module';
  5  | import {resolve} from 'node:path';
  6  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  7  | import {workflowJourneyShot as shot} from './support/workflow-browser-journey';
  8  | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  9  | async function login(p:Page,email:string,password:string){await p.goto('/login');await p.getByTestId('login-email').fill(email);await p.getByTestId('login-password').fill(password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);}
  10 | async function facts(){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT id::text,actor_id,target_id,at,detail FROM provenance_events WHERE org_id=$1 AND type='project-created' ORDER BY id",[F.orgId])).rows;}finally{await db.end();}}
  11 | test.setTimeout(180_000);
  12 | test('ordinary project member sees honest missing creation record and real new record; read/reload has no backfill and foreign reader refuses',async({page,browser},info)=>{
  13 |  await login(page,F.memberEmail,F.memberPassword);const before=await facts();expect(before.filter((r:{target_id:string})=>r.target_id===F.projectId)).toEqual([]);
> 14 |  await page.goto(`/projects/${F.projectId}?org=${F.orgId}`);await expect(page.getByTestId('project-creation-audit')).toContainText('缺少原始创建审计记录');const missing=C.Output.parse((await api(page,C.read.path.replace(':projectId',F.projectId))).body);expect(missing).toEqual({projectId:F.projectId,status:'missing',eventId:null,recordedAt:null});await shot(page,info,'R28-legacy-audit-missing-not-fabricated');await page.reload();await expect(page.getByTestId('project-creation-audit')).toContainText('不补造、不回写');expect(await facts()).toEqual(before);
     |                                                                                                                      ^ Error: expect(locator).toContainText(expected) failed
  15 |  const body={orgId:F.orgId,name:'R28 genuine creation audit readonly',kind:'workshop',blueprintVersionId:null};const r=await api(page,P.operations.createProject.path,'POST',body);expect(r.status).toBe(201);const created=P.operations.createProject.out.parse(r.body),afterCreate=await facts();expect(afterCreate.filter((r:{target_id:string})=>r.target_id===created.id)).toHaveLength(1);
  16 |  await page.goto(`/projects/${created.id}?org=${F.orgId}`);await expect(page.getByTestId('project-creation-audit')).toContainText(created.provenanceEventId);const recorded=C.Output.parse((await api(page,C.read.path.replace(':projectId',created.id))).body);expect(recorded).toMatchObject({status:'recorded',eventId:created.provenanceEventId});await page.reload();await expect(page.getByTestId('project-creation-audit')).toContainText(created.provenanceEventId);await shot(page,info,'R28-genuine-audit-same-id-after-refresh');expect(await facts()).toEqual(afterCreate);
  17 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{const foreign=await ctx.newPage();await login(foreign,F.workflowRunsEmail,F.workflowRunsPassword);expect((await api(foreign,C.read.path.replace(':projectId',created.id))).status).toBe(403);await foreign.goto(`/projects/${created.id}?org=${F.workflowRunsOrgId}`);await expect(foreign.getByTestId('project-access-denied')).toBeVisible();await expect(foreign.getByTestId('project-creation-audit')).toHaveCount(0);await shot(foreign,info,'R28-foreign-project-audit-unavailable-not-missing');}finally{await ctx.close();}
  18 |  expect(await facts()).toEqual(afterCreate);await info.attach('r28-creation-audit-read-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({missing,created,recorded,before,afterCreate,readOnlyVerified:true,foreignDenied:true,scope:'real member browser/API/PG; missing fixture has no original event; only normal creation writes actual event; no historical backfill'},null,2))});
  19 | });
  20 | 
```