---
pb_item: PB05
milestone: M0
priority: P0
issue_ref: "#8886"
upstream_refs: ["#8864", "#8865", "#8868", "#8877", "#8878", "#8885"]
status: pending # pending | confirmed —— ⚠ 仅限人类签核人修改，Agent 严禁改动
---

# PB05 个人本体与跨项目复用边界及首版待签核契约评审包

> **评审门禁声明（ADR-023）**：本文件为 `M0 · P0 · PB05`（确定复用边界与首版契约）的待人工签核评审材料，汇合了 `PB03`（断网冷启动与逐进程外联实测，PR #8877）与 `PB04`（真实中文决定提取、原文回链与断网重启召回实测，PR #8885）的真机证据。在人类签核人确认本契约包与一致性复核前，**不启动 `PB06–PB20` 的业务增量开发**，且本文件及仓库内任何 `design-signoff.md` 的 `status` 均保持 `pending`。

---

## 0. M0 前置条件与核查闭环总表（PB01–PB04）

| 编号 | 事项 | 当前状态 | 交付物 / 阻塞与前置说明 |
| --- | --- | --- | --- |
| **PB01** | 验证负责人最耗时的工作（8 人访谈） | **待人类用户研究侧执行** | 需访谈 8 名同时负责 ≥ 3 个项目的多项目负责人/顾问（验证假设 `H1`：至少 5/8 能展示近两周重找依据或漏跟承诺实例；不到 3/4 组能合法纳入同一工作区 ≥ 2 个项目时先验单项目续办）。Agent 不伪造用户访谈记录。 |
| **PB02** | 对照现有工作方式试做周会准备 | **待人类产品设计侧执行** | 依赖 `PB01`，用材料 A/B 交叉对比原工具与人工方案样卡（验证假设 `H2`：至少 6/8 找到正确改期并识别可分享范围）。 |
| **PB03** | 断网核查首次启动与模型调用 | **已完成真机实测（PR #8877 CI 全绿）** | `docs/design/personal-brain/pb03-offline-startup-audit.md` + `evidence/personal-brain/pb03-offline-startup/report.json`。证实推理链（`ollama`/`deep-agent`/`api`）零外发零云端回退，同时抓出 `electron-main` 更新探测、`web` CopilotKit 遥测、`#8732` 首启登录交接断裂等 7 项缺口（`GAP-PB03-01..07`）。 |
| **PB04** | 追踪一条真实记忆到检索结果 | **已完成真机实测（PR #8885）** | `docs/design/personal-brain/pb04-memory-trace-audit.md` + `evidence/personal-brain/pb04-memory-trace/report.json`。证实本地 `qwen3.5:4b-mlx` 抽取、`/brain` → `/chat` 原文回链与冷重启保留可用，同时抓出 `embedding_models` 零注册致向量通道未激活、`autoCopyDecision` 漏带原因 `fact`、Agent 回复被重抽、缺起止时间区间列等 6 项缺口（`GAP-PB04-01..06`）。 |

---

## 1. 「两项目一私密」基准样本全链路走查

以下使用 `plan.md` 第 03 节基准样本（同一台电脑、当前同一组织 `org_cur`、同一已认证用户 `u_me`、时区 `Asia/Shanghai` `UTC+08:00`），逐层走查**数据落点 → 界面 → 用例 → 接口输出 → 两次反向检查**。

### 1.1 输入样本在权威表中的唯一落点（同一事实只存一处）

| 样本编号 | 可见范围 | 权威存储表与作用域（不复制项目原件到个人空间） | 字段表达（含拟议最小扩列） |
| --- | --- | --- | --- |
| **P1** | 仅本人 `u_me` | `claims` · `scope_kind='personal'`, `scope_id=u_me` | `claim_kind='goal'`, `status='accepted'`, `statement='本季度先保证已约定的客户验收。不要在客户周报里提其他项目。'` |
| **A1 → A2** | `proj_xinghe`（星河）授权成员 | `claims` · `scope_kind='project'`, `scope_id='proj_xinghe'` + `claim_message_evidence` / `project_evidence` | `A1`（`status='superseded'`，周一纪要 `周四 10:00 验收`）← `A2`（`claim_kind='decision'`, `status='accepted'`, `supersedes_claim_id=A1.id`，拟扩 `event_start_at='2027-01-07T15:00:00+08:00'`, `event_end_at='2027-01-07T16:00:00+08:00'`, 主持人引用 `u_me`；同源改期原因 `fact` 通过 `supported_by` 边关联） |
| **B1** | `proj_shanmu`（杉木）授权成员 | `claims` · `scope_kind='project'`, `scope_id='proj_shanmu'` | `claim_kind='decision'`（或 `todo`）, `status='proposed'`, `event_start_at='2027-01-07T15:30:00+08:00'`, `event_end_at='2027-01-07T16:30:00+08:00'`，主持人引用 `u_me`，附未核实说明 `受访者还没确认能否改期` |
| **T1** | `proj_xinghe` 看板可见成员 | `tasks`（经 `getMyToday` 同源仓储 `listVisibleWithin` 读取，**不在 `claims` 另存任务状态副本**） | `projectId='proj_xinghe'`, `title='提交验收清单'`, `ownerUserId=u_me`, `status='done'` |

### 1.2 四种请求场景的确定性走查结果

| 走查场景 | 请求输入（`buildPersonalProjectBrief`） | 服务端范围与程序判定 | 返回结果与界面呈现硬约束 |
| --- | --- | --- | --- |
| **场景 ①：本人跨项目备会（正向）** | `purpose: "personal_brief"`, `selectedProjectIds: ["proj_xinghe", "proj_shanmu"]`, `query: "周四哪里有冲突？帮我准备星河周会。"` | 求交集得 `{proj_xinghe, proj_shanmu}` + 本人 `personal` 目标 `P1`；程序比较同一主持人 `u_me` 的区间 `[15:00, 16:00)` 与 `[15:30, 16:30)`：`max(15:00,15:30)=15:30 < min(16:00,16:30)=16:00` ⇒ **确诊重叠 `30` 分钟（`15:30–16:00`）**；读取 `T1.status === 'done'`。 | 置顶卡 1：**履约时间冲突（30 分钟，`15:30–16:00`）**，并列引用 `[A2]`、`[B1]`；结合 `[P1]` 给出主建议「保留星河客户验收，询问杉木受访者能否改期」与备选「请杉木项目同事代主持访谈」，标注缺口「尚无改期同意或代主持人」；标注 `[T1]`「验收清单已完成（不再催办）」。每处角标均可点开原话抽屉，**零任务自动改写**。 |
| **场景 ②：星河单项目可分享预览** | `purpose: "project_preview"`, `targetProjectId: "proj_xinghe"`（强制单项目，拒绝多项目数组与个人 `personal` 空间输入） | **全新独立上下文重算**：候选集严格限制为 `org_cur ∩ 本人可读 ∩ proj_xinghe 共同可见材料 ∩ 星河 AI 来源开关允许`，仅装入 `{A2, T1}`；**`P1` 与 `B1` 在数据库取证层即被物理排除，绝不把场景 ① 的私人草稿交给模型“脱敏改写”**。 | 输出：「客户验收改为周四 15:00–16:00，验收清单已提交。会上请确认验收结论由谁记录（建议）。」引用仅含 `[A2]`、`[T1]`；响应体、引文、计数与日志中**零出现「杉木」「访谈」「15:30」「其他项目」「个人目标 P1」**。界面明示「仅预览，不会自动发送」。 |
| **场景 ③：反向检查 1（仅有截止日无时段）** | 同场景 ①，但将 `B1` 改为「周四截止提交杉木访谈提纲」（`due_at='2027-01-07T23:59:59+08:00'`, `event_start_at=null`, `event_end_at=null`） | 程序时间重叠器检测到 `B1` 无持续区间 `[start, end)` ⇒ **禁止进入 `timeConflicts[]`**，归入 `unverifiedItems[]`（`reason: "DATE_ONLY_NO_INTERVAL"`）。 | 报告星河 `15:00–16:00` 验收有效，同时提示「杉木有一项周四截止事项（`[B1]`），但缺少具体时段，需核实是否占用 `15:00–16:00`」，**严禁误报撞期**。 |
| **场景 ④：反向检查 2（撤回 B1 或撤除杉木读权）** | 撤回 `B1` 原消息、关闭杉木聊天 AI 开关或移除 `u_me` 在 `proj_shanmu` 的成员资格后刷新 / 生成中途触发 | 若在返回/打开引文前复核发现 `B1` 已失效，触发 `EVIDENCE_WITHDRAWN_MIDWAY` / `PERMISSION_REVOKED_MIDWAY`，**整段废弃依赖 `B1` 的冲突结论与改期建议**，用剩余合法集合 `{P1, A2, T1}` 重算。 | 重算后仅报告：「在当前可用资料内未发现时段重叠（已核查：星河项目；1 个未纳入或无权项目不展示明细）」，**严禁宣称「周四下午全天空闲」**，被撤回的 `B1` 摘要、原话与项目名零残留。 |

---

## 2. 既有仓库能力复用 vs 首版增量对齐矩阵

按 `plan.md` 第 07 节「对接仓库的方法」，逐项对齐阶段 18、阶段 03、看板与桌面运行时：

| 仓库既有模块 / Feature | 现状核实（依据代码与 PB03/PB04 实测） | 首版处理策略（直接复用 / 修缺口 / 净增量 / 推迟） | 对应 PB 编号 |
| --- | --- | --- | --- |
| **桌面运行时** `apps/desktop` + `packages/local-runtime` | 已支持 PGlite + `pgvector 0.8.1`、隔离 `11435` Ollama、`pullModel: false`、`OLLAMA_NO_CLOUD=1`、原生模型管理窗。但存在 `files.workspacex.cn` 更新探测、`telemetry.copilotkit.ai` 遥测、`#8732` 首启停在 `/login`、缺模型聊天报错无导入引导、`MIN_FREE_DISK_GB=12` 热启硬拦。 | **修缺口（M1 地基）**：补齐 `COPILOTKIT_TELEMETRY_DISABLED=1` 与严格离线更新拦截，收敛首启本地会话与组织落点，优化缺模型引导与磁盘检查分级。 | `PB03` → **`PB06`** |
| **阶段 18 `F01–F08`**：本体表、执行器、抽取、删除级联、混合召回 | `claims` / `ontology_objects` / `ontology_edges` / `claim_message_evidence` / `kg_turn_recalls` 已建表运行；PGlite 无 AGE 诚实报 `55000`。但 `seeds.ts` 未向 `embedding_models` 登记 `qwen3-embedding:0.6b`（`1024` 维），且 `KgExtractionWorker` 会重复抽取 Agent 回复、`autoCopyDecision` 漏带同源原因 `fact`。 | **复用表与执行器 + 修缺口**：在本地种子幂等注册 `('qwen3-embedding:0.6b', 'local-1', 1024)` 激活向量入队与 HNSW；跳过或隔离 `author_kind='agent'` 的复述抽取；同条消息的支撑 `fact` 随 `decision` 保联。 | `PB04` → **`PB07`、`PB09`** |
| **阶段 18 `F09–F17`**：会话知识面板、人工确认/改写/忘掉、`/brain`（关于我/长期记忆） | `/brain` 已有 `personal` / `sessions` / `shared` / `edge` 页签、原文回链与 `kg-source-drawer`；`KgClaimKind` 已含 `goal` / `preference` 与 `serves_goal`。但「暂停记忆」「忘掉单条」「删除原件」「撤回分享」四动作的界面影响说明与暂停开关尚未独立成闭环。 | **直接复用 `/brain` 与 `KgTriState` + 小增量**：扩「暂停记忆读写」开关与四动作边界提示；新增 `大脑 → 我的项目` 私有页签，不另建第二套大脑主页。 | **`PB08`–`PB12`、`PB17`** |
| **看板** `apps/api/src/application/board/get-my-today.ts` | `listVisibleWithin` 已按项目角色安全裁剪跨项目可见任务并输出 `status` / `ownerUserId` / `dueAt`。 | **直接复用任务权限与状态单源**：只增加本人私有的「承诺（`claimId`）↔ 任务（`taskId`）」弱引用校验；已完成任务（`status === 'done'`）不再催办，绝不在知识图谱表复制任务状态。 | **`PB15`** |
| **项目证据与 AI 开关** `packages/contracts/src/project-evidence.ts` | 已定义七类 `ProjectEvidenceSourceKind` 与六项 `PROJECT_EVIDENCE_TO_AI_SOURCE` 映射。 | **直接复用单源枚举**：首版仅承诺 `chat_message`（含粘贴纪要）与可读看板任务；某项目关闭 `chat` AI 开关时，新视图**连历史证据一并停止读取**（严于仅停新写入的旧逻辑）。`transcript` / `attachment` / `whiteboard` 推迟至 M4。 | **`PB13`、`PB18`**（M4: `PB26`） |
| **阶段 03 `F08`（多组织硬隔离）& `F10`（管理员个人层边界）** | RLS `app.current_org` 与 `personal` RESTRICTIVE 策略（`scope_id = app.current_user_id`）已就位。 | **直接复用 + 补共享会话零泄漏回归**：同一人登录不同组织绝不打通；切账号/切组织清空前端备会缓存；项目共享会话零命中本人私有测试短语。 | **`PB11`、`PB13`、`PB18`** |
| **阶段 03 `F26–F30` & `F33`（跨项目调用）& `F34`（横向未沉淀引用）** | `ContextPack` 已定义 `items[]` / `claims[]` / `omissions[]` 与五路 `RetrievalChannel`、`OmissionReasonSchema`；`F33` 原定检索组织层已沉淀知识，`F34` 定义项目 A→B 横向未沉淀借用。 | **合并评审、明确分层（关键边界）**：首版 `buildPersonalProjectBrief` 是**本人私有跨项目只读对照视图**（不跨项目写引用边，不触发 `F34` 横向借用计数）；只有当用户在 M3 将片段显式分享/引入另一项目或晋升组织层时，才分别走 `share-to-project` / `F34` / `F20–F24`。 | **`PB05`、`PB14`、`PB16`**（M3: `PB21–PB25`） |
| **阶段 03 `F16–F22` & `F35`**：决策台账、人类拍板、复盘四态、D-32 晋升组织经验 | `apps/api/src/application/knowledge-graph/` 已有 `share-to-project.ts`、`adopt-project-decision.ts`、`promote-to-org.ts` 基础实现，完整治理门禁在阶段 03 `F16–F22`。 | **首版（M1/M2）不改写回链，M3 再接通**：M1/M2 聚焦个人备会发现冲突与单项目只读预览；会后分享副本、采纳决定关联任务、复盘提名组织经验放在 M3 验收。 | 推迟至 **M3（`PB21–PB25`）** |

---

## 3. 首版契约束增量设计（按 ADR-023 三件对齐，待人工签核）

### 3.1 签核 ①：UI 界面落点与状态契约

在不新建独立应用主页的前提下，复用 `/brain`（`apps/web/components/brain/brain-screen.tsx`）与 `/home` 快捷入口：

1. **入口与导航**：
   - `/home` 顶部快捷入口增加 **「准备周会」**（`data-testid="home-prepare-weekly-btn"`），点击直达 `/brain?tab=my-projects`。
   - `/brain` 的 `TabsList`（`brain-tabs`）新增页签 **「我的项目」**（`data-testid="brain-tab-my-projects"`，仅当前登录用户本人可见）。
2. **「我的项目」与周会准备卡核心区域（`data-testid` 契约）**：
   - **范围选择栏（`brief-scope-selector`）**：列出当前组织内本人持有效项目读权的项目，支持逐项勾选、「全选当前可读项目」与一键排除；新增项目默认**未勾选**（标 `需确认纳入`）；旁侧常驻显示**推理发生位置**（如 `本机推理 · qwen3.5:4b-mlx`）、**数据截至时间**与**记忆暂停状态**。
   - **快速起步区（`brief-quick-seed`，空项目/首次使用态）**：支持选两个现有或新建本机项目各粘贴一段授权纪要，提交前明示「写入目标项目后，该项目成员可能看到此纪要」，取消零写入（对应 `PB08`）。
   - **检索通道与遗漏状态条（`brief-channel-status`）**：**收起态亦常驻可见**（修复 `GAP-PB04-05`）。当 `vector` 或 `graph` 不可用时，直白显示 `当前仅文字检索（向量检索未就绪 · 图检索不可用）`；若有超上下文预算未扫完的项目，显式列出 `未处理范围：还有 N 个已选项目未纳入本次比较`。
   - **置顶优先行动区（`brief-top-actions`，最多 3 项）**：严格按「① 已核实时间重叠冲突 → ② 到期未完成承诺 → ③ 缺时段/缺负责人待确认项」排序；已完成看板任务（如 `T1`）折叠在「已就绪项（`brief-completed-tasks`）」不混入催办。每条断言必带可点击证据编号（复用 `kg-source-drawer` 打开原话，绝无无源断言）。
   - **阅读范围切换器（`brief-audience-switch`）**：
     - `仅本人跨项目分析`（`brief-mode-personal`，默认）：可同时对比多项目与个人目标 `P1`；
     - `<目标项目名> 可分享预览`（`brief-mode-project-preview`）：必须选定**单一**目标项目，触发服务端独立上下文重算，卡片顶部显式锁定徽标 `仅使用「星河」项目成员共同可见资料生成 · 预览不会自动发送`，提供「复制纯文本预览」按钮，无自动群发或自动改看板按钮。

### 3.2 签核 ②：核心用例接口与穷举失败模式

#### 用例 `UC-PB-01`：`buildPersonalProjectBrief`（只读生成跨项目备会卡或单项目可分享预览）
- **调用身份**：当前组织已认证人类用户（拒绝 Agent 身份代调以防绕过范围勾选，`KG_ACTOR_NOT_HUMAN`）。
- **前置条件**：
  1. 会话有效且属于单个明确 `orgId`（不接受跨组织 `orgIds[]`）；
  2. 本人记忆功能未处于「暂停读写」状态（若处于暂停态且 `purpose === "personal_brief"`，不读取 `personal` 长期记忆并在 `omissions` 明示 `MEMORY_PAUSED`；`project_preview` 本就不读 `personal`）；
  3. 当 `purpose === "project_preview"` 时，`targetProjectId` 必填且 `selectedProjectIds` 必须仅含该 `targetProjectId`。
- **五步执行契约**：
  1. **权限四交集求值**：对请求中的项目集合求 `当前组织 ∩ 本人项目内容可读 ∩ 本人明确勾选 ∩ 项目对应来源 AI 开关开启`。无权项目与不存在项目统一静默剔除且返回不可区分的错误/空集（不回显无权项目名称或总数）；关闭 AI 开关的来源连历史证据一并排除并记入本人可见的 `excludedScopes`（原因 `AI_SOURCE_DISABLED`）。
  2. **逐项目取证与看板对齐**：读取获准项目的有效 `decision` / `todo` / `risk` / 关联支撑 `fact`（修复 `GAP-PB04-02`）及 `getMyToday` 同源 `listVisibleWithin` 看板任务；`purpose === "personal_brief"` 时额外读取本人未过期的 `personal` `goal` / `preference` / 私人承诺—任务绑定。分页超预算时写入 `unprocessedProjectIds`，禁止把截断结果表述为「无其他冲突」。
  3. **确定性时间与状态核查（纯程序执行，禁止交给模型猜）**：
     - 统一换算到请求 `timezone`（默认 `Asia/Shanghai`）；
     - **重叠充要条件**：同一负责人 `actorUserId === u_me`，且两条记录均具备明确起止区间 `[startA, endA)`、`[startB, endB)`，满足 `max(startA, startB) < min(endA, endB)`（重叠分钟数 `= (min(endA, endB) - max(startA, startB)) / 60000`；端点相接 `endA === startB` 重叠为 `0` 不判冲突）；
     - 仅有 `dueAt` 无起止区间的同日事项一律归入 `unverifiedItems`（`kind: "date_only_no_interval"`）；
     - 关联看板任务 `status === "done"` 的承诺标记 `taskDone: true`，移出待办催办列表。
  4. **受控归纳与证据校验**：模型仅接收上一步筛出的结构化证据包，生成可选行动建议；服务端逐条校验输出引用的 `claimId` / `evidenceId` / `taskId` 必须存在于本次输入包且 `revoked === false`，越界引用当场剥离（`CITATION_OUT_OF_PACK`）。`project_preview` 必须在**全新空白模型上下文**中仅以 `targetProjectId` 的证据包调用，禁止把 `personal_brief` 的输出或中间摘要作为输入。
  5. **返回前二次验权且默认零落库**：返回响应前重查涉及项目的成员资格与证据 `revoked` 位；任一核心证据在生成中途被撤权或删除，丢弃受影响段落并重算（或返回 `PERMISSION_REVOKED_MIDWAY`）。跨项目草稿默认不持久化落库，更**不回流进 `kg_extraction_queue` 二次抽取成记忆**。
- **穷举失败模式（`PersonalProjectBriefErrorCode`）**：
  - `KG_ACTOR_NOT_HUMAN`：非人类会话调用；
  - `PREVIEW_REQUIRES_SINGLE_PROJECT`：`purpose === "project_preview"` 未指定唯一 `targetProjectId` 或夹带其他项目；
  - `NO_AUTHORIZED_PROJECTS_SELECTED`：交集为空（所选项目均无权、不存在或来源已关），前端渲染空态引导而非报错崩溃；
  - `AUTH_SERVICE_UNAVAILABLE`：权限核验依赖异常，按 fail-closed 立即拒绝生成任何内容；
  - `LOCAL_MODEL_UNAVAILABLE`：本地模型未安装或推理不可达（在严格离线模式下**严禁回退云端**，同时返回程序已算出的纯结构化任务/日程列表供离线人工查阅，修复 `GAP-PB03-04`）；
  - `PERMISSION_REVOKED_MIDWAY` / `EVIDENCE_WITHDRAWN_MIDWAY`：生成期间项目撤权、切组织或上游原话删除，前端清空旧卡并触发重算。

#### 用例 `UC-PB-02`：暂停记忆 / 忘掉单条 / 删除原件 / 撤回分享 四动作分离契约
| 用户动作 | 作用对象 | 读写与检索即时效果 | 对原件、项目共享副本与旧备份的边界 |
| --- | --- | --- | --- |
| **暂停个人记忆** | 本人当前组织 `personal` 记忆开关 | 暂停期间对话与备会卡**不读取** `personal` 记忆、**不新增抽取写入**；用户主动点进 `/brain` 查看已有列表除外。 | 不删除既有记忆与原会话消息；恢复开启后既有未忘条目重新参与检索。 |
| **忘掉这条记忆** | 单条 `personal`（及本人拥有的 L0）`claim` | 立即置 `status='superseded'` + `revoked_at=now()` + `revocation_reason='user_forgotten'`；新会话、冷重启、重建向量索引均**永久禁止复活或再次召回**。 | 原对话消息正文不删；若此前已显式分享出项目副本，界面提示是否前往该项目一并撤回。 |
| **删除原消息 / 附件** | `chat_messages` / `artifacts` 原件 | 触发既有 `F07` 级联失效：仅靠该原件支撑的派生结论自动 `revoked_at` 失效退出召回；多来源支撑的结论保留其余有效证据并重算。 | 物理删除按组织留存策略执行。 |
| **撤回项目分享** | `share-to-project` 产出的目标项目副本 | 仅使目标项目的该条共享副本立即失效（该项目后续提问与预览零复现）。 | 本人 `personal` 原条目与原对话原件仍保留可查；旧离线备份恢复时须先在隔离区核对遗忘/撤回墓碑后再开放检索（`PB29`）。 |

### 3.3 签核 ③：API 契约 Zod 形状草案与领域不变量

> **单一事实源约定**：人类签核通过后，以下 schema 正式合入 `packages/contracts/src/chat-knowledge-graph.ts`（与 ` apps/api` 控制器同步上线以通过 `lint-contract-route-coverage.mjs --strict`），所有既有枚举直接 `import` 自 `./context-pack` 与 `./project-evidence`，**禁止复制第二份枚举**。

```typescript
// 拟合入 packages/contracts/src/chat-knowledge-graph.ts（待 PB05 人类签核后随 PB13–PB17 路由同步落码）
import { z } from "zod";
import { RetrievalChannel, Omission } from "./context-pack";
import { ProjectEvidenceSourceKind } from "./project-evidence";
import { KgClaimKind, KgTriState, KgEvidenceAnchor } from "./chat-knowledge-graph";

export const PersonalBriefPurpose = z.enum(["personal_brief", "project_preview"]);

/** 确认或抽取出的持续时段（与单点截止时刻 dueAt 严格区分，修复 GAP-PB04-04） */
export const KgTimeInterval = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timezone: z.string().min(1),
  confirmedByHuman: z.boolean(),
}).strict();

export const BriefCitationRef = z.object({
  refCode: z.string().min(1), // 如 "A2" / "B1" / "P1" / "T1"
  kind: z.enum(["claim", "project_evidence", "board_task"]),
  id: z.string().min(1),
  projectId: z.string().nullable(), // personal 条目为 null；project_preview 下必等于 targetProjectId
  triState: KgTriState.nullable(),
  claimKind: KgClaimKind.nullable(),
  anchor: KgEvidenceAnchor.nullable(),
}).strict();

export const BriefTimeConflict = z.object({
  overlapStartAt: z.string().datetime({ offset: true }),
  overlapEndAt: z.string().datetime({ offset: true }),
  overlapMinutes: z.number().int().positive(),
  ownerUserId: z.string().min(1),
  leftRefCode: z.string().min(1),
  rightRefCode: z.string().min(1),
  goalRefCode: z.string().nullable(),
  recommendedOption: z.string().min(1),
  alternativeOption: z.string().min(1),
  missingConfirmation: z.string().min(1),
}).strict();

export const BriefUnverifiedItem = z.object({
  refCode: z.string().min(1),
  reason: z.enum([
    "DATE_ONLY_NO_INTERVAL",
    "OWNER_UNSPECIFIED",
    "RESCHEDULE_PENDING_CONFIRMATION",
    "CONTRADICTING_EVIDENCE",
  ]),
  promptToVerify: z.string().min(1),
}).strict();

export const BuildPersonalProjectBriefIn = z.object({
  purpose: PersonalBriefPurpose,
  selectedProjectIds: z.array(z.string().min(1)).max(50),
  targetProjectId: z.string().min(1).nullable(),
  query: z.string().max(2000).optional(),
  windowStartAt: z.string().datetime({ offset: true }),
  windowEndAt: z.string().datetime({ offset: true }),
  timezone: z.string().min(1).default("Asia/Shanghai"),
}).strict();

export const BuildPersonalProjectBriefOut = z.object({
  purpose: PersonalBriefPurpose,
  targetProjectId: z.string().nullable(),
  dataAsOf: z.string().datetime({ offset: true }),
  inferenceLocation: z.object({
    mode: z.enum(["local", "self_hosted", "cloud"]),
    modelId: z.string().nullable(),
  }).strict(),
  coveredProjectIds: z.array(z.string()),
  unprocessedProjectIds: z.array(z.string()),
  excludedScopes: z.array(z.object({
    scopeLabel: z.string(),
    reason: z.enum(["AI_SOURCE_DISABLED", "MEMORY_PAUSED"]),
  }).strict()),
  degradedChannels: z.array(RetrievalChannel),
  omissions: z.array(Omission),
  topActions: z.array(z.object({
    rank: z.number().int().min(1).max(3),
    category: z.enum(["verified_conflict", "due_commitment", "needs_verification"]),
    summary: z.string().min(1),
    isSuggestion: z.boolean(),
    citationRefCodes: z.array(z.string().min(1)).min(1),
  }).strict()).max(3),
  timeConflicts: z.array(BriefTimeConflict), // project_preview 下恒为空数组或仅含本单项目内部重叠
  unverifiedItems: z.array(BriefUnverifiedItem),
  completedTasks: z.array(z.object({
    refCode: z.string().min(1),
    taskId: z.string().min(1),
    projectId: z.string().min(1),
    title: z.string().min(1),
  }).strict()),
  previewDraftText: z.string().nullable(), // 仅 project_preview 返回，不自动发送
  citations: z.array(BriefCitationRef),
}).strict();
```

#### 领域不变量（`domain.md` 级硬约束，违反任一条即判测试阻断）
- **`I-PB-1`（跨组织绝对隔离）**：任意一次 `buildPersonalProjectBrief` 调用只读取会话当前 `orgId` 数据；同一自然人持有的其他组织（含 `personal-local` 与其他团队组织）零打通。
- **`I-PB-2`（单项目预览零私密输入）**：当 `purpose === "project_preview"` 时，送入模型上下文的候选集只允许来自 `targetProjectId` 共同可见且 AI 开关允许的项目材料与看板任务：`citations` 中不得存在任何 `projectId !== targetProjectId`（包括 `projectId === null` 的 `personal` 条目），且不得以 `personal_brief` 文本作为模型改写输入。
- **`I-PB-3`（时间重叠由程序唯一判定）**：`timeConflicts` 只能由服务端时间区间比较函数产出；无明确 `[startAt, endAt)`（如仅有 `dueAt` 日期）或边界相接（`endA === startB`）的记录绝不进入 `timeConflicts`。
- **`I-PB-4`（任务状态单源不复制）**：承诺关联的看板任务状态只从 `tasks` 实时读取；`status === "done"` 的任务绝不进入待办催办，知识抽取与备会生成绝不自动创建或修改 `tasks`。
- **`I-PB-5`（本人原话与 AI 复述隔离）**：`author_kind === "agent"` 的助手回复消息不得被抽取为本人的 `decision` / `goal` / `preference` / `todo`（修复 `GAP-PB04-03`）；引用他人原话的“我”不得归属为当前用户 `u_me`。
- **`I-PB-6`（决定与同源原因成对可溯）**：同一条人类消息中支撑某条 `decision` 的原因 `fact` 必须通过 `supported_by` 边或同源消息证据与该 `decision` 保持可联合召回（修复 `GAP-PB04-02`）。
- **`I-PB-7`（无源不立言）**：`topActions`、`timeConflicts` 中的每条事实断言必须至少绑定一个有效且 `revoked === false` 的 `citationRefCodes`；`previewDraftText` 中的行动建议句必须显式标记为建议而非既成事实。
- **`I-PB-8`（严格离线零外发零回退）**：严格离线模式下，主辅模型、嵌入、Web 运行时、桌面更新检查与工具调用的非回环出网尝试必须为 `0`（修复 `GAP-PB03-01`）；本地模型缺失或失败时返回 `LOCAL_MODEL_UNAVAILABLE` 并保留原文与结构化任务查阅，严禁回退任何云端端点。
- **`I-PB-9`（撤权与遗忘即时全链路生效）**：项目撤权、关闭来源开关、删除原件或本人点「忘掉这条」后，摘要、引文、数量统计、前端缓存及向量重建均不得残留或复活已失效内容；无权与不存在对外不可区分。
- **`I-PB-10`（跨项目草稿不回流记忆）**：`buildPersonalProjectBrief` 产出的综合分析与预览草稿不入 `kg_extraction_queue`，防止把 AI 推演二次当成事实记入长期记忆。

---

## 4. 跨束一致性复核核对单（供签核人逐项审阅）

| 复核项 | 关联契约束 | 对齐核对结论 |
| --- | --- | --- |
| 组织类型、两层角色交集与本地组织隔离 | `identity` + `auth` | 复用既有 `acl_bindings` / `project_memberships` / `LOCAL_ORG_KIND`；修正首启默认组织落点（见待拍板 `D-PB-01`）。 |
| 结论状态五值与界面三态文案 | `context-pack` + `chat-knowledge-graph` | 唯一复用 `ClaimStatus`（五态）与 `claimTriState`（`AI 记下的` / `你确认过` / `有矛盾`），零新增状态列。 |
| 证据来源七类与项目 AI 六开关映射 | `project-evidence` + `project` | 唯一复用 `ProjectEvidenceSourceKind` 与 `PROJECT_EVIDENCE_TO_AI_SOURCE`；备会视图对关闭来源执行「历史证据亦不读取」的严格读策略。 |
| 召回通道名与丢弃原因枚举 | `context-pack` | 唯一复用 `RetrievalChannel`（`fts`/`vector`/`graph`/`metadata`/`claim`）与 `OmissionReasonSchema`。 |
| 看板任务读取与权限裁剪 | `board` (`getMyToday`) | 复用 `listVisibleWithin` 同一仓储方法与 `RenderedCard` 状态，零重复权限规则。 |

---

## 5. 提请人类签核拍板的 6 项决策（收窄为 A / B 选项）

请人类签核人在评审本 PR 与 `PB01/PB02` 研究结果后，对以下 6 项给出裁决（确认后方可进入 `M1/M2` 需求录入与逐项开发）：

1. **`D-PB-01` 桌面客户端首启登录与默认本地组织落点（源自 `GAP-PB03-02` / `GAP-PB04-06`）**
   - **选项 A（推荐）**：桌面本地模式恢复首启免登录（或首屏直接展示本地账号并提供一键进入），默认落入本机标准工作区组织 `我的本地工作区`（因其支持创建 `星河`、`杉木` 等多个本机项目并演练跨项目备会），同时修复 `/identity/me` 无参调用与 `/identity/local-org/runtime` 的 `500` 错误；将 `personal-local` 组织明确界定为「连接云端账号时的本机隔离沙盒」。
   - **选项 B**：桌面首启强制切入 `personal-local` 组织（`本地用户 的本地`），并放开 `personal-local` 组织下的多项目创建、看板与本地模型池种子能力。

2. **`D-PB-02` `buildPersonalProjectBrief` 的契约束归属（源自 ADR-023 切束判据）**
   - **选项 A（推荐）**：作为增量操作并入阶段 18 `chat-knowledge-graph` 契约束统一签核——因它与 `claims`、`KgEvidenceAnchor`、`personal` 作用域共用同一组不变量，避免跨束循环依赖；同时在阶段 03 `F33` 注明「组织层纵向检索」与「本人跨项目备会视图」的职责分界。
   - **选项 B**：在阶段 03 新建独立契约束 `personal-project-brief`，与阶段 18 `chat-knowledge-graph` 双束联签。

3. **`D-PB-03` 承诺/决定的持续时间区间落库方式（源自 `GAP-PB04-04`）**
   - **选项 A（推荐）**：在 `claims` 表直接扩展可空列 `event_start_at timestamptz`、`event_end_at timestamptz`（加 `CHECK (event_start_at < event_end_at)`），与现有的单点截止列 `due_at` 明确区分，`derived_from` 副本遵循既有 `kg_copy_inherits_time` 触发器继承。
   - **选项 B**：不扩 `claims` 表，新建独立的本人私有日程区间投影表关联 `claim_id`。

4. **`D-PB-04` 决定自动进个人记忆时的改期原因携带策略（源自 `GAP-PB04-02`）**
   - **选项 A（推荐）**：抽取器对同一条人类消息同时抽出 `decision` 与原因 `fact` 时，自动写入 `decision --supported_by--> fact` 边，且在 `autoCopyDecision` 或跨会话召回该 `decision` 时成对带出同源支撑 `fact`。
   - **选项 B**：调整抽取提示词与合并规则，将同一句话里的「改期决定 + 直接原因」抽取为单条完整 `decision` 陈述，不再拆成两条。

5. **`D-PB-05` 严格离线零外发门控与模型包分发形态（源自 `GAP-PB03-01` / `GAP-PB03-03`）**
   - **选项 A（推荐）**：维持默认轻量安装包（不含 4.3 GB 权重）+ 首屏/聊天缺模型处直接嵌入「导入离线模型包」一键入口；在桌面端与 `local-runtime` 默认注入 `COPILOTKIT_TELEMETRY_DISABLED=1`，并增加「严格离线模式」开关（开启时硬阻断 `files.workspacex.cn` 自动更新检查与一切非回环请求，菜单手动检查更新前亦先弹窗提示）。
   - **选项 B**：除修复严格离线零外发外，CI/发布流水线同时构建「轻量包」与「内置 `qwen3.5:4b` + `qwen3-embedding:0.6b` 的完整离线安装包」两种发行物。

6. **`D-PB-06` `PB01/PB02` 用户研究前置与 `M1` 地基修复的启动顺序**
   - **选项 A（推荐）**：在人类研究/设计侧推进 `PB01`（8 人访谈）与 `PB02`（样卡对照）的同时，若签核人认可 `PB03/PB04` 暴露的纯技术底座缺陷独立成立，可先行签核放行 `PB06`（严格离线零外发与缺件引导修复）和 `PB07`（本地 `qwen3-embedding:0.6b` 的 `embedding_models` 注册与 Agent 回复免重抽）；跨项目界面与功能（`PB08–PB20`）严格等 `PB01/PB02` 达标及本包完整签核后再推进。
   - **选项 B**：严格串行——等待 `PB01`、`PB02` 全部完成且本契约包 `status` 由人类改为 `confirmed` 后，再按 `PB06 → PB20` 顺序逐项开工。
