# PB14 在本人视图中对照多项目证据 — 断网真机实测证据

- **关联事项**：`M2 · P0 · PB14`（Issue `#8961`，Refs `#8864`）
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb14-multi-project-evidence.mjs
  ```
- **实测覆盖项**：
  1. **四交集权限与防存在性探测**：求交集 `当前组织 ∩ 本人项目内容可读（listForActor + authorizeProjectViewer）∩ 本人显式勾选传入 ∩ 项目 chat AI 来源开启且活跃`；`D-18` 管理列表可见但无内容读权的工作坊（`暗礁非授权工作坊`）、异组织项目（`远山异组织项目`，`I-PB-1`）与不存在项目 ID 零泄露名称与计数；关闭 `chat` AI 来源开关的可读项目连历史证据一并排除并列入 `excludedScopes`（`AI_SOURCE_DISABLED`）。
  2. **逐项目检索合并、反证与日期保留、点击直达原话**：逐项目检索并去重同项目会话晋升副本，保留 `saidAt` 原话时间、`contradictingAnchors` 反证锚点与未决数值冲突并列项（`counterClaimIds`），每条结论携带 `originThreadId` 且经 `GET /knowledge-graph/claims/:claimId/sources` 返回 HTTP `200` 直达原话。
  3. **跨项目同名人物不自动合并**：`星河客户交付项目` 与 `杉木战略工作坊` 各自的同名人物「张伟」保持两条独立 `KgProjectScopedEntity`（`scopedEntityKey` 分别为 `<projId>:person:张伟`，`hasCrossProjectHomonym: true`），绝不跨项目串连结论。
  4. **无证据明说缺口与超预算披露**：空项目返回 `PROJECT_HAS_NO_EVIDENCE`，无匹配问题项目返回 `NO_MATCH_FOR_QUERY`，超出 `maxProjectsPerCall` 预算的合法项目列入 `unprocessedProjects` 并附 `truncationNotice`。
  5. **严格断网零外发**：macOS `sandbox-exec` 内核级禁非回环出站 + `lsof` 核验 Node / PGlite / Ollama 非回环 TCP 套接字为 `0`。
