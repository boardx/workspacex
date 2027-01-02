# PB04 全链路记忆追踪核查报告：中文决定提取、原文回链、向量/AGE 状态与断网重启召回

- **关联事项**：M0 · P0 · `PB04`（追踪一条真实记忆到检索结果，Refs #8878）
- **上游设计依据**：PR #8865 `docs/design/personal-brain/{plan.md,brief.html,backlog.xlsx}`、`docs/adr/ADR-112-local-edition-storage-and-sync.md`、`docs/adr/ADR-114-apache-age-ontology-graph-projection.md`、阶段 18 `F02` / `F06` / `F08` / `F11`–`F13`
- **核查基线**：`origin/develop` @ `654c30177a94a980b96a3a6a02e2b86a4172bee4`
- **可复现探针脚本**：`scripts/local-bundle/verify-pb04-memory-trace.mjs`
- **入库实测证据目录**：`evidence/personal-brain/pb04-memory-trace/`（含结构化 `report.json`、知识图谱后端日志摘要 `pb04-api-kg-key.txt` 与 8 张全链路界面截图）

---

## 1. 核查目标与实验设计

按 `PB04` 验收标准，在 macOS `sandbox-exec` 内核级禁非回环 IP 出网环境（公网预检 `EPERM fetch failed`）与真实本地模型（`qwen3.5:4b-mlx` + `qwen3-embedding:0.6b`）下，从客户端界面真实输入一条含**项目、新时段、主持人、改期原因**四要素的中文决定：

> **输入原话**：`我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持，因为客户周四上午临时有内部评审。`

围绕该条输入逐项核实 7 个环节：**① 本地组织结构 → ② 抽取三道开关 → ③ 真实提取与落表 → ④ `/brain` 到 `/chat` 原文回链 → ⑤ 向量模型登记与实际落库 → ⑥ Apache AGE 状态 → ⑦ 完整关闭客户端并断网冷重启后的跨会话召回（对比实体问法与无字面重合的同义问法）**，用数据库行级证据与界面截图区分**已实现能力**与**真实缺口**。

---

## 2. 七环节端到端实测结果总览

| 环节 | 核查内容 | 真机实测事实（引用 `report.json`） | 判定 |
| --- | --- | --- | --- |
| **① 本地组织** | `organizations`、`models`、会话默认组织与冷重启保持 | PGlite 含 `org-platform`、`我的本地工作区`（`kind: "organization"`）与 `本地用户 的本地`（`kind: "personal-local"`）。因 `#8732` 收紧 `#wsx-local-session`，首启表单登录后默认进入 `我的本地工作区`（`org-c531a66de5fd292b`）；`seed-local-models.ts` 仅在该组织种入 1 行 `qwen3.5-4b`（`status: "待测试"`），`personal-local` 组织在 `models` 表为 `0` 行。冷重启（`23,255 ms`）后会话经 `localStorage` 自动恢复直达 `/home`。另发现无 `?orgId=` 调 `GET /identity/me` 与调 `GET /identity/local-org/runtime` 均返 `500 internal_error`。 | **部分实现（存在双组织落点分裂与 2 处接口 500）** |
| **② 抽取三道开关** | 部署 provider、部署表开关、组织表开关 | ① `KERNEL_MODEL_PROVIDER=ollama` → `deploymentCapable: true`；② `kg_extraction_state` 单行表 `enabled: true`（`enabled_at: 2026-12-30T07:31:06.940Z`）；③ `kg_org_extraction_settings` 为 `0` 行，按迁移 `20260926100000` 缺省生效 `orgEnabled: true`。注：`kg_consolidation_state.enabled = false`。 | **已实现（三道门控均按设计开启，未绕过）** |
| **③ 真实中文决定提取** | `KgExtractionWorker`（`kg-extract@3`）、实体/结论/证据/个人自动副本 | `56,722 ms` 内由本地 `qwen3.5:4b-mlx` 抽出实体 `星河项目` (`project`)、`我` (`person`)、`客户` (`organization`)；从用户原话抽出 L0 `decision`（`clm_9c9cf128...`）与原因 `fact`（`clm_5f38ee73...`），状态均为 `proposed`（`created_by: "model"`），并自动复制 `decision` 到个人长期记忆 L1（`act_00ff9308...-p`，`derived_from` 连边）。**暴露 3 个缺口**：① 原因 `fact` 未随 `decision` 自动进入 L1；② Agent 回复消息（`author_kind = "agent"`）也被重复抽取生成第三条 L0 `decision`（`clm_65720289...`）；③ `valid_to` / `due_at` 全为 `null`，无结构化起止时间区间列。 | **主链已通（存在原因漏复制、Agent 回复被重抽、无时间区间字段 3 处缺口）** |
| **④ 原文回链** | `/brain` 长期记忆展示 → 点击跳回原对话并打开 `kg-source-drawer` | 打开 `/brain` 可见该条个人决定及 `来自你 12/30 的对话`（`brain-origin-link`）；点击后跳至 `/chat/thr-a781a46d...?memory=clm_9c9cf128...`，右侧**自动打开 `kg-source-drawer`**，准确展示 `AI 记下的`、结论正文、用户原话支持摘录、`跳到原消息` 按钮及 `extract` + `autoCopyDecision` 溯源记录（见 `pb04-03-backlink-source-drawer.png`）。 | **已实现（端到端精准回链）** |
| **⑤ 向量登记与落库** | `pgvector`、`embedding_models`、`kg_embedding_outbox`、`object_embeddings`、HNSW | PGlite 已启用 `vector 0.8.1`，本机 Ollama `qwen3-embedding:0.6b` 实测可输出 **`1024` 维**向量（`<= 2000` 维上限）；**但 `embedding_models` 表为 `0` 行**（`seeds.ts` 未注册该模型），导致触发器 `kg_enqueue_embedding()` 直接返回 `NULL`，`kg_embedding_outbox`、`object_embeddings`、`segment_embeddings` 与 HNSW 索引全为 **`0`**，每次召回报 `embedding_unavailable` 降级。 | **未打通（底层模型可用，断在 `embedding_models` 未种子注册）** |
| **⑥ Apache AGE 状态** | `pg_available_extensions`、`ag_catalog`、`kg_graph_neighbors` | PGlite 无 `age` 扩展（`agCatalogPresent: false`），调用 `kg_graph_neighbors` 抛出 SQLSTATE **`55000`**（`KG_GRAPH_UNAVAILABLE: Apache AGE is not installed in this database`）；后端按 ADR-114 记录 `graph_degraded: true`，未用递归 SQL 冒充图检索。 | **符合 ADR-114 预期（桌面 PGlite 无 AGE，显式降级）** |
| **⑦ 断网冷重启召回** | 关闭客户端冷重启后开两段全新会话分别测实体问法与同义无字面重合问法 | 冷重启后 `/brain` 记忆完整保留。**问法 A（含实体词）**经 `fts` 召回答对时间（`周四 15:00 到 16:00`）与主持人，但因原因 `fact` 未进 L1 而答 `现有资料中未提供改期的具体原因`，且收起态隐藏了降级提示；**问法 B（纯同义无字面重合）**在 `fts` 与 `vector` 均未命中时，靠 `withProfileSummary()` 画像兜底（`claim` 通道无条件强注最多 4 条个人条目，`score: 0`）答对并带出引用 chip——验证了**单条样本会被画像强注掩盖向量缺失，超过 4 条后同义问法将失灵**。 | **单条召回可用（暴露原因丢失、画像强注掩盖向量缺失、收起态降级提示隐藏/泛化 3 处缺口）** |

---

## 3. 关键环节深度取证分析

### 3.1 抽取落表与「决定带不走原因 / Agent 回复被重抽」实证
在会话 `thr-a781a46d-c598-40d2-80a3-6692db75cd5d` 中发送中文决定后，PGlite `claims` 与 `claim_message_evidence` 实际写入了 4 行记录：
1. `clm_9c9cf128f77140c2b2923f47b2f5d20f`（`chat_session`, `decision`, `proposed`）：`我们决定把星河项目的客户验收时间改到周四 15:00 到 16:00，并由用户主持。` —— 证据指向人类消息 `f44f5c53...`；
2. `clm_5f38ee7377d34f2fb41d52a726f1976e`（`chat_session`, `fact`, `proposed`）：`用户因为客户周四上午临时有内部评审而推迟验收时间。` —— 证据摘录 `因为客户周四上午临时有内部评审`，指向同一人类消息 `f44f5c53...`；
3. `act_00ff9308766d4af3a111f1137b81d2f5-p`（`personal`, `decision`, `proposed`）：由 `kg-decision-auto-copy`（迁移 `20260926131000_kg_i4283_auto_personal_decision.sql`）自动从第 1 条复制进本人长期记忆，建立 `derived_from` 边并继承证据锚点；**但第 2 条原因 `fact` 未被复制，也无跨结论支撑边带入个人空间**；
4. `clm_65720289f4d14be9ba218648fc48e948`（`chat_session`, `decision`, `proposed`）：`星河项目的客户验收会议改到周四 15:00 到 16:00，由我主持。` —— **证据 `message_id` 竟是 Agent 的礼貌确认回复 `7dfbc255...`**（`收到，已记录：星河项目客户验收会议调整至周四 15:00-16:00…`）！这不仅在会话内造成同一决定出现两条重复记录（前端提示 `已记下 3 条`），更把 Agent 复述的“我/您”与本人原话混在同一知识面板中，直接触碰 `plan.md` 第 01/04 节「区分原话与转述，引用他人的话不能当成本人事实」的边界。

### 3.2 向量链路断点定位（模型已装且 1024 维可用 vs 数据库零注册零入队）
- **模型侧已通**：`packages/local-runtime/src/config.ts` 已配置 `KERNEL_EMBEDDING_MODEL_ID=qwen3-embedding:0.6b`、`KERNEL_EMBEDDING_MODEL_VERSION=local-1`，本机 Ollama `/v1/embeddings` 对 `qwen3-embedding:0.6b` 实测返回 **`1024` 维**浮点向量（符合 `retrieval_embedding_schema.json` `maxDimensions: 2000` 及 `pgvector` HNSW 维度要求）。
- **数据库注册缺失**：查询 PGlite `SELECT * FROM embedding_models` 返回 **`[]`（0 行）**。由于迁移 `20260927200000_kg_s9_claim_embeddings.sql` 中的入队触发器 `kg_enqueue_embedding()` 写有前置短路守卫：
  ```sql
  IF NOT EXISTS (SELECT 1 FROM public.embedding_models) THEN
    RETURN NULL;
  END IF;
  ```
  导致所有新抽取的实体与结论在入库瞬间被静默跳过入队（`kg_embedding_outbox = 0 行`、`object_embeddings = 0 行`），且召回时 `PgKnowledgeRecall.vectorNeighbors()` 因查不到激活模型抛出 `embedding_unavailable`（`pb04-api-kg-key.txt`）。

### 3.3 断网冷重启后两种问法的对照实验：揭开 `withProfileSummary` 的掩蔽效应
客户端完整退出并断网冷重启后，在两段全新个人会话中分别测试：

| 对比项 | 问法 A（含实体词） | 问法 B（纯同义改写，零字面实词重合） |
| --- | --- | --- |
| 提问原文 | `星河项目的客户验收改到周四几点了？由谁主持、为什么改期？` | `这礼拜四下午那场甲方交付确认会是谁负责盯的？` |
| 实际命中通道 | `channels: ["fts"]`, `score: 0.01639` | `channels: ["claim"]`, `score: 0`（`fts` 零命中、`vector` 降级） |
| 后端记录降级通道 | `graph_degraded: true`, `degraded_channels: ["graph", "vector"]` | `graph_degraded: true`, `degraded_channels: ["vector"]` |
| 模型回答结果 | 正确答出 `周四 15:00 到 16:00` 与 `由用户主持`；**漏答改期原因**（答 `现有资料中未提供改期的具体原因`） | 正确答出 `星河项目客户验收会（甲方交付确认会）是由用户主持`，并附可点击引用 chip `[1] 依据你的决定… 来自你 12/30 的对话` |
| 命中机制归因 | CJK 二元分词 `fts` 命中「星河/客户/验收/周四」；但原因 `fact` 留在旧会话 L0 未进 L1 | **`withProfileSummary()`（`domain/knowledge-graph/profile.ts`）每轮个人对话硬编码最多取 4 条个人记忆强塞进上下文**，并非语义向量召回！个人记忆 > 4 条后该同义问法即会失效 |
| 默认收起态降级提示 | **未显示**（`degradedVisibleCompact: false`，因 `citationChipsCount === 0` 被组件隐藏） | 显示泛化提示 `本次回答可能缺少部分背景。请补充相关信息后重试。`（未点明向量/图不可用） |
| 展开「查看记忆检索详情」后 | 显示 `部分记忆未能完成检索（关联和相似）。`（见 `pb04-05-restart-recall-entity-expanded.png`） | 显示 `部分记忆未能完成检索（相似）。`（见 `pb04-06-restart-recall-synonym-expanded.png`） |

---

## 4. 已实现能力 vs 实测缺口清单（供 PB05 签核评审与 M1/M2 排期）

### 4.1 已实现并经断网真机验证的能力
1. **三道抽取开关完整可控**：部署 provider（`KERNEL_MODEL_PROVIDER`）、部署级开关（`kg_extraction_state`）、组织级开关（`kg_org_extraction_settings`）三层门控清晰且在本地版默认闭合可用。
2. **本地 4B 模型异步抽取与状态约束落地**：`qwen3.5:4b-mlx` 能在完全断网条件下抽出中文决定、事实、实体与关系，严格遵守 `status = 'proposed'`、`created_by = 'model'` 与 `claim_message_evidence` 非空原话锚点约束，不阻塞聊天主响应。
3. **个人决定自动汇入长期记忆与 PGlite 冷重启持久化**：人类消息抽出的 `decision` 自动在 `personal` 空间建立 `derived_from` 副本，完整关闭桌面端并断网冷重启后会话登录态与 `/brain` 长期记忆均无损恢复。
4. **`/brain` → `/chat` 原文回链与来源抽屉闭环**：从「大脑 → 我的长期记忆」点击来源链接可直达原会话并自动展开 `kg-source-drawer`，原话摘录与溯源动作一目了然。
5. **Apache AGE 缺失诚实上报**：PGlite 无 AGE 时抛出明确的 `55000 KG_GRAPH_UNAVAILABLE` 并写入 `kg_turn_recalls.graph_degraded` / `degraded_channels`，未用递归 SQL 伪装图检索。

### 4.2 实测暴露的缺口与后续归属

| 缺口编号 | 实测现象与代码定位 | 严重度 | 建议归属事项 |
| --- | --- | --- | --- |
| **GAP-PB04-01** | **本地向量检索全链路未激活（`embedding_models` 零注册 → 零入队 → 零落库 → 零 HNSW）**：尽管随包 `qwen3-embedding:0.6b`（`1024` 维）与 `pgvector 0.8.1` 已就绪，`packages/local-runtime/src/seeds.ts` 未向 `embedding_models` 注册 `('qwen3-embedding:0.6b', 'local-1', 1024)`，导致 `kg_enqueue_embedding()` 丢弃全部入队，`object_embeddings` 为 `0` 行，每次召回 `vector` 通道均报 `embedding_unavailable`。同时需校核本地推理下 `KG_VECTOR_RECALL_TIMEOUT_MS=400` 是否过紧。 | **P0（阻断多于 4 条记忆后的同义语义召回）** | **PB07**（把本地模型接到记忆处理链） |
| **GAP-PB04-02** | **自动入个人记忆（`autoCopyDecision`）丢弃同条消息中的改期原因 `fact`**：用户一句话同时说明「改期决定 + 改期原因」，抽取器拆成 `decision` + `fact` 两条后仅 `decision` 进入 `personal` 空间，导致跨会话问「为什么改期」时模型回答 `现有资料中未提供改期的具体原因`。 | **P0（直接影响周会改期依据追溯）** | **PB05**（契约模型）+ **PB09 / PB16** |
| **GAP-PB04-03** | **抽取队列对 Agent 回复消息（`author_kind = 'agent'`）重复抽取决策**：Agent 礼貌复述用户决定的回复也被抽成新的 `decision` 结论（`clm_65720289...`），造成会话记忆重复计数并混淆「本人原话」与「AI 复述」。 | **P0（污染记忆准确性与主语归属）** | **PB07 / PB09** |
| **GAP-PB04-04** | **决定与承诺缺少结构化起止时间区间与任务关联字段**：抽取 `周四 15:00 到 16:00` 后 `claims` 表中 `valid_to` / `due_at` 均为 `null`，且现有表结构只有单点 `due_at`，无法区分「周四全天截止」与「周四 15:00–16:00 持续时段」，不能支撑确定性的撞期计算。 | **P0（跨项目履约冲突检测核心前提）** | **PB05**（契约定义）+ **PB15 / PB16** |
| **GAP-PB04-05** | **检索降级提示在收起态被隐藏或文案过于泛化**：当回答未输出显式引用角标（`chips.length === 0`，如问法 A）时，`AnswerKnowledgeFooter` 在默认收起态完全不渲染 `kg-recall-degraded`；有角标时收起态仅显示 `本次回答可能缺少部分背景`，未按方案要求直白标示「仅文字检索 / 图检索或向量检索不可用」。 | **P1（离线与降级透明度）** | **PB07 / PB17** |
| **GAP-PB04-06** | **本地双组织落点分裂及两处本地身份接口 `500`**：① 首启表单登录默认进入标准组织 `我的本地工作区`（`models` 仅种在此组织且状态为 `待测试`），而非 `personal-local` 组织（`本地用户 的本地`）；② 不带 `orgId` 调 `GET /identity/me` 与调 `GET /identity/local-org/runtime` 均返回 HTTP `500 internal_error`。 | **P1（本地组织与权限边界一致性）** | **PB05 / PB06** |
