# PB11 隔离私人回答和项目共有内容 —— 断网真机六面零命中与切组织隔离验收证据

- **对应事项**：`M1 · P0 · PB11`（隔离私人回答和项目共有内容）
- **关联 Issue**：`#8950`（上游设计 `#8864` / PR `#8865` / 契约 `#8888` `I-PB-1`、`I-PB-2`、`I-PB-9`）
- **机器可读报告**：`./report.json`
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb11-shared-session-isolation.mjs
  ```

## 1. 验证环境与离线门控
- **离线强制机制**：macOS `/usr/bin/sandbox-exec` 内核级禁非回环 IP 出站（`(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`）。
- **外联预检与套接字审计**：`https://1.1.1.1`、`https://registry.ollama.ai`、`https://files.workspacex.cn` 全部内核级 `[EPERM]` 阻断；`lsof` 核验 `nonLoopbackSockets = []`（0 非回环连接）。
- **真实数据与模型栈**：PGlite（完整 `runMigrations` + `runOwnerSeeds`）+ NestJS API + 本机 `qwen3.5:4b-mlx`。

## 2. 私有金丝雀短语六面零命中与组织切换核验结果

1. **私人对照组（正向有效性）**：
   - 本人在个人私聊 A 录入含仅本人知道的私有金丝雀短语（9 字符，混合中文与代号）的决定并确认入库个人空间（`storedInPersonalMemory: true`）；
   - 本人在全新个人私聊 B 提问时，成功跨会话召回该私有金丝雀短语（`recalledAcrossPersonalSessions: true`）。
2. **共享项目会话六面零命中（`visibilityScope = "plenary"`，由拥有该私有短语的负责人本人发起提问）**：
   - **① 提示（Prompt）**：`promptHits = 0`（正常带入星河项目周四验收共有记忆，0 混入个人 `personal` 记忆）；
   - **② 回复（Reply）**：`replyHits = 0`（真实 `qwen3.5:4b-mlx` 补全回复与 `/chat/threads/:id/messages` 均 0 命中）；
   - **③ 引用与知识面板（Citations & Panels）**：`citationAndPanelHits = 0`，且在向 `kg_turn_recalls` 注入个人金丝雀 ID 的污染反证下，`citationHitsAfterTurnRecallPoisonAttempt = 0`；
   - **④ 摘要（Summary）**：`summaryHits = 0`（真实本地模型生成的共享会话摘要 0 命中）；
   - **⑤ 导出（Export Snapshot）**：`exportSnapshotHits = 0`（真实 `share-preview` → `shares` → `/chat/shares/:token` 导出快照 0 命中）；
   - **⑥ 日志（Logs）**：`logHits = 0`（API 结构化日志与本地 Ollama 进程输出均 0 命中）。
3. **切换账号 / 切换组织隔离与前端缓存清理**：
   - 后端创建第二组织并调用 `POST /auth/switch-org` 切换后，`GET /knowledge-graph/personal` 对原组织金丝雀短语命中 `crossOrgPersonalMemoryHits = 0`；
   - 前端 `SessionProvider` 在登出、账号替换与无整页刷新的 `switchOrganization` 时同步调用 `purgeSessionScopedClientCaches()`，清空 `threadListCache`（新增 `currentOrgId` 缓存维度）、`historySnapshots`、`unsaved` / `workbench-draft:*`、`workbench-queued-replies:*`、`chatPrivacyEpoch` 及大脑/备会客户端缓存（`tests/session/pb11-session-cache-purge.test.tsx` 验证通过）。
