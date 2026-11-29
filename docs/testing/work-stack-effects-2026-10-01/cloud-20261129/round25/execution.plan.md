# 执行计划 — GOAL-64 R25

> 规范：`.harness/instructions/execution-plan-visualization.md`。
> 改状态用 `node .harness/scripts/execution-plan.mjs set <本文件> <节点> <状态>`，
> 改完 `check` 一遍；不要手改 classDef 颜色。

## 我理解的目标
- **目标**：接续 W030 受控 Sprint 持久化与 D042/D060 独立候选
- **完成判据**：隔离 API/PG 与普通成员浏览器正向、回读及拒绝；组件测试不能代替全链
- **不做什么**：不发布、推送、部署，不改权限策略，不冒称正式 W030 或新版 S067 资格
- **假设与待确认**：保留已有批准版本；角色覆盖在实际浏览器通过后才增加

## 执行计划

图例：⬜ 灰=未开始 · 🟨 黄=已开始 · 🟩 绿=已完成 · 🟪 紫=已测试（有证据） · 🟥 红=被堵塞

```mermaid
flowchart TD
  G([目标：R25 真实可验增量])
  S1[1. 核对原检查点及无并发]
  S2[2. 核对 W030 原合同和角色合同]
  S3[3. 实现受控运行图、读回及独立角色]
  S4[4. 隔离测试与真实浏览器]
  S5[5. 单一账本及本地检查点]

  G --> S1 --> S2 --> S3 --> S4 --> S5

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
  %% evidence S4: components-final-summary.json 30/30 exit0; browser-focused/summary.json 6/6 exit0; first/second failures preserved separately
  class S5 tested
  %% evidence S5: ace47bbf54e6f937aa0323120c4d265781676864 sealed local evidence checkpoint; git status clean; no push/merge/deploy
```

## 进度日志（append-only，每次改颜色追加一行）
| 时间 | 节点 | 状态变化 | 依据（命令 / 证据 / 堵塞原因） |
|---|---|---|---|
| 2026-11-29 | G, S1 | todo → doing | 接到目标，开始理解 |
