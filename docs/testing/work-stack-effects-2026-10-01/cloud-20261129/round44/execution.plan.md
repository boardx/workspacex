# 执行计划 — GOAL-64 R44

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：W004手动范围预检草稿：原生来源作者、项目权限、保存重开
- **完成判据**：真实隔离PG权限、精确配置版本、两份业务预检产物/审计/撤权拒绝；不增完整角色
- **不做什么**：不扩候选、不替代真实资格、不改角色政策、生产pin/权限；不外联/付费/发布/Mac
- **假设与待确认**：仅手动试运行草稿，不激活配置/计算指标/代审/通知；源码作者不等于业务批准

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R44验收差距实证])
  S1[1. 理解目标并确认完成判据]
  S2[2. 勘探现状 / 定位要改的地方]
  S3[3. 实现最小改动]
  S4[4. 跑验证命令留证据]
  S5[5. 收尾：PR / 交接]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  %% evidence S4: README.md
  %% evidence S5: SHA256SUMS
  %% evidence G: README.md
  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G tested
  class S1 done
  class S2 done
  class S3 done
  class S4 tested
  class S5 tested
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| {{CREATED_AT}} | G, S1 | todo → doing | 接到目标，开始理解 |
