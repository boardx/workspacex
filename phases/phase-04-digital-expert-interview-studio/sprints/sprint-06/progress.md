# 进度日志 — Sprint 04/06

## 当前已验证状态(唯一真相)
- 仓库根目录: `/Users/shenyangjun/boardx/workspacex`
- 标准启动路径: `pnpm -w run dev`
- 标准验证路径: 见 ADR-106（`verify:quick`/`verify:harness`/`verify:release`，不确定就跑 `verify:release`）
- 当前最高优先级未完成功能: `F06` 生成与确认可追溯探索性报告
- 当前 blocker: `COORD_GATEWAY_URL` 未配置，`pnpm harness tick` 无法上报心跳；全仓 typecheck 另有既存的 `@repo/dev-mode-accounts`/canvas 依赖错误。

## 会话记录
### 2026-09-01 11:00:23
- 本轮目标:
- 已完成:
- 运行过的验证:
- 已记录证据:
- 提交记录:
- 已知风险或未解决问题:
- 下一步最佳动作:

### 2026-09-02
- 本轮目标: 报告生成改为持久化 NDJSON 流，并让刷新/重新进入恢复生成中、失败或完成状态。
- 已完成: 新增报告生成状态迁移、流解析器、生成/观察端点、逐事件事务持久化、前端流消费与重连；最终落库失败也会持久化为 failed。
- 运行过的验证: API 报告测试 3/3；真实 PostgreSQL 中途恢复测试 1/1；Web 流式与重连测试 2/2；contracts typecheck；API lint；Web design lint；migration rebuild/replay；`git diff --check`。
- 已记录证据: GitHub issue #2478；PR #2479；本文件记录命令结果。
- 提交记录: `5e80d9dd`。
- 已知风险或未解决问题: F06 仍为 in_progress，未自行改为 passing；全仓 typecheck 的既存依赖错误不在本次范围。
- 下一步最佳动作: PR #2479 已合入 main；继续专业报告质量升级 issue #2488 / PR #2489。

### 2026-09-02（报告专业度返工）
- 本轮目标: 参考旧系统 user research 方法，将短综述升级为证据驱动、决策可用的专业定性研究报告。
- 已完成: 报告生成强制七章节、完整 Persona 关联、原话证据、分角色/跨角色分析、共识与分歧、P0/P1/P2 建议、研究局限；至少三条独立可追溯发现，来源不足时按实际来源数。
- 运行过的验证: 报告与契约测试 8/8；真实 PostgreSQL 流式恢复测试 1/1；contracts typecheck；API lint；`git diff --check`。
- 已记录证据: GitHub issue #2488；PR #2489；提交 `80425991`。
- 已知风险或未解决问题: 仍是数字专家模拟研究，报告必须保留真人验证边界；F06 继续保持 in_progress。
- 下一步最佳动作: 等待 PR #2489 的 CI 与独立 review，通过后再进入 harness passing 门禁。

### 2026-12-20 · 用户直接交办 [#8527](https://github.com/boardx/workspacex/issues/8527) · V8 访谈工作区

- 定位到正式 `/itv/:id/setup` 在初始 topic 阶段直接打开旧版 intake。历史卡、新建、选择访谈方式和工作区已接入正式组件，显式旧文档路径、历史报告版本及协作者文档访问保留。
- 数字专家沿用原始档案，增加卡片筛选、维护、共有和个人问题、追问与对比。真人访谈按人记录授权、音频、转录、校对状态和证据来源。汇总前检查回答覆盖范围，撤回的材料不入报告。
- 已验证两条浏览器路径、工作区 HTTP 读写及冲突、访问边界、模型调用边界和契约。详见 [本轮验证记录](./evidence/itv-8527.md)。本次按独立工单交付，不改历史 feature 状态。
