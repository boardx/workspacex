# 执行计划 — GOAL-64 R48

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：接原生精确PRD读取与共享确定性检查到默认不发布准备模块
- **完成判据**：真实PG/API跨层、多版本阻塞ID/失效/撤权/无写入；不冒称S067 readiness
- **不做什么**：不扩候选、不替代真实资格、不改角色政策、生产pin/权限；不外联/付费/发布/Mac
- **假设与待确认**：旧格式只核canonical子集；语义/完整1.1未检查，不注册发布/批准/后续流程

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R48验收差距实证])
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
