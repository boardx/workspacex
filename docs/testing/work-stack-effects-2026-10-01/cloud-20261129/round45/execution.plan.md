# 执行计划 — GOAL-64 R45

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：核W004/W055负责人和W006私有入口；缺前置时明确唯一下一材料
- **完成判据**：只读原生接线与合同核对、准确阻塞与下一材料；不将原证据计新通过
- **不做什么**：不扩候选、不替代真实资格、不改角色政策、生产pin/权限；不外联/付费/发布/Mac
- **假设与待确认**：无已核权威owner记录/私有草案入口；不冒用文件作者，不重跑旧拒绝

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R45验收差距实证])
  S1[1. 理解目标并确认完成判据]
  S2[2. 勘探现状 / 定位要改的地方]
  S3[3. 实现最小改动]
  S4[4. 跑验证命令留证据]
  S5[5. 收尾：PR / 交接]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  %% blocked S3: 缺权威W004配置owner/审阅职责绑定及生效规则，不以文件作者替代。
  %% evidence S4: source-inspection.json; README.md
  %% evidence S5: SHA256SUMS
  %% blocked G: 缺获准W004配置owner/审阅职责来源与生效规则；见唯一下一材料
  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G blocked
  class S1 done
  class S2 done
  class S3 blocked
  class S4 tested
  class S5 tested
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| {{CREATED_AT}} | G, S1 | todo → doing | 接到目标，开始理解 |

唯一下一外部材料：W004配置所有者/审阅职责的权威绑定合同及一条合成映射（不是文件作者推定，不要生产凭据）。
