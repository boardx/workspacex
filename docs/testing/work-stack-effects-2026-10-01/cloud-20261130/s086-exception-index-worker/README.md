# S086 0.5.0 受限试跑接线

候选包摘要 `b39a1179431b6f5541b4cc40e68a322802138a04eff4f19de22bf4fcf807f532` 对应 `W038-audit-evidence-v4`。入口接受四个回执坐标，服务端经原 actor、项目、精确版本、对象摘要和当前源校验构造实参。重复回执拒绝读取。既有 worker 在保存前重新准备脚本并与执行时的绑定对比。异常索引完整集合、顺序及来源由服务端独立重算核对，保留明确财务阻断。

开发测试用实际已保存的 W038 合成夹具执行 worker 生成的脚本，在本地实际子进程取得索引。验证缺项、多项、错来源、错版本模式和重复回执均拒绝，旧版四证据草案继续通过。首次选择已有 work-eval 文件触发隔离数据库保护，未执行测试。改用已登记的 DB-free 组件组，未启动 PostgreSQL、HTTP 或原生会话。本轮不产生正式资格。

```sh
pnpm --filter @repo/api exec vitest run tests/work-content/s086-exception-index-worker.test.ts tests/work-content/s086-audit-exception-index.test.ts tests/work-content/w038-current-audit-evidence.test.ts
```
