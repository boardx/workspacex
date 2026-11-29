# CLOUD-R12 证据附件

任务结论只在[唯一BACKLOG](../../BACKLOG.md)维护。此处为原始证据和复现附件。

基线6f68e2899fdd02e59df98c05402d6463a3ed604d；应用冻结f53469474f79cfb87f9cc5b708d6ec2211be2c42。后续仅样本renderer/派生角色视图/证据文档，应用、契约、浏览器测试不得在运行中改动。

D032原生候选入口/agent→/work-stack/reconciliation；角色human/32，独立ledger-reconciliation@1.0.0；HTTP5包含真实存储与无审计复制拒绝，组件20/20（S086评测8样本包含在1项集成测试中）。domain-summary.json另21/21，D0327与组件重叠；evidence-facility.log另12/12。只有候选产品能力，不是正式角色或银行连接。

runtime/s086-registered-runtime.json含实际版本、8份运行/产物/HTTP回读、源G3/G4与G5红灯、普通管理员403和晋升409。报告文件沿用旧测试前缀R11，当前timestamp/PG IDs才是本轮事实，不混用旧回执。原始评测JSON在evals/work-stack/S086/reports。baseline-refusal.exit=2，报告为空；s086-baseline-facts.json含数据许可、入口、实际协议缺口和最小材料，未更改资格规则或签核。

s010-dual-package-check.json为实际pack语义版本；s010-diagnostic.json为原严格编译器的只读双包诊断。先summary未知，再Markdown引用未解析；没有写入任何已发布版本或制造新版本成功。收集器初次误读不存在的contentDigest键退出，随后改用实际pack SHA和可空声明字段，不影响测试/产品。

d005-build-preconditions.json记录实际空间、vfs与可用镜像，链接前轮真实ENOSPC；本轮未再构建、没有native安全probe或CRM正向。

复现：原init.sh；components.sh/domain.sh/browser.sh使用原isolation wrapper，例如 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash <script>`，只用各自PG/Redis/MinIO隔离栈。s010-diagnostic.ts只在内存改诊断副本，生产源码保持。全200 machine-schema.exit=1为真实红灯；不是全部schema合格。

未推送、合并、部署或改生产权限。证据哈希见SHA256SUMS；原始日志/截图保持字节，源码及作者文档另做diff whitespace检查。

最终浏览器11/11、0 flaky/skipped（原10回归+新D0321），11份trace、157个原PNG（含附件重复）在browser/。D032三份不同原生产物各version1，普通项目成员通过真实UI计算，刷新读取同一版；管理员无项目权限拒绝。已实际查看D032截图。API/Web最终typecheck、API lint exit0；原始脚本与完整日志保留。
