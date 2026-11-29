# 执行计划 — GOAL-64 R27

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：D004/D014独立候选与获批文件内问题的真实版本绑定
- **完成判据**：真实普通成员UI/API/PG保存回读权限；问题经G4绑定后明确拒绝且零Sprint/任务写入
- **不做什么**：不改生产pin/权限，不假称S067资格，不处理真实数据或历史审计回填，不推送部署或使用Mac
- **假设与待确认**：使用可选新修订版本，保留旧版定义；真实readiness资格仍缺独立合法基线

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R27可验证增量])
  S1[1. 核对干净检查点与原合同]
  S2[2. 对账角色及G4文件绑定]
  S3[3. 实现独立计算和canonical问题桥]
  S4[4. 冻结并跑真实隔离验证]
  S5[5. 唯一账本与干净提交]

  G --> S1 --> S2 --> S3 --> S4 --> S5

  %% evidence S4: components-identity-final-summary.json (40/40); browser-summary.json (9/9), commands-and-cases.json
  %% evidence G: D004-journey.json; D014-journey.json; approved-question-bridge-browser.json; BACKLOG.md R27 final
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
