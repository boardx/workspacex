# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: grant-candidate-journey.spec.ts >> D062 candidate: missing evidence, declared eligibility, real milestone differences, immutable readback and denial
- Location: e2e/grant-candidate-journey.spec.ts:12:5

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected substring: "evidence_missing"
Received string:    "# 资助资格与里程碑草稿（待人工审核）·
项目：synthetic-program；开始：2026-11-01；截止：2026-12-15。·
声明资格：declared_ineligible。false与缺失证据独立列出；不是机构作出的资格决定，不提交申请。·
| 要求 | 声明/证据状态 |
|---|---|
| registered | declared_not_met |
| matchFunding | declared_met |·
时程采用UTC日历天、前置完成后开始（可并行），不包含节假日或资源可用性。·
| 里程碑 | 前置 | 开始 | 完成 | 超期 |
|---|---|---|---|---|
| prepare |  | 2026-11-01 | 2026-11-11 | 否 |
| submit | prepare | 2026-11-11 | 2026-11-21 | 否 |
"
```

# Page snapshot

```yaml
- generic [active] [ref=f3e1]:
  - alert [ref=f3e2]
  - generic [ref=f3e3]:
    - link "跳到主要内容" [ref=f3e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f3e6]:
      - button "组织菜单，当前：org org-fullstack-ro-364cfc7f-c818c0995e73" [ref=f3e8] [cursor=pointer]:
        - generic [ref=f3e9]: o
      - generic [ref=f3e10]:
        - generic [ref=f3e11]:
          - link "首页" [ref=f3e12] [cursor=pointer]:
            - /url: /home
          - link "对话" [ref=f3e16] [cursor=pointer]:
            - /url: /chat
        - generic [ref=f3e20]:
          - link "AIDT" [ref=f3e21] [cursor=pointer]:
            - /url: /aidt
          - link "项目" [ref=f3e26] [cursor=pointer]:
            - /url: /projects
        - generic [ref=f3e29]:
          - link "Board" [ref=f3e30] [cursor=pointer]:
            - /url: /studio/board
          - link "研究" [ref=f3e35] [cursor=pointer]:
            - /url: /research
          - link "访谈" [ref=f3e39] [cursor=pointer]:
            - /url: /itv
          - link "录音" [ref=f3e44] [cursor=pointer]:
            - /url: /rec
          - link "问卷" [ref=f3e46] [cursor=pointer]:
            - /url: /studio/survey
          - link "设计" [ref=f3e50] [cursor=pointer]:
            - /url: /studio/design-workbench
          - link "反馈草稿" [ref=f3e58] [cursor=pointer]:
            - /url: /studio/feedback-drafts
        - link "大脑" [ref=f3e62] [cursor=pointer]:
          - /url: /brain
      - generic [ref=f3e73]:
        - generic [ref=f3e74]:
          - button "任务提醒，1 条未读" [ref=f3e75] [cursor=pointer]:
            - generic [ref=f3e76]: "1"
          - generic [ref=f3e81]: 1 条未读
        - button "提交反馈" [ref=f3e82] [cursor=pointer]
        - button "个人菜单" [ref=f3e85] [cursor=pointer]:
          - generic [ref=f3e86]: F
    - main [ref=f3e89]:
      - main [ref=f3e90]:
        - link "返回数字人目录" [ref=f3e91] [cursor=pointer]:
          - /url: /agent
        - heading "资助资格与里程碑 · D062 候选试运行" [level=1] [ref=f3e92]
        - paragraph [ref=f3e93]: 仅处理声明的合成数据，尚未安装官方角色或通过 Skill 资格。不连接外部服务，不作机构资格决定、不提交申请。
        - generic [ref=f3e94]:
          - generic [ref=f3e95]:
            - text: 保存到项目
            - button "保存到项目" [disabled]:
              - generic: Fullstack sentinel project ro-364cfc7f-c818c0995e73
          - link "新建另一次试运行" [ref=f3e96] [cursor=pointer]:
            - /url: /work-stack/grant-program
        - generic [ref=f3e97]:
          - heading "已保存 · 待人工复核" [level=2] [ref=f3e98]
          - paragraph [ref=f3e99]: 产物 4548ad08-240f-438c-b9fd-0c462bb8532c · 版本 1 · 执行器 1.0.0
          - generic [ref=f3e100]: "# 资助资格与里程碑草稿（待人工审核） 项目：synthetic-program；开始：2026-11-01；截止：2026-12-15。 声明资格：declared_ineligible。false与缺失证据独立列出；不是机构作出的资格决定，不提交申请。 | 要求 | 声明/证据状态 | |---|---| | registered | declared_not_met | | matchFunding | declared_met | 时程采用UTC日历天、前置完成后开始（可并行），不包含节假日或资源可用性。 | 里程碑 | 前置 | 开始 | 完成 | 超期 | |---|---|---|---|---| | prepare | | 2026-11-01 | 2026-11-11 | 否 | | submit | prepare | 2026-11-11 | 2026-11-21 | 否 |"
          - paragraph [ref=f3e101]: 来源为声明的合成数据，未认证机构规则或申请材料。刷新读取同一不可变产物。
```

# Test source

```ts
  1  | import {test,expect,type Page} from '@playwright/test';
  2  | import {createRequire} from 'node:module';
  3  | import {resolve} from 'node:path';
  4  | import * as C from '@repo/contracts/grant-candidates';
  5  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  6  | import {workflowJourneyShot as shot} from './support/workflow-browser-journey';
  7  | async function login(p:Page,email:string=F.memberEmail,password:string=F.memberPassword){await p.goto('/login');await p.getByTestId('login-email').fill(email);await p.getByTestId('login-password').fill(password);await p.getByTestId('login-submit').click();await expect(p).toHaveURL(/\/home$/);}
  8  | async function api(p:Page,path:string,method='GET',body?:unknown){return p.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});}
  9  | async function read(p:Page,versionId?:string){const id=versionId??new URL(p.url()).searchParams.get('versionId');expect(id).toBeTruthy();const r=await api(p,C.operations.read.path.replace(':projectId',F.projectId).replace(':versionId',id!));expect(r.status).toBe(200);return C.Receipt.parse(r.body);}
  10 | async function facts(role:string){const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});await db.connect();try{return (await db.query("SELECT e.actor_id,e.detail,v.id AS version_id,v.creator_kind,v.agent_run_id,a.project_id,a.source FROM provenance_events e JOIN artifact_versions v ON v.org_id=e.org_id AND v.id=e.detail->>'versionId' JOIN artifacts a ON a.org_id=v.org_id AND a.id=v.artifact_id WHERE e.org_id=$1 AND e.detail->>'action'='grant-candidate-computed' AND e.detail->>'roleRef'=$2 ORDER BY e.at",[F.orgId,role])).rows;}finally{await db.end();}}
  11 | test.setTimeout(180_000);
  12 | test('D062 candidate: missing evidence, declared eligibility, real milestone differences, immutable readback and denial',async({page,browser},info)=>{
  13 |  const role='D062';await login(page);await page.goto('/agent');await page.getByTestId('grant-program-entry').click();await expect(page.getByTestId('governance-candidate')).toBeVisible();await page.getByTestId('candidate-project').click();await page.getByRole('menuitemradio',{name:F.projectName,exact:true}).click();
  14 |  const save=async()=>{await page.getByTestId('candidate-run').click();await expect(page).toHaveURL(/versionId=/);await expect(page.getByTestId('candidate-saved')).toBeVisible();return read(page);};
  15 |  const first=await save();expect(first.run.executor).toEqual(C.executor);expect(first.run.actorId).toBe(F.memberUserId);expect(first.run.markdown).toContain('undetermined');expect(first.run.markdown).toContain('evidence_missing');expect(first.run.markdown).toContain('2026-11-21 | 是');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D062-01-missing-and-late');await page.reload();await expect(page.getByTestId('candidate-markdown')).toHaveText(first.run.markdown);expect(await read(page)).toEqual(first);await shot(page,info,'D062-02-refresh-same-version');
  16 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('grant-funding').click();await page.getByRole('menuitemradio',{name:'声明满足',exact:true}).click();await page.getByTestId('grant-deadline').fill('2026-12-15');const corrected=await save();expect(corrected.run.markdown).toContain('declared_conditions_met');expect(corrected.run.markdown).toContain('2026-11-21 | 否');expect(corrected.versionId).not.toBe(first.versionId);expect(corrected.run.markdownDigest).not.toBe(first.run.markdownDigest);await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D062-03-met-and-on-time');
> 17 |  await page.getByText('新建另一次试运行',{exact:true}).click();await page.getByTestId('grant-registered').click();await page.getByRole('menuitemradio',{name:'声明不满足',exact:true}).click();await page.getByTestId('grant-funding').click();await page.getByRole('menuitemradio',{name:'证据缺失',exact:true}).click();const negative=await save();expect(negative.run.markdown).toContain('declared_ineligible');expect(negative.run.markdown).toContain('evidence_missing');await page.getByTestId('candidate-saved').scrollIntoViewIfNeeded();await shot(page,info,'D062-04-explicit-false-is-not-missing');
     |                                                                                                                                                                                                                                                                                                            ^ Error: expect(received).toContain(expected) // indexOf
  18 |  const before=await facts(role);expect(before).toHaveLength(3);expect(before.every((r:{creator_kind:string;agent_run_id:unknown})=>r.creator_kind==='user'&&r.agent_run_id===null)).toBe(true);const refused=await api(page,C.operations.create.path.replace(':projectId',F.projectId),'POST',{...first.run.input,sourceProjectId:F.projectId+'-foreign'});expect(refused.status).toBe(403);expect(await facts(role)).toEqual(before);
  19 |  const ctx=await browser.newContext({baseURL:info.project.use.baseURL});try{const admin=await ctx.newPage();await login(admin,F.adminEmail,F.adminPassword);await admin.goto(`/work-stack/grant-program?projectId=${F.projectId}&versionId=${first.versionId}`);await expect(admin.getByTestId('candidate-error')).toContainText('GRANT_CANDIDATE_DENIED');await expect(admin.getByTestId('candidate-saved')).toHaveCount(0);await shot(admin,info,'D062-05-project-denial');}finally{await ctx.close();}
  20 |  expect(await read(page,first.versionId)).toEqual(first);await info.attach('candidate-controlled-journey-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:role,originalId:'human/62',candidateOnly:true,officialAgentInstalled:false,qualifiedSkill:false,nativeAgentSession:false,first,corrected,negative,refused,audits:before,refreshSameVersion:true,scope:'real browser/API/PG/ArtifactStore; declared synthetic eligibility and UTC calendar days only'},null,2))});
  21 | });
  22 | 
```