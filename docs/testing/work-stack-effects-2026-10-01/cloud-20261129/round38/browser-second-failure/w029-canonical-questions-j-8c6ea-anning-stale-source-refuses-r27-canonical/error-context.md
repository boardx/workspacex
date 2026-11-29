# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: w029-canonical-questions-journey.spec.ts >> actual human question bytes receive normal G4; clear source plans, approved blocking source refuses in UI and server before planning; stale source refuses
- Location: e2e/w029-canonical-questions-journey.spec.ts:17:5

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/workflows\/runs\/[^/]+$/
Received string:  "http://127.0.0.1:25419/workflows/runs/ef0eb073-2d9d-4ddb-8e40-f178f2bc70c4/result"
Timeout: 30000ms

Call log:
  - Expect "toHaveURL" with timeout 30000ms
    60 × locator resolved to <html lang="zh-CN" data-edition="cloud">…</html>
       - unexpected value "http://127.0.0.1:25419/workflows/runs/ef0eb073-2d9d-4ddb-8e40-f178f2bc70c4/result"

```

```yaml
- alert
- link "跳到主要内容":
  - /url: "#wsx-main-content"
- navigation "主导航":
  - button "组织菜单，当前：org org-fullstack-kr-4ad93a2b-ebdd183b9e82"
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
  - button "任务提醒，2 条未读":
    - img
  - text: 2 条未读
  - button "提交反馈"
  - button "个人菜单"
- complementary:
  - separator "调整左栏宽度"
  - button "收起左栏": ‹
  - navigation "工作流":
    - text: 工作流
    - link "我的运行":
      - /url: /workflows/runs
    - link "待我审批":
      - /url: /workflows/approvals
    - link "运行看板":
      - /url: /workflows/board
- main:
  - link "返回运行详情":
    - /url: /workflows/runs/ef0eb073-2d9d-4ddb-8e40-f178f2bc70c4
  - heading "问题定义到 PRD" [level=2]
  - text: 已完成 产品需求文档（PRD）
  - paragraph: 流程定义版本 v4
  - article:
    - heading "R27 explicit no-question version" [level=3]
    - heading "问题陈述" [level=3]
    - paragraph: 合成 Cedar 访谈观察：12条团队反馈中8条提到评审交接反复返工。请框定共同问题、保留假设及低成本实验验收条件，仅用这些合成声明，不访问外部资料。
    - text: 置信度中 证据： 来源 1 · 演示数据
    - heading "需求" [level=3]
    - list:
      - listitem:
        - code: R1
        - text: R24 用户修订：保留原证据、优先级与指标，仅修改需求文字 优先级 P0
    - heading "衡量指标" [level=3]
    - term: 评审返工率
    - definition: 每个需求在评审中被退回修改的次数，目标下降 30%。
  - paragraph: 此文件版本与 G4 批准内容一致
  - paragraph: 批准版本 v3 · 当前版本 v3
  - group: 批准内容凭证
  - heading "受控 Sprint 草案" [level=3]
  - paragraph: 仅合成演练与声明容量计算；不代表完整 W030、真实团队估算、原型核验或看板承诺。提交后须按现有规则审阅。
  - text: 工作区
  - combobox "工作区":
    - option "请选择"
    - option "R27 canonical questions member fixture" [selected]
    - option "Fullstack sentinel project kr-4ad93a2b-ebdd183b9e82"
  - text: 目标
  - textbox "目标": R27 canonical input plan-only
  - text: 开始
  - textbox "开始": 2026-11-01
  - text: 结束
  - textbox "结束": 2026-11-14
  - text: 声明容量（小时）
  - spinbutton "声明容量（小时）": "20"
  - text: R1：R24 用户修订：保留原证据、优先级与指标，仅修改需求文字
  - spinbutton "R1声明估时": "4"
  - checkbox "确认仅使用合成数据和声明估时" [checked]
  - text: 确认仅使用合成数据和声明估时
  - checkbox "声明存在阻塞问题（独立保守预检，不代表S067）"
  - text: 声明存在阻塞问题（独立保守预检，不代表S067）
  - status: canonical_input_clear_not_s067：获批文件已明确记录无阻塞问题；仅输入映射，不代表S067 readiness。
  - button "生成受控草案并请求审阅"
  - alert: 输入无效或未配置受控流程；请确认日期、工作区及全部声明估时
  - paragraph: 以当前展示的已审阅历史版本为基底另存新版本，不覆盖其他版本；旧批准不覆盖新内容；须按本组织现有流程重新审阅。这里不调用新模型、改变优先级或指标，也不自动启动 W030。
  - paragraph: 基底 v3 · 当前文件头 v3，提交时会检查版本冲突。
  - button "编辑并重新审批"
  - button "检查批准版本引用"
  - paragraph: 问题来自此版本实际文件，并由同一G4批准哈希绑定；不代表S067 readiness。
  - paragraph: 文件明确记录：无待解决问题。
  - button "检查获批问题输入"
  - status: canonical_input_clear_not_s067：获批文件已明确记录无阻塞问题；仅输入映射，不代表S067 readiness。
  - paragraph: 已保存为 Markdown 文件 · v3
  - group: 打开已保存文件
  - button "下载 Markdown"
  - heading "版本信息" [level=3]
  - term: 流程
  - definition: 问题定义到 PRD · 第 4 版
  - group: 技术详情
```

# Test source

```ts
  1  | import {test,expect,type Page} from '@playwright/test';
  2  | import {createRequire} from 'node:module';
  3  | import {resolve} from 'node:path';
  4  | import {workflowRuntime as C,WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
  5  | import {project as P} from '@repo/contracts';
  6  | import * as W from '@repo/contracts/work-content';
  7  | import * as Q from '@repo/contracts/canonical-prd-questions';
  8  | import {prdQuestionRevisionDefinition} from '../../api/src/domain/work-content/prd-question-revision-definition';
  9  | import {controlledSprintDefinition} from '../../api/src/domain/work-content/controlled-sprint-definition';
  10 | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  11 | import {prepareOfficialWorkflowAdmin,workflowJourneyShot as shot} from './support/workflow-browser-journey';
  12 | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  13 | const getPath=(id:string)=>W.operations.getInstanceOutput.path.replace(':instanceId',id),projection=(id:string)=>C.getInstance.path.replace(':instanceId',id);
  14 | async function facts(){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return {source:(await db.query("SELECT id FROM workflow_instances WHERE org_id=$1 AND initiator_user_id=$2 AND workflow_key='problem-to-prd' AND definition_version=3 AND status='succeeded' ORDER BY created_at DESC LIMIT 1",[F.orgId,F.guidedResearchUserId])).rows[0]?.id as string,files:Number((await db.query('SELECT count(*) AS n FROM artifact_versions WHERE org_id=$1',[F.orgId])).rows[0].n),tasks:Number((await db.query('SELECT count(*) AS n FROM tasks WHERE org_id=$1',[F.orgId])).rows[0].n),effects:Number((await db.query("SELECT count(*) AS n FROM workflow_receipts WHERE org_id=$1 AND scope='effect'",[F.orgId])).rows[0].n),instances:Number((await db.query('SELECT count(*) AS n FROM workflow_instances WHERE org_id=$1',[F.orgId])).rows[0].n)};}finally{await db.end();}}
  15 | async function login(p:Page,email:string,password:string){await p.goto('/login');await p.getByTestId('login-email').fill(email);await p.getByTestId('login-password').fill(password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);}
  16 | test.setTimeout(300_000);
  17 | test('actual human question bytes receive normal G4; clear source plans, approved blocking source refuses in UI and server before planning; stale source refuses',async({page,browser},info)=>{
  18 |  await prepareOfficialWorkflowAdmin(page,info);expect((await api(page,C.publishDefinitionVersion.path.replace(':key','problem-to-prd'),'POST',prdQuestionRevisionDefinition())).status).toBe(201);expect((await api(page,C.publishDefinitionVersion.path.replace(':key','prd-to-sprint'),'POST',controlledSprintDefinition())).status).toBe(201);
  19 |  const setup=await browser.newContext({baseURL:info.project.use.baseURL});let projectId:string;
  20 |  try{const p=await setup.newPage();await login(p,F.email,F.password);const created=await api(p,P.operations.createProject.path,'POST',{orgId:F.orgId,name:'R27 canonical questions member fixture',kind:'workshop',blueprintVersionId:null});expect(created.status).toBe(201);projectId=P.operations.createProject.out.parse(created.body).id;expect((await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId),'POST',{projectId,subject:{kind:'orgUser',ref:F.guidedResearchUserId},projectRole:'member',isHost:false})).status).toBe(201);expect(P.operations.listProjectMembers.out.parse((await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId))).body).members?.find(m=>m.userId===F.guidedResearchUserId)).toMatchObject({projectRole:'member',isHost:false});}finally{await setup.close();}
  21 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{page=await ctx.newPage();await login(page,F.guidedResearchEmail,F.password);const sourceId=(await facts()).source;expect(sourceId).toBeTruthy();
  22 |  const read=async(id:string)=>WorkflowInstanceProjection.parse((await api(page,projection(id))).body),output=async(id:string)=>W.operations.getInstanceOutput.out.parse((await api(page,getPath(id))).body),ref=(o:Awaited<ReturnType<typeof output>>)=>({artifactId:o.file!.artifactId,versionId:o.file!.versionId,contentHash:o.file!.contentHash});
  23 |  const approve=async(id:string)=>{await expect.poll(async()=>(await read(id)).status).toBe('awaiting_gate_decision');const drawer=page.getByTestId('workflow-approval-drawer');await drawer.getByTestId('workflow-approve').click();await drawer.getByTestId('workflow-approve-confirm').click();await expect.poll(async()=>(await read(id)).status).toBe('succeeded');};
  24 |  await page.goto(`/workflows/runs/${sourceId}/result`);await page.getByTestId('prd-revision-open').click();await page.getByTestId('prd-question-mode').check();await page.getByTestId('prd-revision-title').fill('R27 explicit no-question version');await page.getByTestId('prd-revision-submit').click();await expect(page).toHaveURL(/\/workflows\/runs\/[^/]+$/);const clearId=new URL(page.url()).pathname.split('/').pop()!;await approve(clearId);await page.goto(`/workflows/runs/${clearId}/result`);await expect(page.getByTestId('prd-canonical-questions')).toContainText('无待解决问题');await page.getByTestId('prd-canonical-check').click();await expect(page.getByTestId('prd-canonical-check-result')).toContainText('canonical_input_clear_not_s067');const clear=await output(clearId);expect(clear.canonicalQuestions).toMatchObject({reference:ref(clear),record:{authorUserId:F.guidedResearchUserId,questions:[]}});await shot(page,info,'R27-file-backed-clear-question-record');
  25 |  async function fillSprint(){await page.getByTestId('sprint-project').selectOption(projectId!);await page.getByTestId('sprint-goal').fill('R27 canonical input plan-only');await page.getByTestId('sprint-start').fill('2026-11-01');await page.getByTestId('sprint-end').fill('2026-11-14');for(const r of W.PrdArtifact.parse(clear.output).requirements)await page.getByTestId('sprint-hours-'+r.id).fill('4');await page.getByTestId('sprint-synthetic').check();}
> 26 |  await fillSprint();const beforePlan=await facts();await page.getByTestId('sprint-submit').click();await expect(page).toHaveURL(/\/workflows\/runs\/[^/]+$/);const planId=new URL(page.url()).pathname.split('/').pop()!;await approve(planId);await page.getByTestId('sprint-proposal-link').click();await expect(page.getByTestId('sprint-saved-markdown')).toContainText('R27 canonical input plan-only');expect((await facts()).tasks).toBe(beforePlan.tasks);await shot(page,info,'R27-clear-approved-source-internal-plan-only');
     |                                                                                                                       ^ Error: expect(page).toHaveURL(expected) failed
  27 |  await page.goto(`/workflows/runs/${clearId}/result`);await page.getByTestId('prd-revision-open').click();await expect(page.getByTestId('prd-question-mode')).toBeChecked();await page.getByTestId('prd-question-add').click();await page.getByTestId('prd-question-id-0').fill('Q-canonical');await page.getByTestId('prd-question-text-0').fill('R27 actual unresolved acceptance criterion');await page.getByTestId('prd-question-blocking-0').check();await page.getByTestId('prd-revision-title').fill('R27 approved blocking-question version');await page.getByTestId('prd-revision-submit').click();await expect(page).toHaveURL(/\/workflows\/runs\/[^/]+$/);const blockedId=new URL(page.url()).pathname.split('/').pop()!;await expect.poll(async()=>(await read(blockedId)).status).toBe('awaiting_gate_decision');const pending=await read(blockedId);await expect(page.getByTestId('workflow-approval-preview')).toContainText('R27 actual unresolved acceptance criterion');expect((await output(blockedId)).canonicalQuestions).toBeUndefined();await shot(page,info,'R27-actual-question-file-awaits-normal-G4');await approve(blockedId);
  28 |  await page.goto(`/workflows/runs/${blockedId}/result`);await expect(page.getByTestId('prd-canonical-questions')).toContainText('Q-canonical');await page.getByTestId('prd-canonical-check').click();await expect(page.getByTestId('prd-canonical-check-result')).toContainText('prd_not_ready');const blocked=await output(blockedId);expect(blocked.canonicalQuestions?.record.questions).toEqual([{id:'Q-canonical',text:'R27 actual unresolved acceptance criterion',blocking:true}]);await page.reload();await expect(page.getByTestId('prd-canonical-questions')).toContainText('blocking=true');expect(await output(blockedId)).toEqual(blocked);
  29 |  await fillSprint();const beforeBlocked=await facts(),starts:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/workflows/prd-to-sprint/instances'))starts.push(r.url());});await page.getByTestId('sprint-submit').click();await expect(page.getByTestId('sprint-boundary-result')).toContainText('prd_not_ready');expect(starts).toEqual([]);expect(await facts()).toEqual(beforeBlocked);await shot(page,info,'R27-approved-canonical-question-blocks-ui-before-planning');
  30 |  const direct=await api(page,C.startInstance.path.replace(':key','prd-to-sprint'),'POST',{version:2,agentId:(await read(blockedId)).agentId,requestId:crypto.randomUUID(),input:{sourceInstanceId:blockedId,reference:ref(blocked),projectId:projectId!,syntheticOnly:true,goal:'cannot bypass approved question guard',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:W.PrdArtifact.parse(blocked.output).requirements.map(r=>({id:r.id,requirementId:r.id,estimateHours:4}))}});expect(direct.status).toBe(201);await expect.poll(async()=>(await read(direct.body.instanceId)).status).toBe('failed');const refused=await read(direct.body.instanceId);expect(refused.stages.find(s=>s.stageId==='intake')?.failureKind).toBe('prd_not_ready');expect(refused.stages.find(s=>s.stageId==='planning')?.outputs).toEqual([]);expect(refused.effects).toEqual([]);const after=await facts();expect({...after,instances:beforeBlocked.instances}).toEqual(beforeBlocked);expect(after.instances).toBe(beforeBlocked.instances+1);
  31 |  const stale=Q.Output.parse((await api(page,Q.check.path.replace(':instanceId',clearId),'POST',ref(clear))).body);expect(stale.status).toBe('stale_prd');await info.attach('r27-approved-question-bridge-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({sourceId,clearId,clear,planId,blockedId,pending,blocked,refused,beforeBlocked,after,stale,scope:'real ordinary org/project member UI/API/PG/storage and existing G4; canonical questions are actual approved file bytes, not caller copy; input guard only, NOT actual S067 readiness/independent qualification/original E2 Skill PASS; no tasks/real board/model quality or CRM'},null,2))});
  32 |  }finally{await ctx.close();}
  33 | });
  34 | 
```