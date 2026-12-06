# 会话交接 — Sprint 22/01

## 当前已验证

- F01 在隔离 PostgreSQL 与开发 Web 的双浏览器测试通过。PostgreSQL API 实测匿名 401、注入 orgId 400。PGlite 复跑迁移及关系写入通过。[实测收据](evidence/F01-development.txt)
- 基于 develop 的生产 Web 双会话复验通过，并验证移动导航可打开已持久化的好友列表。[生产构建证据](evidence/F01-production.txt)

## 本轮改动

- `/workspace/messages` 通过 AppShell 向在线工作区提供目录和好友申请。服务端按会话取组织和成员 ID，关系只对双方可见。
- 相同成员对在数据库中唯一，处理申请使用期望版本。界面在关系未读取时暂停申请动作，实际同源代理转发 `/messaging`。

## 仍需验证

- 签核 PR [#7758](https://github.com/boardx/workspacex/pull/7758) 保留原有评审。以最新 develop 为基线核对签核文件，两份已确认文件与原始签核提交内容一致。
- 全仓导航检查在 develop 基线上已有研究动态子页缺少入口。Phase 22 的导航、签核材料、严格同源代理、消息契约和 API 权限路径检查通过。

## F02 验收准备

- 复用现有项目聊天的房间行锁做并发序号分配。私聊访问校验使用当前组织和双方成员资格。两者走独立的领域数据。
- 双账号从同事目录打开同一私聊。收件人离线时发送，重登后读取历史与未读。用同一客户端消息 ID 重试应返回原消息，更换正文应返回冲突。
- 在收件人标记序号 N 已读的同一窗口内提交 N+1，验证只有 N+1 保持未读。同组织第三人和跨组织账号读写均返回 404。用真实 API 和 PostgreSQL 行验证两个反例。

## 验证入口

`ENABLE_PROJECT_MEMBER_CHAT=1 pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.fullstack-smoke.config.ts --project=workspace-friends`
