# 消息 · 3D 协作讨论 · 会议宫格黑屏修复 #8809

2026-12-29，在 `develop` 的 `fd94ad7efd` 上复现。浏览器已采集两路视频，但组件在挂载播放器之前只尝试绑定一次。两个元素的 `srcObject` 均为 null，`videoWidth` 和 `readyState` 都为 0。原来的媒体连接仅传输语音。

## 画面验证

| 检查 | 结果 |
| --- | --- |
| [原版](before.png) → [修复后](after.png) | Chromium 运行同一个宫格组件，用不同颜色的动态 Canvas 作为摄像头和共享源。修复后两个元素均为 640 × 360，`readyState=4`，流 ID 各自独立。测试截取播放器中心像素，能识别空画面或遮挡。 |
| [共享方](host.png) · [接收方](peer.png) | 两个测试身份使用本地 WebSocket 网关和 WebRTC。Chromium 实际共享蓝色时钟标签页，采集来源为 `browser`，镜头为绿色虚拟摄像头。两端均解码 1240 × 682 的标签页及 640 × 480 的镜头，采样颜色符合各自来源。 |
| 视图切换与关闭 | 接收方切换到白板并返回后，两路都继续播放。关闭共享标签后，双方只保留摄像头。另测权限拒绝、静音、离开后迟到授权的轨道回收。 |
| 三人连接 | 三个 WebRTC 实例使用内存信令，迟入会者看到两路画面。独立开关一路后，另一路仍传输新的颜色帧。网关另以回环 WebSocket 验证目标、组织、参会人和会次。 |
| 断线和离会 | 模拟离会请求一直不返回，检查宫格即时卸载、媒体轨道均已结束。模拟信令断开后检查重新加入提示。待授权的共享和麦克风在离会后获准也会释放，不恢复语音监听。 |

```sh
pnpm --filter web exec playwright test --config e2e huddle-grid-media.spec.ts huddle-grid-remote.spec.ts --workers=1 --repeat-each=2
pnpm --filter web exec vitest run tests/ui/spatial-3d-multiplayer-20rounds.test.tsx tests/ui/local-first-voice-3d.test.ts tests/ui/spatial-3d-office.test.ts tests/ui/workspace-messaging-yjs-3d.test.ts
```

浏览器测试和原生标签页实测并行执行时一次超时。保持断言与超时设置不变，单独运行两轮通过 12/12。相关 Web 12/12，`apps/api/tests/workspace-messaging/spatial-3d-gateway-multiplayer.test.ts` 5/5。额外检查的 `spatial-3d-usability-9plus.test.tsx` 在原版和本分支均为 4/5。原测试要求逐字匹配 `if (k === "escape")`，而办公室已增加输入框排除条件。此项不涉及会议宫格。

## 运行边界

验证中的身份与参会记录来自本地夹具，使用真实浏览器媒体和本机网络。未操作线上会议、物理摄像头或跨公网 TURN。Web 和 API 需一起更新，双方刷新后才能使用双路传输。旧版客户端无法接收新增的视频信令。
