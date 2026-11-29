# 执行计划 — GOAL-64 R33

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D018工作量、D026题目统计、D028回测三项不同受控候选
- **完成判据**：原合同/已有角色差异；成员UI/API/PG不同产物、缺口、拒绝、审计和刷新，保留关键回归
- **不做什么**：不推送部署、不买资源、不用Mac、不执行真实人员/评分/电网动作，不假称Skill资格
- **假设与待确认**：全部合成声明；不是实际AI能力、学习效度或未来负荷验证

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R33受控可验证增量])
  S1[1. 理解目标并确认完成判据]
  S2[2. 勘探现状 / 定位要改的地方]
  S3[3. 实现最小改动]
  S4[4. 跑验证命令留证据]
  S5[5. 收尾：本地检查点 / 交接]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  %% evidence S4: components-summary.json (114/114), browser-summary.json (16/16), commands-and-cases.json
  %% evidence G: D018-journey.json, D026-journey.json, D028-journey.json, original-contracts-and-boundaries.json, BACKLOG.md R33 final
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
