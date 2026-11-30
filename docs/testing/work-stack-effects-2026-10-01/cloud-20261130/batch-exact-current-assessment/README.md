# 批量评测的本次精确回执校验

临时隔离测试复现了回执归因错误。一条旧的带基线回执因时间较新，被归给刚完成的不带基线运行。批量评测现在核对本次精确摘要、同一已选回执路径和实际保存内容。归档回执或并发评测胜出时，本次报错且不产生可写回的资格状态，保持正式门槛。

S003 历史套件对照只有两项工具而被测有四项。S010 正常运行器可用性另有记录，仍缺受信比较器。S153、S156、S199 的套件尚未有当前正式回环主体。未运行非等价的正式比较。

```sh
pnpm --filter @repo/api exec vitest run tests/work-eval/eval-all-skills-execution-error.test.ts tests/work-content/exact-gate-evidence-selection.test.ts
```
