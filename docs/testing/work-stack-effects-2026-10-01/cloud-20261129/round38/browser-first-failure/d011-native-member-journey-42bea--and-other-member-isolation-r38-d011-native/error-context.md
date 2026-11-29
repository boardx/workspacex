# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: d011-native-member-journey.spec.ts >> D011 funded ordinary member W029: existing initiator gates, immutable PRD, method coordinates and other-member isolation
- Location: e2e/d011-native-member-journey.spec.ts:18:5

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 2
Received: 4
```

# Page snapshot

```yaml
- generic [ref=f3e1]:
  - alert [ref=f3e2]
  - generic [ref=f3e3]:
    - link "跳到主要内容" [ref=f3e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f3e6]:
      - button "组织菜单，当前：org org-fullstack-xn-6b891ddd-75d42a844359" [ref=f3e8] [cursor=pointer]:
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
          - button "任务提醒，1 条未读" [ref=f3e80] [cursor=pointer]:
            - generic [ref=f3e81]: "1"
          - generic [ref=f3e86]: 1 条未读
        - button "提交反馈" [ref=f3e87] [cursor=pointer]
        - button "个人菜单" [ref=f3e90] [cursor=pointer]:
          - generic [ref=f3e91]: F
    - generic [ref=f3e93]:
      - complementary [ref=f3e94]:
        - separator "调整左栏宽度" [ref=f3e95]
        - button "收起左栏" [ref=f3e97] [cursor=pointer]: ‹
        - navigation "组织后台模块" [ref=f3e98]:
          - generic [ref=f3e99]:
            - generic [ref=f3e100]: 组织后台
            - generic [ref=f3e101]: 当前组织的总览、成员配额与本地组织
          - generic [ref=f3e102]:
            - generic [ref=f3e103]: 组织
            - link "总览 总览 计数暂不可用" [ref=f3e104] [cursor=pointer]:
              - /url: /admin
              - generic [ref=f3e110]: 总览
              - generic "总览 计数暂不可用" [ref=f3e111]: —
            - link "Agent 目录 Agent 目录 计数暂不可用" [ref=f3e112] [cursor=pointer]:
              - /url: /org-admin/agent
              - generic [ref=f3e116]: Agent 目录
              - generic "Agent 目录 计数暂不可用" [ref=f3e117]: —
            - link "Skill 目录 Skill 目录 计数暂不可用" [ref=f3e118] [cursor=pointer]:
              - /url: /org-admin/skill
              - generic [ref=f3e129]: Skill 目录
              - generic "Skill 目录 计数暂不可用" [ref=f3e130]: —
            - link "成员 成员 计数暂不可用" [ref=f3e131] [cursor=pointer]:
              - /url: /org-admin/members
              - generic [ref=f3e144]: 成员
              - generic "成员 计数暂不可用" [ref=f3e145]: —
            - link "邀请 邀请 计数暂不可用" [ref=f3e146] [cursor=pointer]:
              - /url: /org-admin/invites
              - generic [ref=f3e150]: 邀请
              - generic "邀请 计数暂不可用" [ref=f3e151]: —
            - link "组织资料 组织资料 计数暂不可用" [ref=f3e152] [cursor=pointer]:
              - /url: /org-admin/profile
              - generic [ref=f3e156]: 组织资料
              - generic "组织资料 计数暂不可用" [ref=f3e157]: —
            - link "首页配置 首页配置 计数暂不可用" [ref=f3e158] [cursor=pointer]:
              - /url: /org-admin/home-config
              - generic [ref=f3e162]: 首页配置
              - generic "首页配置 计数暂不可用" [ref=f3e163]: —
            - link "工作流权限 工作流权限 计数暂不可用" [ref=f3e164] [cursor=pointer]:
              - /url: /org-admin/workflow-grants
              - generic [ref=f3e168]: 工作流权限
              - generic "工作流权限 计数暂不可用" [ref=f3e169]: —
            - link "成员配额 成员配额 计数暂不可用" [ref=f3e170] [cursor=pointer]:
              - /url: /admin/members
              - generic [ref=f3e176]: 成员配额
              - generic "成员配额 计数暂不可用" [ref=f3e177]: —
            - link "我的本地 我的本地 计数暂不可用" [ref=f3e178] [cursor=pointer]:
              - /url: /admin/local
              - generic [ref=f3e182]: 我的本地
              - generic "我的本地 计数暂不可用" [ref=f3e183]: —
      - main [ref=f3e184]:
        - generic [ref=f3e185]:
          - generic [ref=f3e192]:
            - heading "工作流权限" [level=1] [ref=f3e193]
            - generic [ref=f3e194]: 内置工作流默认只能查看数据。保存文档、发送通知、更新看板这类会改动组织数据的步骤，需要你在这里授权后才会执行；未授权时，工作流会停在对应步骤并提示成员联系管理员。
          - generic [ref=f3e196]:
            - generic [ref=f3e197]:
              - generic [ref=f3e198]:
                - generic [ref=f3e199]: 能力
                - generic [ref=f3e201]: "16"
              - generic [ref=f3e202]:
                - generic [ref=f3e203]: 工作流
                - generic [ref=f3e205]: "14"
              - generic [ref=f3e206]:
                - generic [ref=f3e207]: 会在中途暂停
                - generic [ref=f3e209]: "12"
            - generic [ref=f3e213]:
              - paragraph [ref=f3e214]: 14 个内置工作流中，有 12 个会因权限不足在中途暂停
              - paragraph [ref=f3e215]: 授权按能力生效：给一项能力授权，本组织所有用到它的工作流都会同时获得。
            - tablist "查看方式" [ref=f3e216]:
              - tab "按能力" [active] [selected] [ref=f3e217] [cursor=pointer]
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
                        - paragraph [ref=f3e233]: 更新任务看板
                        - paragraph [ref=f3e234]: 在项目看板上创建或更新任务卡片（如把会议行动项落成任务）。
                      - cell "当前：只读（默认）" [ref=f3e235]
                      - cell "6" [ref=f3e237]
                      - cell [ref=f3e238]:
                        - generic [ref=f3e239]:
                          - button "详情" [ref=f3e240] [cursor=pointer]
                          - button "授予权限" [ref=f3e241] [cursor=pointer]
                    - row [ref=f3e242]:
                      - cell [ref=f3e243]:
                        - paragraph [ref=f3e244]: 发送邮件
                        - paragraph [ref=f3e245]: 把工作流生成的内容通过邮件发送给指定收件人。
                      - cell "当前：只读（默认）" [ref=f3e246]
                      - cell "2" [ref=f3e248]
                      - cell [ref=f3e249]:
                        - generic [ref=f3e250]:
                          - button "详情" [ref=f3e251] [cursor=pointer]
                          - button "授予权限" [ref=f3e252] [cursor=pointer]
                    - row [ref=f3e253]:
                      - cell [ref=f3e254]:
                        - paragraph [ref=f3e255]: 保存产出文档
                        - paragraph [ref=f3e256]: 把工作流生成的文档（如 PRD、调研报告、计划）保存到本组织的文件库，或更新已有版本。
                      - cell "当前：可写入" [ref=f3e257]
                      - cell "14" [ref=f3e259]
                      - cell [ref=f3e260]:
                        - generic [ref=f3e261]:
                          - button "详情" [ref=f3e262] [cursor=pointer]
                          - button "调整权限" [ref=f3e263] [cursor=pointer]
                    - row [ref=f3e264]:
                      - cell [ref=f3e265]:
                        - paragraph [ref=f3e266]: 发送站内通知
                        - paragraph [ref=f3e267]: 在工作流完成或需要协作时，给相关成员发送站内通知。
                      - cell "当前：可写入" [ref=f3e268]
                      - cell "12" [ref=f3e270]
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
                    - cell "2026/11/29 21:37" [ref=f3e424]
                    - cell "Fullstack E2E admin（我）" [ref=f3e425]
                    - cell "发送站内通知" [ref=f3e426]
                    - cell "授予 只读（默认） → 可写入" [ref=f3e427]:
                      - generic [ref=f3e428]: 授予
                      - generic [ref=f3e429]: 只读（默认） → 可写入
                  - row [ref=f3e430]:
                    - cell "2026/11/29 21:37" [ref=f3e431]
                    - cell "Fullstack E2E admin（我）" [ref=f3e432]
                    - cell "保存产出文档" [ref=f3e433]
                    - cell "授予 只读（默认） → 可写入" [ref=f3e434]:
                      - generic [ref=f3e435]: 授予
                      - generic [ref=f3e436]: 只读（默认） → 可写入
```

# Test source

```ts
  1   | import {createRequire} from 'node:module';
  2   | import {resolve} from 'node:path';
  3   | /** W029 business-input browser acceptance; loopback model quality remains unverified. */
  4   | import { expect, test } from "@playwright/test";
  5   | import { readFile } from "node:fs/promises";
  6   | import { agentRole, workContent, workflowCapabilityGrants, workflowRuntime } from "@repo/contracts";
  7   | import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
  8   | import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";
  9   | 
  10  | const C = workflowRuntime.workflowRuntime;
  11  | const KEY = "problem-to-prd";
  12  | const RAW_INPUT = "合成 Cedar 访谈观察：12条团队反馈中8条提到评审交接反复返工。请框定共同问题、保留假设及低成本实验验收条件，仅用这些合成声明，不访问外部资料。";
  13  | const GATES = ["frame_gate", "target_gate", "solution_gate", "prd_gate"] as const;
  14  | const fill = (path: string, params: Record<string, string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(params[key]!));
  15  | test.use({ trace: "on", screenshot: "on" });
  16  | test.setTimeout(600_000);
  17  | 
  18  | test("D011 funded ordinary member W029: existing initiator gates, immutable PRD, method coordinates and other-member isolation", async ({ page, browser }, info) => {
  19  |   await info.attach("verification-boundary", { body: Buffer.from(JSON.stringify({
  20  |     browserApiDatabase: "real", upstream: "existing fullstack loopback", realModelQuality: "BLOCKED: model credentials absent",
  21  |     triggerSchema: "v2 required rawInput", inputEvidence: "Real UI and observed POST; frozen database/stage input is covered separately by API integration tests",
  22  |     scope: "business input submission, workflow/grant/approval/output persistence; sales/CRM excluded",
  23  |   }, null, 2)), contentType: "application/json" });
  24  |   await prepareOfficialWorkflowAdmin(page, info);
  25  |   await test.step("administrator grants artifact.write and notify.inapp in the real settings UI", async () => {
  26  |     await page.goto("/org-admin/workflow-grants");
  27  |     await page.getByTestId("workflow-grants-tab-capability").click();
  28  |     for (const category of ["artifact.write", "notify.inapp"]) {
  29  |       const current = workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.out.parse(
  30  |         await readApi(page, workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.path),
  31  |       ).grants.find(g => g.capabilityCategory === category);
  32  |       const row = page.getByTestId(`workflow-grant-row-${category}`);
  33  |       await expect(row).toBeVisible();
  34  |       if (!current?.authorized || current.sideEffectCap !== "write") {
  35  |         await row.getByTestId("workflow-grant-edit").click();
  36  |         await page.getByTestId("workflow-grant-level-write").check();
  37  |         const path = fill(workflowCapabilityGrants.operations.setWorkflowCapabilityGrant.path, { capabilityCategory: category });
  38  |         const response = page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
  39  |         await page.getByTestId("workflow-grant-confirm").click();
  40  |         expect((await response).ok()).toBe(true);
  41  |         await expect(page.getByTestId("workflow-grant-dialog")).not.toBeVisible();
  42  |       }
  43  |       const saved = workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.out.parse(
  44  |         await readApi(page, workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.path),
  45  |       ).grants.find(g => g.capabilityCategory === category);
  46  |       expect(saved).toMatchObject({ authorized: true, sideEffectCap: "write" });
  47  |       await shot(page, info, `03-grant-${category.replaceAll(".", "-")}`);
  48  |     }
  49  |   });
  50  |   const memberContext=await browser.newContext({baseURL:info.project.use.baseURL});
  51  |   try{
  52  |   page=await memberContext.newPage();
  53  |   await page.goto('/login');await page.getByTestId('login-email').fill(FULLSTACK_E2E.guidedResearchEmail);await page.getByTestId('login-password').fill(FULLSTACK_E2E.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
  54  |   const directory = agentRole.operations.listAgentDirectory.out.parse(await readApi(page, agentRole.operations.listAgentDirectory.path)).items;
  55  |   const pm = directory.find(c => c.avatar?.key === "dh-11-design-thinking-expert" && c.catalogSource === "official");
  56  |   expect(pm).toBeDefined();
  57  |   const runnable = C.listRunnableWorkflows.out.parse(await readApi(page, fill(C.listRunnableWorkflows.path, { agentId: pm!.agentId })));
  58  |   const definition = runnable.items.find(w => w.key === KEY);
  59  |   expect(definition, "W029 must really be published for this pinned official role").toBeDefined();
> 60  |   expect(definition!.version).toBe(2);
      |                               ^ Error: expect(received).toBe(expected) // Object.is equality
  61  |   expect(definition!.inputSchema.required).toContain("rawInput");
  62  |   expect(definition!.inputSchema.properties).toMatchObject({ rawInput: { type: "string", minLength: 1, maxLength: 2000 } });
  63  |   let instanceId = "";
  64  |   await test.step("AgentDetail WorkflowRunEntry submits a real product problem to W029 v2", async () => {
  65  |     await page.goto('/agent');await page.getByTestId(`agent-card-${pm!.agentId}`).click();await page.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();
  66  |     await expect(page.getByTestId("agent-detail-workflows")).toBeVisible();
  67  |     await page.getByTestId("workflow-run-entry").click();
  68  |     await expect(page.getByTestId(`workflow-run-start-${KEY}`)).toBeVisible();
  69  |     await shot(page, info, "04-direct-role-workflow-picker");
  70  |     await page.getByTestId(`workflow-run-start-${KEY}`).click();
  71  |     const form = page.getByTestId(`workflow-run-form-${KEY}`);
  72  |     await expect(form).toBeVisible();
  73  |     await form.getByTestId("workflow-run-input-rawInput").fill(RAW_INPUT);
  74  |     await shot(page, info, "04-product-problem-entered");
  75  |     const path = fill(C.startInstance.path, { key: KEY });
  76  |     const observed = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
  77  |     await form.getByTestId("workflow-run-form-submit").click();
  78  |     const response = await observed;
  79  |     expect(response.status()).toBe(201);
  80  |     const input = C.startInstance.in.parse(response.request().postDataJSON());
  81  |     expect(input).toMatchObject({ key: KEY, agentId: pm!.agentId, version: 2, input: { rawInput: RAW_INPUT } });
  82  |     expect(input.input).toEqual({ rawInput: RAW_INPUT });
  83  |     // The production entry hard-navigates after parsing its start receipt.
  84  |     // Chromium can discard that old document's response body on navigation;
  85  |     // read the actual destination and verify it through the authoritative API.
  86  |     await page.waitForURL(url => /^\/workflows\/runs\/[^/]+$/.test(url.pathname));
  87  |     instanceId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);
  88  |     expect(C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, { instanceId }))))
  89  |       .toMatchObject({ instanceId, agentId: pm!.agentId, agentVersionId: pm!.versionId });
  90  |     await info.attach("business-input-submission", { body: Buffer.from(JSON.stringify({ definitionVersion: definition!.version,
  91  |       inputSchema: definition!.inputSchema, actualSubmittedInput: input.input, status: "PASS: actual browser POST accepted the exact authored input",
  92  |       stageInputEvidence: "Separate real PostgreSQL/API integration test; instance projection does not expose private trigger input" }, null, 2)), contentType: "application/json" });
  93  |     await expect(page).toHaveURL(new RegExp(`/workflows/runs/${instanceId}$`));
  94  |     await shot(page, info, "05-w029-started");
  95  |   });
  96  |   const projection = async () => C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, { instanceId })));
  97  |   let approvedContent:ReturnType<typeof workContent.PrdApprovalSnapshot.parse>|null=null;
  98  |   const approved: { gateId: string; stageId: string; decidedBy: string | null }[] = [];
  99  |   for (const [index, stageId] of GATES.entries()) {
  100 |     await test.step(`${stageId}: user approves and confirms the real gate`, async () => {
  101 |       await expect.poll(async () => (await projection()).openGate?.stageId, { timeout: 120_000 }).toBe(stageId);
  102 |       const before = await projection();
  103 |       expect(before).toMatchObject({ status: "awaiting_gate_decision", agentId: pm!.agentId, agentVersionId: pm!.versionId });
  104 |       const gate = before.openGate!;
  105 |       expect(gate.viewerCanDecide).toBe(true);
  106 |       if(stageId==="prd_gate"){
  107 |         approvedContent=workContent.PrdApprovalSnapshot.parse(gate.effectPreview.payloadPreview.contentApproval);
  108 |         expect(approvedContent.sources.find(s=>s.stageId==='revise')?.pinnedSkills).toEqual([{stableId:'S067',version:'1.0.0'}]);
  109 |         expect(String(gate.effectPreview.payloadPreview.body)).toContain('合成修订标记');
  110 |         await page.reload();
  111 |         expect((await projection()).openGate?.effectPreview).toEqual(gate.effectPreview);
  112 |       }
  113 |       const drawer = page.getByTestId("workflow-approval-drawer");
  114 |       await expect(drawer).toHaveAttribute("data-gate-id", gate.gateId);
  115 |       if(stageId==='prd_gate'){
  116 |         const preview=drawer.getByTestId('workflow-approval-preview');
  117 |         await expect(preview).toContainText('合成修订标记');
  118 |         await preview.scrollIntoViewIfNeeded();
  119 |         await shot(page,info,'R23-G4-visible-revised-content');
  120 |         const details=drawer.getByTestId('workflow-approval-tech-details');await details.locator('summary').click();
  121 |         await expect(drawer.getByTestId('workflow-approval-preview-raw')).toContainText(approvedContent!.contentHash);
  122 |         await drawer.getByTestId('workflow-approval-preview-raw').scrollIntoViewIfNeeded();await shot(page,info,'R23-G4-visible-binding');
  123 |       }
  124 | 
  125 |       await shot(page, info, `06-${index + 1}-${stageId}-pending`);
  126 |       await drawer.getByTestId("workflow-approve").click();
  127 |       await expect(drawer.getByTestId("workflow-approve-confirm-text")).toBeVisible();
  128 |       await shot(page, info, `06-${index + 1}-${stageId}-confirm`);
  129 |       const path = fill(C.approveGate.path, { instanceId, gateId: gate.gateId });
  130 |       const observed = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
  131 |       await drawer.getByTestId("workflow-approve-confirm").click();
  132 |       const response = await observed;
  133 |       expect(response.ok()).toBe(true);
  134 |       const receipt = C.approveGate.out.parse(await response.json());
  135 |       expect(receipt.gate).toMatchObject({ gateId: gate.gateId, stageId, decision: "approved", decidedBy: FULLSTACK_E2E.guidedResearchUserId });
  136 |       approved.push({ gateId: receipt.gate.gateId, stageId, decidedBy: receipt.gate.decidedBy });
  137 |       await expect.poll(async () => (await projection()).stages.find(s => s.stageId === stageId)?.status, { timeout: 120_000 }).toBe("succeeded");
  138 |     });
  139 |   }
  140 |   await test.step("finished run exposes the persisted PRD; reloading preserves the same output", async () => {
  141 |     await expect.poll(async () => (await projection()).status, { timeout: 120_000 }).toBe("succeeded");
  142 |     await expect(page.getByTestId("workflow-run-panel")).toHaveAttribute("data-status", "succeeded");
  143 |     const finished = await projection();
  144 |     expect(finished.stages.every(s => s.status === "succeeded")).toBe(true);
  145 |     for (const [stageId, category] of [["persist", "artifact.write"], ["notify", "notify.inapp"]]) {
  146 |       expect(finished.effects.filter(e => e.stageId === stageId && e.capabilityCategory === category)).toHaveLength(1);
  147 |       expect(finished.effects.find(e => e.stageId === stageId)?.status).toBe("finalized");
  148 |     }
  149 |     const approvals = C.listMyApprovals.out.parse(await readApi(page, `${C.listMyApprovals.path}?includeDecided=true`)).items.filter(a => a.instanceId === instanceId);
  150 |     expect(approvals).toHaveLength(4);
  151 |     expect(approvals.every(a => a.gate.decision === "approved")).toBe(true);
  152 |     const path = fill(workContent.operations.getInstanceOutput.path, { instanceId });
  153 |     const output = workContent.operations.getInstanceOutput.out.parse(await readApi(page, path));
  154 |     expect(output).toMatchObject({ instanceId, outcome: "complete", output: { kind: "prd" } });
  155 |     await shot(page, info, "07-w029-succeeded");
  156 |     await page.getByTestId("workflow-stage-persist").locator('a[data-testid^="workflow-output-"]').click();
  157 |     await expect(page.getByTestId("workflow-output-prd")).toBeVisible();
  158 |     await expect(page.getByTestId("workflow-prd-approval-binding")).toHaveAttribute("data-status","approved_current");
  159 |     expect(output.file?.markdown).toContain("## 需求");
  160 |     expect(workContent.PrdArtifact.parse(output.output).problem.text).toBe(RAW_INPUT);
```