# ADR-125: Unified Notification Strategy (Slack × Zoom) & Aliyun DirectMail Delivery

- 状态: Accepted
- 适用层：项目实现（全栈通知与双云邮件基础设施）
- 日期: 2026-12-30
- 关联: Refs #8889（延伸 ADR-104、ADR-108）

## 背景
1. **通知体验瓶颈（2/10 现状）**：原通知中心将所有 `task`、`mention`、`huddle`、`email` 平铺为无优先级区分的单行文本列表，99+ 条「新对话 · 已完成」被动收据淹没了真正的「执行失败」与「等待你授权工具 / 会议邀请」待办；带 `threadId` 的条目无单条已读按钮，缺少搜索、稍后提醒（Snooze）、收藏待办（Saved）以及分类免打扰控件。
2. **缺乏全局通知路由策略**：缺少对标 Slack Activity 与 Zoom Workplace Notification Center 的四级优先级矩阵、跨午夜定时免打扰（Quiet Hours）+ P0 紧急突破（Urgent Breakthrough）、活跃会话抑制、30 秒突发合并（Burst Coalescing）及在线状态感知的离线邮件升级（Presence-Aware Email Escalation）。
3. **阿里云中国生产环境邮件空白**：原 `TransactionalMailTransport` 与 `VerificationMailTransport` 仅实现 Cloudflare Email Sending REST 适配器，在阿里云中国站部署面缺乏原生阿里云邮件推送（DirectMail）通道。

## 决策
1. **四级分层通知策略引擎（`domain/notifications/notification-strategy.ts`）**：
   - **P0 Critical（紧急阻断）**：`huddle` 会议呼叫、`actionable: true` 的待授权/待确认任务。在开启 `allowUrgentBreakthrough` 时可穿透 DND 与免打扰时段。
   - **P1 High（高关注）**：`@mention` 提及、`friend_request` 协作申请、执行失败（`执行失败` / `Failed`）的任务。
   - **P2 Standard（常规互动）**：工作区消息（`message`）与外部事务邮件回执（`email`）。遵循活跃房间焦点抑制与 30 秒突发提示音合并。
   - **P3 Passive（静默收据）**：常规任务完成（`已完成`）与普通系统回执。仅写入站内通知与收件箱，不触发弹窗或邮件轰炸。
2. **在线状态感知的邮件通知升级（`smart_offline` 默认策略）**：
   - 通过 `WorkspacePresenceRegistry` 实时判断收件人连接与在线状态：用户在线活跃时仅走站内实时推送，避免双重打扰；用户离线或离开（`offline` / `away`）时自动将 P0/P1（及用户勾选类别）升级为带一键直达 CTA 的品牌 HTML 邮件，并附带 5 分钟同源冷却窗口与 `kind === "email"` 环路阻断。
   - 在 `RealtimeNotificationCenter` 装饰器层注入底层发信通道（不经过 `NotifyingMailTransport`，防止邮件升级再次向铃铛写入重复的 `email` 通知），且完全保持 `PgNotificationCenter` 既有的 5 方法 / 5 SQL 机械边界不变。
3. **阿里云邮件推送（DirectMail `SingleSendMail`）窄 `fetch` 适配器与双云路由**：
   - 实现 `AliyunDirectMailTransactionalTransport` 与 `AliyunDirectMailVerificationTransport`（`infrastructure/notifications/aliyun-directmail.ts`）：基于阿里云官方 OpenAPI `SingleSendMail`（`Version=2015-11-23`，`dm.aliyuncs.com` / `dm.<region>.aliyuncs.com`），采用原生 `crypto` RFC 3986 PercentEncode + `HMAC-SHA1` RPC 签名与 `fetch` 调用，零重型 SDK 依赖。
   - 生产环境强制校验 `ALIYUN_DM_API_BASE_URL` 必须命中阿里云官方 HTTPS DirectMail 域名，防止凭据外泄；将 `InvalidToAddress` / `InvalidMailAddress.NotFound` 精确归类为 `provider_permanent_bounce`。
   - 新增 `MAIL_PROVIDER=auto|aliyun|cloudflare` 路由器（`mail-provider-router.ts`）：`auto` 模式下检测到 `ALIYUN_DM_ACCESS_KEY_ID`（或 `ALIYUN_DM_ACCOUNT_NAME`）自动启用阿里云 DirectMail，否则保持 Cloudflare 通道 100% 兼容。

## 后果
- 阿里云中国环境（`boardx.com.cn`）的通知升级邮件、后台测试邮件（`POST /system/mail/test`）、组织/项目邀请、密码找回与注册邮箱验证全部原生跑通阿里云 DirectMail。
- 用户通知体验从被动消息堆砌升级为「Focus 待办置顶 + 单条快捷分诊 + 稍后提醒/收藏 + AI 结构化摘要 + 在线/离线智能邮件兜底」的完整闭环。
