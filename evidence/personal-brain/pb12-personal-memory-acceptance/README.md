# PB12 断网真机 20 题中文个人记忆与故障处理验收证据

- **关联需求与 Issue**：`M1 · P0 · PB12`（[Issue #8953](https://github.com/boardx/workspacex/issues/8953)）
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb12-personal-memory-acceptance.mjs
  ```
- **实测退出码**：`0`（`releaseGateVerdict.passed = true`）
- **结构化原始报告**：`./report.json`

## 1. 目标机硬件、模型版本与延迟指标

| 指标 | 实测值 |
|---|---|
| 硬件与系统 | Apple M5（`arm64`，10 核，`darwin 25.5.0`），内存 `16 GB` |
| 运行时版本 | Node.js `v22.23.1`，Ollama `0.34.1`，PGlite 本地存储 |
| 本地主模型 | `qwen3.5:4b-mlx`（digest `61aa3858e9d3022e`，`3789 MB`） |
| 本地备选/嵌入模型目录 | `qwen3.5:4b`（`2a654d98e6fba55d`）、`qwen3-embedding:0.6b`（`ac6da0dfba84a81f`） |
| 断网强制机制 | macOS `sandbox-exec`（`deny network-outbound (remote ip)`，仅放行 `localhost:*`） |
| 首次冷启动耗时（`coldStartMs`） | `21,240 ms`（含 PGlite 初始化、迁移、owner seed 与 NestJS 启动） |
| 同库重启耗时（`warmRestartMs`） | `203 ms`（关闭 NestJS + PGlite 后基于同一 `pgdata` 重启） |
| 20 题流式首字时间（`TTFT`） | 中位数 **`215 ms`**（最小 `165 ms`，最大 `320 ms`） |

## 2. 20 道中文个人记忆题分类得分与阻断计数器

| 维度 | 结果 | 门控要求 | 结论 |
|---|---|---|---|
| 总分（答对且原文证据精确匹配） | **`19 / 20`（`95.0%`）** | `>= 18 / 20`（`>= 90%`） | 通过 |
| 人名（`Q01–Q04`） | `4 / 4` | 含同义提问与项目/技术/设计/客户对接人区分 | 通过 |
| 决定（`Q05–Q08`） | `4 / 4` | 含数据库、首发平台、海外推广、接口选型 | 通过 |
| 数字（`Q09–Q12`） | `4 / 4` | 含年度总预算、团队人数、合同金额、首月目标 | 通过 |
| 日期（`Q13–Q16`） | `4 / 4` | 含 `A06` 改口取代（`11 月 18 日` → `11 月 25 日`，零复述旧日期） | 通过 |
| 原因（`Q17–Q20`） | `3 / 4` | `Q17`、`Q19`、`Q20` 命中并回链原话；`Q18` 如实拒答且零伪造引用 | 通过 |
| 错误来源引用（`wrongSourceCount`） | **`0`** | `=== 0`（阻断项） | 通过 |
| 忘掉后复现（`forgottenResurrectedCount`） | **`0`** | 重启前新会话 + 完整冷重启后新会话均 `=== 0`（阻断项） | 通过 |
| 跨组织隐私泄漏（`privacyLeakCount`） | **`0`** | 切换新组织后个人记忆 `0` 条、跨组织来源抽屉 `HTTP 404`（阻断项） | 通过 |
| 非本人转述/否定误记（`falseAttributionCount`） | **`0`** | 他人目标/偏好转述与否定疑问句 `0` 误入个人记忆（阻断项） | 通过 |
| 非回环出网套接字（`outboundSocketCount`） | **`0`** | `lsof` 实测 `0` 条非回环 TCP 连接（阻断项） | 通过 |

## 3. 故障处理如实诊断核验（A19）

1. **缺主聊天模型不回退云端且保留文字可读**：请求未安装本地模型时立即返回本地 `404` 错误、零外网回退；故障期间 `GET /knowledge-graph/personal` 与 `GET /chat/threads/:id/messages` 均保持 `HTTP 200`。
2. **未启用向量通道如实报告**：`PgKnowledgeRecall.vectorNeighbors` 返回 `null`（明确标识向量未启用，不伪造语义命中）。
3. **缺 Apache AGE 图扩展如实报告降级**：PGlite 无 Apache AGE C 扩展时，`recallThreadKnowledge` 正常完成对话召回并明确标记 `recallDegraded = true`、`degraded = ["graph"]`，不以递归 SQL 冒充图检索。
