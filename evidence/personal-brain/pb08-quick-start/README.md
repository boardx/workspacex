# PB08 — 用两段项目材料快速开始断网真机验收证据（Refs #8940）

## 1. 复现实验命令

```bash
node scripts/local-bundle/verify-pb08-quick-start.mjs
```

执行环境为 macOS `sandbox-exec` 内核级禁非回环出网沙箱（`(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`），使用真实 PGlite、真实 `runMigrations` / `runOwnerSeeds`、真实 NestJS API 与本机 Ollama（`qwen3.5:4b-mlx`）。

## 2. 关键核验结论（详见同目录 `report.json`）

1. **未选资料零读取**：
   - 默认打开 `/brain` 停留在长期记忆页签时零项目请求；切换至「我的项目」（`brain-tab-my-projects`）仅请求一次 `GET /projects?orgId=...` 项目容器扁平列表。
   - 预先存在内部保密对话的未选项目 `未选保密项目` 在整个快速起步与写入过程中读取/写入次数为 `0`（`touchesDuringQuickStart = 0`）。
2. **空项目下一步提示、只读项目拦截与取消零写入**：
   - 当场新建两个通用项目（`星河`、`杉木`）后，初始已保存对话记忆数为 `0`，界面展示下一步引导提示（`brief-empty-project-next-step-*`）；已归档或组织停用的只读项目单独披露且不可选为写入目的地。
   - 预览确认前及点击取消阶段对目标项目产生 `0` 条会话、`0` 条消息（`threadsWrittenOnCancel = 0`）。
3. **目的地与成员访问范围预览、确认写入及本地抽取回链**：
   - 写入前预览卡逐项展示目标项目、新建项目共享对话（`visibilityScope = plenary`）与项目成员可见性警示（「写入目标项目后，该项目成员可能看到此纪要」）。
   - 确认写入后，两段授权纪要分别落入 `星河` 与 `杉木` 的项目对话，真实本地 `qwen3.5:4b-mlx` 抽取后在 `/knowledge-graph/me/overview` 均可见新记下的项目会话记忆，且回执直达链接（`/chat/<threadId>?projectId=<projectId>`）正常打开。
   - `v0.3.59` `crates/workspacex-core` 同步补齐项目对话可见性、`/chat/threads/:id/agents` 编制查询与项目消息本地知识图谱入库支持（`pb08_quick_start`、`desktop_local_api_parity_e11_e16`、`local_workspace_api` 共 25 项测试全绿）。
   - 全程 `0` 外网出站、`0` 非回环 TCP 套接字。
