# S086 0.6.0 日记账控制无人对照

精确候选与单独实现的通用关系查询参考实际运行于两个零工具子进程。参考以记录连接和反连接计算审批分组、未匹配审批及日期比较，不加载 Skill。双方读取同一冻结输入版本和 SHA-256，使用同一个评分函数校验行级结果、来源、待审边界及拒绝无产物。

固定四组为原六类业务记录、相差一毫秒与已知违规伴随缺测、重复审批 ID、重复入账 ID。两方均 4/4，现行严格判优规则返回 `NOT_BETTER_THAN_BASELINE`。本地参考未登记为正式独立对照，未使用真实账务数据、审批服务或改变资格。

```sh
pnpm --filter @repo/api exec vitest run tests/work-content/s086-journal-control.test.ts tests/work-content/s086-exception-index-comparison.test.ts
```

[双方逐场景回执](comparison.json)
