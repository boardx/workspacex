# WorkspaceX 现有能力与证据

> **历史研究快照**　以下入口、数量及代码位置对应 `eeef0cf35`。新版已增加消息与会议等入口，实施时先读[版本差异](ANTIGRAVITY-HANDOFF.md)。

**建议把“共创空间”用来说明大家在哪里一起工作，把“协作引擎”用来说明一项工作怎样从提出问题走到可复用的成果。** 用户应该能在同一个项目里找到原话、对照方案、看清 AI 接手的范围，最后知道谁采纳了哪条建议。工作坊是团队集中讨论的一种组织方式。

本报告基于用户所附首页与 WorkSpaceX 仓库快照 `eeef0cf35`。先对照中文官网、桌面端导航及页面，再查看项目契约、执行服务和工作技能定义。它描述可追溯的实现与产品方向。没有登录生产租户，没有对所有路径做端到端验收，也没有使用真实客户数据。

## 1　品牌应该覆盖的三种协作

| 参与关系 | 一个具体任务 | 用户需要看见的东西 | 样张 |
| --- | --- | --- | --- |
| 人与人 | 销售和产品经理在白板上对照客户原话，讨论试用受阻的原因 | 参与者、来源、分歧、批注与版本 | 提案第 17、18 页 |
| 人与 AI | 请研究助手找出相反证据，再决定是否修改简报 | AI 的身份、依据、修改前后差异、采纳或撤回入口 | 第 18、20、24 页 |
| AI 与 AI | 主智能体委派子任务，或由人确认后把研究交给另一位智能体 | 接手角色、可以带走的资料、未决问题、结果归属和人工确认点 | 第 19、20 页 |

官网 `apps/home/zh/index.html` 的八组能力包括智能体团队对话、画布与图、深度研究、智能体与技能、实时协作、会议与转写、用户研究与访谈、项目与治理。官网还把使用范围分为个人、团队和组织。这两种分法都值得保留。对外讲“谁一起工作”，对内按“下一步要做什么”组织入口。

## 2　普通成员的 15 个桌面入口

按 `apps/web/lib/navigation.ts` 内实际导出的 `NAV_SEGMENTS`、角色过滤与 `overflow` 字段统计。渲染位置见 `apps/web/components/shell/icon-rail.tsx` 和 `apps/web/components/shell/rail-more-menu.tsx`。不将后台子菜单、个人菜单、预览和旧路径重复计数。下表最后一列相对 `apps/web/`。

| 位置 | 入口与路由 | 核对到的工作 | 主要依据 |
| --- | --- | --- | --- |
| 常驻 | 首页 `/home` | 组织可配置快捷入口、数字人和技能。继续个人对话、项目、研究、访谈和问卷，查看当前任务 | `components/home/home-screen.tsx`、`components/home/use-home-work.ts` |
| 常驻 | 对话 `/chat` | 个人或项目会话、语音与附件、选择智能体、查看任务和产出物、分享 | `app/chat/(v2)/layout.tsx`、`components/chat/copilotkit-v2-shell.tsx`、`components/chat/chat-task-inspector.tsx` |
| 常驻 | 项目 `/projects` | 管理通用项目或工作坊。把对话、研究等内容与文件放回项目 | `lib/project-workbench.ts`、`components/project/project-content.tsx` |
| 常驻 | 研究 `/research` | 澄清研究方向，调整计划，查阅资料来源，查看和继续报告 | `components/research-studio/research-stage-route.tsx`、`components/research-studio/guided-research-source-workspace.tsx`、`components/research-studio/guided-research-report-workspace.tsx` |
| 常驻 | 访谈 `/itv` | 快捷或分阶段数字专家访谈，准备提纲、查看回答与报告。界面需明确区分数字专家模拟和真人原话 | `components/itv/digital-interview-workflow.tsx`、`components/itv/quick-digital-interview.tsx` |
| 常驻 | 大脑 `/brain` | 查阅个人知识、来源和共享层，区分项目与组织范围 | `components/brain/shared-layers.tsx`、`components/project/project-brain-panel.tsx` |
| 常驻 | 任务 `/tasks` | 今日待判断、待推进、AI 执行、等待他人，另可查看其他待办。当前看板需要工作坊项目角色 | `components/tasks/today-board-live.tsx` |
| 常驻 | 工作流 `/workflows` | 运行记录、审批、阶段状态和只读看板。用户可在有权处理的审批中作决定 | `components/workflow/workflow-lists.tsx`、`app/workflows/board/page.tsx` |
| 更多 | 白板 Board `/studio/board` | 白板同步、演示与跟随，AI 归类建议可先预览。导航仍有原型标记，另能查到实际协作组件，需按部署确认 | `components/whiteboard/live-board.tsx`、`components/whiteboard/board-ai-proposal-panel.tsx` |
| 更多 | 录音 `/rec` | 录音转写、区分说话人、引用与标注、历史回看 | `components/rec/realtime-transcription-workspace.tsx`、`components/rec/transcription-history.tsx`、`components/rec/quote-annotate.tsx` |
| 更多 | 问卷 `/studio/survey` | 编辑、发布、收集答卷、查看结果和报告。公开作答有单独入口 | `components/survey/live/survey-workspace.tsx`、`app/surveys/[token]/page.tsx` |
| 更多 | 设计 `/studio/design-workbench` | 通过对话改稿，评审原型、版本和评论，分享或导出设计文档、规格、页面等 | `components/design-loop/detail-screen.tsx`、`components/design-loop/prototype-export.tsx` |
| 更多 | 反馈草稿 `/studio/feedback-drafts` | 保留草稿、补充上下文、通过对话完善并提交 | `components/design-loop/drafts-screen.tsx`、`app/studio/feedback-drafts/page.tsx` |
| 更多 | Agent 目录 `/agent` | 找到数字人后，携带角色进入对话 | `app/agent/page.tsx`、`components/chat/copilotkit-v2-shell-route.tsx` |
| 更多 | Skill 库 `/skill?screen=work-catalog` | 查询技能用途、所需工具和运行条件。工具授权查询失败时，就绪状态为未知 | `components/skill/work-skill-catalog.tsx` |

**首页特别说明**　参考图里有独立的“消息”“会议”。在这版普通成员导航里，两者均未单列。已有通知、语音、录音转写、白板演示和会议相关技能，不能据此承诺完整的视频会议系统。

**任务特别说明**　现有首页会从可用的项目中挑选一个有成员关系的项目取任务。任务页另按顺序寻找第一个有权读取的工作坊看板。提案第 17 页把角色转交、原型评审和流程审批合在“待我处理”中，这是拟议的跨来源视图。落地前先验证每类待办的权限、跳转、去重和完成状态。当前可以先用已有的“继续你的工作”展示多项内容。

## 3　项目为何能承载多种工作

**项目内容和证据分别解决两个问题。** 打开项目要能回答“我们做过什么”，点进结论要能回答“凭什么这么说”。

| 检查对象 | 代码中的类型 | 对界面的要求 |
| --- | --- | --- |
| 七类项目内容 | 对话、白板、访谈、问卷、研究、转写、设计 | 支持新建、关联和返回项目。文件有独立入口 `/projects/[projectId]/files` |
| 七类证据来源 | 对话消息、附件、问卷答卷、访谈片段、转写片段、深研来源、白板便签 | 给出片段、出处和可用的定位信息。设计稿能放进项目，本身没有被列成单独的证据类型 |
| 四个已启用的记忆范围 | 本次对话、个人、项目、组织 | 标明归属与可见范围。个人记忆不能默认成为组织共识 |
| 工作坊扩展 | 议程、分组、签到和现场协作 | 插画、空间视图与“进入工作坊”放在对应项目内。通用项目优先展示材料、进度与下一步 |

核对 `apps/web/components/project/project-content.tsx`、`apps/web/components/files/live-files-browser.tsx`、`apps/web/components/project/tab-prep.tsx`、`apps/web/components/project/tab-live.tsx`、`packages/contracts/src/project-evidence.ts` 与 `packages/contracts/src/chat-knowledge-graph.ts`。最后一份契约另有平台层枚举，当前启用范围只按 `KG_SCOPES_ENABLED_PHASE_18` 统计。

项目大脑可以展示支持与相反证据、来源和采纳理由。将结论记到组织记忆取决于服务端授予的权限，适用于组织负责人或管理员。遇到相近条目时有合并、并存等选择。流程中的一次“批准”与把一条经验写入组织记忆是两个单独动作。依据见 `apps/web/components/project/project-brain-panel.tsx`。

## 4　协作引擎实际能做什么

| 机制 | 可以讲的能力 | 需要说清的限制 | 代码依据 |
| --- | --- | --- | --- |
| 后台委派 | 主智能体把相对独立的子任务交给子智能体处理，结果回到原任务 | 受具体智能体配置与执行条件约束。要显示子任务状态，异常要可查 | `apps/deep-agent-service/src/deep_agent_service/native_graph.py`、`apps/api/src/infrastructure/agent-run/subtask-run-executor.ts` |
| 角色转交 | 传递问题、已确认范围、材料引用与未决事项 | 发起人确认后开新会话，草稿可修改，发送后再继续。新角色仍受访问控制 | `apps/web/components/chat/chat-handoff-panel.tsx`、`apps/api/src/application/agent/agent-handoff.ts` |
| 时间调度 | 对话中可使用一次性或周期性任务工具 | 以当前配置、工具授权和任务运行结果为准 | `packages/contracts/src/standard-schedule.ts`、`apps/api/src/infrastructure/agent-run/standard-schedule-runtime.ts` |
| 多阶段执行 | 运行、查看进度、审批或驳回。看板适合追踪状态 | 需要已配置的工作流、版本与授权。只读看板没有编辑含义 | `apps/api/src/interface/controllers/workflow-runtime.controller.ts`、`apps/web/app/workflows/board/page.tsx` |
| 白板中的数字人 | 白板选择对象、语音状态、对话与听说反馈有单独实现路径 | 需要实时模型、服务和设备权限。展示时说明谁在发言 | `apps/web/components/whiteboard/realtime-digital-human-workspace.tsx`、`apps/api/src/interface/ws/realtime-digital-human.gateway.ts` |

三个值得演示的工作流位于 `apps/api/src/infrastructure/workflow/`。

- **W001 研究到简报**　检索、综合、检查证据和风险、起草、核对引用与复核。适合突出资料从何而来。见 `research-to-brief-graph.ts`。
- **W027 探索执行**　假设、审阅、访谈提纲与实地执行等阶段。导入提纲、执行调研和发布需要相应服务支持，缺少适配器时该阶段无法执行。见 `discovery-execution-graph.ts`。
- **W029 问题到产品需求文档**　组织问题与选项、指标和草案，保留人工评审。适合呈现从“建议”到“批准”的状态变化。见 `problem-to-prd-graph.ts`。

## 5　不同岗位可以从哪件事开始

[工作技能明细](Work-Skills.csv) 列出 83 个不同编号、中文名、风险级别、必要依赖、工作包版本和定义路径。按 `skills/work-*/*/SKILL.md` 的 `metadata.work.stableId` 去重，共 8 个源目录、89 份定义，其中 6 个编号各出现两次。另取 `skills/starter-packs/work-*` 下每个包的最高版本核对，9 个包的编号并集与上述 83 个编号一致。目录数与包数不同，部分包重新组合既有技能。下表第二列为各源目录文件数，包含跨目录复用。

| 工作场景 | 定义数 | 可以在提案里使用的例子 | 最有价值的画面 |
| --- | ---: | --- | --- |
| 产品 | 27 | 问题框定、用户访谈规划、需求规格、实验设计、指标复盘 | 两条相反证据与一版可试的原型 |
| 调研 | 18 | 企业内部检索、数据探索、证据评审、决策简报 | 一条可追到出处的主张 |
| 销售 | 18 | 会前准备、客户分层、商机与管道评审、续约雷达 | 合同通知期、最迟行动日和待办 |
| 运营 | 9 | 项目计划、容量规划、变更请求、进度汇报 | 基线与实际差异、待协调事项 |
| 客户成功 | 8 | 支持分诊、客户声音、知识库文章、续约挽留 | 两种可比较的挽留方案与批准条件 |
| 管理层 | 6 | 战略复盘、董事会准备、决策记账、OKR 对齐 | 当初为何决定、何时重新评估 |
| 问题处理 | 2 | 根因分析、回复起草 | 已知事实、假设和待确认回复 |
| 工程 | 1 | 技术文档 | 可供交接的文档及其来源 |

**使用口径**　中文名来自 `apps/web/lib/work-skill-display-copy.ts`。仅出现在显示名表里的编号不计入。通用能力另有音频、文档理解、画布与图、网页研究、视觉内容、数据分析和可视化等工具包，未计入这 83 个工作技能。已定义、已发布、已获组织授权、在本次任务里可执行是四种不同状态。若对外演示，要以该组织技能库的实际就绪状态为准。

**销售与客户成功示例**　同次运行中，先由“续约雷达”根据合同通知期倒推行动日。对已识别的风险，“续约风险挽留方案”引用原判断，按证据拆解原因，提供至少两种选择及批准要求。二者均需要客户系统读取授权。后者不改写客户记录、不发信、不报价，也不自动执行折扣审批。详见 `skills/work-sales/renewal-radar/SKILL.md` 与 `skills/work-customer-success/renewal-risk/SKILL.md`。第 21 页为虚构合同示意。

**经营复盘示例**　负责人可从会议转写和项目材料出发，在权限允许时使用决策简报与决策记账技能，保留理由和复盘时间。之后再由有权限的人决定哪些内容值得写入组织记忆。此例是建议的使用顺序，各步骤可以分开执行。依据包括 `skills/work-executive/decision-logging/SKILL.md` 与 `skills/work-research/decision-brief/SKILL.md`。

## 6　企业能力和表达边界

- **组织和平台**　组织后台有成员、邀请、资料、首页配置、工作流授权等页面。平台管理另受平台角色限制。个人额度、订阅和使用情况有独立入口。核对 `apps/web/app/org-admin`、`apps/web/app/platform-admin/[module]/page.tsx`、`apps/web/app/billing` 与 `apps/web/app/usage`。
- **分享与交付**　公开问卷、原型分享、对话只读分享分别有路由。分享时应明示对象、版本和范围，避免用户误以为整个项目随链接公开。见 `apps/web/app/d/[token]/page.tsx`、`apps/web/app/share/chat/[token]/page.tsx` 与 `apps/web/app/surveys/[token]/page.tsx`。
- **客户端**　桌面主进程另有备份、恢复、更新等逻辑。仅凭客户端能力不能承诺离线运行所有 AI 服务。见 `apps/desktop/src/main.ts`。

## 7　这些发现如何改变品牌方案

1. **首屏从“进入房间”改成“接着把事情做完”。** 让人看见正在推进的具体问题、协作者、最新证据和自己的下一步。项目页保留工作坊的空间感。
2. **用共同成果来解释 X。** 两条路径可以来自任何参与者。交点对应一份简报、一条决定或一版原型。辅助图形用于传播和留白处，正式字标保持原样。
3. **让贡献信息随成果一起留下。** 展示人名或 AI 角色、来源、版本和状态。把“生成草稿”“负责人批准”“已发布”“记到组织记忆”写成可区分的动作。
4. **让颜色服务当前任务。** 橙粉负责识别，玫粉用于低风险创作入口，深墨用于审批、权限和治理。错误与删除同时配图标、原因、后果和必要确认。详见提案第 12–13 页与 [颜色实测](assets/contrast.csv)。

[完整品牌提案](WorkspaceX-Brand.pdf) · [工作技能清单](Work-Skills.csv) · [外部研究来源](assets/references.md)
