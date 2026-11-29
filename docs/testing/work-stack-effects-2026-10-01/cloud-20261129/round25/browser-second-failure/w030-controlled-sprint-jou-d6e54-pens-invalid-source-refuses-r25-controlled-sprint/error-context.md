# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: w030-controlled-sprint-journey.spec.ts >> W030 controlled native Sprint draft from approved exact PRD persists after existing review and reopens; invalid source refuses
- Location: e2e/w030-controlled-sprint-journey.spec.ts:15:5

# Error details

```
ZodError: [
  {
    "code": "invalid_type",
    "expected": "string",
    "received": "undefined",
    "path": [
      "provenanceEventId"
    ],
    "message": "Required"
  }
]
```

# Page snapshot

```yaml
- generic [active] [ref=f2e1]:
  - alert [ref=f2e2]
  - generic [ref=f2e3]:
    - link "跳到主要内容" [ref=f2e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f2e6]:
      - button "组织菜单，当前：org org-fullstack-jo-04e76a0e-2ae8c55130bd" [ref=f2e8] [cursor=pointer]:
        - generic [ref=f2e9]: o
      - generic [ref=f2e10]:
        - generic [ref=f2e11]:
          - link "首页" [ref=f2e12] [cursor=pointer]:
            - /url: /home
          - link "对话" [ref=f2e16] [cursor=pointer]:
            - /url: /chat
        - generic [ref=f2e20]:
          - link "AIDT" [ref=f2e21] [cursor=pointer]:
            - /url: /aidt
          - link "项目" [ref=f2e26] [cursor=pointer]:
            - /url: /projects
        - generic [ref=f2e29]:
          - link "Board" [ref=f2e30] [cursor=pointer]:
            - /url: /studio/board
          - link "研究" [ref=f2e35] [cursor=pointer]:
            - /url: /research
          - link "访谈" [ref=f2e39] [cursor=pointer]:
            - /url: /itv
          - link "录音" [ref=f2e44] [cursor=pointer]:
            - /url: /rec
          - link "问卷" [ref=f2e46] [cursor=pointer]:
            - /url: /studio/survey
          - link "设计" [ref=f2e50] [cursor=pointer]:
            - /url: /studio/design-workbench
          - link "反馈草稿" [ref=f2e58] [cursor=pointer]:
            - /url: /studio/feedback-drafts
        - link "大脑" [ref=f2e62] [cursor=pointer]:
          - /url: /brain
        - link "组织后台" [ref=f2e74] [cursor=pointer]:
          - /url: /admin
      - generic [ref=f2e78]:
        - generic [ref=f2e79]:
          - button "任务提醒，1 条未读" [ref=f2e80] [cursor=pointer]:
            - generic [ref=f2e81]: "1"
          - generic [ref=f2e86]: 1 条未读
        - button "提交反馈" [ref=f2e87] [cursor=pointer]
        - button "个人菜单" [ref=f2e90] [cursor=pointer]:
          - generic [ref=f2e91]: F
    - generic [ref=f2e93]:
      - complementary [ref=f2e94]:
        - separator "调整左栏宽度" [ref=f2e95]
        - button "收起左栏" [ref=f2e97] [cursor=pointer]: ‹
        - navigation "组织后台模块" [ref=f2e98]:
          - generic [ref=f2e99]:
            - generic [ref=f2e100]: 组织后台
            - generic [ref=f2e101]: 当前组织的总览、成员配额与本地组织
          - generic [ref=f2e102]:
            - generic [ref=f2e103]: 组织
            - link "总览 总览 计数暂不可用" [ref=f2e104] [cursor=pointer]:
              - /url: /admin
              - generic [ref=f2e110]: 总览
              - generic "总览 计数暂不可用" [ref=f2e111]: —
            - link "Agent 目录 Agent 目录 计数暂不可用" [ref=f2e112] [cursor=pointer]:
              - /url: /org-admin/agent
              - generic [ref=f2e116]: Agent 目录
              - generic "Agent 目录 计数暂不可用" [ref=f2e117]: —
            - link "Skill 目录 Skill 目录 计数暂不可用" [ref=f2e118] [cursor=pointer]:
              - /url: /org-admin/skill
              - generic [ref=f2e129]: Skill 目录
              - generic "Skill 目录 计数暂不可用" [ref=f2e130]: —
            - link "成员 成员 计数暂不可用" [ref=f2e131] [cursor=pointer]:
              - /url: /org-admin/members
              - generic [ref=f2e144]: 成员
              - generic "成员 计数暂不可用" [ref=f2e145]: —
            - link "邀请 邀请 计数暂不可用" [ref=f2e146] [cursor=pointer]:
              - /url: /org-admin/invites
              - generic [ref=f2e150]: 邀请
              - generic "邀请 计数暂不可用" [ref=f2e151]: —
            - link "组织资料 组织资料 计数暂不可用" [ref=f2e152] [cursor=pointer]:
              - /url: /org-admin/profile
              - generic [ref=f2e156]: 组织资料
              - generic "组织资料 计数暂不可用" [ref=f2e157]: —
            - link "首页配置 首页配置 计数暂不可用" [ref=f2e158] [cursor=pointer]:
              - /url: /org-admin/home-config
              - generic [ref=f2e162]: 首页配置
              - generic "首页配置 计数暂不可用" [ref=f2e163]: —
            - link "工作流权限 工作流权限 计数暂不可用" [ref=f2e164] [cursor=pointer]:
              - /url: /org-admin/workflow-grants
              - generic [ref=f2e168]: 工作流权限
              - generic "工作流权限 计数暂不可用" [ref=f2e169]: —
            - link "成员配额 成员配额 计数暂不可用" [ref=f2e170] [cursor=pointer]:
              - /url: /admin/members
              - generic [ref=f2e176]: 成员配额
              - generic "成员配额 计数暂不可用" [ref=f2e177]: —
            - link "我的本地 我的本地 计数暂不可用" [ref=f2e178] [cursor=pointer]:
              - /url: /admin/local
              - generic [ref=f2e182]: 我的本地
              - generic "我的本地 计数暂不可用" [ref=f2e183]: —
      - main [ref=f2e184]:
        - generic [ref=f2e185]:
          - generic "Agent 目录" [ref=f2e186]:
            - button "本组织" [ref=f2e187] [cursor=pointer]
            - button "平台公共" [ref=f2e188] [cursor=pointer]
            - button "管理" [pressed] [ref=f2e189] [cursor=pointer]
          - generic [ref=f2e191]:
            - generic [ref=f2e192]:
              - generic [ref=f2e197]: 平台运营
              - generic [ref=f2e198]: Agent
            - generic [ref=f2e199]:
              - generic [ref=f2e200]:
                - generic [ref=f2e201]:
                  - heading "Agent 目录" [level=1] [ref=f2e202]
                  - generic [ref=f2e203]: 共 8 个
                - paragraph [ref=f2e204]: 浏览本组织的内容，点击卡片查看详情。
              - generic [ref=f2e205]:
                - button "官方数字人" [ref=f2e206] [cursor=pointer]
                - button "新建 / 导入 Agent" [ref=f2e207] [cursor=pointer]
                - button "新增目录条目" [ref=f2e209] [cursor=pointer]
                - button "刷新" [ref=f2e211] [cursor=pointer]
            - generic [ref=f2e217]:
              - searchbox "搜索Agent 目录" [ref=f2e219]
              - group "按标签筛选Agent 目录" [ref=f2e221]:
                - button "全部标签" [pressed] [ref=f2e222] [cursor=pointer]
                - button "目录条目 8" [ref=f2e223] [cursor=pointer]:
                  - text: 目录条目
                  - generic [ref=f2e224]: "8"
                - button "全组织可见 8" [ref=f2e225] [cursor=pointer]:
                  - text: 全组织可见
                  - generic [ref=f2e226]: "8"
                - button "已启用 8" [ref=f2e227] [cursor=pointer]:
                  - text: 已启用
                  - generic [ref=f2e228]: "8"
            - generic [ref=f2e229]:
              - button "FULLSTACK_RUNNABLE_AGENT_jo-04e76a0e-2ae8c55130bd Agent" [ref=f2e230] [cursor=pointer]:
                - generic [ref=f2e232]:
                  - heading "FULLSTACK_RUNNABLE_AGENT_jo-04e76a0e-2ae8c55130bd" [level=3] [ref=f2e241]
                  - generic [ref=f2e242]: Agent
              - button "产品经理 Agent" [ref=f2e244] [cursor=pointer]:
                - generic [ref=f2e246]:
                  - heading "产品经理" [level=3] [ref=f2e255]
                  - generic [ref=f2e256]: Agent
              - button "客户成功专员 Agent" [ref=f2e258] [cursor=pointer]:
                - generic [ref=f2e260]:
                  - heading "客户成功专员" [level=3] [ref=f2e269]
                  - generic [ref=f2e270]: Agent
              - button "研究与知识分析师 Agent" [ref=f2e272] [cursor=pointer]:
                - generic [ref=f2e274]:
                  - heading "研究与知识分析师" [level=3] [ref=f2e283]
                  - generic [ref=f2e284]: Agent
              - button "设计思维专家 Agent" [ref=f2e286] [cursor=pointer]:
                - generic [ref=f2e288]:
                  - heading "设计思维专家" [level=3] [ref=f2e297]
                  - generic [ref=f2e298]: Agent
              - button "销售代表 Agent" [ref=f2e300] [cursor=pointer]:
                - generic [ref=f2e302]:
                  - heading "销售代表" [level=3] [ref=f2e311]
                  - generic [ref=f2e312]: Agent
              - button "项目与运营经理 Agent" [ref=f2e314] [cursor=pointer]:
                - generic [ref=f2e316]:
                  - heading "项目与运营经理" [level=3] [ref=f2e325]
                  - generic [ref=f2e326]: Agent
              - button "高管与战略伙伴 Agent" [ref=f2e328] [cursor=pointer]:
                - generic [ref=f2e330]:
                  - heading "高管与战略伙伴" [level=3] [ref=f2e339]
                  - generic [ref=f2e340]: Agent
```

# Test source

```ts
  1  | import {test,expect,type Page} from '@playwright/test';
  2  | import {createRequire} from 'node:module';
  3  | import {resolve} from 'node:path';
  4  | import {workflowRuntime as C,WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
  5  | import * as W from '@repo/contracts/work-content';
  6  | import {controlledSprintDefinition} from '../../api/src/domain/work-content/controlled-sprint-definition';
  7  | import {project as P} from '@repo/contracts';
  8  | import * as S from '@repo/contracts/controlled-sprint';
  9  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  10 | import {prepareOfficialWorkflowAdmin,workflowJourneyShot as shot} from './support/workflow-browser-journey';
  11 | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  12 | const output=(id:string)=>W.operations.getInstanceOutput.path.replace(':instanceId',id),projection=(id:string)=>C.getInstance.path.replace(':instanceId',id);
  13 | async function dbFacts(){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT id FROM workflow_instances WHERE org_id=$1 AND initiator_user_id=$2 AND workflow_key='problem-to-prd' AND definition_version=3 AND status='succeeded' ORDER BY created_at DESC LIMIT 1",[F.orgId,F.guidedResearchUserId])).rows[0]?.id as string|undefined;}finally{await db.end();}}
  14 | test.setTimeout(240_000);
  15 | test('W030 controlled native Sprint draft from approved exact PRD persists after existing review and reopens; invalid source refuses',async({page,browser},info)=>{
  16 |  await prepareOfficialWorkflowAdmin(page,info);expect((await api(page,C.publishDefinitionVersion.path.replace(':key','prd-to-sprint'),'POST',controlledSprintDefinition())).status).toBe(201);
  17 |  const fixture=await browser.newContext({baseURL:info.project.use.baseURL});let projectId:string;
  18 |  try{const p=await fixture.newPage();await p.goto('/login');await p.getByTestId('login-email').fill(F.email);await p.getByTestId('login-password').fill(F.password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);
> 19 |  const created=await api(p,P.operations.createProject.path,'POST',{orgId:F.orgId,name:'R25 Sprint synthetic member workspace',kind:'workshop',blueprintVersionId:null});expect(created.status,JSON.stringify(created.body)).toBe(201);projectId=P.operations.createProject.out.parse(created.body).id;
     |                                                                                                                                                                                                                                                                                ^ ZodError: [
  20 |  const member=await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId),'POST',{projectId,subject:{kind:'orgUser',ref:F.guidedResearchUserId},projectRole:'member',isHost:false});expect(member.status).toBe(201);
  21 |  const members=P.operations.listProjectMembers.out.parse((await api(p,P.operations.listProjectMembers.path.replace(':projectId',projectId))).body);expect(members.members?.find(m=>m.userId===F.guidedResearchUserId)).toMatchObject({projectRole:'member',isHost:false});
  22 |  }finally{await fixture.close();}
  23 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{
  24 |  page=await ctx.newPage();await page.goto('/login');await page.getByTestId('login-email').fill(F.guidedResearchEmail);await page.getByTestId('login-password').fill(F.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
  25 |  const sourceId=await dbFacts();expect(sourceId).toBeTruthy();const original=W.operations.getInstanceOutput.out.parse((await api(page,output(sourceId!))).body);expect(original.prdApproval?.status).toBe('approved_current');
  26 |  await page.goto(`/workflows/runs/${sourceId}/result`);const entry=page.getByTestId('controlled-sprint-entry');await expect(entry).toBeVisible();await page.getByTestId('sprint-project').selectOption(projectId!);await page.getByTestId('sprint-goal').fill('R25 synthetic capacity draft');await page.getByTestId('sprint-start').fill('2026-11-01');await page.getByTestId('sprint-end').fill('2026-11-14');for(const r of W.PrdArtifact.parse(original.output).requirements)await page.getByTestId('sprint-hours-'+r.id).fill('4');await page.getByTestId('sprint-synthetic').check();await shot(page,info,'R25-sprint-declared-input');await page.getByTestId('sprint-submit').click();await expect(page).toHaveURL(/\/workflows\/runs\/[^/]+$/);
  27 |  const id=decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!);const read=async()=>WorkflowInstanceProjection.parse((await api(page,projection(id))).body);await expect.poll(async()=>(await read()).status).toBe('awaiting_gate_decision');expect((await api(page,S.read.path.replace(':instanceId',id))).status).toBe(409);
  28 |  const drawer=page.getByTestId('workflow-approval-drawer');await expect(drawer.getByTestId('workflow-approval-preview')).toContainText('R25 synthetic capacity draft');await shot(page,info,'R25-sprint-awaits-existing-review');await drawer.getByTestId('workflow-approve').click();await drawer.getByTestId('workflow-approve-confirm').click();await expect.poll(async()=>(await read()).status).toBe('succeeded');await page.getByTestId('sprint-proposal-link').click();await expect(page.getByTestId('sprint-saved-markdown')).toContainText('R25 synthetic capacity draft');const saved=S.View.parse((await api(page,S.read.path.replace(':instanceId',id))).body);expect(saved.proposal.boardWrite).toBe(false);expect(saved.proposal.source.reference.versionId).toBe(original.file!.versionId);await shot(page,info,'R25-sprint-native-file-readback');await page.reload();await expect(page.getByTestId('sprint-file-receipt')).toContainText(saved.file.contentHash);expect((await api(page,S.read.path.replace(':instanceId',id))).body).toEqual(saved);await shot(page,info,'R25-sprint-refresh-same-version');
  29 |  const bad=await api(page,C.startInstance.path.replace(':key','prd-to-sprint'),'POST',{version:2,agentId:(await read()).agentId,requestId:crypto.randomUUID(),input:{sourceInstanceId:sourceId,reference:{artifactId:original.file!.artifactId,versionId:original.file!.versionId,contentHash:'0'.repeat(64)},projectId:projectId!,syntheticOnly:true,goal:'invalid reference',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:[{id:'i',requirementId:W.PrdArtifact.parse(original.output).requirements[0]!.id,estimateHours:4}]}});expect(bad.status).toBe(201);await expect.poll(async()=>WorkflowInstanceProjection.parse((await api(page,projection(bad.body.instanceId))).body).status).toBe('failed');expect((await api(page,S.read.path.replace(':instanceId',bad.body.instanceId))).status).toBe(409);
  30 |  await info.attach('r25-controlled-sprint-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({sourceId,instanceId:id,saved,invalidInstanceId:bad.body.instanceId,refreshSameFile:true,scope:'real browser/API/PG/native file; historical W029 controlled model, synthetic declared estimates; no qualified W030 Skills, prototype, real team confirmation or board write'},null,2))});
  31 |  }finally{await ctx.close();}
  32 | });
  33 | 
```