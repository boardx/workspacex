# 执行计划 — GOAL-64 R31

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D008报表勾稽与D022重定价敏感性独立受控候选
- **完成判据**：原规格/已有角色差异存证；真实成员UI/API/PG差异产物、刷新、拒绝与审计，数值/问题桥/历史审计回归
- **不做什么**：不推送部署、不买资源、不改权限、不用Mac，不伪造资格、真实金融或监管结论
- **假设与待确认**：合成声明数据，仅算术勾稽与简单利率敏感性，非审计、KYC或授信结论

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R31受控可验证增量])
  S1[1. 理解目标并确认完成判据]
  S2[2. 勘探现状 / 定位要改的地方]
  S3[3. 实现最小改动]
  S4[4. 跑验证命令留证据]
  S5[5. 收尾：本地检查点 / 交接]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  %% evidence S4: components-summary.json (57/57), browser-summary.json (11/11), commands-and-cases.json
  %% evidence G: D008-journey.json, D022-journey.json, D021-journey.json regression, original-contracts-and-boundaries.json, BACKLOG.md R31 final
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
  class S5 done
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |
