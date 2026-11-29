# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: w030-controlled-sprint-journey.spec.ts >> W030 controlled native Sprint draft from approved exact PRD persists after existing review and reopens; invalid source refuses
- Location: e2e/w030-controlled-sprint-journey.spec.ts:15:5

# Error details

```
Error: expect(received).toMatchObject(expected)

- Expected  - 2
+ Received  + 2

  Object {
-   "isHost": false,
-   "projectRole": "member",
+   "isHost": true,
+   "projectRole": "facilitator",
    "userId": "user-fullstack-guided-research-3s-783af6a8-0fa865aa6700",
  }
```

# Page snapshot

```yaml
- generic [active] [ref=f2e1]:
  - alert [ref=f2e2]
  - generic [ref=f2e3]:
    - link "跳到主要内容" [ref=f2e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f2e6]:
      - button "组织菜单，当前：org org-fullstack-3s-783af6a8-0fa865aa6700" [ref=f2e8] [cursor=pointer]:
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
              - button "FULLSTACK_RUNNABLE_AGENT_3s-783af6a8-0fa865aa6700 Agent" [ref=f2e230] [cursor=pointer]:
                - generic [ref=f2e232]:
                  - heading "FULLSTACK_RUNNABLE_AGENT_3s-783af6a8-0fa865aa6700" [level=3] [ref=f2e241]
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
  1  | import {expect,type Browser,type TestInfo} from '@playwright/test';
  2  | import {project as P} from '@repo/contracts';
  3  | import {FULLSTACK_E2E as F} from '../fullstack-smoke-fixture';
  4  | /** Explicit synthetic workshop fixture via the normal facilitator API, never a permission bypass. */
  5  | export async function ensureCandidateProjectMember(browser:Browser,info:TestInfo,targetUserId:string=F.memberUserId){
  6  |  const context=await browser.newContext({baseURL:info.project.use.baseURL});
  7  |  try{
  8  |   const page=await context.newPage();await page.goto('/login');await page.getByTestId('login-email').fill(F.email);await page.getByTestId('login-password').fill(F.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
  9  |   const path=P.operations.listProjectMembers.path.replace(':projectId',encodeURIComponent(F.projectId));
  10 |   const request=async(method='GET',body?:unknown)=>page.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});
  11 |   const before=await request();expect(before.status).toBe(200);const existing=P.operations.listProjectMembers.out.parse(before.body).members;expect(existing).not.toBeNull();
  12 |   let assigned:unknown=null;
  13 |   if(!existing!.some(m=>m.userId===targetUserId)){const result=await request('POST',{projectId:F.projectId,subject:{kind:'orgUser',ref:targetUserId},projectRole:'member',isHost:false});expect(result.status).toBe(201);assigned=P.operations.addProjectMember.out.parse(result.body);}
> 14 |   const after=await request();expect(after.status).toBe(200);const member=P.operations.listProjectMembers.out.parse(after.body).members?.find(m=>m.userId===targetUserId);expect(member).toMatchObject({userId:targetUserId,projectRole:'member',isHost:false});
     |                                                                                                                                                                                          ^ Error: expect(received).toMatchObject(expected)
  15 |   await info.attach('candidate-synthetic-member-precondition',{contentType:'application/json',body:Buffer.from(JSON.stringify({projectId:F.projectId,facilitator:F.userId,before:existing,assigned,after:member,scope:'existing synthetic org user; normal project facilitator assignment only; ordinary member and non-host; no org admin role/production policy change'},null,2))});
  16 |  }finally{await context.close();}
  17 | }
  18 | 
```