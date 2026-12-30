---
name: mod-agent-skill-runtime
description: >
  Agent/Skill 运行时与相关 API 契约的活知识库：agent 定义/导入/运行、skill 装配、
  MCP 接线、模型路由、context-pack、provenance，以及 packages/contracts 里这些
  领域对应的契约单源。动手改 agent 运行逻辑、skill 持久化、工具调用协议或相关
  契约 schema 之前必读。
---

# Agent/Skill 运行时（mod-agent-skill-runtime） — 模块知识库

> 本文件是 agent-skill-runtime 模块的**单一经验沉淀点**：每模块一个 skill，让
> 任何开发者（人类或 agent）都能持续迭代模块的 SOP/技巧/知识结构。读完你应该
> 知道：代码在哪、什么不能破坏、前人踩过什么坑。

## 一句话定位
承载 agent 的定义/导入/运行与 skill 的装配/导入/持久化能力，以及支撑这两者的
MCP 接线、模型路由、context-pack、provenance；不含对话 UI 本身（见 [[mod-chat]]）。

## 代码地图
- API 领域：`apps/api/src/application/{agent,agent-run,agent-skill-pins,agent-import,skill,skill-import,mcp,model,context-pack,provenance}`
- API 基础设施：`apps/api/src/infrastructure/{agent,agent-run,skill,model,context-pack,provenance}`
- API 领域模型：`apps/api/src/domain/{agent,skill,model}`
- 页面：`apps/web/app/skill`、`apps/web/app/brain`、`apps/web/app/preview/agent-runtime`
- 契约单源：`packages/contracts/src`（`project.ts`/`context-pack.ts`/`provenance.ts` 等）——
  这是 API 契约的唯一权威，改字段先改这里，不要在 controller 里另起一套

## 关键契约与不变量（改代码前必读）
- **MCP 鉴权是分层的**：`apps/api/src/application/mcp/authorize-layer1.ts` +
  `authorize-agent-discovery.ts` 是两个独立的授权层——新增 MCP 相关端点前先确认
  自己该接哪一层，不要绕过两层直接在 controller 里写权限判断。
- **契约字段权威在 `packages/contracts/src`**：`agent-runtime.ts`、
  `agent-private-chat.ts`、`context-pack.ts`、`provenance.ts` 是这几个领域的
  schema 单源；改字段先改这里，`apps/api` 与 `apps/web` 都从这里导入类型，
  不要在某一端本地声明一份形状相近但独立维护的类型。
- <公开面/未登录可达的 agent/skill 相关端点清单——待核实>

## 架构知识
这是本仓 agent/skill 运行时的**真实代码地图**，和 `.agents/skills/agentic-development`
是分工关系：那个 skill 讲"这类系统一般怎么设计"（通用模式教学），这个 skill
讲"本仓具体怎么实现"（地图层）——写代码前的顺序永远是先读通用模式建立心智模型，
再落到这里的真实文件。外部参照：MCP（Model Context Protocol）把"工具/skill
注册与授权"作为协议的核心关切，本仓的两层 MCP 授权设计可以对照 MCP 规范里
"哪些能力需要显式 grant"的原则做审查。

## 关联阶段 / ADR / 文档
`phases/`（按当前 sprint 的 active-features.json 定位相关 feature）；
契约设计流程见 `.harness/instructions/contract-design.md`。

## 模块 SOP
1. 动手前：读本文件 + 对应 feature 的 `user_visible_behavior`/`verification`；跑
   `pnpm harness doctor --phase <相关 phase>` 确认没接手一个带审计债的现场。
2. 开发中：独立 worktree（ADR-005）；契约字段变更先改 `packages/contracts`，
   再改依赖它的 web/api 两端；敏感 area 主动挂安全 review。
3. 交付：`verify --sprint` 门控；PR 描述里写清对上述契约的影响面。

## 踩坑与经验（append-only，最新在上）
- 2026-12-31（#8935）：原生图 `_ReportToolOutcomeFailures` 的捕获列表若只从 `_never_retry()` 派生，会漏掉按实例声明 `retryable` 的 `StandardWebError`——当 `retryable=False`（模型传 `domains: null`/非法参数、401/403 出站拒绝、400 或响应超限）时，`ToolRetryMiddleware` 直接 re-raise 跳过 `on_failure="continue"`，外层未兜住就会直接掀翻整张图、留下未闭合工具调用（`tool_call_unresolved`）。同时裸 JSON Schema `StructuredTool` 需在 `_invoke` 前剥离可选参数 `None` 并对入参校验报错单独归因，且 `self_hosted_runtime` 异常退出前需尽力写入 `NATIVE_SNAPSHOT_EVENT` 以避免终态读重挂载沙箱。
- 2026-12-06：Windows 桌面预装 Python 使用系统默认编码时，带中文的生成契约应显式以 UTF-8 读取。`UnicodeDecodeError` 继承自 `ValueError`，运行入口应让解码错误走服务端故障处理，并用实际模块导入和 HTTP 测试覆盖（issue #7901）。
- 2026-11-20：阶段 Skill 的“学生先做”原则需补可操作的空白开场、按已有材料续接、单项修订及显式成果确认；固定包升级必须保留旧字节与旧线程 pin，并追加可信上下文坐标。指令检查、独立 agent 作答与真实原生模型验收分别留证，不能相互替代（[六步交互修订](../../../docs/evidence/aidt-native/skill-ux-20261120/README.md)；关联 PR #6767）。
- 2026-11-18（#6715）：AIDT 已改为全环境默认可见并自动引导技能包；旧 Web/API 模块开关不再隐藏它，发布工作流不再提供 opt-in 或历史配置激活选项。入口可见性不替代原有组织/项目鉴权，复用旧 immutable tag 也不会更新旧镜像代码。
- 2026-11-17：教学反馈的回合收敛应由新不可变 Skill 包显式选择反馈模式，不能凭 stable name 或学生文本赋权，也不能全局禁止普通 Skill 后续工作。仅真实非空成功 ToolMessage、对应 call ID、完整 task 与当前 mounted Skill 字节匹配后返回实际 focused 结果；失败、未知、撤回、改版或新学生输入不沿用。TS 的授权参考在 `hN` history 中、位于 `:user` 之前；仅取最新 user 会漏掉快照，需经真实 InjectedState 读取本轮已有材料，并保持 user/assistant 参考等级，不提升为 system 权限。离线故障模型与真实 PG checkpoint 补验通过不等于供应商模型质量、请求次数及延迟已验收，真实模型复验仍待。证据见 [AIDT 反馈回合修复与红绿边界](../../../docs/evidence/aidt-native/remediation-20261117/a4-runtime/README.md)。
- 2026-11-12（#6553）：平台及组织目录显示 Work Skill 用途时，先读取作者的版本说明或同范围声明契约的职责；旧版内置包缺说明时从 SKILL.md 用途生成显示文案。按可信 Work Skill 稳定编号映射，避免把同名的自定义 Skill 当成内置 Skill。
- 2026-11-06：图片工具归档了结果，不代表显式图片 Agent 也归档；后者曾直接返回百炼临时 URL。模型适配器应校验真实像素、持久化并回读，再经既有 RunOutputFile/消息附件写回，执行器不能在脚本处理后丢掉 provider 文件。下载/归档失败不重试收费生成；历史 URL 与 CN 发布后刷新验收另计（issue #6319）。
- 2026-11-06：官方角色要约能返回不代表依赖包已随生产镜像发货；CN 容器实际缺 starter-packs 且未配置 root，导入如约 404。镜像应显式 COPY/ENV，并在最终运行层用真实导入源校验要约全量坐标、摘要与角色固定内容；源码/数据库通过不能替代 CN 发布后对话验收（issue #6318）。
- 2026-11-05：Qwen3生图不能只替换旧Wanx模型名；异步endpoint/input.messages/output.choices与output_image_count均不同，Z则同步且prompt_extend改变价格。profile须在收费意图持久化前解析固定model/size，默认general快照读取latest published，用户旧pin保留；真实PNG解码与真实模型/收费/发布证据分开（issue #6245）。
- 2026-11-05：内部模型准入携带完整 serializedBody，契约允许 200 万字符，但 Nest 默认 JSON parser 只有 100 KiB；读技能/历史后会在 controller 前报 PayloadTooLargeError，SDK 包成 APIConnectionError，重试同上下文仍失败。必须在 Nest 默认 parser 前为 admission 单路由注册从契约推导的有界 parser，真实 HTTP 覆盖转义极值和其他路由仍受限；不要把历史 terminal ownership 拒绝误判成当前 admission 根因（issue #6241）。
- 2026-10-18：Workflow 实例不是 agent_runs 行。F44 的 artifact_versions_agent_run_id_iff_agent 要求 creator_kind=agent 当且仅当有真实 agent_run_id；工作流文件由发起人提交版本，source=ai-generated、synthesized 与 producerKind=workflow 保留生成来源，不能伪造 run 或放宽数据库约束。W029 的真实 PG CI 暴露了文件系统 fake 仓储未覆盖的约束缺口（Refs #5820 / PR #5821）。
- 2026-10-18：W029 原 publishPrdArtifact 仅返回工作流 JSON URL，不能据此宣称文件保存。使用现有 artifact.write 回执保存物化文件引用，按实例可见性重开并校验真实 Markdown/provenance 字节；无文件引用的历史实例不展示保存态。无 project 的物化文件不走 F32 项目文件下载（它会拒绝），复用实例输出权限提供已校验文本（Refs #5820）。
- 2026-10-14：W027 的旧 G1 放在生成阶段上，但 runtime 在 work 之前开门，不能审阅尚不存在的计划。新不可变 v2 把生成与 review 分节点，门预览从已提交输出读取并绑定服务器摘要；判据 SHA256 由服务器确定性计算，不能要求语言模型猜算。真实 PG 固定方法导入/审批拒绝/恢复验证与真实模型专业质量分开，缺提纲/田野适配器显式失败（Refs #4922，digital-phase-one-20261014）。
- 2026-10-05：能力图新增当前发布版本元数据读取时，仓储守卫应按方法限制表与精确 SELECT 列；创建/克隆/列表不能一起放宽。复用已守卫的目录 pin resolver 可避免新增权限豁免，仍需真实 PG 跨组织、未发布及历史版本反例证明边界（PR #5389 / issue #5386）。
- 2026-10-01：数字人 exact pins 与通用助手挂载并存时，general 范围必须由已发布服务端目录的系统通用 stable_name 确认，客户端选择标记不得赋权；真实 mounted Skill 测试应种通用身份，另保留客户端伪造 general 的拒绝反证。召回用户第一人称材料放入 user history 后，测试应同时断言 user 归属与记忆引用内容，不能只让旧 assistant oracle 读空（#4948 / PR #4917）。
- 2026-10-01：全 Skills batch 的当前执行未生成 report 时，不能返回历史门状态且 error=null；应明确 not_evaluated 与执行错误。27个suite存在/机器校验通过不等于26个未注册subject能执行，S003确定性loopback不等于83个真实模型质量验收（skills-all/runtime反证）。
- 2026-10-01：DevApp PDF 的三次 `tool_call_unresolved` 发生在执行前：模型把 `document-understanding` 技能名当作工具名，原生快照授权直接抛异常。不存在注册 handler 的名字应先返回错误 ToolMessage，让模型读取 SKILL.md 并纠正工具与 schema；注册了但快照不允许的工具仍必须 fail-closed，不能把 ToolAuthorityError 统一吞掉（出处：issue #4869，runner 取证 36845699068）。
- 2026-10-01：召回画像的第一人称内容不可当作 assistant 历史发言注入，否则用户身份会形成助手自述；保留记忆但标记为 user 背景参考，固定角色仍在 system。执行器反证与真实 LangChain native/legacy 请求捕获分开验证，不能据此宣称真实模型遵守（PR #4892）。
- 2026-10-01：官方角色中文名称不会自动进入固定版本 instructions；作者化应明确身份与差异化方法。矩阵直接 Skill 与 workflow依赖不同，静态包不能编造组织内随机versionId；将真实内容坐标签入包摘要，在租户事务解析 verified/published pins，其他坐标冻结为显式pending。跨包同stableName不同内容应失败；用新不可变兼容包消除共享分叉，不改旧包、不把候选伪装已验证（PR #4892，official-role-authorship真实PG18/18与原矩阵纠正反证）。

- 2026-10-01：内容评测的 Zod 输入/输出也必须定义在 contracts；API 中的 JSON Schema 生成可保留薄派生，但不应因此把 Zod 原定义留在 application，或把 zod-to-json-schema 的 devDependency 变成 contracts 运行期依赖。引用 identity 与发货 --check 一并验证搬迁无漂移（出处：PR #4867，s003-single-source 反证）。
- 2026-10-01：Workflow Skill 阶段只传 stableId/version 给模型，不会执行已作者化的方法；必须在生产 DI 中读取本组织固定已发布版本的 SKILL.md，缺版本/正文前置失败。回环模型仅按阶段名给 JSON 的测试会掩盖正文缺失，补正文敏感反证、升级后旧版保留和跨租户读取测试（出处：#4862）。

- 2026-10-01：聊天选人提供官方角色启用，并不意味着后台目录也能发现它们；后台需明确提供待启用要约入口，复用完整 Skill/Workflow/角色依赖导入流程，仅显式点击写入，并在组织切换时取消旧视图回调（出处：[issue #4865](https://github.com/boardx/workspacex/issues/4865)）。
- 2026-10-01：选择角色的系统消息传到 Python 引擎后，共享 graph 的静态 system_prompt 仍可能另行声明“通用助手”，造成两套身份冲突。验收应捕获真实 LangChain graph/middleware 送入模型的消息，覆盖 native 与 legacy；端口 fake 捕获和提示字符串存在都不证明模型服从。共享执行规则只定义运行纪律，角色以固定版本指令为准（角色上下文审查 #4872）。
- 2026-10-01：个人画像每轮召回时，必须区分“用户背景”和“当前角色职责”，尤其问候/能力介绍与附件分析；固定角色正文传到了模型不等于回答遵守，协议回归与真实模型专业效果应分开验收（出处：[issue #4868](https://github.com/boardx/workspacex/issues/4868)）。
- 2026-10-01：标准文档工具的不可重放执行失败需保留固定诊断分类；controller不能吞掉超时/取消/截断/执行标识不匹配之间的区别，日志仅输出有界枚举、不输出原始异常与文档数据（出处：[issue #4873](https://github.com/boardx/workspacex/issues/4873)）。
- 2026-10-01：Work Skill 的 input/output JSON Schema `$ref` 不能指向 Markdown 章节。S003 的 loopback
  曾在缺少输出字段且使用非契约枚举时获得 10/10：只验证 grader 断言不能证明输出满足契约。
  用 `work-eval/s003-contract.ts` 派生包 schema，实际 subject 输出先严格校验再评分；G2 显式登记
  date-time format，避免 AJV 默认忽略时间格式。新包由 builder 发货为 1.0.1，保留旧版本与固定 pins。
- 2026-09-29：`PgDatabase.inTx` 读 `run-lease.ts` 的 AsyncLocalStorage 给每个事务加 agent run 租约围栏——从 run 里
  **派生出去、生命周期独立**的后台工作（AG05：`start_workflow` 触发的 `WorkflowRuntimeService.dispatch`）会继承这个上下文，
  run 一写回，后台实例的每个事务都抛 `agent_run_lease_lost`，实例永远停在 `running`。派生后台工作必须
  `withoutRunLease(...)` 脱离上下文；同步的副作用（start 本身）留在围栏里是对的（出处：AG05，`workflow-allowlist-enforce.test.ts`）。
- 2026-09-18：同一个 skill 在 devapp 两次超时（16 分钟）都不是脚本慢，是模型在跑脚本之前的动作：读 3 份
  references、`write_todos` 拆步骤、对截图 `ls`/`read_file`（PNG 已经是视觉输入，再读一次会撞 `tool_call_unresolved`）。
  产出文件类 skill 的 SKILL.md 要把"总共 3–4 次工具调用、不写 todo、图片不要再读文件"写成硬规则，速查表放正文里，
  references 只作备查（出处：issue #3729，`maau-venture-valuation`）。
- 2026-09-18：需要"确定性计算 + 固定版式 PDF"的 skill，不要让模型现场写 pdf-lib 脚本——把计算
  （`compute.cjs` 纯函数）和渲染（`render-report.cjs`）作为包内 `scripts/*.cjs` 随 starter pack 下发，
  SKILL.md 只让模型做"抽取结构化证据 JSON → 跑一条命令 → 核验 → `wx_artifact_publish`"。原生沙箱
  `NODE_PATH=/opt/sandbox/node_modules`（`session/provider.ts`），包内 CJS 脚本直接 `require('pdf-lib')`
  即可；同一份脚本在仓库根用 `pnpm maau:report` 本地跑（根 devDependencies 补了 `pdf-lib`/`@pdf-lib/fontkit`）。
  两个实测坑：① 中文字体里 U+2212 "−" 与 U+2022 "•" 可能缺字形成方框，报告里用 ASCII `-` 与画圆代替；
  ② 本机 `.ttc` 字体集 pdf-lib 拒绝嵌入，本地验证要先抽出单面 `.ttf/.otf`（出处：`skills/maau-diagnostics`）。
- 2026-09-13：平台文档 Skill 本身是 L0，不代表它派生的原生 `execute` 会自动继承等级；
  风险门看到的工具名仍是 L2 `execute`。继承只能建立在本 run 的钉版本风险快照、真实工具
  历史归因和整串命令 allowlist 三项同时成立时，任一缺失继续 fail-closed，不能把
  `execute` 全局降级（出处：issue #3590）。
- 2026-09-13：`fetch_url` 与 `browser_navigate` 同时暴露给通用模型时，工具描述或系统指令
  不足以保证“打开指定网页”走真实浏览器；上游反爬拒绝后模型可能反复 fetch，最后拿搜索
  摘录冒充页面原文。对“打开/交互/截图具体 URL”的首次模型调用应在 middleware 层确定性
  选择 browser_navigate，普通调研仍保留 fetch；导航之后恢复完整工具集。中间件只做路由，
  浏览器高风险授权仍由工具 HITL 决定（出处：issue #3582）。
- 2026-09-13：Playwright MCP 的 `browser_navigate` 响应本身已有页面 URL/标题；适配器若再
  自动拉一次完整 `browser_snapshot`，大页面会因快照越过契约字符上限，把已经成功的导航
  错记成 unknown outcome。导航只消费首个响应的元数据；显式快照超过上限时按完整行截断、
  显式标记，并在 opaque ref 替换后再次收口长度（出处：issue #3559）。
- 2026-09-12：自托管 runtime 的 PostgreSQL 就绪探针须覆盖异步图写入和重连恢复，只有 ledger 建表成功不足以证明图可运行。同步 PostgresSaver 接入 ainvoke 时需完整异步适配并持有连接；部署端口从镜像取值，替换旧容器前在同一网络完成探针（出处：issue #3498）。
- 2026-09-07：同一个通用单轮补全 provider 的子能力若另开可选 model-id override，读取器必须明确复用已配置的通用 model id，并保持专用 override 优先；只读新变量会让已有可用模型的部署误报 `MODEL_UNAVAILABLE`。两处 DI 消费必须共用一个配置读取器，两处都空才 fail closed（出处：issue #2941）。
- 2026-09-07：真实模型长链验收不能把 LangGraph 默认 `recursion_limit=25` 当成 25 次模型调用预算——当前中间件每轮会经过多个图节点，外层 recursion 可能先于 `ModelCallLimitMiddleware(run_limit=25)` 误杀，留下“25 次预算耗尽”的假归因。测试 runner 应把 recursion ceiling 设到明显更高，只让生产模型调用熔断器做权威边界，并用模型 callback 单独计数、断言 `<=25`（出处：issue #2930）。
- 2026-09-05：把 `call_skill` 一刀切记成 L2 是把"调用 skill 这个动作"当成了风险
  单位，真正的风险单位是**被调用的那个 skill**——分级判断要接住"目标是谁"，不能
  只看"用了哪个工具"（`bash_exec`/三个具名虚拟工具确实是"工具本身即风险"，但
  `call_skill` 是"工具是通用的，风险在参数指向的目标"，两种工具的分级哲学不一样，
  别用同一套心智套所有工具）。修法：风险等级从"固定白名单"改成"按 skill 自身声明
  查表"，网关算完再把结论（本次 run 里哪些 skill 是 L2）投影给内核的
  `HumanInTheLoopMiddleware`——`InterruptOnConfig` 支持 per-call 的 `when` 谓词
  （langchain 1.3.15 实测），键缺席时谓词要 fail-closed 成"照旧每次都问"，不能
  假设"新键一定存在"（出处：issue #2767）。
- 2026-09-05：`decide-tool-permission.ts`（F06 四选一）写完之后，从来没有任何
  controller/路由真正调用过它，`PgToolPermissionGrantRepository` 也从没被注入
  `AgentRunExecutor`——"业务逻辑写完 = 能用"是假的，DI 图上一个节点没连，整条能力
  在生产里就是死码。加新用例后随手 `grep -rn <用例名> apps/api/src/interface` 确认
  真的有路由消费它，比事后靠人类实测发现"这功能从来没跑起来过"便宜得多（出处：
  issue #2767，`decideToolPermission`/`resumeAguiBridgeTurnToolPermission`）。
- 2026-09-05：`DeepAgentModelProvider.createRun` 的 resume 分支（HITL 批准后续跑）此前只转发
  `command.resume`，从不转发 `config.configurable.org_skills`/`script_protocol`——而
  `call_skill` 的技能来源是**这次请求自己的** `configurable.org_skills`（`tools.py` 的
  `_read_org_skills`，逐请求读取，不跨请求继承）。教训：**resume 是同一个 run 的"下一次"
  `ModelCallInput`，不是"上一次请求的延续"**——凡是执行工具调用需要读取的 per-run 数据
  （`org_skills`/`script_protocol`/`disable_task_auto_classify`），resume 分支必须与
  fresh-run 分支转发同一套，不能假设内核会记得上一次请求带过什么。这条 bug 活到 devapp
  才被发现，因为所有假 kernel 替身（loopback double）里 `call_skill` 的模拟从不真的依赖
  `org_skills` 内容作答，直接对真实 `langgraph dev` + `deepagents` 抓包对比两个只差
  这一个键的 resume 请求才看出差异（出处：issue #2768，PR #2777；回归测试见
  `deep-agent-resume-forwards-skills.test.ts`，用一个真实依赖 `org_skills` 内容才答对的
  假 kernel，不是硬编码"总是成功"）。
- 2026-09-05：给 deep-agent 内核"运行期"传一条新指令，只有一条现成通道——同一个 run 的**下一次** `ModelCallInput`（HITL 之后的 resume 续跑），投影到 LangGraph `config.configurable` 由 harness.py 中间件在 `before_model` 注入；`executeClaimed` 一次只发一次内核调用，run 不停顿就没有"下一次"，别假设网关侧消费=内核已收到（出处：issue #2755，F11 PR #2742 的范围边界）。
- 2026-09-05：`build_middleware()` 全栈跑假模型时，`TaskClassifierMiddleware` 会自己把多步任务钉成 `write_todos`、`RubricMiddleware` 的 grader 调用自带 `tool_choice="any"`——断言"某个中间件强制了 tool_choice"前先用 `disable_task_auto_classify` 隔离、并按 `bound_tools` 排除 grader 调用，否则正向与反证都在测别人（出处：`tests/golden/test_tc7_interjection_replan.py`，#2755）。
- 2026-09-18：skill 产出的 PDF 体积直接决定 `wx_artifact_publish` 会不会超时——`maau-venture-valuation` 用 pdf-lib 整份嵌入 `NotoSansSC-Common.otf`（CFF，不能子集化）得到 6.7MB，devapp 上 publish 工具一直没返回（`tool_call_unresolved`），前 3 步都成功也白搭。改嵌 `/usr/share/fonts/workspacex/analysis/AnalysisSans.ttf` + `{subset:true}`（这份 TrueType 子集化实测正常：MuPDF 光栅化、fontTools 解析 488 个字形轮廓全部非空——Dockerfile 里"运行期子集器不可靠"那条只对 DroidSansFallback 与 CFF 成立），8 页压到 ~140KB；缺的希腊字母/数学符号按字符落到 StandardFonts.Symbol / Helvetica，判据读字体本身的 glyph id / 编码表而不是手写清单。教训：**沙箱里生成要发布的文件，先看字节数——超过 1MB 的字体嵌入就是发布链路的隐性超时**（出处：PR #3730 的 devapp 复现，本次修复 PR 见 `git log -- skills/maau-diagnostics/scripts/verify.ts`）。
- 2026-09-18：标准包升级只认同 `stable_name`——换了 stableName 的新版（`maau-diagnostics` 1.0.0 `maau-recursive-asset-report` → 2.0.1 `maau-venture-valuation`）会让新旧两个 skill 并排留在目录里，模型按 description 自选时可能挑到旧的。修法是 `SkillStarterImportRepository.retireSuperseded`：按血统（同 `pack_id` 的 succeeded 导入的 `skillIds`）下线本版不再发货的行，写 `skills.status` + `capability_listings.enabled` 两张表；在 `importSkillStarterPack` 成功后**单独跑，重放也跑**（改动部署前已装过新版的环境，只在首次落库那条路径下线永远轮不到）；重新发货即复活，且复活要放在「正文没变早退」之前。教训：**幂等种子只负责"有"，不负责"没有了"**——发货全集变小时，多出来的那部分需要一条独立的收敛步骤（出处：issue #3733）。

- 2026-10-11：HTTP 200 不代表模型内容可用；`choices[0].finish_reason=content_filter` 在完整响应和 SSE 中都须分类为 `ModelCallError.contentRejection=content-policy`，拒绝该输出并保留数值 usage。研究证据整理仅隔离这一明确分类，普通 400/401 与其他空响应仍失败；stream 包装错误须保留分类元数据（出处：issue #5602，`guided-provider-content-rejection.test.ts`、`guided-provider-content-filter-runtime.test.ts`；本地 HTTP/内存存储验证不证明线上根因或数据库持久性）。

- 2026-11-22：AIDT 初稿归因不能仅靠 human 消息包含 AI 稿的子串；明确标为教师对照的引用须在当前投影、历史核验和冻结恢复共用同一归因判定。学生自己的字面 `>` 及相邻的独立命题仍须保留；“下面的示例”不能反向剥离上文。用真实调用方的合成端口覆盖历史路径，仍不等同 PostgreSQL 或在线验收（出处：issue #6907）。

- 2026-12-14：多租户 SaaS AI 生态（数字人/Skills/Workflow/MCP/Tools/Harness）10 轮架构升级（110 项 RED→FIX→GREEN）：统一 7 态生命周期状态机、1-Click 导入与防密钥/SSRF 干跑校验、4 层多组织隔离与 4 角色 RBAC、MCP L0–L3 HITL 与 secret-ref 门禁、Desktop Client（`stdio` MCP/本地模型/零外发）与 Browser SaaS 能力分流路由、数字人 exact-pin 依赖包解析、Workflow DAG 门序校验与 Harness G1–G5 SHA-256 签发（出处：`docs/architecture/ai-ecosystem-multi-org-saas-review-and-backlog.md`）。

- 2026-12-03（#7270）：为原生运行授予受信任步骤工具时，按 run 固定的 agent_version_id 校验；队列接受后当前发布指针可能推进，不能据此误拒绝旧的合法 pin。固定版本仍须属于同 Agent/组织、已发布，且 Agent 未禁用/撤下。步骤转换绑定真实租约、原始 human message 和快照；回环浏览器证明协议接线，不能替代实际供应商模型语义验收。

## 知识回流规则（本文件怎么迭代——这是这个 skill 存在的意义）

1. **谁干活谁回流**：在本模块交付 feature/修 bug/做 review 时，踩到新坑、建立新做法、
   推翻旧假设 → 在同一个 PR（或紧随的小 PR）往上方"踩坑与经验"**追加**一条：
   `- YYYY-MM-DD：一句话结论（出处：PR/issue/postmortem 链接）`。append-only，不删旧条目
   （被推翻的旧经验标 ~~删除线~~ 并注明被哪条取代）。
2. **module coordinator 每 C-cycle 复盘**：检查本周期内本模块合并的 PR，有值得沉淀而
   没回流的，补写。
3. **结构变更**（新增章节/重组）走正常 review；追加"踩坑与经验"条目可随任意 PR 顺带。
4. 开源贡献者同权：任何人对本模块的经验修订都走 PR，以可验证事实为准，不看资历。

- 2026-10-19：原生run安全错误ConnectError与PDF内容INVALID_FILE应分开取证，不能只凭中文RUN_INTERRUPTED说明或部署重叠判runtime重启。控制边界poll/ACK可仅对连接建立失败进行有界恢复，同org/ACK IDs不变，不重放model/tools/publish；pause/cancel/拒绝和未知执行结果保持fail-closed。同步/异步真checkpoint工具恰好一次与线上证据边界见docs/evidence/run-control-connect-recovery-5837/README.md（#5837）。

- 2026-10-28：sandbox 的 Session 数量不能替代执行准入；普通 `/run` 与 Native 必须各自在服务入口限流。排队取消需要贯通持久化 run 检查点、HTTP AbortSignal 与服务等待项，仅测试 Socket 断开会漏掉 Chat 队列取消。额度按服务进程计算，重启不恢复，不得据此宣称全局调度或自动扩容（issue #5966；边界与验证见 docs/design/sandbox-capacity/README.md）。

- 2026-11-03：真实 GitHub 导入的502与额度耗尽须用安全上游status/quota区分；只读GET恢复共享有限attempt与deadline，取消要同时停socket/backoff，重定向后不得恢复凭据。单测恢复通过不代表公网导入通过；同URL基线/新实现都超时时保留真实红并在标准CI验收（issue #6194）。

- 2026-11-04：OpenAI SDK 会把 HTTP transport 的专用额度拒绝包装成 APIConnectionError；模型边界须沿真实异常 cause 恢复 CreditRuntimeUsageError，不能按供应商错误文本识别。四种同步/异步 invoke/stream 应通过已安装 SDK 反证无 vendor dispatch；数据库付款方回退与发布后真实模型到账需分别验证（issue #6228）。

- 2026-11-04：custom HTTP clients/base URL 会关闭已安装 LangChain SDK 的流式用量默认值；用真实 SDK 与未预读的 HTTP 字节流验证 provider 请求选项及同一物理请求的终端 receipt，不能只把带 usage 的 fixture 喂给 parser。同步/异步流式与非流式四条 wire 回归见 tests/test_model_stream_usage.py（issue #6230）。

- 2026-11-04：真实 OpenAI SDK 遇完整 SSE `[DONE]` 后会先关闭 response，未必把底层 HTTP 流读到 EOF；Accounting stream 的 close 不能无条件记 failed。以完整独立 SSE 终止事件及成功 HTTP 状态判完成，保留截断、取消、错误事件、未知 usage 和重复 close 的单终端幂等，真实 SDK 与反例见 issue #6232。

- 2026-11-06：DeepAgents 0.7.6 的 execute ToolMessage.status 只证明 transport；须读结构化 artifact.exit_code，未知不能记成功。shell 管道需 pipefail 才能保留前段失败，但不得顺带开启 errexit；禁止安装/联网的提示注入测试只证明装配，不证明真实模型服从（issue #6322；docs/testing/cn-chat-command-outcomes-6322.md）。

- 2026-11-07：native dispatch authority返回approval_required须进入既有可恢复审批中断，而不是抛通用错误终止报告。恢复节点会重放原始call，host须从持久pending call判断精确审批绑定，不能靠客户端permission marker激活校验；即使已有run/standing grant，编辑前参数也不得绕过digest。受控native Runtime SSE→provider→executor与独立安全反例见issue #6362；生产文件产出仍需单独验收。

- 2026-11-08：平台管理不能复用“当前组织”假装跨组织权限；专用 PlatformOperatorGuard 路径显式绑定目标租户与真实 actor。公共内容启用复制固定发布版本到组织本地，新的公共源用 RLS 阻止直接跨组织读取。Agent 停用须同步运行时权威 `agents.status`，只改发布/目录状态仍能由聊天和工作流解析；平台编辑已发布定义须暂存新草稿并生成新不可变版本。旧 `skill_contracts` 与 wave2 `skills` 需用 entityType 区分，同 ID 不得打开或修改另一种实体；旧审核生命周期不能用 wave2 发布替代（issue #6418）。

- 2026-11-09：官方角色启用先校验 `FileWorkflowDefinitionStore` 的实体 Markdown 注册，生产镜像只复制 Skill 包仍会让全部26条工作流返回 `UNRESOLVED_WORKFLOW_REF`。API 镜像必须携带 canonical `requirements/work-stack-v2/workflows`；构建 admission 与 Kernel 共用目录解析器并逐个确认角色实际引用可注册、可读。源码/DB全链路通过不等于镜像包含运行资产（issue #6436）。

- 2026-11-09：普通对话的新任务未显式选择组织自定义核心模型时，必须在受理时读取 canonical `resolveDeepAgentModel()`，不能回退到不可变 Agent 版本里的旧模型 pin，也不能把空组织模型池当作系统默认模型不可用。显式自定义仍校验绑定并冻结快照；幂等重放先返回历史 run。真实空池 PostgreSQL、配置切换与 HTTP 受理证据见 docs/testing/system-default-model-6466/README.md（issue #6466）。

- 2026-12-02：报告 PDF 已发布仍可能因后续 write_todos.todos 被模型编码成 JSON 字符串而连续校验失败并耗尽调用次数；在模型响应持久化前只将该已知参数的 JSON 数组规范化，保留官方 tool 身份、schema 与 authority/HITL 参数一致性。不能把失败 run 的附件存在当作导出成功；同步/异步原生发布后收尾回归和线上失败证据见 docs/evidence/research-pdf-7271/README.md（issue #7271）。
