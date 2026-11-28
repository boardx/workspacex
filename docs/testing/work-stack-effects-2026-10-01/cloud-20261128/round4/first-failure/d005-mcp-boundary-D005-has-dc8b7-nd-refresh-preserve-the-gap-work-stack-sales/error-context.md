# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: d005-mcp-boundary.spec.ts >> D005 has no authorized CRM tools; member boundary and refresh preserve the gap
- Location: e2e/d005-mcp-boundary.spec.ts:21:5

# Error details

```
error: column "tool_policy" does not exist
```

# Page snapshot

```yaml
- generic [active] [ref=f2e1]:
  - alert [ref=f2e2]
  - generic [ref=f2e3]:
    - link "跳到主要内容" [ref=f2e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f2e6]:
      - button "组织菜单，当前：org org-fullstack-oz-ed04cead-2bfa9d96c691" [ref=f2e8] [cursor=pointer]:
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
          - button "任务提醒，0 条未读" [ref=f2e80] [cursor=pointer]
          - generic [ref=f2e85]: 0 条未读
        - button "提交反馈" [ref=f2e86] [cursor=pointer]
        - button "个人菜单" [ref=f2e89] [cursor=pointer]:
          - generic [ref=f2e90]: F
    - generic [ref=f2e92]:
      - complementary [ref=f2e93]:
        - separator "调整左栏宽度" [ref=f2e94]
        - button "收起左栏" [ref=f2e96] [cursor=pointer]: ‹
        - navigation "组织后台模块" [ref=f2e97]:
          - generic [ref=f2e98]:
            - generic [ref=f2e99]: 组织后台
            - generic [ref=f2e100]: 当前组织的总览、成员配额与本地组织
          - generic [ref=f2e101]:
            - generic [ref=f2e102]: 组织
            - link "总览 总览 计数暂不可用" [ref=f2e103] [cursor=pointer]:
              - /url: /admin
              - generic [ref=f2e109]: 总览
              - generic "总览 计数暂不可用" [ref=f2e110]: —
            - link "Agent 目录 Agent 目录 计数暂不可用" [ref=f2e111] [cursor=pointer]:
              - /url: /org-admin/agent
              - generic [ref=f2e115]: Agent 目录
              - generic "Agent 目录 计数暂不可用" [ref=f2e116]: —
            - link "Skill 目录 Skill 目录 计数暂不可用" [ref=f2e117] [cursor=pointer]:
              - /url: /org-admin/skill
              - generic [ref=f2e128]: Skill 目录
              - generic "Skill 目录 计数暂不可用" [ref=f2e129]: —
            - link "成员 成员 计数暂不可用" [ref=f2e130] [cursor=pointer]:
              - /url: /org-admin/members
              - generic [ref=f2e143]: 成员
              - generic "成员 计数暂不可用" [ref=f2e144]: —
            - link "邀请 邀请 计数暂不可用" [ref=f2e145] [cursor=pointer]:
              - /url: /org-admin/invites
              - generic [ref=f2e149]: 邀请
              - generic "邀请 计数暂不可用" [ref=f2e150]: —
            - link "组织资料 组织资料 计数暂不可用" [ref=f2e151] [cursor=pointer]:
              - /url: /org-admin/profile
              - generic [ref=f2e155]: 组织资料
              - generic "组织资料 计数暂不可用" [ref=f2e156]: —
            - link "首页配置 首页配置 计数暂不可用" [ref=f2e157] [cursor=pointer]:
              - /url: /org-admin/home-config
              - generic [ref=f2e161]: 首页配置
              - generic "首页配置 计数暂不可用" [ref=f2e162]: —
            - link "工作流权限 工作流权限 计数暂不可用" [ref=f2e163] [cursor=pointer]:
              - /url: /org-admin/workflow-grants
              - generic [ref=f2e167]: 工作流权限
              - generic "工作流权限 计数暂不可用" [ref=f2e168]: —
            - link "成员配额 成员配额 计数暂不可用" [ref=f2e169] [cursor=pointer]:
              - /url: /admin/members
              - generic [ref=f2e175]: 成员配额
              - generic "成员配额 计数暂不可用" [ref=f2e176]: —
            - link "我的本地 我的本地 计数暂不可用" [ref=f2e177] [cursor=pointer]:
              - /url: /admin/local
              - generic [ref=f2e181]: 我的本地
              - generic "我的本地 计数暂不可用" [ref=f2e182]: —
      - main [ref=f2e183]:
        - generic [ref=f2e184]:
          - generic "Agent 目录" [ref=f2e185]:
            - button "本组织" [ref=f2e186] [cursor=pointer]
            - button "平台公共" [ref=f2e187] [cursor=pointer]
            - button "管理" [pressed] [ref=f2e188] [cursor=pointer]
          - generic [ref=f2e190]:
            - generic [ref=f2e191]:
              - generic [ref=f2e196]: 平台运营
              - generic [ref=f2e197]: Agent
            - generic [ref=f2e198]:
              - generic [ref=f2e199]:
                - generic [ref=f2e200]:
                  - heading "Agent 目录" [level=1] [ref=f2e201]
                  - generic [ref=f2e202]: 共 8 个
                - paragraph [ref=f2e203]: 浏览本组织的内容，点击卡片查看详情。
              - generic [ref=f2e204]:
                - button "官方数字人" [ref=f2e205] [cursor=pointer]
                - button "新建 / 导入 Agent" [ref=f2e206] [cursor=pointer]
                - button "新增目录条目" [ref=f2e208] [cursor=pointer]
                - button "刷新" [ref=f2e210] [cursor=pointer]
            - generic [ref=f2e216]:
              - searchbox "搜索Agent 目录" [ref=f2e218]
              - group "按标签筛选Agent 目录" [ref=f2e220]:
                - button "全部标签" [pressed] [ref=f2e221] [cursor=pointer]
                - button "目录条目 8" [ref=f2e222] [cursor=pointer]:
                  - text: 目录条目
                  - generic [ref=f2e223]: "8"
                - button "全组织可见 8" [ref=f2e224] [cursor=pointer]:
                  - text: 全组织可见
                  - generic [ref=f2e225]: "8"
                - button "已启用 8" [ref=f2e226] [cursor=pointer]:
                  - text: 已启用
                  - generic [ref=f2e227]: "8"
            - generic [ref=f2e228]:
              - button "FULLSTACK_RUNNABLE_AGENT_oz-ed04cead-2bfa9d96c691 Agent" [ref=f2e229] [cursor=pointer]:
                - generic [ref=f2e231]:
                  - heading "FULLSTACK_RUNNABLE_AGENT_oz-ed04cead-2bfa9d96c691" [level=3] [ref=f2e240]
                  - generic [ref=f2e241]: Agent
              - button "产品经理 Agent" [ref=f2e243] [cursor=pointer]:
                - generic [ref=f2e245]:
                  - heading "产品经理" [level=3] [ref=f2e254]
                  - generic [ref=f2e255]: Agent
              - button "客户成功专员 Agent" [ref=f2e257] [cursor=pointer]:
                - generic [ref=f2e259]:
                  - heading "客户成功专员" [level=3] [ref=f2e268]
                  - generic [ref=f2e269]: Agent
              - button "研究与知识分析师 Agent" [ref=f2e271] [cursor=pointer]:
                - generic [ref=f2e273]:
                  - heading "研究与知识分析师" [level=3] [ref=f2e282]
                  - generic [ref=f2e283]: Agent
              - button "设计思维专家 Agent" [ref=f2e285] [cursor=pointer]:
                - generic [ref=f2e287]:
                  - heading "设计思维专家" [level=3] [ref=f2e296]
                  - generic [ref=f2e297]: Agent
              - button "销售代表 Agent" [ref=f2e299] [cursor=pointer]:
                - generic [ref=f2e301]:
                  - heading "销售代表" [level=3] [ref=f2e310]
                  - generic [ref=f2e311]: Agent
              - button "项目与运营经理 Agent" [ref=f2e313] [cursor=pointer]:
                - generic [ref=f2e315]:
                  - heading "项目与运营经理" [level=3] [ref=f2e324]
                  - generic [ref=f2e325]: Agent
              - button "高管与战略伙伴 Agent" [ref=f2e327] [cursor=pointer]:
                - generic [ref=f2e329]:
                  - heading "高管与战略伙伴" [level=3] [ref=f2e338]
                  - generic [ref=f2e339]: Agent
```

# Test source

```ts
  1  | /** D005 boundary only: deliberately does not grant tools or register sales workflows. */
  2  | import {createRequire} from 'node:module';
  3  | import {resolve} from 'node:path';
  4  | import {expect,test} from '@playwright/test';
  5  | import {agentRole,workflowRuntime} from '@repo/contracts';
  6  | import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
  7  | import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
  8  | const profile=(id:string)=>agentRole.operations.getAgentDirectoryProfile.path.replace(':agentId',id);
  9  | async function persistedFacts(agentId:string){
  10 |  expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
  11 |  const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');
  12 |  const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});
  13 |  await db.connect();try{
> 14 |  const role=(await db.query('SELECT id,org_id,tool_policy,tool_whitelist FROM agents WHERE org_id=$1 AND id=$2',[F.orgId,agentId])).rows[0];
     |              ^ error: column "tool_policy" does not exist
  15 |  const wallets=(await db.query("SELECT owner_id,balance::text FROM credit_wallets WHERE owner_type='user' AND owner_id=$1",[F.guidedResearchUserId])).rows;
  16 |  const executions=(await db.query('SELECT count(*)::int AS n FROM mcp_tool_executions WHERE org_id=$1',[F.orgId])).rows[0].n;
  17 |  return {role,wallets,executions};
  18 |  }finally{await db.end();}
  19 | }
  20 | test.setTimeout(300_000);
  21 | test('D005 has no authorized CRM tools; member boundary and refresh preserve the gap',async({page,browser},info)=>{
  22 |  await prepareOfficialWorkflowAdmin(page,info);
  23 |  const directory=agentRole.operations.listAgentDirectory.out.parse(await read(page,agentRole.operations.listAgentDirectory.path));
  24 |  const role=directory.items.find(r=>r.avatar?.key==='dh-05-sales-representative');expect(role).toBeDefined();
  25 |  const adminPath=agentRole.operations.getAgentRoleAdmin.path.replace(':agentId',role!.agentId);
  26 |  const admin=agentRole.operations.getAgentRoleAdmin.out.parse(await read(page,adminPath));
  27 |  const factsBefore=await persistedFacts(role!.agentId);expect(factsBefore.role.tool_whitelist).toEqual([]);expect(factsBefore.wallets).toEqual([{owner_id:F.guidedResearchUserId,balance:'20000.00'}]);
  28 |  expect(admin.toolPolicy).toEqual(['crm.read']);
  29 |  expect(admin.capabilityReadiness).toEqual(expect.arrayContaining([expect.objectContaining({category:'crm.read',grantedToolNames:[],isWrite:false})]));
  30 |  expect(admin.capabilityReadiness.flatMap(r=>r.grantedToolNames)).toEqual([]);
  31 |  const context=await browser.newContext({baseURL:info.project.use.baseURL});const member=await context.newPage();
  32 |  try{
  33 |  await member.goto('/login');await member.getByTestId('login-email').fill(F.guidedResearchEmail);await member.getByTestId('login-password').fill(F.password);await member.getByTestId('login-submit').click();await expect(member).toHaveURL(/\/home$/);
  34 |  const before=agentRole.operations.getAgentDirectoryProfile.out.parse(await read(member,profile(role!.agentId)));
  35 |  await member.goto('/agent');await member.getByTestId(`agent-card-${role!.agentId}`).click();await member.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();await expect(member.getByTestId('agent-detail-name')).toContainText('销售代表');
  36 |  const path=workflowRuntime.workflowRuntime.listRunnableWorkflows.path.replace(':agentId',role!.agentId);
  37 |  const runnable=workflowRuntime.workflowRuntime.listRunnableWorkflows.out.parse(await read(member,path));expect(runnable.items).toEqual([]);
  38 |  const denied=await member.evaluate(async path=>{const r=await fetch(`/__fullstack_api${path}`,{headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`}});return {status:r.status,body:await r.json()};},adminPath);expect(denied.status).toBe(403);
  39 |  await member.reload();await expect(member.getByTestId('agent-detail-name')).toContainText('销售代表');expect(await read(member,profile(role!.agentId))).toEqual(before);
  40 |  const foreignContext=await browser.newContext({baseURL:info.project.use.baseURL});
  41 |  const owner=await foreignContext.newPage();
  42 |  try{
  43 |  await owner.goto('/login');await owner.getByTestId('login-email').fill(F.workflowRunsEmail);await owner.getByTestId('login-password').fill(F.workflowRunsPassword);await owner.getByTestId('login-submit').click();await expect(owner).toHaveURL(/\/home$/);
  44 |  const owned=workflowRuntime.workflowRuntime.listMyInstances.out.parse(await read(owner,workflowRuntime.workflowRuntime.listMyInstances.path));
  45 |  expect(owned.items).toHaveLength(2);expect(owned.items.every(item=>item.goal===F.workflowRunsGoal)).toBe(true);
  46 |  await owner.goto(`/workflows/runs?projectId=${encodeURIComponent(F.workflowRunsProjectId)}`);
  47 |  await expect(owner.getByTestId('workflow-run-list')).toContainText(F.workflowRunsGoal);
  48 |  await info.attach('r4-foreign-synthetic-records-exist',{contentType:'application/json',body:Buffer.from(JSON.stringify(owned,null,2))});
  49 |  }finally{await foreignContext.close();}
  50 |  const foreign=await member.evaluate(async path=>{const r=await fetch(`/__fullstack_api${path}`,{headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`}});return {status:r.status,body:await r.json()};},workflowRuntime.workflowRuntime.getInstance.path.replace(':instanceId',F.workflowRunsInstanceId));
  51 |  expect([403,404]).toContain(foreign.status);expect(JSON.stringify(foreign.body)).not.toContain(F.workflowRunsGoal);
  52 |  const factsAfter=await persistedFacts(role!.agentId);expect(factsAfter).toEqual(factsBefore);expect(factsAfter.executions).toBe(0);
  53 |  await shot(member,info,'r4-D005-no-authorized-tools');
  54 |  await info.attach('r4-boundary',{contentType:'application/json',body:Buffer.from(JSON.stringify({admin,before,runnable,denied,foreign,factsBefore,factsAfter,fullD005McpChain:false},null,2))});
  55 |  }finally{await context.close();}
  56 | });
  57 |
```
