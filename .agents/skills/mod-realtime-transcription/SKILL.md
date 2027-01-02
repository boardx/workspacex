---
name: mod-realtime-transcription
description: 实时录音、ASR 流式转录、停止收尾和逐字稿持久化；修改录音或实时转录时使用。
---

# 实时转录模块

负责浏览器录音、音频分段、ASR provider、实时增量、停止收尾和最终逐字稿。

## 代码地图

- 前端：`apps/web/app/rec`、`apps/web/components/itv/live-record.tsx`、`apps/web/lib/live-personal-transcriptions.ts`、`apps/web/lib/live-recording.ts`
- API：`apps/api/src/application/recording`、`apps/api/src/domain/recording`、`apps/api/src/infrastructure/recording`
- 控制器：`apps/api/src/interface/controllers/recording.controller.ts`

## 迭代约束

- interim 增量与最终已保存文本分开；不能用重写或删除标点伪造实时结果。
- 停止操作必须可重入，保留 completed/error 终态，并有界等待最终正文读取。
- 音频传输应聚合成稳定帧，停止时刷新尾帧；不要把 AudioWorklet quantum 当 WebSocket 帧。
- ASR 配置、供应商 receipt、分段时间范围和最终 transcript artifact 必须可追溯。

修改前先读 `transcription-core.ts`、ASR provider、recording controller 和实时转录测试。

## 模块 SOP

1. 先读本文件和对应 feature 的行为/验证契约；录音与转录改动跑 recording、transcription 和受影响端到端测试。
2. 在独立 worktree 中实现；涉及音频、隐私或 ASR 外发时补安全审查。
3. PR 中记录终态、receipt、分段和最终文本的验证证据。

## 踩坑与经验（append-only）

- 2026-09-19：停止收尾必须复用停止 Promise 并有界读取最终正文，读取失败不能反转 ASR 已完成状态（出处：issue #3743）。
- 2026-09-24：个人实时转录的输入设备与电平反馈应复用全站麦克风选择和 PCM RMS 单一事实源；设备选择只在开始采音时生效，录音/收尾期间锁定（出处：issue #4090）。
- 2026-09-24：实时转录必须等 provider `ready` 后才启动采音，并把浏览器、provider 启动期和上游发送缓冲限制在约 1 秒；超过上限显式报 `AUDIO_BACKPRESSURE`，不得用无界队列把故障伪装成延迟（出处：issue #4099）。
- 2026-09-28：访谈需求的实时 ASR 临时文本只投影到主输入框，不写入 canonical Markdown；停止后确认文本恰好追加一次，取消录音恢复原文，异常完成时由用户显式保留或丢弃（issue #4539，`interview-voice-input` 回归）。

- 2026-09-30：个人转录重连采用有限退避，离线暂停、稳定连接后重置预算；停止/离页取消启动并隔离旧回调，重连前读回持久化正文，断线音频缺口不能隐藏（issue #4750，`realtime-reconnect` 与 `realtime-transcription-history` 回归）。

## 知识回流规则

- 2026-10-04：项目转录的面板导航必须保留 `mode=project`、载体、视角与项目参数，只替换 `screen`；丢失 mode 会进入个人历史页。两个「去校对」出口均经真实 IAB 点击复测；项目示意控件不能算作真实 ASR、播放或持久化验收（issue #5258，`rec-review-navigation` 回归）。

- 2026-10-01：访谈语音输入对临时 ASR 故障启用有限重连，确认文本跨连接保留、临时文本不重放；启动取消信号在取得录音句柄后必须解绑，已连接流仍通过 `stop()` 刷新尾帧，避免离页收尾退化为硬断线（issue #4801，`asr-draft-reconnect` / `asr-draft-cleanup` 回归）。

谁修改本模块，谁在 PR 中追加一条可验证经验；不删除旧条目，推翻时标明替代来源。

- 2026-10-04：ASR gateway 测试须完整断言服务器计量身份，并在 afterEach 无条件清理客户端与 gateway WebSocket；仅末尾 close 会在身份断言失败后使 HTTP server.close 等待至超时（issue #5261 / PR #5269，故意不匹配本地断言 1.39s 退出反证）。

- 2026-10-15：个人录音 VAD 模式停止使用 `session.finish` 并等待 `session.finished`，不能发仅适用于 manual 的 commit，也不能以已有 final 替代结束回执；录音断句窗口与 chat 隔离，保留原始标点。尾帧和 tracks 释放后 AudioContext.close 竞态不应阻断服务端停止握手（issue #5742，recording-protocol 与 pcm-audio-worklet-stop 回归）。

- 2026-10-15：个人转录界面展示调整限定 rec 局部，移除重复创建卡仍保留顶部入口；创建仅进入工作区，不应文案暗示已启动采音。停止/恢复/改名以现有43项交互回归保护（issue #5753）。

- 2026-10-15：紧凑转录展示复用共享WorkflowActionButton/Bar；loading只绑定真实执行，connecting的取消不可随busy禁用。正文保存pending须阻止重复提交；隔离真实路由应走登录/持久化读回，布局fixture不代替应用壳验收（issue #5762，45项交互回归）。

- 2026-10-16：逐字稿内联改名与编辑退出需恢复到仍连接且可用的入口，编辑框应有可访问名称；保存拒绝须在UI捕获并保留草稿/重试，不能只靠父层banner而留未捕获Promise。长连续标识用展示换行保护原文，不改存储文本（issue #5778，四轮真实隔离路径与断网复验）。

- 2026-10-20：转录返回可用性依本地采音/收尾与编辑草稿判断，不能把服务端遗留 recording 当成本地锁；编辑/保存需有明确退出说明，清筛选/重载只在用户触发时恢复搜索焦点，异步刷新不得抢焦。真实隔离浏览器覆盖草稿、pending 与恢复反证（issue #5842）。

- 2026-11-05：Chat 语音 `CREDIT_ACCOUNTING_UNAVAILABLE` 不等于余额不足；生产持久回执目录先于 native 毫秒 tariff 校验，须查当前容器与精确 provider/model/unit 费率。#6275 只读实测全18组织缺费率，受控3倍配置+18审计后用户复测恢复；两次真实成功终态仍为 estimated/pending，不能伪称扣费闭环。跨环境须重新核官方地域、live最小CNY档及组织快照，不复制devapp组织ID/价格（PR #6286）。

- 2026-11-06：草稿 VAD 与录音都须用 session.finish 等待 session.finished；已有 final 不能代替尾段完成回执，不能靠吞空缓冲错误修停止。改共用 provider 必须同时跑本地网关兼容：旧网关只允许 manual finish，会使默认草稿停止超时；尾段先于 ACK 返回，无语音也须真实 ACK（issue #6323）。

- 2026-12-14：20 轮实时语音转录体验升级（7.0→9.2/10）：沉淀 `Pcm16FrameAggregator`（精确 80ms/2560B 聚合 + 无损 `flush()`）与 `analyzePcm16Frame`（RMS/dBFS/削波/静音）；`transcript-file.ts` 扩展脱敏 SRT/WebVTT/Markdown 导出与说话人/低置信/PII 统计；`realtime-asr-flow.ts` 补齐有界指数退避与背压观测器；`RealtimeTranscriptionWorkspace` 新增实时录制计时、字数与阅读时长栏、内联检索高亮、一键 `.md`/`.txt` 下载、向上滚动「回到最新」按钮与 `Cmd/Ctrl+S` 快捷保存（出处：`docs/testing/transcription-20-round-benchmark.md`）。
- 2026-12-14：转录后处理能力（多模板智能总结 + 调用 WorkspaceX Skills + 6 类画布模板生成）严格只消费已落盘 `finalizedText`、永不总结未确认的 `interim` 临时文本；每条摘要必须引用真实 `segmentId + timestampMs` 以防幻觉，并按 `orgId` 隔离 Skill 推荐与 SHA-256 缓存键。落点：`apps/api/src/domain/recording/transcript-summary-engine.ts`、`transcript-skill-canvas-bridge.ts`、`transcript-long-context-guard.ts` 与 `apps/web/components/rec/transcript-synthesis-studio.tsx`；证据：`docs/testing/transcription-synthesis-10-round-benchmark.md`（110/110 PASS）。
- 2026-12-18：个人转录的服务端主动完成也要回收流句柄并读回尾句，最终读取与退避共享总时限。实时检索、统计与外带文件要用已确认正文，避免临时猜测混入下载。见 [#8425](https://github.com/boardx/workspacex/issues/8425) 和 `docs/testing/realtime-transcription-five-rounds.md` 中的超时、迟到消息及导出反证。
- 2026-12-19：访客逐字稿的存储来源随打开的详情保留，不能用后台列表是否恢复来判断写入位置。小屏检索后再续录要检查命中位置和正文可视高度，进入校对要按 textarea 的 LF 换行计算光标。见 [#8478](https://github.com/boardx/workspacex/issues/8478) 与 `docs/testing/realtime-transcription-walkthrough.md`。
- 2026-12-19 个人录音须用同一 item 的 VAD 起止配对，不能用 final 抵达时已收的 PCM 位置代替语音段末。比较断句窗口时同时检查换人长停顿和句内换气，分开记录首字、定稿与停止回执。见 [#8487](https://github.com/boardx/workspacex/issues/8487) 与 `docs/testing/realtime-asr-real-speech.md`。
- 2026-12-19 高负载停止需分别记录云端确认、尾句、入账、租户事务等待和客户端完成。PGlite 有并发时检查协议帧间等待，不能只看 SQL 条数。专名规则仅用于明确选择的本页确认稿，草稿预览和服务端共用替换函数，须保留未纠正的云端原文单独计分。见 [#8487](https://github.com/boardx/workspacex/issues/8487) 和 `docs/testing/realtime-asr-real-speech.md`。
- 2026-12-21 个人转录的关键词查名称与正文，标签单独传递。逐字稿批量替换的撤销须同时复原本次续录规则，手动修改后清除旧快照。沉淀结果须随正文失效。见 [#8544](https://github.com/boardx/workspacex/issues/8544) 和 `docs/testing/realtime-transcription-professional-ux.md`。
- 2026-12-21：WorkspaceX 桌面客户端（`workspacex-core`）实时转录必须统一走本地模型（`qwen3-asr-0.6b-int8`），浏览器直连云端模型：`gateway.rs` 的 `POST /recording/realtime-asr/sessions/:id/tickets` 与 `ws_local_realtime_asr` 对所有会话 ID（含云端 UUID）一律本地签发 RFC3339 合法 `expiresAt` 票据并本地升级 WS，不再因 `api_upstream` 非空而反代云端导致 `CONNECTION_FAILED`；本地模型未就绪时必须回传严格符合契约的 `{ type: "error", captureId, reason: "ASR_PROVIDER_UNAVAILABLE" }` 而非静默丢弃。
- 2026-12-22：草稿网关收到早于上游握手完成的 `asr.finish` 时，要等准入结果、按序交付已缓存的音频再请求收尾。短句和迟到的额度拒绝都要覆盖。见 [#8582](https://github.com/boardx/workspacex/issues/8582) 和 `asr-draft-gateway.test.ts`。
- 2026-12-30：`/rec` 重构为「左稿右智」双栏智能协作工作台（实时脉搏 + 6 模板深度纪要 + 真实白板落盘 + 组织 Skills 直跑/挂载进 `/chat`）：① `POST /recording/realtime-asr/sessions/:id/synthesize` 与客户端离线回退统一只消费已定稿文本/分段，严禁将 `interimSegment` 送入总结或画布；② LLM 语义提炼输出必须逐条经 `verifySummaryCitations` 核对真实 `segmentId` 并过滤幻觉锚点；③ 右栏摘要与议题文本节点需拼接说话人或标签前缀避免与左栏 `rec-live-content` 原文形成重复独立文本节点导致无障碍/测试歧义；④ Skills 列表严格从真实 `listSkills` / `listWorkSkillCatalog` 读取，禁止硬编码内建技能列表（遵守 `lint-no-builtin-capabilities`）。见 [#8842](https://github.com/boardx/workspacex/issues/8842)。
- 2026-12-30：10 顶尖企业买方角色（IDEO/麦肯锡/埃森哲/Steelcase/IBM/微软/Google/OpenAI/Anthropic/红杉 CFO）× 100 轮百炼 `qwen3.8-max` 实测打磨（3.39→9.93/10，10/10 MUST_BUY）：① `ConfiguredTranscriptSynthesisModel` 对 `.maas.aliyuncs.com` 与 `dashscope.aliyuncs.com` 必须复用 `readBailianExtensionsEnabled` 显式下发 `enable_thinking: false`（`qwen3.8-*` 同步发 `reasoning_effort: "none"`）并精简 JSON 输出预算，否则混合思考模型会因默认长思维链超时静默回退确定性引擎；② `parseTranscriptSegments` 的说话人正则须支持含空格与括号头衔的真实姓名（如 `Maya (IDEO):`、`Dr. Arthur Vance:`）同时用 `NON_SPEAKER_LABEL_RE` 排除裸 `Decision:/决策：/待办（P0）：` 行首标签；③ 防公式注入 CSV（`/^[=+\-@]/`）空时间窗占位符不得用 `"-"`（会被转义成 `"'-"`），应填语义值如 `"Ongoing"`。证据：`docs/testing/rec-10-personas-100-rounds-benchmark.md`。
- 2026-12-30（devapp 实测跟进 #8852）：① `/rec` 技能卡片必须经 `work-skill-display-copy` / `skill-catalog-copy` / `skill-task-description` 归一化并合并 `listWorkSkillCatalog` 元数据，严禁上屏 `S003` 等稳定编号与 `"这个 skill 的内容是文件形式…"` 源码维护套话（未登记 `S\d{3}` 按单源契约隐藏），推荐徽标收敛至前 3 高相关项并内嵌基于当前录音原话的实时产出预览卡；② 画布模板直接内嵌 `@repo/fabric-markdown` 的 `CanvasStage` + `CanvasToolbar`（工作坊 4:3 分区便签 ```` ```canvas ```` 与图谱 ```` ```mermaid ```` 双模式，`jsdom` 无 2D canvas 环境优雅回退），并支持无重叠 `insertionPlacement` 插入已有独立白板或新建独立白板协作；③ 跨天续录会话的 `durationMs` 可能含挂起墙钟间隔，`buildMeetingDynamics` 必须按实际字数与分段数限制有效语音分钟与 `estimatedMinutesSaved <= 120`。
- 2026-12-31（#8935）：跨天续录会话的分段时间戳上限 `maxPlausibleSpokenMs` 不能用 `Math.max(14_400_000, chars * 2_500)`（下限 4 小时且无上限会把数百字短录音拉伸出小时级时间戳），须用 `Math.min(14_400_000, Math.max(300_000, chars * 1_500))` 封顶；同时 `TS_PREFIX_RE` 需支持 3–4 位小时前缀（如历史遗留 `[157:59:20]`）并在显式跨度越界时回退均匀语速步长，防止带入 `/chat` 的逐字稿出现 `[205:07:12]` 异常时间码。
