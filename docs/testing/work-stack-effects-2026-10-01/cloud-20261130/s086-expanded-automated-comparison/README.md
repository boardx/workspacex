# S086 0.1.0 开发对照扩展

以同一原评分员、八个原场景和两个新增开发场景执行真实精确包与原有零工具对照。D9 核对多字段缺失的稳定顺序、空白和 null，以及 false 和 0 的有效性。D10 核对同源多样本应分别处理，并对范围外样本隐藏来源。两个实现均为 10/10，判优仍为 NOT_BETTER_THAN_BASELINE。无人工依赖即可复跑，未写入正式资格。

```sh
pnpm --filter @repo/api exec vitest run tests/work-content/s086-automated-comparison.test.ts tests/work-content/s086-exact-assessment-packet.test.ts
```

这个精确版本只做资料字段存在性检查。扩大正式审计能力需要新的版本和对应业务范围，不能用开发对照扩展替代。[完整对照回执](comparison.json)
