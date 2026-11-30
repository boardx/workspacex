# S086 0.5.0 四证据索引开发对照

精确候选与单独实现的无 Skill 参考均在实际零工具子进程中运行。两者从相同四证据对象计算待审索引，由同一规则验证异常类型、行或规则 ID、精确回执、财务阻断和拒绝时无产物。

四个场景为真实保存的 W038 合成差异回执、由该固定回执派生的前三类无异常但财务范围仍不完整、跨项目证据、重复回执。两个实现均 4/4。按现行判优规则，观察到平局并得到 `NOT_BETTER_THAN_BASELINE`。这个通用表选择参考没有使用 Skill 包，未登记为独立正式对照。正式 S086 的较宽审计行为与人类责任边界依旧适用。

```sh
pnpm --filter @repo/api exec vitest run tests/work-content/s086-exception-index-comparison.test.ts tests/work-content/s086-audit-exception-index.test.ts
```

[共享评分与实际结果](comparison.json)
