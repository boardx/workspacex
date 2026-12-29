---
name: mod-chat
description: >
  聊天/对话模块的活知识库：apps/web 的聊天主界面（app/chat）与 apps/api 的
  chat 领域实现。动手改聊天消息渲染、工具调用可见性、共用壳文案、对话列表/
  会话流转之前必读——这里记录了代码地图、不能破坏的契约和前人踩过的坑。
---

# 聊天（mod-chat） — 模块知识库

> 本文件是 chat 模块的**单一经验沉淀点**：每模块一个 skill，让任何开发者
> （人类或 agent）都能持续迭代模块的 SOP/技巧/知识结构。读完你应该知道：
> 代码在哪、什么不能破坏、前人踩过什么坑。

## 一句话定位
承载对话主界面（消息流、工具调用可见性、会话/预设/直播三种聊天形态）与其后端
chat 领域逻辑；不含 agent/skill 的运行时决策逻辑（那部分见 [[mod-agent-skill-runtime]]）。

## 代码地图
- 页面：`apps/web/app/chat`（子路由：`landing` 落地页、`preset` 预设对话、
  `live` 实时对话、`copilotkit-preview` 集成预览）
- API：`apps/api/src/application/chat`、`apps/api/src/domain/chat`、
  `apps/api/src/infrastructure/chat`
- e2e：`apps/web/e2e`（搜索聊天相关用例）
- 共享壳文案/UI 规范：见 `.harness/instructions/uiux-standards.md`

## 关键契约与不变量（改代码前必读）
- **工具调用可见性**：`apps/web/components/chat/ai-message.tsx`、
  `chat-live-message-panel.tsx` 是渲染工具调用状态的入口（源自 #728/#732 的
  「工具调用可见性渲染」改动，见提交 `d9561e71`）——新增消息类型/工具调用态
  优先扩展这两个组件既有的状态结构，不要另起一套渲染路径。
- **消息行结构演进历史**：近期几次改动（`ad07baf0`「D8/D2 裸原生 select 换手写
  选择器；编制行拆两行」、`99a1448e`「JSX 注释 markdown 加粗改纯文本」）都是
  lint-design 门控逼出来的修复——改消息行 UI 前先跑一遍 `lint-design.sh`，
  不要凭直觉写 className。
- <公开面/未登录可达的聊天页面清单——待核实，改动前先自己走一遍未授权视角>

## 架构知识
chat 是消费端：真正的 agent/skill 执行决策在 [[mod-agent-skill-runtime]]，
chat 只负责把执行状态（含工具调用）渲染出来、把用户输入送进去；两者共享
`packages/contracts` 里的消息/工具调用 schema。外部参照：Vercel AI SDK 的
`useChat` 用统一的 `parts` 数组承载文本/工具调用/附件等异构消息片段，本仓
`ai-message.tsx` 的状态结构可以对照这个思路检查是否有遗漏的消息片段类型。

## 关联阶段 / ADR / 文档
`phases/`（按当前 sprint 的 active-features.json 定位相关 feature）；
近期改动见 issue #728、#732

## 模块 SOP
1. 动手前：读本文件 + 对应 feature 的 `user_visible_behavior`/`verification`；跑
   `pnpm harness doctor --phase <相关 phase>` 确认没接手一个带审计债的现场。
2. 开发中：独立 worktree（ADR-005）；UI 改动跑 `lint-design.sh`；敏感 area 主动挂安全 review。
3. 交付：`verify --sprint` 门控；PR 描述里写清对上述契约的影响面。

## 踩坑与经验（append-only，最新在上）
- 2026-11-09（#6447）：行内执行计划已可见时，不再并排展示最近动作预览；Chat 宿主用 `preferInlinePlan` 经 `derivePlanSurface` 隐藏底部纯展示摘要，仍保留确认、暂停恢复、失败恢复、待应用编辑和操作错误入口。完整执行日志仍由顶部折叠箭头展开。
- 2026-11-06：审批卡消费 argsSummary 时不可固定承诺“完整，未截断”；公开参数本来经过逐字符串脱敏和长度限制。保持边界，明确摘要/截断，并给出拒绝后拆分短命令重审的路径；本地组件测试不等于 CN 发布后审批恢复验收（issue #6320）。
- 2026-11-03：HITL 裁决后下一条消息可能经服务端持久队列派发，不保证再有 SDK run POST；验收复用 `e2e/support/hitl-next-turn.ts` 的 queue → canonical run → 唯一持久 human/result/replyTo 链。SDK 线程不是 Chat 线程，持久线程取 `forwardedProps.chatThreadId`；队列派发的幂等消息身份取实际 queue row id（执行器契约），别把 clientRequestId 当它。出处：issue [#6189](https://github.com/boardx/workspacex/issues/6189)，真实 SDK/忙态队列两场景及反例验证。
- 2026-10-29：刷新停在登录确认时先对齐脚本加载、hydrate 与身份请求时间；接口最终 200 不证明超时前已恢复。登录/会话客户端应引用契约子路径，避免根 barrel 把无关注册表带入首屏。浏览器离站或 composer 消失也不能用上一次 running 值判成运行卡死（issue #5982；`session-client-bundle-boundary.test.ts` 与 `e2e-chat-run-settled.test.ts`）。
- 2026-10-15：目录示例任务跳到对话后，URL 和输入文本正确、通用 loading 消失仍不能证明选角及开场简报已稳定。截图需先等空态挂载，再等 session-briefing-loading 消失，并断言实际角色名、非自动匹配和头像加载；CI 成功后的图片仍需逐张审查（[PR #5710](https://github.com/boardx/workspacex/pull/5710)）。
- 2026-10-13：公开分享必须发布独立的已预览快照，不能把个人线程URL当作匿名授权；创建时复核revision，图片复制入快照，撤销检查与源线程读权分离。剪贴板异步结果也要按当前链接和请求校验，旧链接复制迟到不能让新链接冒称已复制（issue #5655，chat-public-share）。
- 2026-10-12：composer 完成回执自动关闭不能重新投影底层保留的 ASR error；关闭完成会话应记住终态，下一次 start 才重置。回归须覆盖 done → dismiss → idle 与下一次零转录失败（issue #5643，`use-composer-voice-session`）。
- 2026-10-03：Chat 画布外壳在模板状态 validating 时就已存在，findByTestId 不能证明 data-template-source 已解析；来源断言须等待最终属性，受控延迟模板响应回归须确认待解析时不会提前完成（issue #5131，chat-canvas-fence）。
- 2026-10-01：官方角色的一次“启用”会串行写多个 Skill/角色包；只拦组件完成回调不能拦后续 POST。chat picker 应复用 authenticated session revision、冻结组织/token、每步取消 guard 与后端 expectedOrgId 拒绝校验，同时隔离旧要约和迟到目录读（出处：PR #4867，chat-import-scope 反证）。
- 2026-10-01：本地 API/Web 健康与 Caddy 路由声明不能证明 public 实时语音 Upgrade 已到达网关；部署后须用无凭据 RFC6455 请求确认匿名 401，200/404/502/101 和传输失败均阻断。有界 curl 禁用 curlrc、保留 TLS、不带 token、不跟随重定向；401 仅是路由/拒绝信号，不能证明供应商可用（issue #4874，`deploy-readiness.test.ts` 实际 gateway + curl 401/404 回归）。
- 2026-09-18：composer 的 `@文件名` 只是往正文插纯文本，run 侧此前从不把它翻译回附件——
  `/inputs` 挂载与视觉输入都只看 `message_id = 触发消息`，用户 @ 上一轮的截图，模型在沙箱里
  什么都找不到（devapp 实测）。修法不动契约与前端：两条读路径（`pg-native-run-inputs.ts` /
  `pg-run-image-input.ts`）的 SQL 多一个 OR 分支（同线程 ∧ 同作者 ∧ 人类消息 ∧ 正文含
  `@<filename>`），词边界与"同名取最新"由 `domain/chat/attachment-mentions.ts` 纯函数决定；
  `execute-run.ts` 的视觉短路条件从"本轮没挂图"改成"本轮没挂图且正文没有 `@x`"。
  两个注意：① 文件名可含空格，所以是"拿已知文件名去正文里找"，不能从正文切 token；
  ② `run-image-input-repo-guard.test.ts` 对最终 SQL 文本断言锚点，子查询要逐字写进两条
  SQL，不能用模板插值（出处：issue #3727）。
- 2026-09-14：一条落库 assistant 正文可能由工具边界前后的多条流式气泡共同组成；
  `chat_message_id` 必须同时携带兼容旧客户端的主 id 与供新客户端权威恢复的完整 id 组。
  尾追账本只能延长已显示前缀，不能用空、较短或分叉的部分投影覆盖正文（出处：issue #3397）。
- 2026-09-13（#3592）：agent run 到终态与产出文件可下载不是同一个时刻；大文件卡会先渲染为
  `aria-disabled=true` 且无 `href`，待鉴权下载完成才创建页面作用域的 `blob:` URL。真实模型
  验收必须有界等待锚点同时满足“非禁用 + 认证 blob URL”，再做完整字节、魔数和长度断言；
  永久禁用必须在上限内明确失败，不能把终态当作下载就绪信号。
- 2026-09-13（#3586）：聊天里“同一份生成文件”会经过两条 UI 路径：运行中的
  `ProducedFileInlineCard` 与消息恢复后的 `MessageAttachments`。只修附件列表会让实时完成卡
  仍只剩下载；文件类型判定也不能散落为两份后缀判断。技能草稿用共享
  `isSkillDraftFile` 同时识别规范的 `*.skill.json` 和模型实际生成的
  `*-skill-draft.json`，两条路径共用同一语义；produced-file 的 JSON 预览继续读取已经鉴权
  完成的 blob URL，不再另写下载或鉴权逻辑（出处：issue #3586）。
- 2026-09-13（#3563）：agent run 产出的 PDF 已经通过已鉴权 blob URL 下载到浏览器时，
  应在图片内联预览分支之外保留独立 PDF 预览动作；把同一 URL 交给 iframe 可复用浏览器
  原生 PDF viewer 提供多页预览与翻页，同时保留卡片和预览弹窗内的下载入口，无需新增
  内容端点或重复拉取字节。
- 2026-09-13（#3567）：HITL 表单的「请求正在提交」与「当前用户能否裁决」必须是两个
  独立状态；把两者合成 `pending = !canWrite || submitting` 再反推 `canWrite = !pending`，
  会让已经被后端接受的 personal owner 决策在 POST 在途时误画成项目 observer denial。
  个人对话按权威线程详情里的 `projectId=null + createdBy + composer.send` 判，项目对话
  继续按 `approval.decide` 判。
- 2026-09-13（#3560）：agent run 产出文件不能只按 `source === "agent_run_output"`
  统一画下载卡；`file_created` 已携带 MIME，图片应复用已鉴权的 blob URL 直接内联展示
  并支持点击放大，否则截图工具虽然成功产出真实 PNG，用户仍只能看到通用文件卡。
- 2026-09-13（#3519）：保留外壳不等于保留消息区；按线程remount的Body仍会每次把historyLoading初始化为true。已访问历史可做短期内存预览，但必须按session/user/org/project隔离、失败撤销、后台重新读取权威数据；不要从历史缓存推导发送权限，权限读取中也不能冒称业务只读。
- 2026-09-13（#3522）：显式新建不能复用列表里not-started的共享草稿：另一标签可能已经开始运行而此列表还没更新。新建调用创建端口获得独立thread，最近会话恢复仍走原路径；同一按钮在途请求用同步ref防重复。
- 2026-12-29（#8805，取代 #6531）：V2 左栏「新对话」直接进入无线程 ID 的草稿。重复点击、切到历史再返回都应保留输入，不复用已有空会话。草稿按组织、用户、项目、会话隔离。首次请求返回真实 ID 时原地更新地址和列表，再点「新对话」打开下一份草稿。回归覆盖本地、云端和项目对话。
- 2026-09-05：`useHumanInTheLoop({name})` 的 `render` 回调本身不能直接用 hooks——
  CopilotKit 把它当渲染函数调用，不保证是稳定的组件树位置；要用状态/effect（焦点
  管理、a11y 播报）就把内容拆进一个真正的具名子组件（`render: (props) => <Foo
  {...props} />`），`SendEmailApprovalDialog`/`ToolPermissionDialog`（`chat-host-
  tool-permission.tsx`）都是这个形状。另外：`useHumanInTheLoop` 的注册本身也不需要
  内联写在大文件里——独立成一个 `return null` 的小组件（`CopilotKitV2AgentInterrupts`
  先例，本次加了 `ChatHostToolPermission`），`<Foo />` 挂进 JSX 即可，效果与内联调用
  完全一样（出处：issue #2767，退役 `copilotkit-v2-approval-dialog.tsx`）。
- 2026-09-05：一个 HITL 弹窗的"非交互分支"（`inProgress`/`complete` 态）如果也渲染
  点什么（哪怕是只读文案），就有可能对"根本没有真的停下来等人"的调用弹出东西——
  这正是 devapp 人类实测报告"调用 pdf-create 弹了审批"的直接前端症状之一。新弹窗
  的原则改成非 `"executing"` 态一律 `return null`，不给"这个状态要不要也弹点什么"
  这类判断留生长空间（出处：issue #2767）。
- 2026-09-02：「最简单的消息也要等很久」的根因不在模型，在发消息链路上**串行**挂了一次
  每条消息都跑的起标题模型调用（`acceptHumanMessage` → `generateThreadTitle`，最多 3 秒，
  且在 `executor.kick` 之前）——结果只对首条消息有用，其余全被 `WHERE title = $默认名` 丢掉。
  教训：任何「装饰性」的模型调用（起名/追问建议/摘要）都不能挡在主回复的执行之前；先
  kick 再做，且做之前先用一条 SELECT 判断有没有必要做。同类隐患仍在：`execute-run.ts` 的
  L2 历史摘要在长对话里**每轮**都串行多调一次模型（出处：本次 chat 延迟修复 PR）。
- 2026-09-03（#2534）：同一天两个 PR（#2519 快照默认加载 / #2515 执行期并入平台 skill）各做了
  一半「skill 默认可用」，叠在一起既回归了延迟（全部已启用 skill 全文进 deep-agent system
  prompt）又绕过了「agent 钉了就只用钉的」。教训：**「这次 run 用哪些 skill」只有快照一处说了算**
  （`resolveRunSkillVersionIds`），执行期不读目录；deep-agent 的 system prompt 只放目录
  （`"deep-agent-catalog"`），全文只经 `org_skills` 由 `call_skill` 按需取；e2e 哨兵在
  `org_skills` 里看，不在 system 里看。
- 2026-08-25：三方渲染库「不抛错但没渲染出内容」是一类不能靠 try/catch 兜住的失败——
  `pptx-preview` 的 `preview()` resolve 后 DOM 可能仍是空的/裸黑的（wrapper 硬编码
  `background:#000`，靠幻灯片内容盖住；`background-size` 传纯数字被浏览器当非法值丢弃，
  与上游未修复的 pptx-preview#12 对应）。只用 `vi.mock` 做组件测试测不出这类问题——
  mock 直接 resolve 掉，不会暴露「真实渲染完但 DOM 是空的」这种半失败态。教训：
  任何调用第三方渲染库的组件，「渲染完成」判定必须加渲染后体检（查真实产出的 DOM
  节点数），不能只信任 resolve/reject 语义；上线前必须用真实文件走一遍真实浏览器
  截图，mock 测试只能保证「UI 分支选对了」，保证不了「渲染器本身没有半成品失败」
  （出处：PR #1997，跟进 #1980）。
- 2026-09-05：deep-agent 流式（`KERNEL_DEEP_AGENT_STREAM_ENABLED=1`）打开时，`copilotkit-
  agui.controller.ts` 会把模型同一段文本经**两条独立通道**各发一遍——`onDelta` 逐 token
  流进主答案气泡，`writeToolCallStep` 又把同一段 `AIMessage.content`（即
  `deep-agent-model-provider.ts` 的 `extractToolCallEvents` 存的 `planningNote`）当"可见
  规划步骤"另起一个新气泡再发一遍——两个 `messageId` 不同、内容逐字相同，devapp 实测
  就是同一句助手文案出现两遍。教训：**任何"把内部账本字段渲染成用户可见文案"的逻辑，
  加之前先问一句"这份内容是否已经从另一条通道（流式/已有气泡）出去过"**——存在的判据
  必须是结构信号（这轮是否已经开始流式，即 `sawAnyDelta`），不能靠比较两段文本是否
  相同去事后去重（那只是把同一个 bug 从"看得见"改造成"看不见但仍然多花一次
  token/延迟"）。也说明"流式关闭"与"流式开启"两条路径要各自有专门测试覆盖同一个渲染
  分支——`agui-bridge-tool-call-events.test.ts`（流式关闭）与 `deep-agent-stream.test.ts`
  （只测 `ModelCallPort` 层，不测控制器渲染）分别覆盖了两半，但"流式开启 + 工具调用带
  planningNote"这个组合此前从未被同一条测试同时打开过（出处：issue #2768/#2778，
  PR #2780；回归见 `agui-bridge-planning-note-dedup.test.ts`）。
<空着开始。格式：`- YYYY-MM-DD：一句话结论（出处：PR/issue/postmortem 链接）`>
- 2026-09-18：`@文件名` 引用的词边界最初只收空白/行尾/标点，中文里「用@MAAU.png做估值」这种紧跟汉字的写法被判"没引用"，`/inputs` 与视觉输入双双为空、模型回"文件不存在"（devapp 二次实测）。边界集合已加入中日韩文字。教训：**中文语境下"词边界"不能照搬空白分词的直觉**——文件名后面紧跟汉字是常态，不是异常（出处：issue #3735）。
- 2026-09-19：用户消息上的图片附件只显示成"文件名 + 大小"卡片，人类反馈「是图片的话要展示出来图片」。`MessageAttachments` 对 `image/*` 改内联缩略图，字节仍走受鉴权的 `/attachments/:id/content` + `useAuthedImageSrc`（裸 `<img src>` 拿不到 Bearer 头），取不到就回落文件卡片。教训：**附件"已发出去"的可见证据要按类型给——图片的证据是图本身，不是一行文件名**（出处：issue #3737）。

- 2026-12-03（#7270）：宿主复用 Chat 必须保留真实消息/输入/附件/重试和 Agent picker；`conversationSurface` 替换只复用了外壳。宿主附加状态用 tail contribution；切换普通 Agent 后传空 forwarding（不是会阻塞发送的 null），并使旧 host acceptance 失效，保留线程和草稿。验证要实际 capture/send 并核对落库 Agent，而非只点 picker。

## 知识回流规则（本文件怎么迭代——这是这个 skill 存在的意义）

1. **谁干活谁回流**：在本模块交付 feature/修 bug/做 review 时，踩到新坑、建立新做法、
   推翻旧假设 → 在同一个 PR（或紧随的小 PR）往上方"踩坑与经验"**追加**一条：
   `- YYYY-MM-DD：一句话结论（出处：PR/issue/postmortem 链接）`。append-only，不删旧条目
   （被推翻的旧经验标 ~~删除线~~ 并注明被哪条取代）。
2. **module coordinator 每 C-cycle 复盘**：检查本周期内本模块合并的 PR，有值得沉淀而
   没回流的，补写。
3. **结构变更**（新增章节/重组）走正常 review；追加"踩坑与经验"条目可随任意 PR 顺带。
4. 开源贡献者同权：任何人对本模块的经验修订都走 PR，以可验证事实为准，不看资历。

### 失败运行与计划快照（#3548）

运行终态和步骤账本独立更新。PlanPanelReadOnly须接收failed/cancelled派生的executionStopped，将残留in_progress显示为已停止；不改真实账本、不伪造completed，也不影响运行中和成功完成步骤。

- 2026-10-02：真实 qwen3.8-omni-flash-realtime 使用 Maia 可生成音频；共享配置只复用 Chat URL/key，测试上游通过 composition 函数参数显式注入。握手和实际音频夹具输出分别留证，均不能替代真人麦克风十轮与 P95 验收（issue #5124）。

- 2026-11-03（#6190）：能力选择卡列表会在目录/官方角色 offer 返回后插入行；指针 click 完成不证明指定 agent 已选中。E2E 用真实 option 的键盘激活，并复核 exact id 的 aria-selected、非自动匹配、发送 header 与落库 run 的 agent/provider；不得删除 `[loopback]`/skill 哨兵掩盖回落到默认 agent。

- 2026-11-04（#6215）：CK-P8 archived fixture 的 route 必须只匹配当前线程 getThread pathname（保留 query）、只处理 GET，不能宽拦 `/agents` 等轮询。精确 trace 显示全部只读断言已过后，无关 route.fetch 仍在途，context 释放后 response.json 才报 disposed；结束前 unregister 自己的 handler 并等待在途工作，错误照常传播，不吞错/扩超时。反例与真实原 spec 结果见 `evidence/chat-archived-fixture-6215`（尚需按其收据确认当前验证状态）。

- 2026-11-05（#6244）：历史失败的显示偏好按组织/会话/run/attempt 隔离，仅终态失败消费隐藏值；重试只复用当前错误横幅对应 run 的恢复路径，不能把历史 run 卡片连到最新计划。失败计划移入执行过程详情时，保留成功/运行中原展示与未完成步骤事实。

- 2026-11-06：SDK isRunning=false 可能只是审批停流，不是业务完成；播报应复用持久执行/审批/恢复状态，只有当前run新终态证明才能结算本次活动，历史终态及另一run恢复状态不能拼成新任务完成。切换组织/用户/线程须清空旧播报（issue #6321）。

- 2026-11-08：聊天技能选择器的 Work Skill 编号须复用 work-skill-display-copy 的作者名称；用途描述读取已发布 manifest，不能把用于源码编辑入口识别的 duty 维护标记改掉。通过可选 taskDescription 随同原有授权目录返回，候选搜索与已选标签共用只读展示投影，保留稳定 ID/版本/挂载命令（#6408，docs/evidence/chat-skill-display-6408/README.md）。

- 2026-11-09 (#6458): Composer document approval and realtime conversation entries are temporarily commented out; scoped document approval defaults on server-side. Explicit opt-out remains org-scoped; ordinary voice input remains mounted.
- 2026-11-09（#6456）：计划控制的 retry/confirm/resume 走服务端续跑，不经过 composer send。错误提示须在 POST 前建立组织/线程/attempt 所有权，旧 restore/HTTP 失败不可重新广播全局 Credit；成功只清理已绑定同 run 的宿主错误，保留独立取消错误。StrictMode effect 重放与延迟 POST/restore 都须用真实宿主测试覆盖。
- 2026-12-14（multiplayer-comms-20-rounds）：零额外服务器的 WebRTC Full-Mesh P2P 上限为 10 人（超员自动降级为 `observer_text_only`）；Peer 之间用确定性词典序分配 Polite/Impolite 防止 SDP glare；Yjs 实时同步采用 32ms/64KB micro-batching + 15s awareness TTL 清理 + 幂等离线 outbox 重放；通知系统与本地 AI 增强（Runtime 2.0 / Browser WebGPU）分别沉淀在 `apps/api/src/domain/workspace-messaging/{webrtc-mesh-engine,yjs-realtime-sync,local-ai-notification-engine}.ts` 与 `apps/web/components/workspace-messaging/multiplayer-comms-hub.tsx`。
- 2026-12-22：验证 Chat 听写时在 Network → Socket 查 `/chat/asr-draft` 的 PCM、partial 和 final，并核对实际音轨的 deviceId。浏览器原生识别出字无法证明用了指定麦克风或本机模型。见 [#8582](https://github.com/boardx/workspacex/issues/8582)。
