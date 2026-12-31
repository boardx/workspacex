# 会议音视频中继

会议默认使用 WebRTC 直连。当手机和电脑所在网络无法互通时，可给 API 配置 coturn。客户端保留直连候选，由 ICE 选择可用路径。

## API 运行环境

- `MEETING_TURN_URLS` 使用逗号分隔。可填写 `turn:relay.example.test:3478?transport=udp,turn:relay.example.test:3478?transport=tcp,turns:relay.example.test:443?transport=tcp`。替换成实际开放的地址。建议同时提供 UDP 和带有效证书的 TLS 入口。
- `MEETING_TURN_SECRET` 由密钥管理服务注入，与 coturn 的 `use-auth-secret` 和 `static-auth-secret` 配套。保持服务器时钟同步。禁止写入前端环境、镜像、日志和邀请链接。
- 缺少配置或地址格式无效时，API 返回空列表。仅当前在会的账号或访客可以获取本次席位的短期凭据。凭据约一小时后过期，离会后不能再领取，已发凭据不会立即失效。

## 运维验证

确认监听端口和 UDP 中继端口范围可达，按网络拓扑配置对外地址。限制单用户分配数、总带宽和可访问的目标地址。公网中继应阻止访问回环、内部网络、云元数据和组播地址。

1. 在隔离测试环境分别关闭和开启中继，确认直连仍可用。只记录接口状态和返回的地址数量。
2. 在测试浏览器临时限定 `iceTransportPolicy` 为 `relay`，分别测试 UDP、TCP 和已部署的 TLS 入口。检查两端 `getStats()` 中选中的候选类型，确认接收端音频字节和视频解码帧持续增加。正式客户端保留自动选路。
3. 用真实手机在微信内和系统浏览器中分别入会，电脑和手机使用不同网络。验证切网、切到后台再返回、手动重连及离会。回环测试只能验证本机媒体路径。
