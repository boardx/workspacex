# 执行计划 — GOAL-64 / R23

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D058/D059真实候选与W029 G4不可变内容绑定；总目标仍64正式角色
- **完成判据**：隔离API/PG组件与真实成员浏览器、产物回读/拒绝；精确冻结证据
- **不做什么**：不发布、不推送合并、不代审批、不使用真实数据或付费；候选不算正式
- **假设与待确认**：沿原授权云端/分支/唯一backlog；S067独立资格仍阻塞

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：一句话目标])
  S1[1. 核对空闲基线与原合同]
  S2[2. 实现G4不可变批准内容绑定]
  S3[3. 实装租赁现金流与负荷电价候选]
  S4[4. 冻结并跑API及真实成员浏览器]
  S5[5. 同一backlog证据与本地检查点]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827

  class G doing
  class S1 done
  class S2 doing
  class S3 doing
  class S4 doing
  class S5 todo
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |
