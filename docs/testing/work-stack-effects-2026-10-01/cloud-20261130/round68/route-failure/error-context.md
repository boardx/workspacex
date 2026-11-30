# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: work-stack-board-browser.spec.ts >> ordinary Chat reads the current project's Board task and keeps the answer after reload
- Location: e2e/work-stack-board-browser.spec.ts:14:5

# Error details

```
Error: <!DOCTYPE html><html lang="zh-CN" data-edition="cloud"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/static/css/app/layout.css?v=1796021131525" data-precedence="next_static/css/app/layout.css"/><link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/webpack.js?v=1796021131525"/><script src="/_next/static/chunks/main-app.js?v=1796021131525" async=""></script><script src="/_next/static/chunks/app-pages-internals.js" async=""></script><script src="/_next/static/chunks/app/tasks/page.js" async=""></script><script src="/_next/static/chunks/app/layout.js" async=""></script><script src="/_next/static/chunks/app/error.js" async=""></script><script src="/_next/static/chunks/app/global-error.js" async=""></script><title>工作台</title><meta name="description" content="把一场项目从进场跑到产出——人与 AI 在同一个工作面上"/><link rel="icon" href="/favicon.ico" sizes="any"/><link rel="icon" href="/favicon-16x16.png" sizes="16x16" type="image/png"/><link rel="icon" href="/favicon-32x32.png" sizes="32x32" type="image/png"/><link rel="icon" href="/ms-icon-144x144.png" sizes="144x144" type="image/png"/><link rel="apple-touch-icon" href="/apple-icon.png" sizes="180x180" type="image/png"/><script>(function(){try{var k="wsx.theme";var t=localStorage.getItem(k);if(t!=='dark'&&t!=='light'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();</script><script src="/_next/static/chunks/polyfills.js" noModule=""></script></head><body class="fonts_variables__0Yjn_ font-sans antialiased"><!--$--><!--/$--><div data-testid="session-loading" class="flex h-dvh items-center justify-center bg-background p-6 text-13 text-muted-foreground"><div class="flex flex-col items-center gap-3">正在确认登录状态…</div></div><!--$--><!--/$--><script src="/_next/static/chunks/webpack.js?v=1796021131525" async=""></script><script>(self.__next_f=self.__next_f||[]).push([0]);self.__next_f.push([2,null])</script><script>self.__next_f.push([1,"1:HL[\"/_next/static/css/app/layout.css?v=1796021131525\",\"style\"]\n0:D{\"name\":\"r2\",\"env\":\"Server\"}\n"])</script><script>self.__next_f.push([1,"2:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/app-router.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\n5:I[\"(app-pages-browser)/./components/shell/app-shell.tsx\",[\"app/tasks/page\",\"static/chunks/app/tasks/page.js\"],\"AppShell\"]\n6:I[\"(app-pages-browser)/./components/tasks/today-board-live.tsx\",[\"app/tasks/page\",\"static/chunks/app/tasks/page.js\"],\"TodayBoardLive\"]\n7:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/layout-router.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\n8:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/render-from-template-context.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\na:I[\"(app-pages-browser)/./app/providers.tsx\",[\"app/layout\",\"static/chunks/app/layout.js\"],\"Providers\"]\nb:I[\"(app-pages-browser)/./app/error.tsx\",[\"app/error\",\"static/chunks/app/error.js\"],\"default\"]\nf:I[\"(app-pages-browser)/./app/global-error.tsx\",[\"app/global-error\",\"static/chunks/app/global-error.js\"],\"default\"]\n3:D{\"name\":\"\",\"env\":\"Server\"}\n4:D{\"name\":\"TasksPage\",\"env\":\"Server\"}\n4:[\"$\",\"$L5\",null,{\"previewRole\":\"facilitator\",\"children\":[\"$\",\"$L6\",null,{}]}]\n9:D{\"name\":\"RootLayout\",\"env\":\"Server\"}\nc:D{\"name\":\"NotFound\",\"env\":\"Server\"}\nc:[[\"$\",\"title\",null,{\"children\":\"404: This page could not be found.\"}],[\"$\",\"div\",null,{\"style\":{\"fontFamily\":\"system-ui,\\\"Segoe UI\\\",Roboto,Helvetica,Arial,sans-serif,\\\"Apple Color Emoji\\\",\\\"Segoe UI Emoji\\\"\",\"height\":\"100vh\",\"textAlign\":\"center\",\"display\":\"flex\",\"flexDirection\":\"column\",\"alignItems\":\"center\",\"justifyContent\":\"center\"},\"children\":[\"$\",\"div\",null,{\"children\":[[\"$\","])</script><script>self.__next_f.push([1,"\"style\",null,{\"dangerouslySetInnerHTML\":{\"__html\":\"body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}\"}}],[\"$\",\"h1\",null,{\"className\":\"next-error-h1\",\"style\":{\"display\":\"inline-block\",\"margin\":\"0 20px 0 0\",\"padding\":\"0 23px 0 0\",\"fontSize\":24,\"fontWeight\":500,\"verticalAlign\":\"top\",\"lineHeight\":\"49px\"},\"children\":\"404\"}],[\"$\",\"div\",null,{\"style\":{\"display\":\"inline-block\"},\"children\":[\"$\",\"h2\",null,{\"style\":{\"fontSize\":14,\"fontWeight\":400,\"lineHeight\":\"49px\",\"margin\":0},\"children\":\"This page could not be found.\"}]}]]}]}]]\n9:[\"$\",\"html\",null,{\"lang\":\"zh-CN\",\"data-edition\":\"cloud\",\"suppressHydrationWarning\":true,\"children\":[[\"$\",\"head\",null,{\"children\":[\"$\",\"script\",null,{\"dangerouslySetInnerHTML\":{\"__html\":\"(function(){try{var k=\\\"wsx.theme\\\";var t=localStorage.getItem(k);if(t!=='dark'\u0026\u0026t!=='light'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();\"}}]}],[\"$\",\"body\",null,{\"className\":\"fonts_variables__0Yjn_ font-sans antialiased\",\"children\":[\"$\",\"$La\",null,{\"locale\":\"zh-CN\",\"edition\":\"cloud\",\"cloudUrl\":null,\"children\":[\"$\",\"$L7\",null,{\"parallelRouterKey\":\"children\",\"segmentPath\":[\"children\"],\"error\":\"$b\",\"errorStyles\":[],\"errorScripts\":[],\"template\":[\"$\",\"$L8\",null,{}],\"templateStyles\":\"$undefined\",\"templateScripts\":\"$undefined\",\"notFound\":\"$c\",\"notFoundStyles\":[]}]}]}]]}]\nd:D{\"name\":\"rQ\",\"env\":\"Server\"}\nd:null\ne:D{\"name\":\"\",\"env\":\"Server\"}\n10:[]\n0:[\"$\",\"$L2\",null,{\"buildId\":\"development\",\"assetPrefix\":\"\",\"urlParts\":[\"\",\"tasks\"],\"initialTree\":[\"\",{\"children\":[\"tasks\",{\"children\":[\"__PAGE__\",{}]}]},\"$undefined\",\"$undefined\",true],\"initialSeedData\":[\"\",{\"children\":[\"tasks\",{\"children\":[\"__PAGE__\",{},[[\"$L3\",\"$4\",null],null],null]},[null,[\"$\",\"$L7\",null,{\"parallelRouterKey\":\"children\",\"segmentPath\":[\"children\",\"tasks\",\"children\"],\"error\":\"$undefin"])</script><script>self.__next_f.push([1,"ed\",\"errorStyles\":\"$undefined\",\"errorScripts\":\"$undefined\",\"template\":[\"$\",\"$L8\",null,{}],\"templateStyles\":\"$undefined\",\"templateScripts\":\"$undefined\",\"notFound\":\"$undefined\",\"notFoundStyles\":\"$undefined\"}]],null]},[[[[\"$\",\"link\",\"0\",{\"rel\":\"stylesheet\",\"href\":\"/_next/static/css/app/layout.css?v=1796021131525\",\"precedence\":\"next_static/css/app/layout.css\",\"crossOrigin\":\"$undefined\"}]],\"$9\"],null],null],\"couldBeIntercepted\":false,\"initialHead\":[\"$d\",\"$Le\"],\"globalErrorComponent\":\"$f\",\"missingSlots\":\"$W10\"}]\n"])</script><script>self.__next_f.push([1,"e:[[\"$\",\"meta\",\"0\",{\"name\":\"viewport\",\"content\":\"width=device-width, initial-scale=1\"}],[\"$\",\"meta\",\"1\",{\"charSet\":\"utf-8\"}],[\"$\",\"title\",\"2\",{\"children\":\"工作台\"}],[\"$\",\"meta\",\"3\",{\"name\":\"description\",\"content\":\"把一场项目从进场跑到产出——人与 AI 在同一个工作面上\"}],[\"$\",\"link\",\"4\",{\"rel\":\"icon\",\"href\":\"/favicon.ico\",\"sizes\":\"any\"}],[\"$\",\"link\",\"5\",{\"rel\":\"icon\",\"href\":\"/favicon-16x16.png\",\"sizes\":\"16x16\",\"type\":\"image/png\"}],[\"$\",\"link\",\"6\",{\"rel\":\"icon\",\"href\":\"/favicon-32x32.png\",\"sizes\":\"32x32\",\"type\":\"image/png\"}],[\"$\",\"link\",\"7\",{\"rel\":\"icon\",\"href\":\"/ms-icon-144x144.png\",\"sizes\":\"144x144\",\"type\":\"image/png\"}],[\"$\",\"link\",\"8\",{\"rel\":\"apple-touch-icon\",\"href\":\"/apple-icon.png\",\"sizes\":\"180x180\",\"type\":\"image/png\"}]]\n3:null\n"])</script></body></html>

expect(received).toBe(expected) // Object.is equality

Expected: 201
Received: 200
```

# Page snapshot

```yaml
- generic [active] [ref=f1e1]:
  - alert [ref=f1e2]
  - generic [ref=f1e3]:
    - link "跳到主要内容" [ref=f1e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f1e6]:
      - button "组织菜单，当前：org org-chat-read-e2e" [ref=f1e8] [cursor=pointer]:
        - generic [ref=f1e9]: o
      - generic [ref=f1e10]:
        - generic [ref=f1e11]:
          - link "首页" [ref=f1e12] [cursor=pointer]:
            - /url: /home
          - link "对话" [ref=f1e16] [cursor=pointer]:
            - /url: /chat
        - generic [ref=f1e20]:
          - link "AIDT" [ref=f1e21] [cursor=pointer]:
            - /url: /aidt
          - link "项目" [ref=f1e26] [cursor=pointer]:
            - /url: /projects
        - generic [ref=f1e29]:
          - link "Board" [ref=f1e30] [cursor=pointer]:
            - /url: /studio/board
          - link "研究" [ref=f1e35] [cursor=pointer]:
            - /url: /research
          - link "访谈" [ref=f1e39] [cursor=pointer]:
            - /url: /itv
          - link "录音" [ref=f1e44] [cursor=pointer]:
            - /url: /rec
          - link "问卷" [ref=f1e46] [cursor=pointer]:
            - /url: /studio/survey
          - link "设计" [ref=f1e50] [cursor=pointer]:
            - /url: /studio/design-workbench
          - link "反馈草稿" [ref=f1e58] [cursor=pointer]:
            - /url: /studio/feedback-drafts
        - link "大脑" [ref=f1e62] [cursor=pointer]:
          - /url: /brain
      - generic [ref=f1e73]:
        - generic [ref=f1e74]:
          - button "任务提醒，0 条未读" [ref=f1e75] [cursor=pointer]
          - generic [ref=f1e80]: 0 条未读
        - button "提交反馈" [ref=f1e81] [cursor=pointer]
        - button "个人菜单" [ref=f1e84] [cursor=pointer]:
          - generic [ref=f1e85]: C
    - main [ref=f1e88]:
      - combobox "语言" [ref=f1e90]:
        - option "简体中文" [selected]
        - option "English"
      - generic [ref=f1e91]:
        - region "组织首页横幅" [ref=f1e92]:
          - generic [ref=f1e94]:
            - paragraph [ref=f1e95]: 你好，Chat media credit fixture
            - heading "WorkspaceX" [level=1] [ref=f1e96]
            - paragraph [ref=f1e97]: 让创造更有人性，让协作更有效率
            - paragraph [ref=f1e98]: 在同一个工作面上，和 AI 一起完成一件事。
        - region "快捷入口" [ref=f1e99]:
          - link "聊天 开始一次新的对话" [ref=f1e100] [cursor=pointer]:
            - /url: /chat
            - generic [ref=f1e105]: 聊天
            - generic [ref=f1e108]: 开始一次新的对话
          - link "项目 按项目组织的工作台" [ref=f1e109] [cursor=pointer]:
            - /url: /projects
            - generic [ref=f1e113]: 项目
            - generic [ref=f1e116]: 按项目组织的工作台
          - link "深度研究 多来源调研与报告" [ref=f1e117] [cursor=pointer]:
            - /url: /research
            - generic [ref=f1e122]: 深度研究
            - generic [ref=f1e125]: 多来源调研与报告
          - link "用户访谈 访谈设计、执行与洞察" [ref=f1e126] [cursor=pointer]:
            - /url: /itv
            - generic [ref=f1e131]: 用户访谈
            - generic [ref=f1e134]: 访谈设计、执行与洞察
          - link "问卷 设计、发布与回收问卷" [ref=f1e135] [cursor=pointer]:
            - /url: /studio/survey
            - generic [ref=f1e140]: 问卷
            - generic [ref=f1e143]: 设计、发布与回收问卷
          - link "录音 实时转写与会议记录" [ref=f1e144] [cursor=pointer]:
            - /url: /rec
            - generic [ref=f1e147]: 录音
            - generic [ref=f1e150]: 实时转写与会议记录
          - link "设计 设计方案与原型" [ref=f1e151] [cursor=pointer]:
            - /url: /studio/design-workbench
            - generic [ref=f1e160]: 设计
            - generic [ref=f1e163]: 设计方案与原型
          - link "大脑 你的组织记忆" [ref=f1e164] [cursor=pointer]:
            - /url: /brain
            - generic [ref=f1e176]: 大脑
            - generic [ref=f1e179]: 你的组织记忆
        - region "继续你的工作" [ref=f1e180]:
          - heading "继续你的工作" [level=2] [ref=f1e181]
          - generic [ref=f1e182]:
            - generic [ref=f1e183]:
              - heading "项目" [level=2] [ref=f1e184]
              - link "查看全部" [ref=f1e185] [cursor=pointer]:
                - /url: /projects
            - link "project project-chat-read-e2e-restructure 工作坊 Chat Read E2E、Chat media credit fixture" [ref=f1e187] [cursor=pointer]:
              - /url: /projects/project-chat-read-e2e-restructure
              - generic [ref=f1e189]:
                - generic [ref=f1e192]:
                  - heading "project project-chat-read-e2e-restructure" [level=3] [ref=f1e193]
                  - paragraph [ref=f1e194]: 工作坊
                - generic [ref=f1e195]:
                  - generic [ref=f1e196]:
                    - generic [ref=f1e197]: C
                    - generic [ref=f1e198]: C
                  - generic [ref=f1e199]: Chat Read E2E、Chat media credit fixture
        - region "当前任务" [ref=f1e200]:
          - generic [ref=f1e201]:
            - heading "当前任务" [level=2] [ref=f1e202]
            - link "查看全部" [ref=f1e203] [cursor=pointer]:
              - /url: /tasks
          - generic [ref=f1e204]:
            - generic [ref=f1e205]:
              - heading "我的任务" [level=3] [ref=f1e206]
              - paragraph [ref=f1e207]: 目前没有需要你处理的任务
            - generic [ref=f1e208]:
              - heading "进行中的项目" [level=3] [ref=f1e209]
              - list [ref=f1e210]:
                - listitem [ref=f1e211]:
                  - link "project project-chat-read-e2e-restructure" [ref=f1e212] [cursor=pointer]:
                    - /url: /projects/project-chat-read-e2e-restructure
        - generic [ref=f1e213]:
          - generic [ref=f1e214]: 有想法，或者遇到问题？
          - button "提交反馈" [ref=f1e215] [cursor=pointer]
```

# Test source

```ts
  1  | import { expect, test, type Page } from "@playwright/test";
  2  | import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
  3  | import { bearerOf, listPersistedMessages } from "./chat-v2-send";
  4  | import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";
  5  | 
  6  | async function login(page: Page, email: string) {
  7  |   await page.goto("/login");
  8  |   await page.getByTestId("login-email").fill(email);
  9  |   await page.getByTestId("login-password").fill(fixture.password);
  10 |   await page.getByTestId("login-submit").click();
  11 |   await expect(page).toHaveURL(/\/home$/);
  12 | }
  13 | 
  14 | test("ordinary Chat reads the current project's Board task and keeps the answer after reload", async ({ page, browser }, info) => {
  15 |   test.setTimeout(240_000);
  16 |   await login(page, fixture.visionCreditEmail);
  17 |   const thread = fixture.causalCheckThreadId;
  18 |   const dueAt = "2026-01-09T16:00:00.000Z";
  19 |   const created = await page.request.post("/tasks", {
  20 |     headers: { Authorization: `Bearer ${await bearerOf(page)}` },
  21 |     data: { projectId: fixture.restructureProjectId, title: "Synthetic follow-up", ownerUserId: fixture.visionCreditUserId, status: "todo", dueAt },
  22 |   });
> 23 |   expect(created.status(), await created.text()).toBe(201);
     |                                                  ^ Error: <!DOCTYPE html><html lang="zh-CN" data-edition="cloud"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/static/css/app/layout.css?v=1796021131525" data-precedence="next_static/css/app/layout.css"/><link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/webpack.js?v=1796021131525"/><script src="/_next/static/chunks/main-app.js?v=1796021131525" async=""></script><script src="/_next/static/chunks/app-pages-internals.js" async=""></script><script src="/_next/static/chunks/app/tasks/page.js" async=""></script><script src="/_next/static/chunks/app/layout.js" async=""></script><script src="/_next/static/chunks/app/error.js" async=""></script><script src="/_next/static/chunks/app/global-error.js" async=""></script><title>工作台</title><meta name="description" content="把一场项目从进场跑到产出——人与 AI 在同一个工作面上"/><link rel="icon" href="/favicon.ico" sizes="any"/><link rel="icon" href="/favicon-16x16.png" sizes="16x16" type="image/png"/><link rel="icon" href="/favicon-32x32.png" sizes="32x32" type="image/png"/><link rel="icon" href="/ms-icon-144x144.png" sizes="144x144" type="image/png"/><link rel="apple-touch-icon" href="/apple-icon.png" sizes="180x180" type="image/png"/><script>(function(){try{var k="wsx.theme";var t=localStorage.getItem(k);if(t!=='dark'&&t!=='light'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();</script><script src="/_next/static/chunks/polyfills.js" noModule=""></script></head><body class="fonts_variables__0Yjn_ font-sans antialiased"><!--$--><!--/$--><div data-testid="session-loading" class="flex h-dvh items-center justify-center bg-background p-6 text-13 text-muted-foreground"><div class="flex flex-col items-center gap-3">正在确认登录状态…</div></div><!--$--><!--/$--><script src="/_next/static/chunks/webpack.js?v=1796021131525" async=""></script><script>(self.__next_f=self.__next_f||[]).push([0]);self.__next_f.push([2,null])</script><script>self.__next_f.push([1,"1:HL[\"/_next/static/css/app/layout.css?v=1796021131525\",\"style\"]\n0:D{\"name\":\"r2\",\"env\":\"Server\"}\n"])</script><script>self.__next_f.push([1,"2:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/app-router.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\n5:I[\"(app-pages-browser)/./components/shell/app-shell.tsx\",[\"app/tasks/page\",\"static/chunks/app/tasks/page.js\"],\"AppShell\"]\n6:I[\"(app-pages-browser)/./components/tasks/today-board-live.tsx\",[\"app/tasks/page\",\"static/chunks/app/tasks/page.js\"],\"TodayBoardLive\"]\n7:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/layout-router.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\n8:I[\"(app-pages-browser)/../../node_modules/.pnpm/next@14.2.15_@opentelemetry+api@1.9.1_@playwright+test@1.62.0_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/next/dist/client/components/render-from-template-context.js\",[\"app-pages-internals\",\"static/chunks/app-pages-internals.js\"],\"\"]\na:I[\"(app-pages-browser)/./app/providers.tsx\",[\"app/layout\",\"static/chunks/app/layout.js\"],\"Providers\"]\nb:I[\"(app-pages-browser)/./app/error.tsx\",[\"app/error\",\"static/chunks/app/error.js\"],\"default\"]\nf:I[\"(app-pages-browser)/./app/global-error.tsx\",[\"app/global-error\",\"static/chunks/app/global-error.js\"],\"default\"]\n3:D{\"name\":\"\",\"env\":\"Server\"}\n4:D{\"name\":\"TasksPage\",\"env\":\"Server\"}\n4:[\"$\",\"$L5\",null,{\"previewRole\":\"facilitator\",\"children\":[\"$\",\"$L6\",null,{}]}]\n9:D{\"name\":\"RootLayout\",\"env\":\"Server\"}\nc:D{\"name\":\"NotFound\",\"env\":\"Server\"}\nc:[[\"$\",\"title\",null,{\"children\":\"404: This page could not be found.\"}],[\"$\",\"div\",null,{\"style\":{\"fontFamily\":\"system-ui,\\\"Segoe UI\\\",Roboto,Helvetica,Arial,sans-serif,\\\"Apple Color Emoji\\\",\\\"Segoe UI Emoji\\\"\",\"height\":\"100vh\",\"textAlign\":\"center\",\"display\":\"flex\",\"flexDirection\":\"column\",\"alignItems\":\"center\",\"justifyContent\":\"center\"},\"children\":[\"$\",\"div\",null,{\"children\":[[\"$\","])</script><script>self.__next_f.push([1,"\"style\",null,{\"dangerouslySetInnerHTML\":{\"__html\":\"body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}\"}}],[\"$\",\"h1\",null,{\"className\":\"next-error-h1\",\"style\":{\"display\":\"inline-block\",\"margin\":\"0 20px 0 0\",\"padding\":\"0 23px 0 0\",\"fontSize\":24,\"fontWeight\":500,\"verticalAlign\":\"top\",\"lineHeight\":\"49px\"},\"children\":\"404\"}],[\"$\",\"div\",null,{\"style\":{\"display\":\"inline-block\"},\"children\":[\"$\",\"h2\",null,{\"style\":{\"fontSize\":14,\"fontWeight\":400,\"lineHeight\":\"49px\",\"margin\":0},\"children\":\"This page could not be found.\"}]}]]}]}]]\n9:[\"$\",\"html\",null,{\"lang\":\"zh-CN\",\"data-edition\":\"cloud\",\"suppressHydrationWarning\":true,\"children\":[[\"$\",\"head\",null,{\"children\":[\"$\",\"script\",null,{\"dangerouslySetInnerHTML\":{\"__html\":\"(function(){try{var k=\\\"wsx.theme\\\";var t=localStorage.getItem(k);if(t!=='dark'\u0026\u0026t!=='light'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();\"}}]}],[\"$\",\"body\",null,{\"className\":\"fonts_variables__0Yjn_ font-sans antialiased\",\"children\":[\"$\",\"$La\",null,{\"locale\":\"zh-CN\",\"edition\":\"cloud\",\"cloudUrl\":null,\"children\":[\"$\",\"$L7\",null,{\"parallelRouterKey\":\"children\",\"segmentPath\":[\"children\"],\"error\":\"$b\",\"errorStyles\":[],\"errorScripts\":[],\"template\":[\"$\",\"$L8\",null,{}],\"templateStyles\":\"$undefined\",\"templateScripts\":\"$undefined\",\"notFound\":\"$c\",\"notFoundStyles\":[]}]}]}]]}]\nd:D{\"name\":\"rQ\",\"env\":\"Server\"}\nd:null\ne:D{\"name\":\"\",\"env\":\"Server\"}\n10:[]\n0:[\"$\",\"$L2\",null,{\"buildId\":\"development\",\"assetPrefix\":\"\",\"urlParts\":[\"\",\"tasks\"],\"initialTree\":[\"\",{\"children\":[\"tasks\",{\"children\":[\"__PAGE__\",{}]}]},\"$undefined\",\"$undefined\",true],\"initialSeedData\":[\"\",{\"children\":[\"tasks\",{\"children\":[\"__PAGE__\",{},[[\"$L3\",\"$4\",null],null],null]},[null,[\"$\",\"$L7\",null,{\"parallelRouterKey\":\"children\",\"segmentPath\":[\"children\",\"tasks\",\"children\"],\"error\":\"$undefin"])</script><script>self.__next_f.push([1,"ed\",\"errorStyles\":\"$undefined\",\"errorScripts\":\"$undefined\",\"template\":[\"$\",\"$L8\",null,{}],\"templateStyles\":\"$undefined\",\"templateScripts\":\"$undefined\",\"notFound\":\"$undefined\",\"notFoundStyles\":\"$undefined\"}]],null]},[[[[\"$\",\"link\",\"0\",{\"rel\":\"stylesheet\",\"href\":\"/_next/static/css/app/layout.css?v=1796021131525\",\"precedence\":\"next_static/css/app/layout.css\",\"crossOrigin\":\"$undefined\"}]],\"$9\"],null],null],\"couldBeIntercepted\":false,\"initialHead\":[\"$d\",\"$Le\"],\"globalErrorComponent\":\"$f\",\"missingSlots\":\"$W10\"}]\n"])</script><script>self.__next_f.push([1,"e:[[\"$\",\"meta\",\"0\",{\"name\":\"viewport\",\"content\":\"width=device-width, initial-scale=1\"}],[\"$\",\"meta\",\"1\",{\"charSet\":\"utf-8\"}],[\"$\",\"title\",\"2\",{\"children\":\"工作台\"}],[\"$\",\"meta\",\"3\",{\"name\":\"description\",\"content\":\"把一场项目从进场跑到产出——人与 AI 在同一个工作面上\"}],[\"$\",\"link\",\"4\",{\"rel\":\"icon\",\"href\":\"/favicon.ico\",\"sizes\":\"any\"}],[\"$\",\"link\",\"5\",{\"rel\":\"icon\",\"href\":\"/favicon-16x16.png\",\"sizes\":\"16x16\",\"type\":\"image/png\"}],[\"$\",\"link\",\"6\",{\"rel\":\"icon\",\"href\":\"/favicon-32x32.png\",\"sizes\":\"32x32\",\"type\":\"image/png\"}],[\"$\",\"link\",\"7\",{\"rel\":\"icon\",\"href\":\"/ms-icon-144x144.png\",\"sizes\":\"144x144\",\"type\":\"image/png\"}],[\"$\",\"link\",\"8\",{\"rel\":\"apple-touch-icon\",\"href\":\"/apple-icon.png\",\"sizes\":\"180x180\",\"type\":\"image/png\"}]]\n3:null\n"])</script></body></html>
  24 |   const { id: taskId } = await created.json();
  25 |   const input = `BOARD-SNAPSHOT-BROWSER ${taskId}`;
  26 |   await page.goto(`/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`);
  27 |   await sendInV2AndAwaitStoredReply(page, thread, input, `Board snapshot: todo; due ${dueAt}; source`);
  28 |   const answer = (await listPersistedMessages(page, thread, await bearerOf(page)))
  29 |     .find(message => message.authorKind === "agent" && message.text.startsWith("Board snapshot: todo;"));
  30 |   expect(answer?.text).toMatch(/source [a-f0-9]{64}\./);
  31 |   await page.reload();
  32 |   await expect(page.getByText(answer!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  33 |   await page.screenshot({ path: info.outputPath("reopened-board-answer.png") });
  34 | 
  35 |   const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  36 |   try {
  37 |     await login(outsider, fixture.voiceCreditEmail);
  38 |     await outsider.goto(`/chat?projectId=${fixture.projectId}&thread=${fixture.threadId}`);
  39 |     await sendInV2AndAwaitStoredReply(outsider, fixture.threadId, input, "Board snapshot unavailable.");
  40 |     const rejected = (await listPersistedMessages(outsider, fixture.threadId, await bearerOf(outsider)))
  41 |       .find(message => message.authorKind === "agent" && message.text.includes("Board snapshot unavailable."));
  42 |     expect(rejected?.text).not.toContain(dueAt);
  43 |     expect(rejected?.text).not.toMatch(/source [a-f0-9]{64}/);
  44 |     await outsider.screenshot({ path: info.outputPath("outside-project-refusal.png") });
  45 |     await info.attach("board-readback", {
  46 |       body: JSON.stringify({ taskId, allowed: answer, refused: rejected }),
  47 |       contentType: "application/json",
  48 |     });
  49 |   } finally {
  50 |     await outsider.close();
  51 |   }
  52 | });
  53 | 
```