# 会话交接 — Sprint 22/01

## 当前已验证

- F01 在隔离 PostgreSQL 与开发 Web 的双浏览器测试通过。PostgreSQL API 实测匿名 401、注入 orgId 400。PGlite 复跑迁移及关系写入通过。[实测收据](evidence/F01-development.txt)

## 本轮改动

- `/workspace/messages` 通过 AppShell 向在线工作区提供目录和好友申请。服务端按会话取组织和成员 ID，关系只对双方可见。
- 相同成员对在数据库中唯一，处理申请使用期望版本。界面在关系未读取时暂停申请动作，实际同源代理转发 `/messaging`。

## 仍需验证

- 在实际生产 Web 构建上执行 F01 的验收命令。签核 PR [#7758](https://github.com/boardx/workspacex/pull/7758) 独立保留评审。
- 全阶段导航检查在当前签核基线上还有旧的研究动态子页孤路由。Phase 22 的导航、签核材料、API 契约和权限检查已单独通过。

## 验证入口

`ENABLE_PROJECT_MEMBER_CHAT=1 pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.fullstack-smoke.config.ts --project=workspace-friends`
