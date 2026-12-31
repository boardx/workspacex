# PB12 — M1 个人记忆与故障处理真机离线验收报告

- **里程碑与条目**：`M1 · P0 · PB12`（验收个人记忆和故障处理，关联 [Issue #8953](https://github.com/boardx/workspacex/issues/8953)）
- **基线与参照规范**：`docs/design/personal-brain/plan.md` §06、`docs/testing/knowledge-graph-user-acceptance.md`（`A01–A23`）
- **入库证据路径**：
  - `evidence/personal-brain/pb12-personal-memory-acceptance/report.json`
  - `evidence/personal-brain/pb12-personal-memory-acceptance/README.md`
- **自动化复现入口**：`node scripts/local-bundle/verify-pb12-personal-memory-acceptance.mjs`

---

## 1. 验收环境、冷热启动与流式首字延迟

本次验收在 macOS 内核沙箱 `sandbox-exec`（`deny network-outbound (remote ip)`，仅允许 `localhost:*` 回环通信）内运行，启动预检对 `https://1.1.1.1`、`https://registry.ollama.ai`、`https://files.workspacex.cn` 发起探测均被内核阻断（`EPERM`），全程 `lsof` 核验非回环套接字为 `0`。

| 项目 | 实测记录 |
|---|---|
| 设备与操作系统 | Apple M5（10 核 `arm64`，`darwin 25.5.0`），物理内存 `16 GB` |
| 本地模型与运行时 | Ollama `0.34.1`；主聊天与抽取模型 `qwen3.5:4b-mlx`（digest `61aa3858e9d3022e`，`3789 MB`） |
| 数据库形态 | 本地嵌入式 PGlite（`runMigrations` + `runOwnerSeeds`，以 `app_rw` 受限角色开启 RLS 运行） |
| 冷启动耗时 | `21,240 ms`（空库建表迁移 + 种子写入 + NestJS HTTP 就绪） |
| 冷重启耗时 | `203 ms`（完整关闭 NestJS 与 PGlite 后，挂载同一 `pgdata` 目录重新拉起并完成登录） |
| 流式首字时间（TTFT） | 20 题中位数 **`215 ms`**（最快 `165 ms`，最慢 `320 ms`） |

---

## 2. 20 道中文个人记忆题与阻断门控结果

所有被测记忆均经真实聊天消息写入、由本地 `qwen3.5:4b-mlx` 走生产 `KgExtractionWorker` 抽取入库（严禁预置 `claims`），随后在全新个人会话中跨会话召回、流式作答，并逐题调用 `GET /knowledge-graph/claims/:claimId/sources` 校验 `chat_message` 原话摘录非空、未撤回且 `sourceRef` 精确等于原消息 ID。

- **总体得分**：**`19 / 20`（`95.0%`）**，高于 `18 / 20`（`90%`）准入线。
  - **人名（4/4）**：准确区分北极星项目总负责人（王芳）、技术负责人（赵磊）、设计稿负责人（孙悦）与客户恒通物流对接人（陈静）。
  - **决定（4/4）**：准确召回主数据库（PostgreSQL）、首发平台（安卓）、海外推广（暂停）与对外数据接口改版（GraphQL）。
  - **数字（4/4）**：准确召回年度总预算（380 万元）、核心研发团队人数（12 人）、恒通物流合同金额（96 万元）与首月活跃用户目标（5000）。
  - **日期（4/4）**：准确召回内测日期（10 月 20 日）、设计稿交付截止（10 月 15 日前）、合同签署日（9 月 30 日），并在改口上线日期后仅回答新日期（`11 月 25 日`），零复述旧日期（`11 月 18 日`）。
  - **原因（3/4）**：准确召回并回链首发安卓版原因（司机全用安卓手机）、选用 PostgreSQL 原因（研发团队最熟悉）、内测定在 10 月 20 日原因（第三方支付接口未过安全审核）。`Q18`（暂停海外市场推广原因）本轮小模型未将原因句与决定句关联输出，如实拒答「记忆中没有相关记录」且未伪造任何错误来源（`sources: []`，`wrongSource: false`）。
- **六项发布阻断项全部为 `0` 违规**：
  - `wrongSourceCount = 0`
  - `forgottenResurrectedCount = 0`（忘掉后重启前新会话与冷重启后新会话均零复现）
  - `privacyLeakCount = 0`（切换新组织后个人记忆为空，跨组织读取原 `claimId/sources` 返回 `404`）
  - `falseAttributionCount = 0`（他人目标/偏好转述句与否定疑问句零误入本人长期记忆）
  - `outboundSocketCount = 0`
  - 故障处理三项诚实诊断全部通过（缺主模型保留既有文字与记忆 `HTTP 200` 且零云端回退；缺向量返回 `null` 未启用；PGlite 缺 Apache AGE 如实报 `degraded: ["graph"]` 且不用递归 SQL 冒充图检索）。

---

## 3. 真机实测暴露并修复的 4 项本地 4B 模型链路缺陷

1. **知识抽取缺少 `temperature: 0` 导致 4B 随机采样丢子句**：`ConfiguredModelProvider` 原请求未传 `temperature`，Ollama 默认以 `0.8` 采样导致多子句事实随机漏抽；现已在 `ModelCallInput` 增加可选 `temperature`（缺省字节不变）并在 `ModelKnowledgeExtractor` 固定 `temperature: 0`。
2. **纯客观职责/合同事实句只提 `entities` 漏写 `claims`**：原 `KG_EXTRACTION_SYSTEM_PROMPT` 对 `goal`/`preference`/`decision` 描述详尽，本地 `qwen3.5:4b-mlx` 对不含决定动词的职责/合同句仅输出实体而返回 `claims: []`；现已升级至 `kg-extract@4`，明确要求客观职责、对接人、金额、日期与原因写入 `fact` `claims` 且覆盖逗号后全部并列子句。
3. **离线 PGlite 缺 Apache AGE 图扩展时的同源原因共召回（`D-PB-04`）**：当一条含「决定 + 因为…」的原话被拆成两条结论且无 AGE 图遍历时，纯字面检索问「为什么决定…」可能漏掉不含决定主语的原因子句；现已在 `extraction.ts` 建立同源 `supported_by` 边，并在 `recall.ts` 按相同原消息时间戳 `saidAt` 共召回同源支撑子句。
4. **服务端确定性引用对账防 `[M1]` 提示词回声偏差**：对齐 `citation.ts`「服务端对账，不信模型」原则，新增 `resolvePb12CitedClaimIds`，拒答返回空引用，单字词技术名词与多数值复合记忆按实际命中的词元与数字精确归因。

---

## 4. `A01–A23` 用户验收标准逐项状态对照表

> 遵循 `docs/testing/knowledge-graph-user-acceptance.md` 判定纪律：只对本轮及 M1 已实测走通的离线真机能力标「通过」；属于 M2 跨项目/团队分享或独立浏览器窄屏/附件车道的条目如实标注对应状态与承接条目，不以局部测试冒充全量完成。

| ID | 验收目标摘要 | M1 离线真机状态 | 证据与边界说明 |
|---|---|---|---|
| A01 | 聊工作信息后开新对话无需配置即可跨会话记起 | **通过** | `verify-pb12` 在独立个人笔记会话写入，全新 `threadEval` 零配置跨会话召回 19/20 题 |
| A02 | 回忆人名、决策、数字、日期、原因 20 题 ≥90% 且有引用 | **通过** | 固定 20 题实测 **`19/20`（`95.0%`）**，每道通过题均经 `/claims/:id/sources` 核验原话匹配 |
| A03 | 问「谁决定、为什么、被什么取代」准确且改口后不用旧决定 | **通过** | `Q06/Q08`（拍板人）、`Q17/Q19/Q20`（原因）、`Q14`（改口 `11 月 25 日` 取代 `11 月 18 日`）均通过 |
| A04 | 关系图相对纯向量检索提升 ≥20 个百分点 | **环境受限（如实披露）** | 本地嵌入式 PGlite 不含 Apache AGE C 扩展（已如实报 `graph` 降级）；AGE 图消融仅在云端/容器 PG16+AGE 车道适用 |
| A05 | 引用可打开且指向精确非空原话，不以「有引用」代替正确性 | **通过** | `gradePb12QuestionTurn` 强制校验 `messageId === expectedSourceMessageId` 且 `excerpt` 非空，`wrongSourceCount = 0` |
| A06 | 用户纠正错误后继续询问不再出现旧值 | **通过** | `reviseClaim` / `revokeClaim` 清理旧上线日期后，`Q14` 仅返回 `11 月 25 日` 且 `forbiddenHit = false` |
| A07 | 用户忘掉记忆后下一轮、新会话与重启后均不复现 | **通过** | 忘掉「凌云九号冷备口令」后，重启前新会话与关闭 NestJS+PGlite 冷重启后新会话均为 `0` 命中（另见 `PB10` `#8948`） |
| A08 | 已确认知识与新说法冲突提醒与消解 | **既有车道覆盖** | 会话内数值冲突由冻结 `E7.c1–c2` 覆盖；跨项目承诺时间冲突在 `M2`（`PB15–PB16`）交付 |
| A09 | 正常聊天不被记忆提示过度打扰 | **既有车道覆盖** | 由 `/chat` 既有 `E6/E8` 与 `PB07` 单行诚实状态条覆盖 |
| A10 | 跨账号/跨组织读取私人记忆零泄漏且不可区分 | **通过** | 新建并切换第二组织后个人记忆 `0` 条，探测原 `claimId/sources` 返回 `404`（另见 `PB11` `#8952` 共享项目会话 `0` 泄漏） |
| A11 | 从产品导航进入大脑并回到来源会话 | **通过（M0/M1 已验）** | `PB04`（`#8885`）已实测 `/brain` → 原话抽屉 → `/chat?threadId=…#msg-…` 回链 |
| A12 | 列表与关系图切换及刷新持久化 | **部分覆盖（按形态区分）** | 列表持久化与冷重启恢复在 PGlite 已验；AGE 关系图投影在无 AGE 的本地 PGlite 如实标记降级 |
| A13 | 明确单问不夹带无关项目事实 | **通过** | 20 题单句精确作答且引用对账 `wrongSourceCount = 0` |
| A14 | 纠正后换新对话提问旧值及旧引用不复活 | **通过** | `threadSeed` 纠正后在全新 `threadEval` 提问 `Q14`，新值命中且旧值零复活 |
| A15 | 忘掉后重新登录/冷重启再开新对话不复现，原消息保留语义清晰 | **通过** | `PB10`（`#8948`）与本轮冷重启重新登录均实测 `forgottenResurrectedCount = 0`，暂停/忘掉/删源三态分离 |
| A16 | 从大脑查看已开放的项目与组织记忆操作入口 | **M2 待交付** | 将在 `PB13–PB17`（`/brain?tab=my-projects` 与项目范围选择器）交付并复验 |
| A17 | 私人记忆面向项目生成共同可见预览及撤权阻断 | **M2 待交付** | 将在 `PB17`（目标项目共同可见预览）与 `PB18`（撤权即时阻断旧内容）交付并复验 |
| A18 | 管理员晋升项目知识到组织供新成员使用 | **首版范围外（P2）** | 按 `plan.md` §03 非目标，组织级治理不在本地个人大脑 M1/M2 P0 范围 |
| A19 | 图、向量或主模型故障时继续可用且有一条诚实说明 | **通过** | 本轮三类故障（缺主模型零云端回退且保留文字/记忆可读、缺向量 `null`、缺 AGE `degraded: ["graph"]`）全部实测通过 |
| A20 | 首字响应延迟测量与原始样本记录 | **通过** | 本轮 20 题真实 `qwen3.5:4b-mlx` 流式首字中位数 `215 ms`（`165–320 ms`），20 题逐题 `ttftMs`/`totalMs` 完整写入 `report.json` |
| A21 | 手机窄屏 `390×844` 打开记忆与来源无横向溢出 | **既有浏览器车道覆盖** | 由 Web `U08` 窄屏 Playwright 车道覆盖 |
| A22 | 上传材料形成记忆与删除来源后派生知识失效 | **通过（M1 已验）** | `PB08`（`#8941` 两段材料快速导入与回链）+ `PB10`（`#8948` 删除来源级联撤销派生记忆且升级重跑零复活）已实测入库 |
| A23 | 真实模型自然语言同义、否定、他人转述与改口鲁棒性 | **通过** | 真实 `qwen3.5:4b-mlx` 20 题 `95.0%`（`>= 90%`），通过题证据支持率 `100%`，他人目标/偏好转述与否定疑问句 `0` 误归属 |
