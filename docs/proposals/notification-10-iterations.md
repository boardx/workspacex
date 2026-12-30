# Notification 能力十轮体验与策略迭代（2.0 分 → 9.2 分）

2026-12-30 · [任务 #8889](https://github.com/boardx/workspacex/issues/8889) · [架构决策 ADR-125](../adr/ADR-125-aliyun-directmail-and-notification-strategy.md)

本文记录 WorkspaceX 全局通知中心（侧栏铃铛弹层、实时策略引擎、阿里云 DirectMail 邮件推送通道与 `/inbox` 站内信工作台）从 **2.0 分基线提升至 9.2 分** 的十轮系统演进、对标依据、全局通知策略矩阵及自动化验收证据。

---

## 一、基线诊断（为什么原版只有 2.0 / 10 分）

基于用户实测截图与代码审计，原版通知中心存在六项结构性体验短板：

1. **排版拥挤与折行破损**：左侧导航栏弹层仅 `w-72`（288px），类别前缀 `[任务]` 在长标题挤压下竖向断成 `[任` / `务]` 两行；无图标、无相对时间（如「5 分钟前」）、无正文摘要，满屏单调纯文本。
2. **关键异常与待办被 99+ 完成收据淹没**：「免费多引擎搜索 · 语音转录 · 执行失败」与数十条「新对话 · 已完成」混排且无任何视觉权重差异，用户极易漏看失败任务与待授权阻断。
3. **单条不可分诊**：带 `threadId` 的条目被渲染为单一跳转按钮，**没有单条「标为已读」入口**——用户若不想逐条跳进历史对话，只能被迫点「全部标为已读」清空所有未读。
4. **缺少稍后提醒（Snooze）、收藏待办（Saved）与即时检索**：面对 99+ 历史提醒无法搜索，也无法像 Slack 「Later」那样延后处理或收藏重要事项。
5. **缺少统一通知策略**：`mutedKinds` 虽在契约中存在但前端无配置入口；缺少跨午夜定时免打扰（Quiet Hours）、P0 紧急事项突破勿扰、30 秒突发合并与活跃房间焦点抑制。
6. **无在线状态感知邮件兜底且缺阿里云邮件通道**：未区分用户在线/离线状态，且发信适配器仅支持 Cloudflare Email REST API，在阿里云中国环境（`boardx.com.cn`）无法通过阿里云云服务发送通知邮件。

---

## 二、Slack Activity × Zoom Workplace 最新通知体验对标研究

| 维度 | Slack (Activity Hub & Smart Routing) | Zoom Workplace (Activity Center & Presence) | WorkspaceX 落地策略 |
| --- | --- | --- | --- |
| **分诊信息架构** | Unified Activity 视图 + `@Mentions` / `Threads` / `Invitations` + `Later`（Snooze & Saved） | **Focus**（高优待跟进/未接来电）与 **Other** 分流 + 按产品模块筛选 | **Focus 置顶排序**（P0 待办 / P1 失败与 @提及 永远排在 P3 完成收据之上）+ `待办` / `收藏` / `稍后` 胶囊 |
| **单条微操作** | 悬停/行内一键标已读、Snooze（30m / 2h / 明天 9:00）、Save for later | 未接 Huddle / 审批卡片一键回拨或跳转处理 | 每条通知（含带 `threadId` 的对话任务）均具备独立 **单条已读 / 稍后提醒 / 收藏** 快捷栏 + **一键清理已完成收据** |
| **免打扰与焦点保护** | 工作时间外自动 DND + 同频道活跃输入时抑制推送 | 会议中/忙碌状态自动同步 + 允许 VIP / 紧急呼叫突破勿扰 | **跨午夜定时免打扰（22:00–08:00）** + **P0 紧急突破（Huddle 呼叫与待授权任务穿透勿扰）** + 活跃房间静音 + 30s 突发合并 |
| **AI 降噪摘要** | Slack AI Catch-Up：30 秒提炼待决策问题与行动项 | AI Companion 未读汇总与优先跟进建议 | **AI 智能分诊摘要卡**：按「待决策 / 异常 / @提及与会议 / 完成收据」结构化聚合，支持一键直达首条高优事项与一键清扫被动收据 |
| **邮件补偿策略** | 在线活跃时延迟/取消邮件；离线离开后发送漏接提醒邮件 | 离线高频环境自动汇总 Digest 或高优即时邮件 | **`smart_offline`（默认推荐）**：基于 `WorkspacePresenceRegistry` 在线免打扰、离线自动走 **阿里云邮件推送 DirectMail** 发送带直达 CTA 的品牌 HTML 邮件 |

---

## 三、WorkspaceX 全局分层通知策略矩阵

代码单一事实源：[notification-strategy.ts](../../apps/api/src/domain/notifications/notification-strategy.ts) · 契约：[notifications.ts](../../packages/contracts/src/notifications.ts)

| 优先级层级 | 覆盖通知类型 | 站内铃铛与置顶 | 提示音与实时 Toast | 勿扰 / 免打扰时段行为 | 阿里云 DirectMail 邮件策略（`smart_offline` 默认） |
| --- | --- | --- | --- | --- | --- |
| **P0 Critical（紧急阻断）** | `huddle` 会议邀请、`actionable=true`（等待工具授权 / 计划确认） | Focus 置顶 + 醒目状态徽章（点开不自动消掉未读，直到事项推进） | 即时响铃 + 右下角实时横幅 | `allowUrgentBreakthrough=true` 时**突破勿扰** | 离线立即发送带「立即加入会议 / 前往确认」CTA 邮件（不受普通 5 分钟冷却压制） |
| **P1 High（高关注）** | `mention`（@提及）、`friend_request`、执行失败的 `task` | Focus 次席置顶 + 异常警示色徽章 | 即时响铃（30s 突发窗口仅首条响铃）+ 实时横幅 | 勿扰期间静默入箱，不响铃不弹窗 | 在线活跃时不发邮件；**离线/离开时自动发邮件**（5 分钟同源防抖冷却） |
| **P2 Standard（常规互动）** | `message`（协作消息）、`email`（外部邮件回执） | 常规时间流 | 当前正停留在该房间时自动抑制；外部邮件回执不循环发信 | 勿扰期间静默入箱 | 仅当用户将该类别勾选进 `emailKinds` 且离线时发送；`email` 回执永久阻断二次发信 |
| **P3 Passive（静默收据）** | 常规 `task` 完成（`新对话 · 已完成`）、普通 `system` 通知 | 常规收据区，支持**一键清理已完成收据** | 默认静音、不弹横幅，彻底消除刷屏疲劳 | 静默入箱 | **默认永不发单封邮件**，彻底杜绝完成收据轰炸用户邮箱 |

---

## 四、阿里云邮件推送（DirectMail）云服务接入方案

适配器实现：[aliyun-directmail.ts](../../apps/api/src/infrastructure/notifications/aliyun-directmail.ts) · 双云路由：[mail-provider-router.ts](../../apps/api/src/infrastructure/notifications/mail-provider-router.ts)

- **云服务选型**：阿里云官方 **邮件推送（DirectMail）** OpenAPI `SingleSendMail`（`Version=2015-11-23`，接入点 `https://dm.aliyuncs.com` 及多地域 `https://dm.<region>.aliyuncs.com`）。
- **窄 Egress 自签名架构**：零重型 SDK 依赖，基于 Node `node:crypto` 实现严格 RFC 3986 PercentEncode（完整覆盖空格 `%20`、`+` `%2B`、`! ' ( ) *` 大写编码与 `~` 保留，保障 `user+tag@domain` 邮箱地址不损坏）+ `HMAC-SHA1` RPC 签名，通过原生 `fetch` 发送。
- **安全与容错防线**：
  - 生产环境强制白名单校验 `ALIYUN_DM_API_BASE_URL` 必须为阿里云官方 HTTPS DirectMail 域名，严防凭据外泄；
  - 精确识别 `InvalidToAddress` / `InvalidMailAddress.NotFound` 等永久退信码并映射为不可重试的 `provider_permanent_bounce`；
  - 同时覆盖 `TransactionalMailTransport`（通知升级邮件、后台测试邮件、组织/项目邀请、密码重置）与 `VerificationMailTransport`（注册验证邮件 Outbox Worker）。
- **环境变量配置清单**：
  - `MAIL_PROVIDER`：`auto`（默认，配置了阿里云变量时自动走阿里云 DirectMail，否则无缝兼容 Cloudflare）| `aliyun` | `cloudflare`
  - `ALIYUN_DM_ACCESS_KEY_ID` / `ALIYUN_DM_ACCESS_KEY_SECRET`：仅授予 DirectMail 发信最小权限的 RAM AccessKey
  - `ALIYUN_DM_ACCOUNT_NAME`（未设时回退读取 `MAIL_FROM`）：阿里云控制台已验证的发信地址（如 `no-reply@mail.boardx.com.cn`）
  - `ALIYUN_DM_FROM_ALIAS`：发件人显示名称（默认 `WorkspaceX`）
  - `ALIYUN_DM_REGION_ID`：默认 `cn-hangzhou`（国际站可配 `ap-southeast-1` / `ap-southeast-2`）
  - `ALIYUN_DM_TAG_NAME`：可选邮件跟踪标签（通知升级邮件自动按场景附带 `wsx-huddle` / `wsx-mention` / `wsx-action` / `wsx-task-failed`）

---

## 五、十轮迭代演进与评分明细（2.0 → 9.2 分）

| 迭代轮次 | 核心主题 | 解决的痛点与交付能力 | 体验评分 | 自动化验收证据 |
| --- | --- | --- | :---: | --- |
| **第 1 轮** | Slack × Zoom 对标与四级通知策略契约 | 建立 P0–P3 四级优先级矩阵，扩展 `NotificationPreferences` 契约与幂等迁移（免打扰时段、紧急突破、邮件策略、跨端 Snooze 与收藏） | **3.0** | [notifications.ts](../../packages/contracts/src/notifications.ts) · [20261230170000_notification_strategy_preferences.sql](../../apps/api/migrations/20261230170000_notification_strategy_preferences.sql) |
| **第 2 轮** | 阿里云 DirectMail `SingleSendMail` 核心传输 | 实现 RFC 3986 + `HMAC-SHA1` 窄 `fetch` 适配器、生产官方域名门禁、永久退信归类与品牌 HTML CTA 渲染 | **4.0** | [aliyun-directmail.ts](../../apps/api/src/infrastructure/notifications/aliyun-directmail.ts) |
| **第 3 轮** | 双云邮件路由与注册验证 Outbox 全链路打通 | 实现 `MAIL_PROVIDER=auto\|aliyun\|cloudflare` 自动切换，让通知邮件、后台测试邮件、邀请与注册验证在阿里云环境开箱即用 | **4.8** | [mail-provider-router.ts](../../apps/api/src/infrastructure/notifications/mail-provider-router.ts) |
| **第 4 轮** | 在线状态感知（Presence-Aware）通知转邮件升级 | 在 `RealtimeNotificationCenter` 接入 `WorkspacePresenceRegistry` 状态判定、在线抑制、离线 CTA 邮件升级、5 分钟冷却防抖与环路阻断 | **5.6** | [notification-strategy-and-aliyun-directmail.test.ts](../../apps/api/tests/notifications/notification-strategy-and-aliyun-directmail.test.ts) |
| **第 5 轮** | 弹层视觉重构：消除 `[任\n务]` 断行与语义卡片化 | 弹层拓宽至 `w-96` 舒适阅读宽度，统一 `FONT_SCALE` 字阶 token，增加语义图标、`whitespace-nowrap` 类别胶囊、状态徽章、相对时间与正文预览 | **6.4** | [task-notifications.tsx](../../apps/web/components/chat/workbench/task-notifications.tsx) |
| **第 6 轮** | Focus 待办置顶分诊、全条目单条已读与一键清扫收据 | P0 待办与 P1 失败任务自动置顶；补齐带 `threadId` 条目的单条「标为已读」快捷按钮；新增「清理已完成收据」一键消除 99+ 完成刷屏 | **7.1** | [notification-10-iterations.test.tsx](../../apps/web/tests/ui/notification-10-iterations.test.tsx) |
| **第 7 轮** | Slack 式稍后提醒（Snooze）与收藏待办（Saved） | 支持单条/合并组 `30 分钟 / 2 小时 / 明天 09:00` 稍后提醒（到期自动唤醒、可随时恢复）及跨端收藏筛选 | **7.8** | [notification-triage.ts](../../apps/web/lib/notifications/notification-triage.ts) |
| **第 8 轮** | 即时检索与 AI 结构化分诊摘要（AI Catch-Up） | 支持按标题/正文/类别即时检索与空结果一键复位；将 AI 摘要升级为待决策/异常/@提及/收据四维分诊卡并支持一键直达首条阻断项 | **8.4** | [notification-strategy-panel.tsx](../../apps/web/components/chat/workbench/notification-strategy-panel.tsx) |
| **第 9 轮** | 通知策略与阿里云邮件偏好控制面板 | 集成 DND（30m/1h/开关）、定时免打扰（22:00–08:00）、紧急突破、阿里云邮件四档策略切换、邮件类别芯片与站内静音类别芯片 | **8.9** | [notification-10-iterations.test.tsx](../../apps/web/tests/ui/notification-10-iterations.test.tsx) |
| **第 10 轮** | 全屏 `/inbox` 站内信分诊工作台升级与全链路门控 | `/inbox` 补齐七维分诊标签、实时搜索、详情页已读/收藏/稍后提醒工具栏、协作会话/会议直达按钮与通知策略弹窗，通过几何与设计规范门控 | **9.2** | [inbox-screen.tsx](../../apps/web/components/inbox/inbox-screen.tsx) · [chat-rail-notifications-geometry.spec.ts](../../apps/web/e2e/chat-rail-notifications-geometry.spec.ts) |
