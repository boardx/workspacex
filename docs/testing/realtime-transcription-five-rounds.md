# 个人实时转录五轮回归记录

[问题 #8425](https://github.com/boardx/workspacex/issues/8425) 覆盖个人转录从点击开始到重新打开历史记录的操作。每轮的十项改动对应下列可观察行为。测试文件路径均相对于 `apps/web/tests`。

## 第一轮　麦克风与 PCM

在 `lib/pcm-processor.test.ts` 中执行真实注册的处理器代码，在 `lib/pcm-capture-lifecycle.test.ts` 中控制设备、音频图和停止回执。

1. 8 kHz 输入补齐到 16 kHz，转换一秒音频仍得到一秒 PCM。
2. 44.1 kHz 输入用整数相位跨块采样，避免浮点累积多出一个样本。
3. 处理器直接向帧缓冲写入小端采样值，30 个渲染块的 ArrayBuffer 分配从 32 次降至 2 次。
4. 缺少 AudioWorklet 支持时，在请求麦克风权限前返回错误。
5. 音频图任一构建阶段失败时，释放此前已取得的轨道、节点与上下文。
6. 启动取消后即使用户稍后才授权，迟到的麦克风轨道也会关闭。
7. 唤醒挂起的 AudioContext，图初始化总等待限制为 10 秒，授权提示不占用此时限。
8. 识别缺失、已结束和录制途中拔出的设备，拒绝继续显示正在采音。
9. 处理器异常只通知一次，监听器注册前发生的故障也能收到。
10. 重复停止共用一次尾帧刷新。缺失回执时在 250 毫秒后清理，关闭上下文卡住也会释放麦克风。

## 第二轮　连接与传输

见 `lib/boardx-realtime-asr-client.test.ts` 的 personal ASR transport lifecycle，以及 `e2e/personal-realtime-transcription-smoke.test.ts`。

11. 票据申请有等待时限，超时后仍接收迟到的预留结果并按批次释放。
12. 携带票据前核对 WebSocket 来源，构造失败也尝试回收本次预留，限制清理等待时间。
13. 按 captureId 检查消息，拒绝来自其他录音批次的识别结果。
14. 在 ready 前或等待麦克风授权时收到终态，立即退出启动流程。
15. 将设备和处理器故障交给工作区，避免采音已死但连接仍在。
16. WebSocket 发送抛错或触发 error 时关闭音频管线并通知调用者。
17. 背压判定计入待发帧字节，恰好一秒可以发送，超过上限立即停止。
18. 保留实际队列来源和等待毫秒数，浏览器与上游都恢复后再解除慢速提示。
19. 第一个终态生效后忽略迟到的消息和断开事件。
20. 多次停止复用完成结果，麦克风停止卡住时仍可立即得知服务端失败。

## 第三轮　恢复与最终正文

见 `ui/realtime-transcription-history.test.tsx` 的 personal transcription recovery boundaries 和原有停止、编辑、重连场景。

21. 服务端主动完成后回收旧句柄、读取尾句，允许继续录制。
22. 停止后最新正文读取与退避合计最多等待 8 秒，超时保留已确认正文。
23. 读取被拒或资源不存在时不重复请求，瞬时错误仍可有限重试。
24. 离开页面取消最终读取和退避，不重复发起停止。
25. 停止失败后隔离迟到的 final 和错误事件，防止插入旧句或自行重连。
26. 设备、权限和额度问题显示针对性说明，避免弹出无效的重连对话框。
27. 音频积压与启动超时分别显示中英文原因。
28. 重连读取卡住时释放请求，沿用原有重试次数和退避，读取成功前不开新流。
29. 重连后停止失败仍能继续录音，下次启动前重新读取正文。遗留录音的停止状态采用停止接口的回执。
30. 用户或组织变更时清空旧工作区并停止采音，同一身份刷新令牌时避免旧直达链接覆盖正文。

## 第四轮　逐字稿阅读与校对

见 `ui/transcript-reading.test.tsx`、`ui/realtime-transcription-workspace.test.tsx` 和 `ui/bilingual-studio-suite-r15.test.tsx`。

31. 临时识别文字仍然可见，复制、下载与统计只含确认正文。编辑时可复制草稿。
32. TXT 保留原始空白，Markdown 保留正文缩进和已有结尾换行。
33. 下载触发失败时回收临时链接、显示错误并允许重试。
34. 字数支持扩展汉字和非英语单词，字符数按 Unicode 码点统计。
35. 通过上一处、下一处、Enter 和 Shift+Enter 循环定位匹配项。
36. 搜索框关联结果状态，读屏可获知当前位置，Escape 清除检索。
37. 每次检索记录全部偏移，跳转复用结果。2,000 处命中时最多挂载 101 个 mark，全文仍可选取。
38. 阅读匹配项时实时增量不抢滚动位置，回到最新恢复跟随。
39. 输入法选择候选词时 Escape 不丢弃校对草稿。
40. 组合输入、录音接管或提交过程中，快捷键和按钮都不能重复写入校对结果。

## 第五轮　历史记录与管理

见 `ui/realtime-transcription-management.test.tsx`、`ui/create-transcription-focus.test.tsx` 和 `ui/realtime-transcription-history.test.tsx`。

41. 同一渲染周期内重复创建只提交一次，失败后允许重试。
42. 搜索输入合并 200 毫秒内的连续请求，立即隐藏不匹配的旧结果。
43. 按界面语言排序标签，按原值去重，保留大小写不同的筛选项。
44. 编辑和新建共用服务端已有标签建议。
45. 名称和标签未变时免发 PATCH。
46. 管理操作取消未完成的详情跳转，离页后的创建和项目关联响应不再改写地址。
47. 删除成功后重新读取列表，同时过滤旧响应中的已删记录。
48. 结束遗留录音时只锁定对应卡片，失败时恢复操作。
49. 同一筛选条件刷新遇临时故障时保留卡片并可重试，权限失败时隐藏原结果。
50. 复用对应语言的日期格式器，单条无效时间不再导致列表渲染失败。

## 复验

在仓库根目录执行核心回归。测试使用受控的浏览器接口与协议事件，无需真实录音或供应商凭据。

```sh
pnpm --filter web exec vitest run --maxWorkers=1 --minWorkers=1 \
  tests/lib/pcm- tests/lib/boardx-realtime-asr-client.test.ts tests/lib/realtime-asr-flow.test.ts \
  tests/e2e/personal-realtime-transcription-smoke.test.ts tests/lib/realtime-reconnect.test.ts \
  tests/ui/realtime-transcription- tests/ui/transcript-reading.test.tsx \
  tests/ui/create-transcription-focus.test.tsx tests/ui/recording-controller-i18n.test.tsx
```

本轮另用 Chromium 151 验证了两段链路。

- 48 kHz 合成调频音经 getUserMedia、AudioWorklet 和本地 WebSocket，正常场景收到 8 帧各 2,560 字节与 1,366 字节尾帧。一次停止后收到 final 和 completed，轨道结束，电平归零。断网、错批次正文、错批次 ready 均走失败路径。尾帧长度取决于停止时刻。
- 375 和 1280 像素宽度下用真实历史页和工作区组件、测试身份和内存 HTTP 响应验证标签、搜索、保存、下载。两种宽度各下载 TXT 和 Markdown，核对文件名、内容与空白，未观察到横向溢出。

上述记录只覆盖浏览器和本地协议。没有测量线上模型识别准确率、真实供应商计费或 PostgreSQL 落盘。服务端回归入口为 `apps/web/e2e/i18n-recording-journey.spec.ts` 的隔离全栈测试。
