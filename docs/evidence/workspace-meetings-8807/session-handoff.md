# 消息会议交接 · #8807

## 复测

- 在原有 fullstack-smoke 测试环境中运行 `workspace-friends` 项目下的 `workspace-meetings.spec.ts`。测试需要三个独立的已初始化账号，语音回环必须开启临时结果。此次本机运行使用独立 PGlite、文件会话、真实 HTTP 和 WebSocket、Next 开发服务器、回环语音服务及 Chromium 虚拟设备。
- `apps/web/e2e/meeting-media.spec.ts` 使用同一浏览器进程内的三套真实 WebRTC 连接和内存信令，针对媒体引擎验证音视频与重连。
- `pnpm --filter web exec vitest run tests/lib/meeting-call.test.ts tests/lib/meeting-asr.test.ts tests/lib/meeting-report.test.ts tests/ui/workspace-messaging-preview.test.tsx tests/ui/workspace-messaging-yjs-3d.test.ts tests/ui/meeting-notifications.test.tsx tests/ui/meeting-report.test.tsx`
- `node --test apps/api/scripts/tests/meeting-boundary.test.mjs` 和 `node apps/api/scripts/lint-permission-paths.mjs` 检查会议读写的权限边界。
- `pnpm --filter @repo/api exec vitest run tests/workspace-messaging` 需要独立的测试库。契约与表结构必须同步上线，包含迁移 `20261229010000_workspace_meetings.sql`。

## 运行边界

- 从团队频道或同事会话发起。本地独立空间提供团队空间切换入口。邀请链接只对有权加入原会话的人生效。
- Web 和 API 同步发布。新会议的参会页通过 WebSocket 绑定本次席位，入会后 45 秒内未绑定会回收席位。已绑定连接断开后有 15 秒重新绑定，其他标签页的在线状态不延长这一时间。
- 当前为小组 WebRTC 全互连。媒体连接沿用 `NEXT_PUBLIC_WEBRTC_ICE_SERVERS`。生产网络需要按实际网络验证 TURN 与防火墙穿透。在线成员和信令使用进程内状态，多实例需确保同场会议由同一 API 实例承载。服务中断后可回看已保存的发言。
- 每个账号须单独开启转录，只有开麦时才识别。临时字幕通过会议内定向信令传送。会次与定稿保存在数据库，时间点取该段首次识别结果相对开会时间的偏移。关闭转录不删除已保存的发言。当前没有会议音视频回放。
- 历史回看需要仍在原会话且实际参加过该场会议。过期邀请只匹配历史接口返回的最近 100 场记录。报告在客户端根据定稿重新整理，本地模型依赖现有 Runtime 的可达性，缺少模型或超时时保留摘录。待办勾选仅影响这次导出。分享需要确认，默认发送会议信息和受权限保护的报告入口。最后发言同步结束后可另选附带摘录，确认框显示即将发送的内容。
- 未验证公网弱网、真实摄像头和麦克风、商业语音服务、原生客户端签名包或大规模并发。

## 十轮体验复查后的复测说明

- 在 `apps/web` 下用 `WORKSPACEX_WEB_TEST_MAX_WORKERS=1 pnpm exec vitest run tests/lib/meeting-*.test.ts tests/ui/meeting-*.test.tsx --maxWorkers=1` 覆盖会前设备、画面超时、字幕、成员状态、报告与分享。
- 三人浏览器回归需检查每端三张卡片均有可播放视频。切换演讲者视图后原视频节点仍挂载，开启共享后远端播放器时间前进，切回宫格仍可见。收起会议后检查举手提醒和发送按钮的相对位置。
- 验证真实网络时再用两台设备交换摄像头与共享画面，核对双方可读的动态内容、同时共享与停共享后摄像头恢复。媒体测试使用虚拟输入，不能代替这一步。
