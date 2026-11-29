# 执行计划 — GOAL-64 R26

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：W030独立保守预检及D012/D017/D029原角色候选
- **完成判据**：正常成员UI/API/PG、独立业务产物、持久化刷新、审计拒绝及明确资格缺口
- **不做什么**：无推送合并部署、生产许可或真实数据；不代S067 readiness/人审，不修改已签核共享审计类型
- **假设与待确认**：原compact PRD无正式问题映射，独立caller-declared预检不可当原规格E2全链

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R26可验证增量])
  S1[1. 核对检查点和原合同]
  S2[2. 确定保守预检和三角色独立计算]
  S3[3. 实现原生入口、保存与预检]
  S4[4. 隔离组件与真实浏览器]
  S5[5. 唯一清单和干净本地提交]
  S6[6. 接通当前合同的真实项目创建审计]

  G --> S1 --> S2 --> S3 --> S4 --> S5
  S3 --> S6 --> S4

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G done
  class S1 done
  class S2 done
  class S3 done
  class S4 tested
  %% evidence S4: components-with-project-summary.json 88/88 exit0; browser-summary.json 11/11 exit0; API lint/types and Web full build/typecheck exit0
  class S5 tested
  %% evidence S5: d6a3da9418b7079ac28788ae4365ce78c60bda2a sealed evidence checkpoint; git status clean; no push/merge/deploy
  class S6 tested
  %% evidence S6: project-api.json and project-browser.json genuine atomic event/replay; rollback, role/tenant boundaries; historical auditless replay remains fail-closed release risk
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |

| 2026-11-29 | S6 | added | 动态核对确认project-created已在当前合同及DB约束中，局部接线可做；旧缺枚举注释已更正，不改共享枚举/AIDT/迁移。 |
