# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: w001-browser-journey.spec.ts >> D002 W001 v3: pinned Skill stages, independent review, saved brief and refresh; distribution held
- Location: e2e/w001-browser-journey.spec.ts:34:5

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "review_brief"
Received: undefined

Call Log:
- Timeout 120000ms exceeded while waiting on the predicate
```

# Page snapshot

```yaml
- generic [active] [ref=f3e1]:
  - alert [ref=f3e2]
  - generic [ref=f3e3]:
    - link "跳到主要内容" [ref=f3e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f3e6]:
      - button "组织菜单，当前：org org-fullstack-9m-7f9c2e36-42fd985ea872" [ref=f3e8] [cursor=pointer]:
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
        - link "组织后台" [ref=f3e74] [cursor=pointer]:
          - /url: /admin
      - generic [ref=f3e78]:
        - generic [ref=f3e79]:
          - button "任务提醒，0 条未读" [ref=f3e80] [cursor=pointer]
          - generic [ref=f3e85]: 0 条未读
        - button "提交反馈" [ref=f3e86] [cursor=pointer]
        - button "个人菜单" [ref=f3e89] [cursor=pointer]:
          - generic [ref=f3e90]: F
    - generic [ref=f3e92]:
      - complementary [ref=f3e93]:
        - separator "调整左栏宽度" [ref=f3e94]
        - button "收起左栏" [ref=f3e96] [cursor=pointer]: ‹
        - navigation "组织后台模块" [ref=f3e97]:
          - generic [ref=f3e98]:
            - generic [ref=f3e99]: 组织后台
            - generic [ref=f3e100]: 当前组织的总览、成员配额与本地组织
          - generic [ref=f3e101]:
            - generic [ref=f3e102]: 组织
            - link "总览 总览 计数暂不可用" [ref=f3e103] [cursor=pointer]:
              - /url: /admin
              - generic [ref=f3e109]: 总览
              - generic "总览 计数暂不可用" [ref=f3e110]: —
            - link "Agent 目录 Agent 目录 计数暂不可用" [ref=f3e111] [cursor=pointer]:
              - /url: /org-admin/agent
              - generic [ref=f3e115]: Agent 目录
              - generic "Agent 目录 计数暂不可用" [ref=f3e116]: —
            - link "Skill 目录 Skill 目录 计数暂不可用" [ref=f3e117] [cursor=pointer]:
              - /url: /org-admin/skill
              - generic [ref=f3e128]: Skill 目录
              - generic "Skill 目录 计数暂不可用" [ref=f3e129]: —
            - link "成员 成员 计数暂不可用" [ref=f3e130] [cursor=pointer]:
              - /url: /org-admin/members
              - generic [ref=f3e143]: 成员
              - generic "成员 计数暂不可用" [ref=f3e144]: —
            - link "邀请 邀请 计数暂不可用" [ref=f3e145] [cursor=pointer]:
              - /url: /org-admin/invites
              - generic [ref=f3e149]: 邀请
              - generic "邀请 计数暂不可用" [ref=f3e150]: —
            - link "组织资料 组织资料 计数暂不可用" [ref=f3e151] [cursor=pointer]:
              - /url: /org-admin/profile
              - generic [ref=f3e155]: 组织资料
              - generic "组织资料 计数暂不可用" [ref=f3e156]: —
            - link "首页配置 首页配置 计数暂不可用" [ref=f3e157] [cursor=pointer]:
              - /url: /org-admin/home-config
              - generic [ref=f3e161]: 首页配置
              - generic "首页配置 计数暂不可用" [ref=f3e162]: —
            - link "工作流权限 工作流权限 计数暂不可用" [ref=f3e163] [cursor=pointer]:
              - /url: /org-admin/workflow-grants
              - generic [ref=f3e167]: 工作流权限
              - generic "工作流权限 计数暂不可用" [ref=f3e168]: —
            - link "成员配额 成员配额 计数暂不可用" [ref=f3e169] [cursor=pointer]:
              - /url: /admin/members
              - generic [ref=f3e175]: 成员配额
              - generic "成员配额 计数暂不可用" [ref=f3e176]: —
            - link "我的本地 我的本地 计数暂不可用" [ref=f3e177] [cursor=pointer]:
              - /url: /admin/local
              - generic [ref=f3e181]: 我的本地
              - generic "我的本地 计数暂不可用" [ref=f3e182]: —
      - main [ref=f3e183]:
        - generic [ref=f3e184]:
          - generic [ref=f3e191]:
            - heading "工作流权限" [level=1] [ref=f3e192]
            - generic [ref=f3e193]: 内置工作流默认只能查看数据。保存文档、发送通知、更新看板这类会改动组织数据的步骤，需要你在这里授权后才会执行；未授权时，工作流会停在对应步骤并提示成员联系管理员。
          - generic [ref=f3e195]:
            - generic [ref=f3e196]:
              - generic [ref=f3e197]:
                - generic [ref=f3e198]: 能力
                - generic [ref=f3e200]: "16"
              - generic [ref=f3e201]:
                - generic [ref=f3e202]: 工作流
                - generic [ref=f3e204]: "14"
              - generic [ref=f3e205]:
                - generic [ref=f3e206]: 会在中途暂停
                - generic [ref=f3e208]: "14"
            - generic [ref=f3e212]:
              - paragraph [ref=f3e213]: 14 个内置工作流中，有 14 个会因权限不足在中途暂停
              - paragraph [ref=f3e214]: 授权按能力生效：给一项能力授权，本组织所有用到它的工作流都会同时获得。
            - status [ref=f3e215]: 已授予「保存产出文档」可写入权限。
            - tablist "查看方式" [ref=f3e216]:
              - tab "按能力" [selected] [ref=f3e217] [cursor=pointer]
              - tab "按工作流" [ref=f3e218] [cursor=pointer]
            - tabpanel "按能力" [ref=f3e219]:
              - generic [ref=f3e220]:
                - textbox "搜索能力" [ref=f3e221]
                - combobox "状态" [ref=f3e222]:
                  - option "全部状态" [selected]
                  - option "可以完整运行"
                  - option "会在中途暂停"
                - table [ref=f3e223]:
                  - rowgroup [ref=f3e224]:
                    - row [ref=f3e225]:
                      - columnheader "能力" [ref=f3e226]
                      - columnheader "状态" [ref=f3e227]
                      - columnheader "工作流" [ref=f3e228]
                      - columnheader "操作" [ref=f3e229]
                  - rowgroup [ref=f3e230]:
                    - row [ref=f3e231]:
                      - cell [ref=f3e232]:
                        - paragraph [ref=f3e233]: 发送站内通知
                        - paragraph [ref=f3e234]: 在工作流完成或需要协作时，给相关成员发送站内通知。
                      - cell "当前：只读（默认）" [ref=f3e235]
                      - cell "12" [ref=f3e237]
                      - cell [ref=f3e238]:
                        - generic [ref=f3e239]:
                          - button "详情" [ref=f3e240] [cursor=pointer]
                          - button "授予权限" [ref=f3e241] [cursor=pointer]
                    - row [ref=f3e242]:
                      - cell [ref=f3e243]:
                        - paragraph [ref=f3e244]: 更新任务看板
                        - paragraph [ref=f3e245]: 在项目看板上创建或更新任务卡片（如把会议行动项落成任务）。
                      - cell "当前：只读（默认）" [ref=f3e246]
                      - cell "6" [ref=f3e248]
                      - cell [ref=f3e249]:
                        - generic [ref=f3e250]:
                          - button "详情" [ref=f3e251] [cursor=pointer]
                          - button "授予权限" [ref=f3e252] [cursor=pointer]
                    - row [ref=f3e253]:
                      - cell [ref=f3e254]:
                        - paragraph [ref=f3e255]: 发送邮件
                        - paragraph [ref=f3e256]: 把工作流生成的内容通过邮件发送给指定收件人。
                      - cell "当前：只读（默认）" [ref=f3e257]
                      - cell "2" [ref=f3e259]
                      - cell [ref=f3e260]:
                        - generic [ref=f3e261]:
                          - button "详情" [ref=f3e262] [cursor=pointer]
                          - button "授予权限" [ref=f3e263] [cursor=pointer]
                    - row [ref=f3e264]:
                      - cell [ref=f3e265]:
                        - paragraph [ref=f3e266]: 保存产出文档
                        - paragraph [ref=f3e267]: 把工作流生成的文档（如 PRD、调研报告、计划）保存到本组织的文件库，或更新已有版本。
                      - cell "当前：可写入" [ref=f3e268]
                      - cell "14" [ref=f3e270]
                      - cell [ref=f3e271]:
                        - generic [ref=f3e272]:
                          - button "详情" [ref=f3e273] [cursor=pointer]
                          - button "调整权限" [ref=f3e274] [cursor=pointer]
                    - row [ref=f3e275]:
                      - cell [ref=f3e276]:
                        - paragraph [ref=f3e277]: 导入访谈提纲
                        - paragraph [ref=f3e278]: 把工作流生成的访谈提纲导入到访谈模块。
                      - cell "当前：只读（默认）" [ref=f3e279]
                      - cell "1" [ref=f3e281]
                      - cell [ref=f3e282]:
                        - generic [ref=f3e283]:
                          - button "详情" [ref=f3e284] [cursor=pointer]
                          - button "授予权限" [ref=f3e285] [cursor=pointer]
                    - row [ref=f3e286]:
                      - cell [ref=f3e287]:
                        - paragraph [ref=f3e288]: 创建访谈
                        - paragraph [ref=f3e289]: 按工作流规划的提纲，在访谈模块里创建访谈。
                      - cell "当前：只读（默认）" [ref=f3e290]
                      - cell "1" [ref=f3e292]
                      - cell [ref=f3e293]:
                        - generic [ref=f3e294]:
                          - button "详情" [ref=f3e295] [cursor=pointer]
                          - button "授予权限" [ref=f3e296] [cursor=pointer]
                    - row [ref=f3e297]:
                      - cell [ref=f3e298]:
                        - paragraph [ref=f3e299]: 发布帮助文章
                        - paragraph [ref=f3e300]: 把经人工确认的解决方案发布到知识库或帮助中心。
                      - cell "当前：只读（默认）" [ref=f3e301]
                      - cell "1" [ref=f3e303]
                      - cell [ref=f3e304]:
                        - generic [ref=f3e305]:
                          - button "详情" [ref=f3e306] [cursor=pointer]
                          - button "授予权限" [ref=f3e307] [cursor=pointer]
                    - row [ref=f3e308]:
                      - cell [ref=f3e309]:
                        - paragraph [ref=f3e310]: 写入组织知识
                        - paragraph [ref=f3e311]: 把经人确认的决定登记到组织知识图谱，供日后检索引用。
                      - cell "当前：只读（默认）" [ref=f3e312]
                      - cell "1" [ref=f3e314]
                      - cell [ref=f3e315]:
                        - generic [ref=f3e316]:
                          - button "详情" [ref=f3e317] [cursor=pointer]
                          - button "授予权限" [ref=f3e318] [cursor=pointer]
                    - row [ref=f3e319]:
                      - cell [ref=f3e320]:
                        - paragraph [ref=f3e321]: 添加项目成员
                        - paragraph [ref=f3e322]: 在立项获批后把指定成员加入新项目。
                      - cell "当前：只读（默认）" [ref=f3e323]
                      - cell "1" [ref=f3e325]
                      - cell [ref=f3e326]:
                        - generic [ref=f3e327]:
                          - button "详情" [ref=f3e328] [cursor=pointer]
                          - button "授予权限" [ref=f3e329] [cursor=pointer]
                    - row [ref=f3e330]:
                      - cell [ref=f3e331]:
                        - paragraph [ref=f3e332]: 在审批中引用项目信息
                        - paragraph [ref=f3e333]: 在计划审批环节读取并引用项目资料，审批结论会被写回运行记录。
                      - cell "当前：只读（默认）" [ref=f3e334]
                      - cell "1" [ref=f3e336]
                      - cell [ref=f3e337]:
                        - generic [ref=f3e338]:
                          - button "详情" [ref=f3e339] [cursor=pointer]
                          - button "授予权限" [ref=f3e340] [cursor=pointer]
                    - row [ref=f3e341]:
                      - cell [ref=f3e342]:
                        - paragraph [ref=f3e343]: 创建或更新项目
                        - paragraph [ref=f3e344]: 在立项获批后创建项目，或把已有项目挂接到这次立项。
                      - cell "当前：只读（默认）" [ref=f3e345]
                      - cell "1" [ref=f3e347]
                      - cell [ref=f3e348]:
                        - generic [ref=f3e349]:
                          - button "详情" [ref=f3e350] [cursor=pointer]
                          - button "授予权限" [ref=f3e351] [cursor=pointer]
                    - row [ref=f3e352]:
                      - cell [ref=f3e353]:
                        - paragraph [ref=f3e354]: 在审批中引用团队名单
                        - paragraph [ref=f3e355]: 在估算审批环节读取团队成员名单，审批结论会被写回运行记录。
                      - cell "当前：只读（默认）" [ref=f3e356]
                      - cell "1" [ref=f3e358]
                      - cell [ref=f3e359]:
                        - generic [ref=f3e360]:
                          - button "详情" [ref=f3e361] [cursor=pointer]
                          - button "授予权限" [ref=f3e362] [cursor=pointer]
                    - row [ref=f3e363]:
                      - cell [ref=f3e364]:
                        - paragraph [ref=f3e365]: 更新工单
                        - paragraph [ref=f3e366]: 回写工单的分诊结果、状态，或在同一工单线程里回复（对外回复仍需人工批准）。
                      - cell "当前：只读（默认）" [ref=f3e367]
                      - cell "1" [ref=f3e369]
                      - cell [ref=f3e370]:
                        - generic [ref=f3e371]:
                          - button "详情" [ref=f3e372] [cursor=pointer]
                          - button "授予权限" [ref=f3e373] [cursor=pointer]
                    - row [ref=f3e374]:
                      - cell [ref=f3e375]:
                        - paragraph [ref=f3e376]: 在缺陷追踪器里升级问题
                        - paragraph [ref=f3e377]: 经人工批准后，把问题升级到外部缺陷追踪器并建立关联。
                      - cell "当前：只读（默认）" [ref=f3e378]
                      - cell "1" [ref=f3e380]
                      - cell [ref=f3e381]:
                        - generic [ref=f3e382]:
                          - button "详情" [ref=f3e383] [cursor=pointer]
                          - button "授予权限" [ref=f3e384] [cursor=pointer]
                    - row [ref=f3e385]:
                      - cell [ref=f3e386]:
                        - paragraph [ref=f3e387]: 写入实验记录
                        - paragraph [ref=f3e388]: 登记实验预注册与上线确认等过程记录。
                      - cell "当前：只读（默认）" [ref=f3e389]
                      - cell "1" [ref=f3e391]
                      - cell [ref=f3e392]:
                        - generic [ref=f3e393]:
                          - button "详情" [ref=f3e394] [cursor=pointer]
                          - button "授予权限" [ref=f3e395] [cursor=pointer]
                    - row [ref=f3e396]:
                      - cell [ref=f3e397]:
                        - paragraph [ref=f3e398]: 发布到受控文档库
                        - paragraph [ref=f3e399]: 把经批准的流程或制度文档发布到受控文档库。
                      - cell "当前：只读（默认）" [ref=f3e400]
                      - cell "0" [ref=f3e402]
                      - cell [ref=f3e403]:
                        - generic [ref=f3e404]:
                          - button "详情" [ref=f3e405] [cursor=pointer]
                          - button "授予权限" [ref=f3e406] [cursor=pointer]
            - region [ref=f3e407]:
              - heading "变更记录" [level=2] [ref=f3e413]
              - table [ref=f3e415]:
                - rowgroup [ref=f3e416]:
                  - row [ref=f3e417]:
                    - columnheader "时间" [ref=f3e418]
                    - columnheader "操作人" [ref=f3e419]
                    - columnheader "能力" [ref=f3e420]
                    - columnheader "变更" [ref=f3e421]
                - rowgroup [ref=f3e422]:
                  - row [ref=f3e423]:
                    - cell "2026/11/28 16:05" [ref=f3e424]
                    - cell "Fullstack E2E admin（我）" [ref=f3e425]
                    - cell "保存产出文档" [ref=f3e426]
                    - cell "授予 只读（默认） → 可写入" [ref=f3e427]:
                      - generic [ref=f3e428]: 授予
                      - generic [ref=f3e429]: 只读（默认） → 可写入
```

# Test source

```ts
  1   | /** W001 technical slice: real role/UI/API/PG/Skill runner, synthetic model only.
  2   |  * Official candidate Skills remain pending. No distribution approval or external send. */
  3   | import { expect, test, type Page } from "@playwright/test";
  4   | import { createRequire } from "node:module";
  5   | import { resolve } from "node:path";
  6   | import { createHash } from "node:crypto";
  7   | import { agentRole, workflowRuntime, workContent } from "@repo/contracts";
  8   | import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
  9   | import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";
  10  | const C = workflowRuntime.workflowRuntime;
  11  | const KEY = "research-to-brief";
  12  | const QUESTION = "请仅分析合成 Atlas 的首次导入反馈，不查询外部资料。";
  13  | const fill = (path: string, values: Record<string,string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(values[key]!));
  14  | async function login(page: Page, email: string, password: string) {
  15  |   await page.goto("/login"); await page.getByTestId("login-email").fill(email);
  16  |   await page.getByTestId("login-password").fill(password); await page.getByTestId("login-submit").click();
  17  |   await expect(page).toHaveURL(/\/home$/);
  18  | }
  19  | async function approve(page: Page, instanceId: string, stageId: string) {
  20  |   // Read the current authoritative gate; the UI confirms this same identity.
  21  |   const before = C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, {instanceId})));
  22  |   expect(before.openGate?.stageId).toBe(stageId); expect(before.openGate?.viewerCanDecide).toBe(true);
  23  |   const drawer = page.getByTestId("workflow-approval-drawer");
  24  |   await expect(drawer).toHaveAttribute("data-gate-id", before.openGate!.gateId);
  25  |   await drawer.getByTestId("workflow-approve").click();
  26  |   await expect(drawer.getByTestId("workflow-approve-confirm-text")).toBeVisible();
  27  |   const path = fill(C.approveGate.path, {instanceId, gateId:before.openGate!.gateId});
  28  |   const observed = page.waitForResponse(r => r.request().method()==="POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
  29  |   await drawer.getByTestId("workflow-approve-confirm").click();
  30  |   const response = await observed; expect(response.ok()).toBe(true);
  31  |   return C.approveGate.out.parse(await response.json()).gate;
  32  | }
  33  | test.setTimeout(600_000);
  34  | test("D002 W001 v3: pinned Skill stages, independent review, saved brief and refresh; distribution held", async ({page, browser}, info) => {
  35  |   await prepareOfficialWorkflowAdmin(page, info);
  36  |   await page.goto("/org-admin/workflow-grants");
  37  |   await page.getByTestId("workflow-grants-tab-capability").click();
  38  |   const grant = page.getByTestId("workflow-grant-row-artifact.write");
  39  |   await grant.getByTestId("workflow-grant-edit").click();
  40  |   await page.getByTestId("workflow-grant-level-write").check();
  41  |   await page.getByTestId("workflow-grant-confirm").click();
  42  |   await expect(page.getByTestId("workflow-grant-dialog")).not.toBeVisible();
  43  |   const context = await browser.newContext({baseURL:info.project.use.baseURL});
  44  |   const member = await context.newPage();
  45  |   try {
  46  |     await login(member, FULLSTACK_E2E.memberEmail, FULLSTACK_E2E.memberPassword);
  47  |     await member.goto("/agent");
  48  |     const directory = agentRole.operations.listAgentDirectory.out.parse(await readApi(member,agentRole.operations.listAgentDirectory.path));
  49  |     const role = directory.items.find(r => r.avatar?.key === "dh-02-research-knowledge-analyst"); expect(role).toBeDefined();
  50  |     const profilePath = fill(agentRole.operations.getAgentDirectoryProfile.path,{agentId:role!.agentId});
  51  |     const profile = agentRole.operations.getAgentDirectoryProfile.out.parse(await readApi(member,profilePath));
  52  |     expect(profile.pinnedSkillVersionIds).toEqual([]);
  53  |     const scope = profile as typeof profile & {pendingSkillBindings:{stableId:string;versionId?:string;contentDigest:string}[]};
  54  |     expect(scope.pendingSkillBindings).toHaveLength(10);
  55  |     await member.getByTestId(`agent-card-${role!.agentId}`).click();
  56  |     await member.getByTestId("agent-card-details").getByTestId("agent-card-view-detail").click();
  57  |     await expect(member.getByTestId("agent-detail-name")).toContainText("研究与知识分析师");
  58  |     await member.getByTestId("workflow-run-entry").click();
  59  |     await member.getByTestId(`workflow-run-start-${KEY}`).click();
  60  |     const form=member.getByTestId(`workflow-run-form-${KEY}`); await expect(form).toBeVisible();
  61  |     await form.getByTestId("workflow-run-input-question").fill(QUESTION);
  62  |     await shot(member,info,"r2-01-D002-question-form");
  63  |     const started=member.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===`/__fullstack_api${fill(C.startInstance.path,{key:KEY})}`);
  64  |     await form.getByTestId("workflow-run-form-submit").click();
  65  |     const response=await started; expect(response.status()).toBe(201);
  66  |     expect(C.startInstance.in.parse(response.request().postDataJSON())).toMatchObject({version:3,agentId:role!.agentId,input:{question:QUESTION}});
  67  |     await member.waitForURL(url=>/^\/workflows\/runs\/[^/]+$/.test(url.pathname));
  68  |     const instanceId=new URL(member.url()).pathname.split("/").at(-1)!;
  69  |     const projection=()=>readApi(member,fill(C.getInstance.path,{instanceId})).then(x=>C.getInstance.out.parse(x));
  70  |     await expect.poll(async()=>(await projection()).openGate?.stageId).toBe("scope");
  71  |     expect((await approve(member,instanceId,"scope")).decidedBy).toBe(FULLSTACK_E2E.memberUserId);
> 72  |     await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("review_brief");
      |                                                                                          ^ Error: expect(received).toBe(expected) // Object.is equality
  73  |     const pending=await projection(); expect(pending.openGate?.viewerCanDecide).toBe(false);
  74  |     expect(pending.stages.filter(s=>s.status==="succeeded").map(s=>s.stageId)).toEqual(["scope","search","synthesize","audit","risk","draft","citation_check"]);
  75  |     await shot(member,info,"r2-02-independent-review-required");
  76  |     await page.goto(`/workflows/runs/${instanceId}`);
  77  |     await expect.poll(async()=>C.getInstance.out.parse(await readApi(page,fill(C.getInstance.path,{instanceId}))).openGate?.viewerCanDecide).toBe(true);
  78  |     const review=await approve(page,instanceId,"review_brief"); expect(review.decidedBy).toBe(FULLSTACK_E2E.adminUserId);
  79  |     await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("distribute");
  80  |     const held=await projection(); expect(held.status).toBe("awaiting_gate_decision");
  81  |     const effect=held.effects.find(e=>e.stageId==="publish"); expect(effect).toMatchObject({capabilityCategory:"artifact.write",status:"finalized"});
  82  |     expect(held.effects).toHaveLength(1);
  83  |     const require=createRequire(resolve(process.cwd(),"../api/package.json"));
  84  |     const {Client}=require("pg");
  85  |     expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);
  86  |     expect(process.env.PGHOST).toBe("127.0.0.1");
  87  |     const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,
  88  |       user:process.env.MIGRATION_DB_USER ?? "postgres",password:process.env.MIGRATION_DB_PASSWORD ?? "postgres_dev"});
  89  |     await db.connect();
  90  |     let persisted: unknown;
  91  |     try {
  92  |       // Read-only evidence from this test's isolated database. No catalog promotion.
  93  |       const rows=await db.query("SELECT content FROM workflow_stage_outputs WHERE instance_id=$1 AND stage_id='publish'",[instanceId]);
  94  |       const artifact=rows.rows[0].content.output.artifact;
  95  |       const version=await db.query("SELECT id,artifact_id,content_hash,creator_kind,agent_run_id FROM artifact_versions WHERE id=$1",[artifact.versionId]);
  96  |       expect(version.rows[0]).toMatchObject({id:artifact.versionId,artifact_id:artifact.artifactId,content_hash:artifact.contentHash,creator_kind:"user",agent_run_id:null});
  97  |       const methods=await db.query("SELECT e.stable_id,v.id,v.semantic_label,f.content FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id JOIN skill_version_files f ON f.org_id=v.org_id AND f.version_id=v.id WHERE e.org_id=$1 AND e.stable_id=ANY($2) AND v.semantic_label=$3 AND f.path=$4",[held.orgId,["S003","S063","S171","S010","S020"],"1.0.0","SKILL.md"]);
  98  |       expect(new Set(methods.rows.map((r: {stable_id:string})=>r.stable_id)).size).toBe(5);
  99  |       const pinnedMethods=methods.rows.map((r: {stable_id:string;id:string;semantic_label:string;content:Buffer})=>({stableId:r.stable_id,versionId:r.id,semanticVersion:r.semantic_label,sha256:createHash("sha256").update(r.content).digest("hex")}));
  100 |       const candidate=await db.query("SELECT e.stable_id,e.channel,v.id,v.semantic_label,v.content_digest,g.status AS gate_status FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id LEFT JOIN skill_gate_records g ON g.org_id=v.org_id AND g.skill_id=v.skill_id AND g.skill_version_id=v.id WHERE e.org_id=$1 AND e.stable_id=$2 AND v.semantic_label=$3",[held.orgId,"S169","1.0.0"]);
  101 |       expect(candidate.rows[0]).toMatchObject({stable_id:"S169",channel:"candidate",semantic_label:"1.0.0"});
  102 |       persisted={stageOutput:rows.rows[0],version:version.rows[0],pinnedMethods,candidateVerification:candidate.rows};
  103 |     } finally {await db.end();}
  104 |     const outputPath=fill(workContent.operations.getInstanceOutput.path,{instanceId});
  105 |     const output=workContent.operations.getInstanceOutput.out.parse(await readApi(member,outputPath));
  106 |     expect(output.outcome).toBe("with_holds");
  107 |     expect(output.file?.markdown).toContain("合成 Atlas");
  108 |     expect(output.output).toMatchObject({kind:"research_brief",claims:[{evidenceRefs:["synthetic:cloud-r2-atlas"]}]});
  109 |     await member.getByTestId("workflow-stage-publish").locator('a[data-testid^="workflow-output-"]').click();
  110 |     await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
  111 |     await expect(member.getByTestId("workflow-saved-file")).toHaveAttribute("data-version-id",output.file!.versionId);
  112 |     await shot(member,info,"r2-03-persisted-brief");
  113 |     await member.reload({waitUntil:"domcontentloaded"});
  114 |     await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
  115 |     expect(await readApi(member,outputPath)).toEqual(output);
  116 |     expect((await projection()).effects).toEqual(held.effects);
  117 |     expect((await projection()).openGate?.gateId).toBe(held.openGate!.gateId);
  118 |     await shot(member,info,"r2-04-brief-after-reload");
  119 |     const afterProfile=agentRole.operations.getAgentDirectoryProfile.out.parse(await readApi(member,profilePath));
  120 |     expect(afterProfile.pinnedSkillVersionIds).toEqual([]);
  121 |     expect((afterProfile as typeof scope).pendingSkillBindings).toEqual(scope.pendingSkillBindings);
  122 |     await info.attach("r2-research-evidence",{contentType:"application/json",body:Buffer.from(JSON.stringify({
  123 |       instanceId,role,profile,review,held,output,persisted,question:QUESTION,
  124 |       boundary:{real:"browser/API/PG/role/Skill runner/pinned instructions/materialization",controlled:"W001-only synthetic model outputs and search materials; no external or knowledge lookup",officialSkillPromotion:false,distribution:"held, not approved or executed",realModelQuality:"NOT_VERIFIED"},
  125 |     },null,2))});
  126 |   } finally {await context.close();}
  127 | });
  128 |
```
