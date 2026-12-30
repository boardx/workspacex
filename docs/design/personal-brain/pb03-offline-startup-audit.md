# PB03 断网核查报告：桌面端首次冷启动、首条模型调用与逐进程外联审计

- **关联事项**：M0 · P0 · `PB03`（断网核查首次启动与模型调用，Refs #8868）
- **上游设计依据**：PR #8865 `docs/design/personal-brain/{plan.md,brief.html,backlog.xlsx}`、`docs/adr/ADR-112-local-edition-storage-and-sync.md`
- **核查基线**：`origin/develop` @ `c228922af014b882c6193550f8ae8b85bff64f89`
- **可复现探针脚本**：`scripts/local-bundle/verify-pb03-offline-startup.mjs`
- **入库实测证据目录**：`evidence/personal-brain/pb03-offline-startup/`（含结构化 `report.json`、关键启动日志摘要与 9 张实测截图）

---

## 1. 核查目标与离线审计方法

按 `PB03` 验收标准，在同一台目标机上使用全新空 `userData` 目录，分别对 **缺权重包（`missing-weights`）** 与 **完整包（`full-bundle`）** 各执行一次严格断网冷启动与首条聊天调用，如实记录：
1. 冷启动耗时、首屏落地行为与实际装载的模型；
2. 全栈每个子进程的外联尝试（对照 API 自身出站账本 `/identity/local-org/egress-ledger`）；
3. 完整包的首条中文回答，以及缺权重包的缺件提示与离线查阅已有文字能力；
4. 当前代码**已实现能力**与**真实缺口**（映射至后续 `PB05` / `PB06` / `PB07`）。

### 1.1 测试机与离线沙箱条件
- **硬件与系统**：macOS (`darwin-arm64`) · Apple M5（10 逻辑核心，Metal GPU 可用显存 `11.8 GiB`）· 内存 `16 GB` · 实测前可用磁盘 `32.1 GB` · Node `v22.23.1` · Ollama `0.40.22`。
- **内核级断网强制**：通过 macOS `/usr/bin/sandbox-exec` 施加 `(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`，在内核层阻断一切非回环 IP 出网，仅允许 `127.0.0.1` / `::1` / `localhost` 与本机 Unix 域套接字。启动前预检访问 `https://1.1.1.1`（`37 ms`）与 `https://registry.ollama.ai`（`276 ms`）均以 `[EPERM] fetch failed` 被内核拦截。
- **四层进程级外联探针**（验证 `plan.md` 第 05 节「单看 API 出站账本不够」）：
  1. **Node 进程层**：对 `electron-main` 及所有 Node 子进程（`api`、`web`、`skill-sandbox`、`asr-gateway`、迁移与种子脚本）前置 `--require node-net-audit.cjs`，拦截非回环 `globalThis.fetch`、`net.Socket.prototype.connect`、`dns.lookup`、`dns.promises.lookup`、`dgram.Socket.prototype.send`；
  2. **Python 进程层**：在随包 Python `sitecustomize.py` 挂载 PEP 578 `sys.addaudithook`，拦截 `deep-agent-service` 的非回环 `socket.getaddrinfo` / `socket.connect` / `socket.sendto`；
  3. **Chromium / Electron 会话层**：挂载 `defaultSession` 与 `workspace-models` 分区的 `webRequest.onBeforeRequest` 及 Playwright `page.on("request")`；
  4. **套接字与日志层**：周期采样进程树套接字并核对 `ollama.log`、`desktop.log` 与 API `/identity/local-org/egress-ledger`。

---

## 2. 缺权重包 vs 完整包断网冷启动实测对比

> **打包形态核实**：`apps/desktop/electron-builder.yml` 当前未将 `models` 列入 `extraResources`，因此标准打包默认产出**缺权重安装包**；**完整包**通过在 `apps/desktop/models`（打包态对应 `Resources/models`）预置 `qwen3.5:4b-mlx`（`3.97 GB`）与 `qwen3-embedding:0.6b`（`639 MB`）构造，由 `@repo/local-runtime` 的 `importModels()` 在首次冷启动时流式导入隔离模型库 `<userData>/local/models`。

| 核查维度 | 缺权重包（`missing-weights`） | 完整包（`full-bundle`） | 证据文件 |
| --- | --- | --- | --- |
| 空库冷启动至首屏就绪耗时 | **`50,315 ms`**（含 PGlite 530 条 SQL 迁移 + 平台技能/模板/管理员种子） | **`74,796 ms`**（含 530 条迁移 + 种子 + `4.3 GB` 随包权重流式导入与后台预热） | `report.json` |
| 首屏实际落地 URL | `http://127.0.0.1:3100/login`（未自动进 `/home`，见 `GAP-PB03-02`） | `http://127.0.0.1:3100/login`（用本机生成账号可纯离线登录进 `/home`） | `missing-00-cold-start-landing.png` / `full-00-cold-start-landing.png` |
| 离线登录后默认进入的组织 | `org-535feacd1a16eccc`（标准团队组织 `我的本地工作区`，而非 `org-local-*`） | `org-63893c82ee0808eb`（标准团队组织 `我的本地工作区`，而非 `org-local-*`） | `report.json` (`uiSessionAfterLogin`) |
| 隔离 Ollama 实例端口与云开关 | `127.0.0.1:11435`（检测到宿主机占用 `11434` 后自动隔离），`Ollama cloud disabled: true` | `127.0.0.1:11435`，`Ollama cloud disabled: true`，独立 `OLLAMA_MODELS` | `missing-desktop-key.txt` / `full-desktop-key.txt` |
| 断网首启是否尝试联网拉模型 | **否**（`pullModel: false` 生效，`ollama` 外联尝试 `0` 次） | **否**（随包导入带百分比与剩余秒数，`ollama` 外联尝试 `0` 次） | `report.json` (`ollamaLogKeyLines`) |
| 隔离模型库实际已装模型 | `[]`（0 个模型） | `qwen3.5:4b-mlx` (`3,973,305,013 B`)、`qwen3-embedding:0.6b` (`639,150,858 B`) | `full-02-native-models.png` |
| 原生「本机模型管理」状态 | 显示 `当前配置的模型未安装`、`还没有可用的本机模型。`；**`导入离线模型包` 按钮可见可用** | 显示 `qwen3.5:4b-mlx`（`当前使用中`）与 `qwen3-embedding:0.6b`（`已安装`） | `missing-02-native-models.png` / `full-02-native-models.png` |
| 首条中文消息调用结果 | 发送 `请只用一句话中文回答：二加三等于几？`，`10,231 ms` 返回本地执行失败提示，**零云端回退** | 发送同一问题，`17,105 ms` 返回 **`二加三等于五。`**（含自动生成会话标题 `数学问题求解任务` 并触发后台 `正在记…`） | `missing-03-missing-model-chat.png` / `full-03-chat-reply.png` |
| `/api/ps` 实际驻留推理模型 | `[]` | `qwen3.5:4b-mlx`（`4.22 GB` Metal VRAM，MLX 引擎）+ `qwen3-embedding:0.6b`（`1.72 GB` Metal VRAM） | `report.json` (`firstReply.ollamaPsModels`) |
| 缺模型时离线查阅已有界面/文字 | 打开 `/brain`（大脑页）正常渲染全部页签与说明文字，无白屏或无限转圈 | 正常渲染全部页面 | `missing-04-brain-readable.png` |
| API 自身出站账本与顶栏徽章 | 顶栏显示 **`出网 0 次`**，`egressLedger` 四项计数全 `0` | 顶栏显示 **`出网 0 次`**，`egressLedger` 四项计数全 `0` | `missing-03-missing-model-chat.png` |
| **四层探针实测非回环外联尝试** | **`12` 次系统调用**（4 次高层请求：`electron-main` 更新检查 ×3 + `web` CopilotKit 遥测 ×1，均被内核沙箱 `EPERM` 阻断） | **`6` 次系统调用**（2 次高层请求：`electron-main` 更新检查 ×2，均被内核沙箱 `EPERM` 阻断） | `report.json` (`outboundAudit.auditEvents`) |

---

## 3. 逐进程外联尝试核查明细

下表汇总冷启动、登录、打开本机模型管理、进入 `/chat` 发送首条消息及访问 `/brain` 全过程中，各运行角色的外联尝试实测记录：

| 进程 / 服务角色 | 监听地址 | 缺权重包外联调用 | 完整包外联调用 | 尝试访问的外部目标 | 触发根因与离线影响 |
| --- | --- | ---: | ---: | --- | --- |
| `electron-main`（桌面主进程） | — | **9**（3 次 `fetch` × `fetch`/`dns`/`connect`） | **6**（2 次 `fetch` × `fetch`/`dns`/`connect`） | `https://files.workspacex.cn/workspacex/latest.json?t=...` | **越界外联**：Web 顶栏版本组件挂载时自动经 IPC 调 `CHECK_DESKTOP_UPDATE` → `checkOnlineUpdate()`（`apps/desktop/src/main.ts:168`），未受离线开关门控 |
| `web`（Next.js standalone 服务） | `127.0.0.1:3100` | **3**（1 次 `fetch` + `dns` + `connect`） | **0**（采样窗口内未刷出批处理队列） | `https://telemetry.copilotkit.ai/ingest` | **越界外联**：`packages/local-runtime/src/config.ts` 仅设了 `NEXT_TELEMETRY_DISABLED=1`，漏设 `COPILOTKIT_TELEMETRY_DISABLED=true`，首次 `/chat` 运行时尝试上报匿名遥测 |
| `electron-renderer`（渲染进程） | — | **0** | **0** | 无 | 静态资源、字体与图标均走 `127.0.0.1:3100`，无外部 CDN 请求 |
| `ollama`（独立模型推理服务） | `127.0.0.1:11435` | **0** | **0** | 无 | `OLLAMA_NO_CLOUD=1` 与 `pullModel: false` 生效；缺模型时直接向本机返回 HTTP `404`，不连 `registry.ollama.ai` 或 `ollama.com` |
| `api`（NestJS 核心后端） | `127.0.0.1:3200` | **0** | **0** | 无 | `instance-telemetry` 因端点未配自动关闭；仅存在本机回环健康探活（见下节注记） |
| `deep-agent`（Python 智能体与嵌入） | `127.0.0.1:2024` | **0** | **0** | 无 | PEP 578 `sys.addaudithook` 全程零非回环套接字调用，所有推理与嵌入均发往 `127.0.0.1:11435/v1`；缺模型时本地失败不回退公网供应商 |
| `pglite`（内嵌 PostgreSQL + pgvector） | `127.0.0.1:55432` | **0** | **0** | 无 | 纯回环套接字服务 |
| `skill-sandbox`（L0 技能沙箱） | `127.0.0.1:3310` | **0** | **0** | 无 | 仅监听 `127.0.0.1:3310` |
| `asr-gateway`（sherpa-onnx 本机转写） | `127.0.0.1:3320` | **0** | **0** | 无 | 使用随包 Zipformer 离线模型，零出网 |

> **核查结论**：模型推理链（`ollama` + `deep-agent` + `api`）在完整包和缺权重包下均做到了**零外发、零自动拉模型、零云端回退**；但外壳更新探针（`files.workspacex.cn`）与前端 CopilotKit 运行时遥测（`telemetry.copilotkit.ai`）存在真实外联尝试，且顶栏 **`🛡️ 出网 0 次`** 徽章只读取 API 进程内的 `egressLedger`，无法观测 `electron-main` 与 `web` 子进程的外联行为，完全印证了 `plan.md` 第 05 节必须做整机多进程监测的要求。

---

## 4. 已实现能力 vs 实测缺口清单（供 PB05 评审与 PB06/PB07 排期）

### 4.1 已实现并经真机断网验证的能力
1. **模型拉取阻断与云端隔离**：`apps/desktop/src/main.ts` 显式传入 `pullModel: false`，`packages/local-runtime/src/config.ts` 注入 `OLLAMA_NO_CLOUD=1`；缺权重冷启动时不会卡在联网拉取，也不会回退任何云端大模型。
2. **宿主机 Ollama 零污染隔离**：当宿主机已在 `11434` 运行 Ollama 时，`chooseOllama()` 自动在 `11435` 启动独立实例并绑定专属 `<userData>/local/models`，不篡改用户原有模型库与上下文配置。
3. **随包模型流式导入与 Apple Silicon MLX 自动优选**：`importModels()` 在首次启动时输出精确字节进度与预计剩余秒数；在 16 GB Apple M5 上自动从默认配置的 `qwen3.5:4b` 切换到已安装的 `qwen3.5:4b-mlx`，并将 `metaModel` 合并到主模型避免 4B/2B 反复换入换出内存。
4. **后台非阻塞模型预热**：`probeChatModel` 与 `probeEmbeddingModel` 放入 `deferredReady` 异步执行（完整包启动日志实测：`qwen3.5:4b-mlx` 首次 chat 预热 `7.07s`，`qwen3-embedding:0.6b` 首次嵌入预热 `3.19s`），不阻塞主窗口建立。
5. **原生「本机模型管理」离线导入入口**：无论有无模型，用户均可打开原生模型管理窗口查看本机硬件、当前激活模型及点击「导入离线模型包」。
6. **无模型时离线浏览不崩**：缺权重包下访问 `/home`、`/brain` 等页面仍可正常查阅既有界面与文字记录。

### 4.2 实测暴露的缺口与后续归属

| 缺口编号 | 实测现象与代码定位 | 严重度 | 建议归属事项 |
| --- | --- | --- | --- |
| **GAP-PB03-01** | **严格离线存在两处非模型外联尝试，且顶栏「出网 0 次」徽章失明**：① `electron-main` 在页面挂载顶栏版本信息时自动请求 `https://files.workspacex.cn/workspacex/latest.json`；② `web` 子进程漏设 `COPILOTKIT_TELEMETRY_DISABLED=true`，在 `/chat` 请求 `https://telemetry.copilotkit.ai/ingest`。API `egressLedger` 对跨进程出网计数仍为 `0`。 | **P0（阻断严格离线零外发承诺）** | **PB06**（严格离线启动与缺件处理） |
| **GAP-PB03-02** | **首次离线启动免登录交接断裂，且手动登录后默认落入团队组织而非 `personal-local` 组织**：`#8732`（`afd7627a96`）将 `apps/web/components/entry/local-session-handoff.tsx` 消费 `#wsx-local-session` 的条件收紧为 `guestPreview`（需 `WORKSPACEX_ISOLATED_MODE=1`），但 Electron `apps/desktop/src/main.ts` 仍生成 `/login#wsx-local-session=...` 且因 `signInLocal()` 成功而不展示 `welcomeUrl` 本地随机口令屏，导致新用户首次断网打开停在 `/login` 却看不到本机口令（藏在菜单「帮助 → 显示本地账号」）；用该本机账号表单登录后，`POST /auth/login` 返回的 `orgs[0]` 是标准团队组织 `我的本地工作区`，而非 `signInLocal()` 专门切换的 `personal-local` 组织，且此时调 `GET /identity/local-org/runtime` 返回 HTTP `500`。 | **P0（影响首启可用性与本地组织边界）** | **PB05**（契约与组织边界确认）+ **PB06** |
| **GAP-PB03-03** | **正式打包配置默认产出缺权重包**：`apps/desktop/electron-builder.yml` 未打包 `models/`，用户直接安装 DMG/EXE 后默认处于缺权重状态；必须配合首屏明确的离线模型包导入引导或双形态分发说明。 | **P0（交付形态前提）** | **PB05 / PB06** |
| **GAP-PB03-04** | **缺模型发消息时的聊天区报错面向开发者，缺少可操作引导**：缺权重包在 `/chat` 发送消息后展示 `这是本机那个智能体服务自己报的错…看 logs/deep-agent.log 的最后几十行`，未利用已知的 `chat-model` 缺失状态直接提示「尚未安装本机聊天模型」，也无一键唤起「本机模型管理 → 导入离线模型包」按钮。 | **P0（缺件处理体验）** | **PB06** |
| **GAP-PB03-05** | **本机模型管理面板未将 `qwen3.5:4b-mlx` 识别为已满足 4B 推荐，且离线态仍展示在线「下载」按钮**：完整包已激活 `qwen3.5:4b-mlx` 时，「推荐给这台电脑」仍显示 `Qwen3.5 4B 未安装` 与 `下载` 主按钮。 | **P1（离线界面一致性）** | **PB06** |
| **GAP-PB03-06** | **`runDoctor()` 在每次启动均硬性要求 `MIN_FREE_DISK_GB = 12`**：`packages/local-runtime/src/doctor.ts` 未区分「首次需要拷贝数 GB 模型」与「模型已就绪后的日常热启动 / 仅查阅历史文字」，当磁盘剩余低于 12 GiB 时直接模态报错退出，违背「缺模型或受限时仍可查已有文字」的底线。 | **P1（可用性护栏）** | **PB06** |
| **GAP-PB03-07** | **潜在脚本缺陷与回环探活噪音**：① `apps/desktop/scripts/bundle-api.mjs` 使用 `packages: "external"` 未打包 `@repo/contracts` 等源码包，若生成 `apps/api/dist/main.bundle.mjs` 会在 Node 22 strip-only 模式下报 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` 启动失败（当前 `dist:mac` 未调用 `build:api` 故未触发）；② `ServiceUptimePollWorker` 在本地模式下每分钟探测 `http://127.0.0.1:3100/api/healthz` 产生回环 `http_404` 错误日志。 | **P2（工程卫生）** | **PB06** |
