# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: work-stack-task-gates-rollover-browser.spec.ts >> W002 preserves the history but refuses a fresh read after a live source revision
- Location: e2e/work-stack-task-gates-rollover-browser.spec.ts:41:5

# Error details

```
Error: Command failed: pnpm --filter @repo/api exec tsx scripts/rollover-chat-task-gates-source-e2e.ts
(node:1075630) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:1075643) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:1075659) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
node:internal/crypto/random:436
    validateObject(options, 'options');
    ^

TypeError [ERR_INVALID_ARG_TYPE]: The "options" argument must be of type object. Received type string ('ver')
    at Object.randomUUID [as next] (node:internal/crypto/random:436:5)
    at materializeArtifact (/workspace/workspacex/apps/api/src/application/artifact/materialize-artifact.ts:189:25)
    at <anonymous> (/workspace/workspacex/apps/api/scripts/rollover-chat-task-gates-source-e2e.ts:35:25)
    at process.processTicksAndRejections (node:internal/process/task_queues:103:5) {
  code: 'ERR_INVALID_ARG_TYPE'
}

Node.js v22.23.5

```

# Page snapshot

```yaml
- generic [active] [ref=f2e1]:
  - alert [ref=f2e2]
  - generic [ref=f2e3]:
    - link "跳到主要内容" [ref=f2e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f2e6]:
      - button "组织菜单，当前：org org-chat-read-e2e" [ref=f2e8] [cursor=pointer]:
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
      - generic [ref=f2e73]:
        - generic [ref=f2e74]:
          - button "任务提醒，0 条未读" [ref=f2e75] [cursor=pointer]
          - generic [ref=f2e80]: 0 条未读
        - button "提交反馈" [ref=f2e81] [cursor=pointer]
        - button "个人菜单" [ref=f2e84] [cursor=pointer]:
          - generic [ref=f2e85]: C
    - main [ref=f2e88]:
      - generic [ref=f2e89]:
        - complementary [ref=f2e90]:
          - generic [ref=f2e91]:
            - img "WorkspaceX" [ref=f2e92]
            - generic "⌘K / Ctrl+K 搜索对话" [ref=f2e93]: ⌘K
          - generic [ref=f2e94]:
            - button "新建对话" [ref=f2e95] [cursor=pointer]
            - paragraph [ref=f2e97]: 本项目的对话，按对话权限可见
            - searchbox "搜索对话" [ref=f2e98]
          - generic [ref=f2e99]:
            - paragraph [ref=f2e100]: 今天
            - generic [ref=f2e101]:
              - button "Historical meeting commitment snapshot 已完成 · 10:59" [ref=f2e102] [cursor=pointer]:
                - generic [ref=f2e103]: Historical meeting commitment snapshot
                - generic [ref=f2e104]:
                  - text: 已完成
                  - generic [ref=f2e105]: · 10:59
              - button "置顶「Historical meeting commitment snapshot」" [ref=f2e106] [cursor=pointer]
              - button "更多操作" [ref=f2e109] [cursor=pointer]
            - generic [ref=f2e114]:
              - button "Canvas guidance in real chat check thread 还没开始 · 10:57" [ref=f2e115] [cursor=pointer]:
                - generic [ref=f2e116]: Canvas guidance in real chat check thread
                - generic [ref=f2e117]:
                  - text: 还没开始
                  - generic [ref=f2e118]: · 10:57
              - button "置顶「Canvas guidance in real chat check thread」" [ref=f2e119] [cursor=pointer]
              - button "更多操作" [ref=f2e122] [cursor=pointer]
            - generic [ref=f2e127]:
              - button "Keyboard reachability check thread B 还没开始 · 10:57" [ref=f2e128] [cursor=pointer]:
                - generic [ref=f2e129]: Keyboard reachability check thread B
                - generic [ref=f2e130]:
                  - text: 还没开始
                  - generic [ref=f2e131]: · 10:57
              - button "置顶「Keyboard reachability check thread B」" [ref=f2e132] [cursor=pointer]
              - button "更多操作" [ref=f2e135] [cursor=pointer]
            - generic [ref=f2e140]:
              - button "Keyboard reachability check thread A 还没开始 · 10:57" [ref=f2e141] [cursor=pointer]:
                - generic [ref=f2e142]: Keyboard reachability check thread A
                - generic [ref=f2e143]:
                  - text: 还没开始
                  - generic [ref=f2e144]: · 10:57
              - button "置顶「Keyboard reachability check thread A」" [ref=f2e145] [cursor=pointer]
              - button "更多操作" [ref=f2e148] [cursor=pointer]
            - generic [ref=f2e153]:
              - button "Tool trace cross-run check fixture thread 已完成 · 10:57" [ref=f2e154] [cursor=pointer]:
                - generic [ref=f2e155]: Tool trace cross-run check fixture thread
                - generic [ref=f2e156]:
                  - text: 已完成
                  - generic [ref=f2e157]: · 10:57
              - button "置顶「Tool trace cross-run check fixture thread」" [ref=f2e158] [cursor=pointer]
              - button "更多操作" [ref=f2e161] [cursor=pointer]
            - generic [ref=f2e166]:
              - button "L2 rolling summary check fixture thread 已完成 · 10:57" [ref=f2e167] [cursor=pointer]:
                - generic [ref=f2e168]: L2 rolling summary check fixture thread
                - generic [ref=f2e169]:
                  - text: 已完成
                  - generic [ref=f2e170]: · 10:57
              - button "置顶「L2 rolling summary check fixture thread」" [ref=f2e171] [cursor=pointer]
              - button "更多操作" [ref=f2e174] [cursor=pointer]
            - generic [ref=f2e179]:
              - button "Diagram save/reopen roundtrip fixture thread 还没开始 · 10:57" [ref=f2e180] [cursor=pointer]:
                - generic [ref=f2e181]: Diagram save/reopen roundtrip fixture thread
                - generic [ref=f2e182]:
                  - text: 还没开始
                  - generic [ref=f2e183]: · 10:57
              - button "置顶「Diagram save/reopen roundtrip fixture thread」" [ref=f2e184] [cursor=pointer]
              - button "更多操作" [ref=f2e187] [cursor=pointer]
            - generic [ref=f2e192]:
              - button "Attachment preview fixture thread 还没开始 · 10:57" [ref=f2e193] [cursor=pointer]:
                - generic [ref=f2e194]: Attachment preview fixture thread
                - generic [ref=f2e195]:
                  - text: 还没开始
                  - generic [ref=f2e196]: · 10:57
              - button "置顶「Attachment preview fixture thread」" [ref=f2e197] [cursor=pointer]
              - button "更多操作" [ref=f2e200] [cursor=pointer]
            - generic [ref=f2e205]:
              - button "Image vision extraction fixture thread 还没开始 · 10:57" [ref=f2e206] [cursor=pointer]:
                - generic [ref=f2e207]: Image vision extraction fixture thread
                - generic [ref=f2e208]:
                  - text: 还没开始
                  - generic [ref=f2e209]: · 10:57
              - button "置顶「Image vision extraction fixture thread」" [ref=f2e210] [cursor=pointer]
              - button "更多操作" [ref=f2e213] [cursor=pointer]
            - generic [ref=f2e218]:
              - button "Context check fixture thread 还没开始 · 10:57" [ref=f2e219] [cursor=pointer]:
                - generic [ref=f2e220]: Context check fixture thread
                - generic [ref=f2e221]:
                  - text: 还没开始
                  - generic [ref=f2e222]: · 10:57
              - button "置顶「Context check fixture thread」" [ref=f2e223] [cursor=pointer]
              - button "更多操作" [ref=f2e226] [cursor=pointer]
            - generic [ref=f2e231]:
              - button "Causal check fixture thread 还没开始 · 10:57" [ref=f2e232] [cursor=pointer]:
                - generic [ref=f2e233]: Causal check fixture thread
                - generic [ref=f2e234]:
                  - text: 还没开始
                  - generic [ref=f2e235]: · 10:57
              - button "置顶「Causal check fixture thread」" [ref=f2e236] [cursor=pointer]
              - button "更多操作" [ref=f2e239] [cursor=pointer]
            - generic [ref=f2e244]:
              - button "Skill mount check fixture thread 还没开始 · 10:57" [ref=f2e245] [cursor=pointer]:
                - generic [ref=f2e246]: Skill mount check fixture thread
                - generic [ref=f2e247]:
                  - text: 还没开始
                  - generic [ref=f2e248]: · 10:57
              - button "置顶「Skill mount check fixture thread」" [ref=f2e249] [cursor=pointer]
              - button "更多操作" [ref=f2e252] [cursor=pointer]
        - generic [ref=f2e257]:
          - navigation "项目上下文" [ref=f2e258]:
            - link "返回项目" [ref=f2e259] [cursor=pointer]:
              - /url: /projects/project-chat-read-e2e-restructure?org=org-chat-read-e2e
            - generic [ref=f2e262]: project project-chat-read-e2e-restructure
          - generic [ref=f2e263]:
            - generic [ref=f2e264]: Historical meeting commitment snapshot
            - generic [ref=f2e265]: 按对话权限可见
            - button "分享" [ref=f2e269] [cursor=pointer]
          - generic [ref=f2e280]:
            - status [ref=f2e281]: 本次处理已结束，请查看任务结果。
            - generic [ref=f2e286]:
              - generic [ref=f2e287]:
                - generic [ref=f2e288]: "W002-TASK-GATES {\"trialRunId\":\"tr_48fd4262-5069-4488-acfb-75e6c44d0dd9\",\"versionId\":\"skill-version-6b940cc9-7f5c-4386-956c-2e7cf544aba5\",\"expectedSha256\":\"9526793aa094a32efb653aa8c8f25fe3f13af0528f8637e39bc244371efc5960\"}"
                - generic [ref=f2e291]:
                  - button "记住这句" [ref=f2e292] [cursor=pointer]
                  - button "Copy" [ref=f2e295] [cursor=pointer]
              - button "执行过程 · 历时 00:03 · 工具 1 次" [ref=f2e300] [cursor=pointer]
              - generic [ref=f2e305]:
                - generic [ref=f2e306]:
                  - generic [ref=f2e307]: D
                  - generic [ref=f2e308]: Deep Research Agent
                - generic [ref=f2e309]:
                  - paragraph [ref=f2e312]: "Commitment draft tr_48fd4262-5069-4488-acfb-75e6c44d0dd9. Pending human review. Evidence: L4: COMMIT D2 | I will prepare the replacement scope. (clear) L6: COMMIT D3 | I will prepare the staging area. (awaiting-condition). Excluded: L2 (decision-superseded). Snapshot at time of read."
                  - generic [ref=f2e314]:
                    - button "复制消息" [ref=f2e315] [cursor=pointer]
                    - button "对 Agent 提反馈" [ref=f2e319] [cursor=pointer]
                    - generic [ref=f2e323]:
                      - button "有用" [ref=f2e324] [cursor=pointer]
                      - button "待改进" [ref=f2e327] [cursor=pointer]
                    - button "落地为产物（草稿）" [ref=f2e330] [cursor=pointer]
            - generic [ref=f2e337]:
              - generic [ref=f2e338]:
                - button "能否再展开一下\"Commitment draft tr_48fd\"？" [ref=f2e339] [cursor=pointer]
                - button "这和之前讨论的内容是什么关系？" [ref=f2e340] [cursor=pointer]
              - generic [ref=f2e342]:
                - textbox "消息内容" [ref=f2e344]:
                  - /placeholder: 输入任务目标，Shift+Enter 换行，Enter 发送
                - generic [ref=f2e345]:
                  - generic [ref=f2e346]:
                    - button "材料" [ref=f2e349] [cursor=pointer]
                    - button "技能" [ref=f2e354] [cursor=pointer]
                    - button "选择数字人（当前自动匹配）" [ref=f2e359] [cursor=pointer]:
                      - generic [ref=f2e360]: 能力：自动匹配
                      - generic [ref=f2e361]: ▾
                  - generic [ref=f2e362]:
                    - generic [ref=f2e363]:
                      - status [ref=f2e364]
                      - button "开始语音输入" [ref=f2e365] [cursor=pointer]:
                        - generic [ref=f2e369]: 语音输入
                      - button "输入设备与录音选项" [ref=f2e371] [cursor=pointer]
                    - button "发送" [disabled]
        - complementary "任务检查器" [ref=f2e374]:
          - tablist "任务检查器页签" [ref=f2e375]:
            - tab "材料" [ref=f2e376] [cursor=pointer]
            - tab "产物" [ref=f2e379] [cursor=pointer]
            - tab "编制" [ref=f2e384] [cursor=pointer]
            - tab "记忆" [ref=f2e390] [cursor=pointer]
            - tab "运行详情" [ref=f2e401] [cursor=pointer]
          - button "展开任务检查器" [ref=f2e406] [cursor=pointer]
```
