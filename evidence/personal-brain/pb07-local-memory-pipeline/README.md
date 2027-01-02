# PB07 — 把本地模型接到记忆处理链断网真机验收证据（Refs #8937）

## 1. 复现实验命令

```bash
node scripts/local-bundle/verify-pb07-local-memory-pipeline.mjs
```

执行环境为 macOS `sandbox-exec` 内核级禁非回环出网沙箱（`(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`），全程使用真实 PGlite（`pgvector 0.8.1`）、真实 `runMigrations` / `runOwnerSeeds`、真实 NestJS API 与本机 Ollama（`qwen3.5:4b-mlx` + `qwen3-embedding:0.6b`）。

## 2. 关键核验结论（详见同目录 `report.json`）

1. **本地向量登记与 HNSW 索引幂等激活（修复 `GAP-PB04-01`）**：
   - `runOwnerSeeds` 连续执行两次均幂等向 `embedding_models` 登记 `('qwen3-embedding:0.6b', 'local-1', 1024)`，自动触发 `object_embeddings` HNSW 索引构建。
   - 无 Python 深度代理服务时，`LocalOllamaEmbeddingClient` 严格经回环 `127.0.0.1` 调用 Ollama `/v1/embeddings`，拒绝一切非回环地址，零云端回退。
2. **记忆处理开关、向量与图索引状态透明披露**：
   - `GET /knowledge-graph/me/overview` 返回 `pipelineStatus`：三道抽取开关（模型提供方、部署级开关、组织级开关）、向量模型/版本/维度/已索引条数/待处理队列、Apache AGE 图检索可用性（PGlite 诚实报 `false`）以及 `cloudFallbackAllowed: false`。
   - `/brain` 首屏 `BrainMemoryPipelineStatus` 直白呈现当前状态；`AnswerKnowledgeFooter` 在紧凑态有召回结果时亦逐项明示降级通道（`关联` / `相似`）。
3. **真实本地模型抽取、3 次重放幂等与助手回复免重抽（`I-PB-5` / 修复 `GAP-PB04-03`）**：
   - `qwen3.5:4b-mlx` 从中文人类消息抽出 2 条 `status = 'proposed'`、`created_by = 'model'` 且附原话 `excerpt` 的决定候选；
   - 经 `POST /knowledge-graph/threads/:threadId/reindex` 对同一消息重复抽取 3 次，`claims`（4 条）、`ontology_objects`（1 个）、`ontology_edges`（6 条）零新增；
   - 同一会话内 `author_kind = 'agent'` 的助手确认回复经真实模型抽取后，候选承诺被领域守卫过滤，`decision`/`goal`/`preference`/`todo` 落库数为 `0`。
4. **突破画像摘要上限（`> 5` 条）的 1024 维纯同义向量召回**：
   - 8 条个人长期记忆全部写入 `1024` 维向量（`pendingOutbox = 0`）；
   - 在全新个人会话中以零二字组字面重合的同义问法 `哪套后台软件的发版封板时刻安排在礼拜五夜间？` 检索，精准经 `vector` 通道命中目标记忆 `沧澜系统的代码冻结窗口定在本周五晚八点整执行。`，且仅 `graph` 通道报降级。
5. **抽取关闭状态严格执行与零外发**：
   - `PUT /knowledge-graph/extraction-setting` 置 `enabled: false` 后，`pipelineStatus.extraction.active` 立即变为 `false`，新发消息零抽取（`extractedClaimsWhileDisabled = 0`），不绕过关闭状态；
   - 预检外网全部 `[EPERM]` 阻断，`lsof` 实测进程树非回环 TCP 套接字数为 `0`。
