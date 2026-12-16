# WorkspaceX 客户端、离线 AI 与线上衔接测试报告

2026-12-15 · 本地受限验证 · 结论为暂不通过双端发布验收

## 1. 结论和范围

49 个现有及切片测试文件共 317 项，313 通过、3 失败、1 项因平台条件跳过。重跑去重，另列构建检查和诊断探针。最重要的风险是模拟请求中实际执行器与隐私策略不一致。即使修好全部 UI 断言，也还需要封住未经允许的远程回退。

- Darwin arm64，Node v22.23.1，Vitest 2.1.9，TypeScript 5.9.3，esbuild 0.21.5。单工作线程、分批串行、禁用结果缓存和 CopilotKit 遥测，Vitest 主进程 V8 old space 设置 256 MiB。程序化启动，显式列出文件，不加载应用环境文件。未使用项目整套数据库测试钩子。
- 基线为 develop 340b06c8e 加未提交的聊天切片。测试前后只有 apps/web/app/api/copilotkit/[[...slug]]/route.ts、apps/web/lib/guest-mcp-turn.ts、apps/web/tests/local-runtime/guest-mcp-turn.test.ts 三个代码路径有工作区差异。本报告随后单独新建。Git 仅登记主工作树。未切分支，未修改 Gemini 工作。详见检查 12–15、22。
- 未连生产或外部服务，未下载、加载模型、更新远端引用或安装依赖。桌面模型设置及能力测试仅在测试自建的唯一临时目录使用合成文件，下载和删除接口由模拟函数接管。模型默认目录仅检查存在性。没有重建生产库、启动 Docker、操作用户会话或测试真实支付。
- 计数仅适用于列出的测试。Node 和 jsdom 中运行了真实业务函数、路由和组件，网络、身份、Electron、模型、存储等依赖按用例模拟。名称含 e2e 的测试也没有证明 Rust、GPU 或生产浏览器链路可用。

|范围|文件|通过|失败|跳过|命令编号|
|---|---:|---:|---:|---:|---|
|契约、部署、Skill 固定版本|5|38|0|0|00、18|
|Local Runtime、执行器、版次|4|17|0|1|01、26|
|API 授权、路由、恢复、计费|9|47|0|0|02、08|
|Web 路由、界面、会话、AIDT|24|174|3|0|03、05、06、07、16、17|
|Electron 模式、模型设置及打包脚本约束|7|37|0|0|24、25|
|合计|49|313|3|1|04、19 为排查重跑，不累加|

## 2. 失败证据及分诊

|优先级|可复现证据|影响和建议|
|---|---|---|
|P0|检查 11 的 A/override、B/attachment-fail、B/attachment-no-gateway、B/embedding-no-fallback、B/budget|纯策略拒绝或选本地，部分 Web/SDK 组合却尝试模拟云地址。先将实际发送目标、次数写入共用回归样本，默认拒绝越权，不能只断言策略值。|
|P0|检查 11 的 gateway form 与 control|按 Rust 返回的 catalog 形状，探针健康但能力为空，A 被阻断。顶层 capabilities 对照可选本地。统一目录版本和运行就绪探针。|
|P1|apps/web/tests/ui/project-aidt-chat.test.tsx:485|卡片引导中找不到“工具与历史对话”链接，后续 entity、history、thread 参数断言未执行。apps/web/features/aidt/components/project-aidt-chat.tsx:243–258 只在特定历史态提供返回链接。核对新交互，并验证双向导航保留项目、卡片和线程。|
|P1|apps/web/tests/ui/edition-banner.test.tsx:25|旧测试要求“本机模型”触发 openLocalModels。apps/web/components/shell/local-model-manager-button.tsx:35–45 提供“模型管理 · A”等按钮，打开页面内弹窗。新弹窗测试通过，原生桥接验收仍缺。需要确定两种入口的兼容预期。|
|P2|apps/web/tests/ui/admin-mcp-catalog.test.tsx:94|实际“内网1”，预期“内网 1”。后续筛选、搜索断言未执行。建议拆开标签、数量及行为断言并核对可访问名称。不能据此判断 MCP 服务本身故障。|

三项 UI 失败在 19 号命令集中重跑仍失败，未修改测试预期。未在干净的相同基线做对照，不归因于某个提交。01 中 packages/local-runtime/test/deployment-edition-env.test.ts:45 的 Windows 专用计费日志路径检查在 macOS 跳过。04 初次缺少 CopilotKit CSS 内联，05 恢复仓库 apps/web/vitest.config.ts 的依赖内联后身份用例 4/4 通过。21 的 Node 原生模块解析失败由 23 补全 .ts 解析后恢复。

## 3. 八模型实况

安装选型来自缓存快照 a5b32ed45 的 crates/workspacex-core/src/models.rs:47–176。检查 15 从 Gemini 快照 8fa3ccb2d 在内存核对 8 个唯一 ID、slug 往返和分镜数。检查 14 只访问默认路径的文件元数据。自定义位置、权重完整性和进程状态均未知。真实推理确认数为 0/8，不能据此断定模型不可用。

|模型|已观察到|下一次真机验收|
|---|---|---|
|qwen3.5:4b|非空 manifest|多轮对话、系统指令、工具结果、结构化输出|
|qwen3-embedding:0.6b|非空 manifest|向量非空、维度一致、已知文档排序|
|qwen3-asr-0.6b-int8|未见完成标记|固定音频字错率、实时与复转、实际引擎 ID|
|pp-ocrv5-mobile|未见完成标记|目标文字与坐标|
|u2netp|未见完成标记|真实前景掩膜与 alpha 通道|
|flux2-klein-4b|未见完成标记|生成及编辑可解码图片、峰值显存和释放|
|qwen3-tts-0.6b-customvoice|未见完成标记|可播放音频，排除系统语音替代|
|depth-anything-v2-small|未见完成标记|真实深度数据和已知远近顺序|

当前 model-manifests/catalog.json 的 11 项与新八模型只有四个完全同名。17 项标准能力中 audio.diarize 和 image.enhance 无清单覆盖。U²-NetP 不等于 SAM，旧语音包别名也不能证明引擎版本。实验分支的详情导入目录和桌面状态 URL 与组件目录、Rust 注册值不一致，见 22。仅做静态比对，未构建该分支。历史 docs/modules/local-desktop.md:45–56 曾记录 4B 真实聊天及 PPTX 聊天取文件 0/3，未计入当前通过数。

## 4. 版次比较与线上线下整合

当前 Tauri、Electron、Rust Core 均为 0.3.19，缓存 origin/develop a5b32ed45 领先 19 提交，三者为 0.3.22。实验分支 8fa3ccb2d 也是 0.3.22。缓存 origin/main 0b810b8d9 的 Electron 为 0.3.13，未见同位置 Tauri/Core 清单。这几个快照的 Web 包均为 0.1.0，API 均为 0.0.0。这些源码版本不能确定已安装包或线上部署版本。检查 17 在内存验证 /.well-known/workspacex-deployment 对缺失标识及运行时标识的响应。未查询生产 URL、CI、服务健康、发布产物或线上模型。后续获准后只读核对公开部署标识与发布记录、前端资源版本及桌面产物签名。

检查 23 实际执行 packages/contracts/src/deployment.ts:576 的矩阵函数，以下数字代表 11 项版次声明。与 17 项推理能力的统计口径不同。

|宿主与状态|完整|受限|缺失|解释|
|---|---:|---:|---:|---|
|桌面访客离线或登录后断网|3|1|7|本机模型、离线、导出声明完整，审计受限，远程 MCP、协作等缺失|
|桌面在线|11|0|0|取两端较高可用性，仍需运行时证据|
|浏览器在线|8|2|1|本机模型及组织导出受限，离线缺失|
|浏览器访客离线或登录后断网|0|0|11|普通浏览器能力声明没有离线入口，需单测本机服务承载的浏览器|

### 按用户任务衔接

|步骤|已验证边界|还需实现或验收|
|---|---|---|
|打开工作区|05、24 模拟浏览器新标签、Electron 同窗切换、隔离分区、失败返回、非法地址拒绝。22 找到 Electron 桥接。|真实 Tauri、Electron、浏览器分别验证。先支持本机浏览器共用本机 Gateway，远程网站访问用户设备需显式配对、身份绑定、撤销。远程 Next 的回环地址属于服务器。|
|确认身份|06、07 模拟登录、组织切换、401、依赖失败、跨标签竞争、退出后过期响应。|分开访客、本机和云端会话。按用户、组织、项目、线程及工作区隔离缓存，切换时重新授权，旧请求不可落入新空间。|
|调用后台|03 的访客路由将本地 MCP 证据写入 prompt 和 messages，限定 local-only，推理失败保留原始结果。02、08 验证工具权限及 Agent 路由函数，16 验证角色 Skill 范围、数字专家管理和模拟 MCP。|访客路径与登录后的 NestJS Agent Run 仍分离。复用 ModelCallPort、工具授权和事件快照，让本机模型可执行同一版本 Skill 与工作流。D002 验证引用报告，D011 验证 AIDT 三个候选、卡片历史和回写。|
|选择模型|00、01、05 验证四种预设、六槽位和部分授权路径。11 运行 1536 个纯决策组合，756 拒绝，选定外发断言无违规。21 组执行器场景另见 11。|A 纯本地不可被单次请求放宽。B/C 混合和 D 自定义同时检查授权、预算、附件、敏感标记、槽位及就绪状态。私有端点也需要网络。真实请求发送前再次检查，所有重试共享同一决策。|
|断网与恢复|05、24 验证在线不可达时保留本地入口。02 在内存恢复损坏白板检查点。07 模拟访客白板重载及幂等认领。|保留草稿与当前功能，明确显示数据位置。切换不默认上传资料。需要同步时采用受权导出、版本校验、冲突处理、幂等事件及回执。断网任务不重复执行工具或扣费，重连不覆盖尚未确认的策略。|

检查 11 是诊断打印，进程成功退出不表示所有策略一致。模拟的 cloud、private、gateway 均为内存替身，未发出真实请求。额外来源字段导致 Web 解析后重试的情况也需纳入兼容测试。建议在 Web、SDK、Core 和 NestJS 统一记录运行 ID、策略版本、实际目标、模型、工具权限、回退原因及产出物 ID，记录中排除业务正文和敏感信息。

## 5. 构建与剩余验收

09 对新增适配器做 strict noEmit。10 对路由、适配器和新测试进行独立 TS 转译。20 在内存打包路由及本地依赖，包含新适配器，16203 字节、零警告，第三方包外置。24 中打包用例检查脚本约束。这些结果不覆盖全工程类型、Next 生产包、Rust 编译或安装包启动。

1. 优先固化检查 11 的失败场景并修复实际发送决策。验收要求禁止外发时实际外部请求数为零，拒绝后没有重试，合法云转本地与本地转云各只执行一次。补充真实断网时的 DNS、遥测和端点审计。
2. 修复并重跑 19 和目录发现，核对 Gemini 实验分支新路径。新增测试不依赖展示用默认数据。
3. 在已授权且已有共享源码的隔离云环境运行全项目类型检查、Next 生产构建、Cargo 网关及多模态集成、隔离数据库权限和 Playwright 双用户跨组织测试。当前未上传工作树，未创建云环境。涉及重置数据库的套件不得指向共享或真实数据。
4. 在具备预置权重的测试设备或隔离算力上按表逐个验真，记录输出、模型版本、执行位置、首字延迟、峰值内存、卸载及磁盘增量。Mac、Windows 分别验证安装包、WebView、麦克风、离线重启、网络切换和跨端恢复。当前没有运行重型构建、加载模型、连接生产或进行真实写入验证。

## 附录 · 各测试、诊断和构建命令

每条命令均从仓库根目录的独立 shell 启动。这里保留实际测试命令与筛选后的结果，省略终端输出过滤管道、重复的文件浏览及报告生成操作。Vitest 仅显式运行所列文件。诊断脚本中的测试地址由内存函数接管。

### 00 能力和执行契约 · 退出码 0

```sh
set -o pipefail; cd packages/contracts && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/deployment.test.ts","tests/runtime-execution.test.ts","tests/capability-runtime-policy.test.ts","tests/local-ai-runtime.test.ts"],{config:false,include:["tests/deployment.test.ts","tests/runtime-execution.test.ts","tests/capability-runtime-policy.test.ts","tests/local-ai-runtime.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/runtime-execution.test.ts (12 tests) 4ms
 ✓ tests/local-ai-runtime.test.ts (13 tests) 4ms
 ✓ tests/capability-runtime-policy.test.ts (5 tests) 4ms
 ✓ tests/deployment.test.ts (6 tests) 2ms
 Test Files  4 passed (4)
      Tests  36 passed (36)
   Duration  1.15s (transform 573ms, setup 0ms, collect 839ms, tests 13ms, environment 0ms, prepare 89ms)
```

### 01 本地 SDK · 退出码 0

```sh
set -o pipefail; cd packages/local-runtime && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["test/unified-executor-policy.test.ts","test/unified-executor.test.ts","test/deployment-edition-env.test.ts"],{config:false,include:["test/unified-executor-policy.test.ts","test/unified-executor.test.ts","test/deployment-edition-env.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ test/unified-executor-policy.test.ts (3 tests) 3ms
 ✓ test/unified-executor.test.ts (5 tests) 3ms
 ✓ test/deployment-edition-env.test.ts (5 tests | 1 skipped) 1ms
 Test Files  3 passed (3)
      Tests  12 passed | 1 skipped (13)
   Duration  275ms (transform 50ms, setup 0ms, collect 55ms, tests 8ms, environment 0ms, prepare 68ms)
```

### 02 后台路由与权限 · 退出码 0

```sh
set -o pipefail; cd apps/api && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/agent-run/capability-runtime-routing.test.ts","tests/local-desktop/mcp-authorize-egress-scope.test.ts","tests/local-desktop/local-zero-credit-accounting.test.ts","tests/local-desktop/local-compute.test.ts","tests/local-desktop/utility-model-id-follows-deployment.test.ts","tests/mcp/tool-scope-cap-pure-fn.test.ts","tests/mcp/tool-auth-scope-total-order.test.ts","tests/whiteboard/offline-checkpoint-recovery.test.ts"],{config:false,include:["tests/agent-run/capability-runtime-routing.test.ts","tests/local-desktop/mcp-authorize-egress-scope.test.ts","tests/local-desktop/local-zero-credit-accounting.test.ts","tests/local-desktop/local-compute.test.ts","tests/local-desktop/utility-model-id-follows-deployment.test.ts","tests/mcp/tool-scope-cap-pure-fn.test.ts","tests/mcp/tool-auth-scope-total-order.test.ts","tests/whiteboard/offline-checkpoint-recovery.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/agent-run/capability-runtime-routing.test.ts (9 tests) 2ms
 ✓ tests/local-desktop/utility-model-id-follows-deployment.test.ts (4 tests) 3ms
 ✓ tests/mcp/tool-auth-scope-total-order.test.ts (7 tests) 2ms
 ✓ tests/whiteboard/offline-checkpoint-recovery.test.ts (1 test) 9ms
 ✓ tests/mcp/tool-scope-cap-pure-fn.test.ts (9 tests) 2ms
 ✓ tests/local-desktop/mcp-authorize-egress-scope.test.ts (4 tests) 1ms
 ✓ tests/local-desktop/local-compute.test.ts (4 tests) 2ms
 ✓ tests/local-desktop/local-zero-credit-accounting.test.ts (2 tests) 2ms
 Test Files  8 passed (8)
      Tests  40 passed (40)
   Duration  2.32s (transform 648ms, setup 0ms, collect 1.72s, tests 22ms, environment 1ms, prepare 176ms)
```

### 03 访客聊天和多模态 · 退出码 0

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/runtime-executor.test.ts","tests/chat-multimodal-pipeline.test.ts","tests/ui/local-ai-runtime-2-e2e.test.ts","tests/local-runtime/guest-chat-and-board.test.ts","tests/local-runtime/guest-mcp-turn.test.ts","tests/copilotkit-v2-agent-query.test.ts","tests/copilotkit-v2-agui-url.test.ts"],{config:false,include:["tests/runtime-executor.test.ts","tests/chat-multimodal-pipeline.test.ts","tests/ui/local-ai-runtime-2-e2e.test.ts","tests/local-runtime/guest-chat-and-board.test.ts","tests/local-runtime/guest-mcp-turn.test.ts","tests/copilotkit-v2-agent-query.test.ts","tests/copilotkit-v2-agui-url.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/local-runtime/guest-chat-and-board.test.ts (3 tests) 13ms
 ✓ tests/runtime-executor.test.ts (4 tests) 5ms
 ✓ tests/local-runtime/guest-mcp-turn.test.ts (6 tests) 17ms
 ✓ tests/ui/local-ai-runtime-2-e2e.test.ts (3 tests) 2ms
 ✓ tests/copilotkit-v2-agui-url.test.ts (5 tests) 1ms
 ✓ tests/copilotkit-v2-agent-query.test.ts (3 tests) 1ms
 ✓ tests/chat-multimodal-pipeline.test.ts (2 tests) 2ms
 Test Files  7 passed (7)
      Tests  26 passed (26)
   Duration  1.95s (transform 506ms, setup 0ms, collect 1.42s, tests 40ms, environment 0ms, prepare 149ms)
```

### 04 初轮 UI，含配置问题 · 退出码 1

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/local-runtime/model-routing-policy.test.tsx","tests/local-runtime/route-badge-and-providers.test.tsx","tests/ui/edition-switch.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx","tests/ui/copilotkit-v2-agent-identity.test.tsx"],{config:false,include:["tests/local-runtime/model-routing-policy.test.tsx","tests/local-runtime/route-badge-and-providers.test.tsx","tests/ui/edition-switch.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx","tests/ui/copilotkit-v2-agent-identity.test.tsx"],environment:"jsdom",setupFiles:["tests/setup-dom.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
❯ tests/ui/project-aidt-chat.test.tsx (54 tests | 1 failed) 329ms
   × opens a card in its own conversation with a separate route to the scoped native tools 9ms
 ✓ tests/local-runtime/model-routing-policy.test.tsx (4 tests) 135ms
 ✓ tests/local-runtime/route-badge-and-providers.test.tsx (3 tests) 25ms
 ✓ tests/ui/edition-switch.test.tsx (7 tests) 124ms
 ❯ tests/ui/copilotkit-v2-agent-identity.test.tsx (0 test)
 ❯ tests/ui/edition-banner.test.tsx (7 tests | 1 failed) 115ms
   × opens the installed desktop's model manager from the local banner 76ms
 FAIL  tests/ui/copilotkit-v2-agent-identity.test.tsx [ tests/ui/copilotkit-v2-agent-identity.test.tsx ]
TypeError: Unknown file extension ".css" for /Users/shenyanbin/Documents/workspacex/node_modules/.pnpm/@copilotkit+react-core@1.66.4_@types+mdast@4.0.4_@types+react-dom@18.3.7
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/ui/edition-banner.test.tsx > opens the installed desktop's model manager from the local banner
TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "本机模型"
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/edition-banner.test.tsx:25:26
 FAIL  tests/ui/project-aidt-chat.test.tsx > opens a card in its own conversation with a separate route to the scoped native tools
TestingLibraryElementError: Unable to find an accessible element with the role "link" and name `/工具与历史对话/`
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/project-aidt-chat.test.tsx:485:31
 Test Files  3 failed | 3 passed (6)
      Tests  2 failed | 73 passed (75)
   Duration  6.67s (transform 1.32s, setup 308ms, collect 2.62s, tests 729ms, environment 1.70s, prepare 131ms)
```

### 05 修正内联配置后重跑 · 退出码 1

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/local-runtime/model-routing-policy.test.tsx","tests/local-runtime/route-badge-and-providers.test.tsx","tests/ui/edition-switch.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx","tests/ui/copilotkit-v2-agent-identity.test.tsx"],{config:false,include:["tests/local-runtime/model-routing-policy.test.tsx","tests/local-runtime/route-badge-and-providers.test.tsx","tests/ui/edition-switch.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx","tests/ui/copilotkit-v2-agent-identity.test.tsx"],server:{deps:{inline:[new RegExp("@copilotkit/react-core")]}},environment:"jsdom",setupFiles:["tests/setup-dom.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
❯ tests/ui/project-aidt-chat.test.tsx (54 tests | 1 failed) 310ms
   × opens a card in its own conversation with a separate route to the scoped native tools 9ms
 ✓ tests/local-runtime/model-routing-policy.test.tsx (4 tests) 122ms
 ✓ tests/local-runtime/route-badge-and-providers.test.tsx (3 tests) 23ms
 ✓ tests/ui/edition-switch.test.tsx (7 tests) 115ms
 ✓ tests/ui/copilotkit-v2-agent-identity.test.tsx (4 tests) 190ms
 ❯ tests/ui/edition-banner.test.tsx (7 tests | 1 failed) 134ms
   × opens the installed desktop's model manager from the local banner 88ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/ui/edition-banner.test.tsx > opens the installed desktop's model manager from the local banner
TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "本机模型"
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/edition-banner.test.tsx:25:26
 FAIL  tests/ui/project-aidt-chat.test.tsx > opens a card in its own conversation with a separate route to the scoped native tools
TestingLibraryElementError: Unable to find an accessible element with the role "link" and name `/工具与历史对话/`
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/project-aidt-chat.test.tsx:485:31
 Test Files  2 failed | 4 passed (6)
      Tests  2 failed | 77 passed (79)
   Duration  8.58s (transform 2.12s, setup 339ms, collect 4.96s, tests 895ms, environment 1.66s, prepare 144ms)
```

### 06 会话与登录 · 退出码 0

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/session/login-session-gate.test.tsx","tests/session/session-provider.test.tsx"],{config:false,include:["tests/session/login-session-gate.test.tsx","tests/session/session-provider.test.tsx"],server:{deps:{inline:[new RegExp("@copilotkit/react-core")]}},environment:"jsdom",setupFiles:["tests/setup-dom.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/session/session-provider.test.tsx (20 tests) 364ms
 ✓ tests/session/login-session-gate.test.tsx (5 tests) 19ms
 Test Files  2 passed (2)
      Tests  25 passed (25)
   Duration  1.42s (transform 122ms, setup 94ms, collect 166ms, tests 383ms, environment 488ms, prepare 46ms)
```

### 07 数字人、白板、AIDT 和会话接口 · 退出码 0

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/session/session-api.test.ts","tests/runtime2-whiteboard-3d-digital-human.test.ts","tests/aidt-v2-skill-execution-proof.test.ts","tests/session/api-client-non-json-error.test.ts"],{config:false,include:["tests/session/session-api.test.ts","tests/runtime2-whiteboard-3d-digital-human.test.ts","tests/aidt-v2-skill-execution-proof.test.ts","tests/session/api-client-non-json-error.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/runtime2-whiteboard-3d-digital-human.test.ts (5 tests) 5ms
 ✓ tests/session/api-client-non-json-error.test.ts (4 tests) 3ms
 ✓ tests/aidt-v2-skill-execution-proof.test.ts (2 tests) 2ms
 ✓ tests/session/session-api.test.ts (1 test) 3ms
 Test Files  4 passed (4)
      Tests  12 passed (12)
   Duration  1.16s (transform 534ms, setup 0ms, collect 754ms, tests 13ms, environment 0ms, prepare 94ms)
```

### 08 授权范围 · 退出码 0

```sh
set -o pipefail; cd apps/api && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/agent-run/permission-grant-scopes.test.ts"],{config:false,include:["tests/agent-run/permission-grant-scopes.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/agent-run/permission-grant-scopes.test.ts (7 tests) 1139ms
   ✓ Phase 14 F06 -- decideToolPermission 四选一：授权粒度各自的生效范围 > once：原子裁决 + kick，不落任何授权记录 690ms
 Test Files  1 passed (1)
      Tests  7 passed (7)
   Duration  1.31s (transform 564ms, setup 0ms, collect 90ms, tests 1.14s, environment 0ms, prepare 21ms)
```

### 09 适配器类型检查 · 退出码 0

```sh
cd apps/web && NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=192 node_modules/typescript/bin/tsc --noEmit --incremental false --skipLibCheck --strict --target ES2022 --module ESNext --moduleResolution bundler --types node lib/guest-mcp-turn.ts
```

```text
无诊断输出
```

### 10 切片转译 · 退出码 0

```sh
cd apps/web && NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=128 -e 'const ts=require("typescript"),fs=require("fs");console.log(ts.version);for(const fileName of ["app/api/copilotkit/[[...slug]]/route.ts","lib/guest-mcp-turn.ts","tests/local-runtime/guest-mcp-turn.test.ts"]){const x=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{reportDiagnostics:true,fileName,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}); console.log(fileName,x.diagnostics.map(d=>d.code)); if(x.diagnostics.length||!x.outputText)process.exitCode=1}'
```

```text
5.9.3
app/api/copilotkit/[[...slug]]/route.ts []
lib/guest-mcp-turn.ts []
tests/local-runtime/guest-mcp-turn.test.ts []
```

### 11 策略、能力及执行器模拟矩阵 · 退出码 0

```sh
GIT_NO_LAZY_FETCH=1 git --no-optional-locks show 340b06c8e:packages/contracts/src/runtime-execution.ts | NODE_DISABLE_COMPILE_CACHE=1 node --permission --allow-fs-read=. --no-warnings --experimental-strip-types --input-type=module --max-old-space-size=72 -e 'import {registerHooks} from "node:module";
import {readFileSync} from "node:fs";
const contracts=new URL("./packages/contracts/src/runtime-execution.ts",import.meta.url).href;
const code=readFileSync(0,"utf8");
globalThis.fetch=()=>{throw Error("disallowed network")};
registerHooks({resolve(s,c,next){if(s==="@repo/contracts/runtime-execution"||s==="./runtime-execution")return {url:contracts,shortCircuit:true}; if(s==="@repo/contracts")return {url:"data:text/javascript,export * as localAiRuntime from "+JSON.stringify(new URL("./packages/contracts/src/local-ai-runtime.ts",import.meta.url).href)+";export * as runtimeExecution from "+JSON.stringify(contracts),shortCircuit:true}; return next(s,c)}, load(u,c,next){if(u===contracts)return {format:"module-typescript",source:code,shortCircuit:true};return next(u,c)}});
const r=await import(contracts);
const a=await import("./packages/contracts/src/local-ai-runtime.ts");
const {WebRuntimeExecutor}=await import("./apps/web/lib/runtime-executor.ts");
const {UnifiedRuntimeExecutor}=await import("./packages/local-runtime/src/unified-executor.ts");
const P=r.createDefaultPolicyForPreset;
const {probeLocalRuntimeCapabilities,buildChatRoutePlan}=await import("./apps/web/lib/chat-capability-router.ts");
const cat=JSON.parse(readFileSync("model-manifests/catalog.json","utf8"));
const actual={ok:true,hardware:{},catalog:cat};
const expectShape={ok:true,capabilities:[{id:"text.generate",available:true,models:["qwen3.5:4b"]}]};
for (const [label,v] of [["gateway form",actual],["control",expectShape]]) {
const probe=await probeLocalRuntimeCapabilities({fetchImpl:async ()=>({ok:true,json:async()=>v})});
console.log(label,probe,"A",buildChatRoutePlan({probe,policy:P("local-only"),securityMode:"local-only",cloudAuthorized:false,hasAuthenticatedSession:false}).target);
}
console.log("capabilities",a.StandardCapabilityId.options.length,"catalog",cat.models.length,"no manifest",a.StandardCapabilityId.options.filter(k=>!cat.models.some(m=>m.capabilities.includes(k))));
const requirements=a.SkillRuntimeRequirements.parse({offlineSupported:true,minHardwareTier:"standard-16gb",requiredCapabilities:["text.generate","document.ocr"]});
for (const [requirements_,deviceTier,availableCapabilities] of [[undefined,"standard-16gb",[]],[requirements,"lite-8gb",["text.generate","document.ocr"]],[requirements,"standard-16gb",["text.generate"]],[requirements,"standard-16gb",["text.generate","document.ocr"]]]) console.log("Skill",a.evaluateSkillOfflineReadiness({requirements:requirements_,deviceTier,availableCapabilities}).status);
for(const mode of ["local-only","hybrid-ai","private-ai"])console.log("MCP",mode,["local","network",undefined].map(egressScope=>[false,true].map(cloudAuthorized=>a.evaluateMcpEgressPolicy({securityMode:mode,cloudAuthorized,egressScope}).allowed)));
let n=0,unsafe=0,blocked=0;
for(const preset of r.MODEL_POLICY_PRESETS) for(const slotId of r.ModelCapabilitySlotIdSchema.options) for(let mask=0;mask<64;mask++){
const [hasCloudEndpoint,cloudAuthorized,isLocalAvailable,hasLocalAttachment,sensitive,over]=Array.from({length:6},(_,i)=>!!(mask&(1<<i)));
const policy=P(preset.id);if(over)policy.budget.usedTokens=2_000_000;
const d=r.resolveSlotPolicy({policy,slotId,hasCloudEndpoint,cloudAuthorized,isLocalAvailable,hasLocalAttachment,sensitive});n++;
if(!d.allowed)blocked++;
if(d.allowCloudEgress && (preset.id==="local-only" || !cloudAuthorized || !hasCloudEndpoint || hasLocalAttachment || sensitive || over))unsafe++;
}console.log({pure:n,blocked,violations:unsafe});
const cases = [
// label, preset, capability, local, auth, parameters
["A/warm","local-only","text.generate",1,true,{}],
["A/cold","local-only","text.generate",0,true,{}],
["A/override","local-only","text.generate",1,true,{executionMode:"cloud-only"}],
["B/reasoning","hybrid-cn","text.generate",1,true,{slotId:"chat.reasoning"}],
["C/reasoning","hybrid-flagship","text.generate",1,true,{slotId:"chat.reasoning"}],
["D/reasoning","custom","text.generate",1,true,{slotId:"chat.reasoning"}],
["B/fast-refused","hybrid-cn","text.generate",0,false,{}],
["B/fast-authorized","hybrid-cn","text.generate",0,true,{}],
["B/failed-local","hybrid-cn","text.generate",2,true,{}],
["B/attachment","hybrid-cn","text.generate",1,true,{hasLocalAttachment:true,slotId:"chat.reasoning"}],
["B/attachment-fail","hybrid-cn","text.generate",2,true,{hasLocalAttachment:true}],
["B/sensitive","hybrid-cn","text.generate",0,true,{sensitive:true,slotId:"chat.reasoning"}],
["B/budget","hybrid-cn","text.generate",1,true,{slotId:"chat.reasoning"}],
["B/embedding-no-fallback","hybrid-cn","embedding.encode",2,true,{}],
["B/ocr-no-fallback","hybrid-cn","document.ocr",0,false,{}],
["B/gateway-payload","hybrid-cn","audio.transcribe",3,true,{}],
["B/attachment-no-gateway","hybrid-cn","text.generate",0,true,{hasLocalAttachment:true}],
["B/no-embed-gateway","hybrid-cn","embedding.encode",0,true,{}],
["B/budget","hybrid-cn","text.generate",2,true,{}],
["A/unknown-ocr-keys","local-only","document.ocr",3,true,{}],
["D/private","custom","text.generate",1,true,{executionMode:"private-ai"}]
];
for(const [name,preset,capability,local,cloudAuthorized,opts] of cases){
const p=P(preset); if(name.includes("budget"))p.budget.usedTokens=2_000_000;
const slotId=r.resolvePolicyCapabilitySlot(capability,opts.slotId);
const pick=r.resolveSlotPolicy({policy:p,slotId,hasCloudEndpoint:true,cloudAuthorized,isLocalAvailable:local===1||local===3,...opts});
const observations=[];
for(const [E,kind] of [[WebRuntimeExecutor,'\''web'\''],[UnifiedRuntimeExecutor,'\''desktop'\''],[UnifiedRuntimeExecutor,'\''browser'\'']]){
const seq=[];const fetchImpl=async(input,init)=>{const where=String(input).split("/")[2];const b=JSON.parse(init.body);seq.push(where==="local" ? "gateway("+b.executionMode+","+(b.cloudAuthorized?"auth":"no-auth")+")":where);
if(where==="local")return {ok:true,json:async()=>local===2?{ok:false,errorCode:"LOCAL_RUNTIME_UNAVAILABLE",capability,latencyMs:1}:{ok:true,output:{text:"sample"},capability,latencyMs:1,provenance:{timestamp:"1",executionMode:"local-only",actualTarget:"local",modelId:"test",modelVersion:"1",backend:"test",fallbackTriggered:false,cloudAuthorized:false,...(local===3?{endpoint:"local",simulated:false}:{})}}};
return {ok:true,json:async()=>({model:"test",choices:[{message:{content:"mock"}}],data:[{embedding:[1,2]}]})}};
const e=new E({policy:p,clientKind:kind,localGatewayUrl:local?"http://local":undefined,cloudEndpoint:"https://cloud",privateAiEndpoint:"https://private",fetchImpl});
let result;try{result=await e.execute({capability,cloudAuthorized,input:{prompt:"probe",text:"probe"},...opts})}catch(err){result={ok:false,errorCode:err.name}};
observations.push(kind+"="+(seq.join(">")||"-")+":"+(result.ok?"ok":result.errorCode));
}
console.log(name,pick.allowed?pick.target:"blocked",...observations);
}'
```

```text
gateway form { healthy: true, availableCapabilities: [], readyTextModelId: null } A blocked
control {
  healthy: true,
  availableCapabilities: [ 'text.generate' ],
  readyTextModelId: 'qwen3.5:4b'
} A local-runtime
capabilities 17 catalog 11 no manifest [ 'audio.diarize', 'image.enhance' ]
Skill online_only
Skill hardware_insufficient
Skill missing_capabilities
Skill ready
MCP local-only [ [ true, true ], [ false, false ], [ false, false ] ]
MCP hybrid-ai [ [ true, true ], [ false, true ], [ false, true ] ]
MCP private-ai [ [ true, true ], [ true, true ], [ true, true ] ]
{ pure: 1536, blocked: 756, violations: 0 }
A/warm local web=gateway(local-only,auth):ok desktop=gateway(local-only,no-auth):ok browser=gateway(local-only,no-auth):ok
A/cold blocked web=-:LOCAL_ONLY_CLOUD_BLOCKED desktop=-:LOCAL_RUNTIME_UNAVAILABLE browser=-:LOCAL_RUNTIME_UNAVAILABLE
A/override local web=cloud:ok desktop=gateway(local-only,no-auth):ok browser=gateway(local-only,no-auth):ok
B/reasoning cloud web=gateway(local-only,no-auth):ok desktop=gateway(cloud-only,auth):ok browser=cloud:ok
C/reasoning cloud web=gateway(local-only,no-auth):ok desktop=gateway(cloud-only,auth):ok browser=cloud:ok
D/reasoning cloud web=gateway(local-only,no-auth):ok desktop=gateway(cloud-only,auth):ok browser=cloud:ok
B/fast-refused blocked web=-:CLOUD_AUTHORIZATION_REQUIRED desktop=-:CLOUD_AUTHORIZATION_REQUIRED browser=-:CLOUD_AUTHORIZATION_REQUIRED
B/fast-authorized cloud web=cloud:ok desktop=cloud:ok browser=cloud:ok
B/failed-local cloud web=gateway(local-only,no-auth)>cloud:ok desktop=gateway(hybrid-ai,auth):LOCAL_RUNTIME_UNAVAILABLE browser=gateway(local-only,no-auth)>cloud:ok
B/attachment local web=gateway(local-only,auth):ok desktop=gateway(local-only,no-auth):ok browser=gateway(local-only,no-auth):ok
B/attachment-fail blocked web=gateway(local-only,no-auth)>cloud:ok desktop=gateway(hybrid-ai,auth):LOCAL_RUNTIME_UNAVAILABLE browser=gateway(local-only,no-auth)>cloud:ok
B/sensitive blocked web=-:PRIVACY_LOCK_CLOUD_BLOCKED desktop=-:PRIVACY_LOCK_CLOUD_BLOCKED browser=-:PRIVACY_LOCK_CLOUD_BLOCKED
B/budget local web=gateway(local-only,auth):ok desktop=gateway(local-only,no-auth):ok browser=gateway(local-only,no-auth):ok
B/embedding-no-fallback blocked web=gateway(local-only,no-auth)>cloud:ok desktop=gateway(local-only,auth):LOCAL_RUNTIME_UNAVAILABLE browser=gateway(local-only,auth):LOCAL_RUNTIME_UNAVAILABLE
B/ocr-no-fallback blocked web=-:CLOUD_AUTHORIZATION_REQUIRED desktop=-:CLOUD_AUTHORIZATION_REQUIRED browser=-:CLOUD_AUTHORIZATION_REQUIRED
B/gateway-payload local web=gateway(local-only,no-auth)>cloud:ok desktop=gateway(local-only,auth):ok browser=gateway(local-only,auth):ok
B/attachment-no-gateway blocked web=cloud:ok desktop=cloud:ok browser=cloud:ok
B/no-embed-gateway blocked web=cloud:ok desktop=-:LOCAL_ONLY_CLOUD_BLOCKED browser=-:LOCAL_ONLY_CLOUD_BLOCKED
B/budget blocked web=gateway(local-only,no-auth)>cloud:ok desktop=gateway(hybrid-ai,auth):LOCAL_RUNTIME_UNAVAILABLE browser=gateway(local-only,no-auth)>cloud:ok
A/unknown-ocr-keys local web=gateway(local-only,auth):LOCAL_ONLY_CLOUD_BLOCKED desktop=gateway(local-only,no-auth):ok browser=gateway(local-only,no-auth):ok
D/private local web=private:ok desktop=gateway(private-ai,auth):ok browser=private:ok
```

### 12 工作区和版本引用 · 退出码 0

```sh
git --no-optional-locks -c core.fsmonitor=false status -sb; git --no-optional-locks worktree list; git --no-optional-locks rev-list --left-right --count HEAD...origin/develop; git --no-optional-locks for-each-ref --format='%(refname:short) %(objectname:short)' refs/remotes/origin/{develop,main} refs/heads/feat/local-model-test-labs; uname -sm; node -v; git --no-optional-locks diff --check
```

```text
## develop...origin/develop [behind 19]
 M apps/web/app/api/copilotkit/[[...slug]]/route.ts
?? apps/web/lib/guest-mcp-turn.ts
?? apps/web/tests/local-runtime/guest-mcp-turn.test.ts
/Users/shenyanbin/Documents/workspacex  340b06c8e [develop]
0	19
feat/local-model-test-labs 8fa3ccb2d
origin/develop a5b32ed45
origin/main 0b810b8d9
Darwin arm64
v22.23.1
```

### 13 各提交清单版本 · 退出码 0

```sh
for rev in HEAD a5b32ed45 8fa3ccb2d 0b810b8d9; do echo "$rev"; for f in apps/{web,api,desktop-tauri,desktop}/package.json crates/workspacex-core/Cargo.toml; do printf '%s ' "$f"; git --no-optional-locks show "$rev:$f" 2>/dev/null | grep -m1 -E '^  "version"|^version =' || echo absent; done; done
```

```text
HEAD
apps/web/package.json   "version": "0.1.0",
apps/api/package.json   "version": "0.0.0",
apps/desktop-tauri/package.json   "version": "0.3.19",
apps/desktop/package.json   "version": "0.3.19",
crates/workspacex-core/Cargo.toml version = "0.3.19"
a5b32ed45
apps/web/package.json   "version": "0.1.0",
apps/api/package.json   "version": "0.0.0",
apps/desktop-tauri/package.json   "version": "0.3.22",
apps/desktop/package.json   "version": "0.3.22",
crates/workspacex-core/Cargo.toml version = "0.3.22"
8fa3ccb2d
apps/web/package.json   "version": "0.1.0",
apps/api/package.json   "version": "0.0.0",
apps/desktop-tauri/package.json   "version": "0.3.22",
apps/desktop/package.json   "version": "0.3.22",
crates/workspacex-core/Cargo.toml version = "0.3.22"
0b810b8d9
apps/web/package.json   "version": "0.1.0",
apps/api/package.json   "version": "0.0.0",
apps/desktop-tauri/package.json absent
apps/desktop/package.json   "version": "0.3.13",
crates/workspacex-core/Cargo.toml absent
```

### 14 模型元数据存在性 · 退出码 0

```sh
for model in qwen3.5/4b qwen3-embedding/0.6b; do if test -s "$HOME/.ollama/models/manifests/registry.ollama.ai/library/$model"; then echo "$model manifest"; else echo "$model unknown"; fi; done
for m in qwen3-asr-0.6b-int8 pp-ocrv5-mobile u2netp flux2-klein-4b qwen3-tts-0.6b-customvoice depth-anything-v2-small; do if test -f "$HOME/.workspacex/models/$m/.complete.json"; then echo "$m marker"; else echo "$m unknown"; fi; done
```

```text
qwen3.5/4b manifest
qwen3-embedding/0.6b manifest
qwen3-asr-0.6b-int8 unknown
pp-ocrv5-mobile unknown
u2netp unknown
flux2-klein-4b unknown
qwen3-tts-0.6b-customvoice unknown
depth-anything-v2-small unknown
```

### 15 实验目录元数据 · 退出码 0

```sh
git --no-optional-locks show 8fa3ccb2d:apps/web/lib/local-model-lab-specs.ts | NODE_DISABLE_COMPILE_CACHE=1 node --permission --max-old-space-size=48 --no-warnings --experimental-strip-types --input-type=module -e 'import {readFileSync} from "node:fs";import {stripTypeScriptTypes} from "node:module";import assert from "node:assert/strict";const lab=await import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(readFileSync(0,"utf8"))).toString("base64"));const a=lab.LOCAL_MODEL_LAB_SPECS;assert.equal(a.length,8);assert.equal(new Set(a.map(x=>x.id)).size,8);for(const x of a){assert.equal(lab.findLocalModelLabSpec(lab.modelIdToLabSlug(x.id)).id,x.id);assert.equal(x.storyboard.length,4);console.log(x.id)}'
```

```text
qwen3.5:4b
qwen3-embedding:0.6b
qwen3-asr-0.6b-int8
pp-ocrv5-mobile
u2netp
flux2-klein-4b
qwen3-tts-0.6b-customvoice
depth-anything-v2-small
```

### 16 角色与 MCP 界面 · 退出码 1

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/ui/admin-official-digital-human.test.tsx","tests/ui/chat-role-skill-scope.test.tsx","tests/ui/admin-mcp-catalog.test.tsx","tests/ui/mcp-remote-discover-panel.test.tsx"],{config:false,include:["tests/ui/admin-official-digital-human.test.tsx","tests/ui/chat-role-skill-scope.test.tsx","tests/ui/admin-mcp-catalog.test.tsx","tests/ui/mcp-remote-discover-panel.test.tsx"],server:{deps:{inline:[new RegExp("@copilotkit/react-core")]}},environment:"jsdom",setupFiles:["tests/setup-dom.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/ui/chat-role-skill-scope.test.tsx (12 tests) 99ms
 ✓ tests/ui/admin-official-digital-human.test.tsx (10 tests) 166ms
 ❯ tests/ui/admin-mcp-catalog.test.tsx (7 tests | 1 failed) 182ms
   × MCP 服务器屏：真实数据的卡片目录 + 面板 > ② 内网/外网、授权范围、评审、连接状态、涉客户数据都是可筛的标签；搜索按标识/名称/描述 11ms
 ✓ tests/ui/mcp-remote-discover-panel.test.tsx (4 tests) 46ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/ui/admin-mcp-catalog.test.tsx > MCP 服务器屏：真实数据的卡片目录 + 面板 > ② 内网/外网、授权范围、评审、连接状态、涉客户数据都是可筛的标签；搜索按标识/名称/描述
AssertionError: expected '内网1' to contain '内网 1'
 ❯ tests/ui/admin-mcp-catalog.test.tsx:94:79
 Test Files  1 failed | 3 passed (4)
      Tests  1 failed | 32 passed (33)
   Duration  4.41s (transform 948ms, setup 264ms, collect 2.11s, tests 492ms, environment 1.08s, prepare 91ms)
```

### 17 线上部署标识的本地模拟 · 退出码 0

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/cloud-deployment-marker.test.ts"],{config:false,include:["tests/cloud-deployment-marker.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/cloud-deployment-marker.test.ts (2 tests) 3ms
 Test Files  1 passed (1)
      Tests  2 passed (2)
   Duration  180ms (transform 17ms, setup 0ms, collect 15ms, tests 3ms, environment 0ms, prepare 21ms)
```

### 18 Skill 固定版本 · 退出码 0

```sh
set -o pipefail; cd packages/contracts && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/agent-skill-pins.test.ts"],{config:false,include:["tests/agent-skill-pins.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ tests/agent-skill-pins.test.ts (2 tests) 2ms
 Test Files  1 passed (1)
      Tests  2 passed (2)
   Duration  189ms (transform 80ms, setup 0ms, collect 100ms, tests 2ms, environment 0ms, prepare 23ms)
```

### 19 三个失败文件复跑 · 退出码 1

```sh
set -o pipefail; cd apps/web && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["tests/ui/admin-mcp-catalog.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx"],{config:false,include:["tests/ui/admin-mcp-catalog.test.tsx","tests/ui/edition-banner.test.tsx","tests/ui/project-aidt-chat.test.tsx"],server:{deps:{inline:[new RegExp("@copilotkit/react-core")]}},environment:"jsdom",setupFiles:["tests/setup-dom.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
❯ tests/ui/project-aidt-chat.test.tsx (54 tests | 1 failed) 320ms
   × opens a card in its own conversation with a separate route to the scoped native tools 8ms
 ❯ tests/ui/admin-mcp-catalog.test.tsx (7 tests | 1 failed) 232ms
   × MCP 服务器屏：真实数据的卡片目录 + 面板 > ② 内网/外网、授权范围、评审、连接状态、涉客户数据都是可筛的标签；搜索按标识/名称/描述 14ms
 ❯ tests/ui/edition-banner.test.tsx (7 tests | 1 failed) 120ms
   × opens the installed desktop's model manager from the local banner 79ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/ui/admin-mcp-catalog.test.tsx > MCP 服务器屏：真实数据的卡片目录 + 面板 > ② 内网/外网、授权范围、评审、连接状态、涉客户数据都是可筛的标签；搜索按标识/名称/描述
AssertionError: expected '内网1' to contain '内网 1'
 ❯ tests/ui/admin-mcp-catalog.test.tsx:94:79
 FAIL  tests/ui/edition-banner.test.tsx > opens the installed desktop's model manager from the local banner
TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "本机模型"
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/edition-banner.test.tsx:25:26
 FAIL  tests/ui/project-aidt-chat.test.tsx > opens a card in its own conversation with a separate route to the scoped native tools
TestingLibraryElementError: Unable to find an accessible element with the role "link" and name `/工具与历史对话/`
 ❯ Object.getElementError ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ ../../node_modules/.pnpm/@testing-library+dom@10.4.1/node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ tests/ui/project-aidt-chat.test.tsx:485:31
 Test Files  3 failed (3)
      Tests  3 failed | 65 passed (68)
   Duration  4.80s (transform 1.44s, setup 195ms, collect 2.64s, tests 671ms, environment 899ms, prepare 77ms)
```

### 20 路由内存打包 · 退出码 0

```sh
cd apps/web && NODE_DISABLE_COMPILE_CACHE=1 GOMAXPROCS=1 node --max-old-space-size=96 -e 'const {createRequire}=require("module");const vite=createRequire(require.resolve("vitest")).resolve("vite");const es=createRequire(vite)("esbuild");const res=es.buildSync({entryPoints:["app/api/copilotkit/[[...slug]]/route.ts"],bundle:true,write:false,platform:"node",packages:"external",alias:{"@/lib/guest-mcp-turn":require("path").resolve("lib/guest-mcp-turn.ts")},metafile:true}); console.log(es.version,Object.keys(res.metafile.inputs),res.outputFiles[0].contents.length,res.warnings.length);if(!res.metafile.inputs["lib/guest-mcp-turn.ts"])process.exitCode=1'
```

```text
0.21.5 [
  'lib/credit-guidance.ts',
  'lib/session-storage-lock.ts',
  'lib/api-client.ts',
  'lib/copilotkit-v2-agent-header.ts',
  'lib/copilotkit-v2-agent-query.ts',
  'lib/copilotkit-v2-agui-url.ts',
  'lib/guest-mcp-turn.ts',
  'app/api/copilotkit/[[...slug]]/route.ts'
] 16203 0
```

### 21 版次矩阵首次加载失败 · 退出码 1

```sh
NODE_DISABLE_COMPILE_CACHE=1 node --permission --allow-fs-read=. --experimental-strip-types --no-warnings --max-old-space-size=72 --input-type=module -e 'import {resolveEffectiveCapabilities as matrix} from "./packages/contracts/src/deployment.ts";for(const hostKind of ["desktop","browser"])for(const connectionMode of ["guest-offline","cloud-offline","cloud-online"]){const a=matrix({hostKind,connectionMode});console.log(hostKind,connectionMode,["full","limited","absent"].map(v=>v+"="+a.filter(x=>x.availability===v).length).join(" "),a.map(x=>x.id+"="+x.availability).join(","))}'
```

```text
node:internal/modules/esm/resolve:275
    throw new ERR_MODULE_NOT_FOUND(
          ^

Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/Users/shenyanbin/Documents/workspacex/packages/contracts/src/wave2-runtime' imported from /Users/shenyanbin/Documents/workspacex/packages/contracts/src/deployment.ts
    at finalizeResolution (node:internal/modules/esm/resolve:275:11)
    at moduleResolve (node:internal/modules/esm/resolve:861:10)
    at defaultResolve (node:internal/modules/esm/resolve:985:11)
    at #cachedDefaultResolve (node:internal/modules/esm/loader:747:20)
    at ModuleLoader.resolve (node:internal/modules/esm/loader:724:38)
    at ModuleLoader.getModuleJobForImport (node:internal/modules/esm/loader:320:38)
    at ModuleJob._link (node:internal/modules/esm/module_job:182:49) {
  code: 'ERR_MODULE_NOT_FOUND',
  url: 'file:///Users/shenyanbin/Documents/workspacex/packages/contracts/src/wave2-runtime'
}

Node.js v22.23.1
```

### 22 桌面隔离与实验分支路径 · 退出码 0

```sh
git --no-optional-locks grep -nE 'switchToOnlineWorkspace|persist:online' HEAD -- apps/desktop/src apps/desktop-tauri/src-tauri/src apps/desktop-tauri/shell-ui/index.html | cut -c1-138 | head -16; git --no-optional-locks ls-tree -r --name-only 8fa3ccb2d -- apps/web/components/model-labs apps/web/components/models; git --no-optional-locks grep -n -F '@/components/model-labs/' 8fa3ccb2d -- apps/web/app/model-labs; git --no-optional-locks grep -n -E '/_core/(models|model-labs)/status' 8fa3ccb2d -- apps/desktop-tauri/shell-ui/index.html crates/workspacex-core/src/gateway.rs | cut -c1-164
```

```text
HEAD:apps/desktop/src/workspace-mode-controller.ts:6: * while mounting an isolated WebContentsView (`partition: "persist:online"`, NO prel
HEAD:apps/desktop/src/workspace-mode-controller.ts:10: * 1. `onlineContentView` uses `partition: "persist:online"` and NEVER loads a prelo
HEAD:apps/desktop/src/workspace-mode-controller.ts:20:export const ONLINE_SESSION_PARTITION = "persist:online";
HEAD:apps/desktop/src/workspace-mode-controller.ts:203:    // Security invariant: NO preload script and isolated `persist:online` session 
HEAD:apps/desktop/src/workspace-model-preload.ts:32:  switchToOnlineWorkspace: (url?: string) => ipcRenderer.invoke(SWITCH_TO_ONLINE_WORKS
apps/web/components/models/model-interactive-playground.tsx
apps/web/components/models/model-showcase-video-player.tsx
8fa3ccb2d:apps/web/app/model-labs/[modelId]/page.tsx:8:import { ModelInteractivePlayground } from "@/components/model-labs/model-interactive-playground";
8fa3ccb2d:apps/web/app/model-labs/[modelId]/page.tsx:9:import { ModelShowcaseVideoPlayer } from "@/components/model-labs/model-showcase-video-player";
8fa3ccb2d:apps/desktop-tauri/shell-ui/index.html:2159:          lastModelStatus = await fetch(`${gatewayUrl}/_core/model-labs/status`, { cache: "no-store" }).then((
8fa3ccb2d:crates/workspacex-core/src/gateway.rs:2111:        .route("/_core/models/status", get(core_models_status))
```

### 23 修正模块解析后的版次矩阵 · 退出码 0

```sh
NODE_DISABLE_COMPILE_CACHE=1 node --permission --allow-fs-read=. --experimental-strip-types --no-warnings --max-old-space-size=72 --input-type=module -e 'import {registerHooks} from "node:module";registerHooks({resolve(s,c,n){if(s.startsWith(".")){try{return n(s,c)}catch{return n(s+".ts",c)}}return n(s,c)}});const {resolveEffectiveCapabilities:matrix}=await import("./packages/contracts/src/deployment.ts");for(const hostKind of ["desktop","browser"])for(const connectionMode of ["guest-offline","cloud-offline","cloud-online"]){const a=matrix({hostKind,connectionMode});console.log(hostKind,connectionMode,["full","limited","absent"].map(v=>v+"="+a.filter(x=>x.availability===v).length).join(" "),a.map(x=>x.id+"="+x.availability).join(","))}'
```

```text
desktop guest-offline full=3 limited=1 absent=7 cloud-models=absent,local-models=full,mcp-egress=absent,subagents=absent,collaboration=absent,outbound-notifications=absent,image-generation=absent,error-log-ai-summary=absent,audit-provenance=limited,export-to-organization=full,offline=full
desktop cloud-offline full=3 limited=1 absent=7 cloud-models=absent,local-models=full,mcp-egress=absent,subagents=absent,collaboration=absent,outbound-notifications=absent,image-generation=absent,error-log-ai-summary=absent,audit-provenance=limited,export-to-organization=full,offline=full
desktop cloud-online full=11 limited=0 absent=0 cloud-models=full,local-models=full,mcp-egress=full,subagents=full,collaboration=full,outbound-notifications=full,image-generation=full,error-log-ai-summary=full,audit-provenance=full,export-to-organization=full,offline=full
browser guest-offline full=0 limited=0 absent=11 cloud-models=absent,local-models=absent,mcp-egress=absent,subagents=absent,collaboration=absent,outbound-notifications=absent,image-generation=absent,error-log-ai-summary=absent,audit-provenance=absent,export-to-organization=absent,offline=absent
browser cloud-offline full=0 limited=0 absent=11 cloud-models=absent,local-models=absent,mcp-egress=absent,subagents=absent,collaboration=absent,outbound-notifications=absent,image-generation=absent,error-log-ai-summary=absent,audit-provenance=absent,export-to-organization=absent,offline=absent
browser cloud-online full=8 limited=2 absent=1 cloud-models=full,local-models=limited,mcp-egress=full,subagents=full,collaboration=full,outbound-notifications=full,image-generation=full,error-log-ai-summary=full,audit-provenance=full,export-to-organization=limited,offline=absent
```

### 24 Electron 切换和启动 · 退出码 0

```sh
set -o pipefail; cd apps/desktop && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["test/startup-model-policy.test.ts","test/workspace-mode-controller.test.ts","test/workspace-model-recommendations.test.ts","test/workspace-model-settings.test.ts","test/packaging-builds-web.test.ts","test/startup-progress.test.ts"],{config:false,include:["test/startup-model-policy.test.ts","test/workspace-mode-controller.test.ts","test/workspace-model-recommendations.test.ts","test/workspace-model-settings.test.ts","test/packaging-builds-web.test.ts","test/startup-progress.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ test/workspace-mode-controller.test.ts (5 tests) 4ms
 ✓ test/workspace-model-recommendations.test.ts (11 tests) 2ms
 ✓ test/packaging-builds-web.test.ts (4 tests) 1ms
 ✓ test/workspace-model-settings.test.ts (4 tests) 4ms
 ✓ test/startup-progress.test.ts (6 tests) 2ms
 ✓ test/startup-model-policy.test.ts (1 test) 1ms
 Test Files  6 passed (6)
      Tests  31 passed (31)
   Duration  536ms (transform 92ms, setup 0ms, collect 104ms, tests 13ms, environment 0ms, prepare 141ms)
```

### 25 Electron 模型管理 · 退出码 0

```sh
set -o pipefail; cd apps/desktop && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["test/workspace-model-capabilities.test.ts"],{config:false,include:["test/workspace-model-capabilities.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ test/workspace-model-capabilities.test.ts (6 tests) 918ms
   ✓ protects configured, pending and embedding models and only deletes after confirmation 464ms
 Test Files  1 passed (1)
      Tests  6 passed (6)
   Duration  1.27s (transform 183ms, setup 0ms, collect 233ms, tests 918ms, environment 0ms, prepare 29ms)
```

### 26 Local 能力基线 · 退出码 0

```sh
set -o pipefail; cd packages/local-runtime && COPILOTKIT_TELEMETRY_DISABLED=true NODE_DISABLE_COMPILE_CACHE=1 node --max-old-space-size=256 --input-type=module -e 'import {startVitest} from "vitest/node"; const ctx=await startVitest("test",["test/capabilities.test.ts"],{config:false,include:["test/capabilities.test.ts"],watch:false,cache:false,maxWorkers:1,minWorkers:1,fileParallelism:false,pool:"threads",silent:true},{esbuild:{jsx:"automatic"},envDir:false,envFile:false,resolve:{alias:{"@":process.cwd()}}});await ctx?.close()'
```

```text
✓ test/capabilities.test.ts (5 tests) 98ms
 Test Files  1 passed (1)
      Tests  5 passed (5)
   Duration  243ms (transform 42ms, setup 0ms, collect 45ms, tests 98ms, environment 0ms, prepare 26ms)
```
