# CLOUD-R5 代表回归证据附件

交付与发布判定只维护在[唯一 BACKLOG](../../BACKLOG.md)的CLOUD-R5段；本附件记录命令、固定受测代码和原始结果，不新建tracker。

受测代码提交：`2a381b3fb67d019bee8a9b54429a2942ceeb3363`，父提交为第4轮`4e385f5089376b2e022593fe1c045da7b3457f0e`。提交后冻结所有测试/运行源码；后续仅追加backlog与证据。代表配置是`apps/web/playwright.work-stack-release-gates.config.ts`，包含既有4条用例，非完整发布套件、非64角色/200Skills验收。

```sh
export PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH
export DOCKER_CONFIG=/workspace/.tooling/docker
export PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers
ELECTRON_SKIP_BINARY_DOWNLOAD=1 XDG_DATA_HOME=/workspace/.tooling XDG_CACHE_HOME=/workspace/.tooling/cache ./init.sh
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.work-stack-release-gates.config.ts --list
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r5-browser.sh
node docs/testing/work-stack-effects-2026-10-01/skills-all/generate-inventory.mjs --check
pnpm --filter web lint
```

shell副本在本目录；浏览器使用标准隔离wrapper、现有Docker本地PG/AGE镜像、Redis/MinIO和Chromium。只在自己的隔离栈使用既有`WORKSPACEX_REUSE_INFRA=1`，不会重启或连接Mac。受控上游/合成模型usage和真实API/PG/执行器严格分开；不得据构建或fixture返回判定真实模型质量。独立outputDir不会清掉前轮证据。

精确用例清单：
1. D005 has no authorized CRM tools; member boundary and refresh preserve the gap（销售安全边界，非CRM查询）。
2. D003 refuses W001 without creating an instance or charging the funded member（额外拒绝用例）。
3. D002 W001 v3: pinned Skill stages, independent review, saved brief and refresh; distribution held（受控研究技术链）。
4. W029 direct role launch: real grants, four real approval confirmations, persisted PRD and reload（受控产品技术链，合法测试组织管理员）。

项目依赖sales→research→product，固定顺序：sales检查正式有限钱包原始余额，research完成正常扣费与保持分发待门，product随后按既有测试UI配置合成组织能力。没有新增产品权限/白名单/销售图。未把setup、expect、轮询或组件测试混入本轮4条用例分母；R4独立32组件仅保留其原提交证据，不冒称本次重跑。

init、标准--list（4条）及库存--check、web lint均exit0。浏览器最终4/4通过（见下）。辅助uptime down再次出现，不掩盖、不标修复；辅助503此前独立待核继续保留。日志副本仅规范行尾空白，原字节SHA另附；完整截图、原始trace和JSON按实际终态归档。

库存--check原日志含对历史SHA缺少suite/subject路径的git fatal诊断；生成器将这些历史证据标为STALE，最终因库存与这些降级状态一致而exit0。这个退出码只证明清单同步，绝不表示历史执行/真实质量通过；0PASS聚合保持不变。


## 实际终态

标准wrapper exit0，**4/4 PASS、0FAIL/0SKIP/0FLAKY**，一轮fresh构建/隔离库；用例分别18.032s / 6.091s / 11.009s / 9.705s，命令7m4s、含清理7m6s。构建编译/类型检查通过。额外用例仅D003/W001预期拒绝1条，setup/helper/expect不计入4条分母。没有额外重跑32项MCP组件，也没有重复七角色对话样本。

研究回执：W001 v3真实执行/原生简报、独立G2、刷新通过，default分发仍held；5次正规结算扣0.10合成credits，正式guidedResearch个人钱包20000→19999.90，admin保持20000。声明的11-token fixture usage不是供应商计量。S003实际1.0.0仍G2/G5 fail，1.0.1未安装，S169无晋升，官方direct pins=0/pending10。完整资格与精确版本见snapshots/release-research/r3-research-evidence.json。

产品回执：W029 v2合法测试组织管理员四审批、PRD与刷新通过，技术outcome=complete；语义质量仍BLOCKED。销售仅边界：PG具体whitelist空、MCP执行0、销售runnable空，管理403与跨组织同一合成实例404，刷新状态一致；不能报CRM查询通过。完整输出/文件hash/来源与角色发布版本见snapshots。

最终原始4份trace和截图归档browser，Playwright原始报告browser-summary.json；commands-and-cases.json只记4个真实用例终态。tested-source-sha256.json核对源码逐字等于受测提交，最终提交仅增加文档/证据。SHA256SUMS覆盖本附件全部交付（自身除外）；raw-log-sha256.json保留/tmp原日志字节hash，Git日志副本只规范行尾空白。自有Docker栈已清理，docker ps为空；Next生成tsconfig include已复原。没有远端推送、合并、部署、真实CRM或付费模型调用。

**这些是代表性技术回归，不是完整发布验收。可交付本地测试分支供审查；不可发布。** 发布缺口与下一动作只见唯一BACKLOG的CLOUD-R5摘要。
