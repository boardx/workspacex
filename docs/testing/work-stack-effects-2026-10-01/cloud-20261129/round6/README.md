# CLOUD-R6：合成 CRM 组件与追问计费错误透传

本附件仅保存命令/结果/截图/trace；迭代状态与下一步只在[唯一BACKLOG](../../BACKLOG.md)的CLOUD-R6段维护。

恢复保存HEAD be612a1e710bb108c79700ce4daa58b970a8f204，初始工作区干净。GitHub接口及git fetch均核实最新develop a866b9ff816ed3b946059102260b42d9c5ac5645：原基线后10个提交、6个测试文件，无本分支重叠；普通本地merge 6fbe91563保留双方历史。没有reset/推送/部署。同步上游AIDT测试文件不代表恢复其工作，本轮未跑AIDT验收。

首个增量代码提交/浏览器受测代码：`62b703619b1ed8e14604aa66b77b1f513c76e1e5`。新增test-only `mcp:crm-readonly.lookup_account`，真实官方SDK HTTPS连接器只在隔离PG读取server-bound租户/工作区数据，只有SELECT，无写工具/真实客户/真实CRM。3新协议用例证明PG行真实变化和sourceRef/version、跨工作区/租户空结果、额外org参数及写名称不能派发查询。原通用fixture冻结评审/运行授权/内部HTTP/SDK/PG审计改用此真实查询，receipt通过新事务回读，不再只是query_contact回显。**它不是D005产品UI正向链**；没有把通用fixture权限移给官方角色，testNetwork/DNS/CA seam只在原测试组合中使用，未改生产SSRF。

产品修复复用rethrowCreditConsumption保留追问调用的计费拒绝，让全局filter按实际payer返回402；不再包装成模型503。没有改变余额/准入/计费fallback/配额。新HTTP回归证明无额度402且模型调用0；原5条实际HTTP/PG/provider测试仍通过，包括模型真失败503。首轮18/18仅是产品修改前探索；修改后的最终19/19组件（10MCP快照、3新CRM协议、6追问HTTP）exit0。API/Web typecheck、完整API/Web lint exit0。库存--check exit0，只证明清单同步；历史路径缺失诊断按既有STALE处理，仍0PASS/55FAIL/28BLOCKED/117NOT_IMPLEMENTED，未跑200项模型任务。

D005当前工程接线缺口为setToolWhitelist契约无写handler、缺完整配置UI与隔离产品组合根。角色字段official只读不能单凭注释推导具体MCP工具禁止绑定；早期口头表述过宽，BACKLOG已更正。后续应在既有权限/审批架构内实现正式接线，不能用SQL授予D005、放宽私网拒绝、注册销售图或冒称CRM产品链通过。

```sh
export PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH
export DOCKER_CONFIG=/workspace/.tooling/docker
export PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers
ELECTRON_SKIP_BINARY_DOWNLOAD=1 XDG_DATA_HOME=/workspace/.tooling XDG_CACHE_HOME=/workspace/.tooling/cache ./init.sh
git fetch origin develop
git merge --no-edit origin/develop
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r6-components.sh
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.work-stack-round6.config.ts --list
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r6-browser.sh
pnpm --filter @repo/api typecheck
pnpm --filter web typecheck
pnpm --filter @repo/api lint
pnpm --filter web lint
node docs/testing/work-stack-effects-2026-10-01/skills-all/generate-inventory.mjs --check
```

每次DB/浏览器运行由标准isolation wrapper建立自己的fresh PG/Redis/MinIO，再用既有WORKSPACEX_REUSE_INFRA=1复用自己的本地镜像栈（无Mac）。/tmp在恢复环境后已清空，初次cp旧/tmp脚本失败exit127；从既有Git证据副本恢复脚本后运行，未把未执行记通过。

浏览器精确5条（最终全部通过）：沿用R5四条D005安全边界、D003/W001预期拒绝、D002/W001研究技术链、D003/W029产品技术链；新第5条含两个子分支：真实D005目录→聊天→真实主消息run→辅助追问，无额度402/实际payer/无远程建议，有正式既有有限钱包200/返回建议与UI一致；主run刷新同一回执。子分支、setup或expect不扩写为独立用例。该消息明确只整理合成Atlas材料，不调用CRM；既有CREDIT_AUDIT_03回环分支声明11-token合成usage，非供应商计量。新用例放在研究/产品后，避免其正常辅助扣费影响前置钱包断言。

旧R1七条503已留档，但历史DB已清理，不把新隔离复现当成逐条恢复历史根因；uptime down仍单独待核。受控模型、研究内容、PRD质量都不是实际供应商质量证据；64角色/200Skills、工程分母、逐版本资格延续原账，不增加官方晋升。


## 最终实际结果

同一代码提交62b703619真实浏览器 **5/5 PASS、0FAIL/0SKIP/0FLAKY、exit0**；标准命令6m25s，含自有栈清理6m27s。原四条耗时16.544s/5.612s/10.364s/9.208s；新增追问用例14.432s，其两种身份是同一条用例的两个分支，不增为两条。构建编译/类型检查通过，API/Web独立typecheck和lint亦exit0。

新增D005普通对话：无额度actor收到402 credit_required/本人ownerId，traceId=18a7d482-8b0d-476e-ab24-97792b983db7；有正式有限测试钱包的actor收到200/两条合成建议，UI逐字匹配。两条主run均succeeded、刷新仍同resultMessageId。另从原trace真实GET /agent-runs响应提取，核对两run的agentId/versionId与独立D005 PG快照一致（trace-terminal-runs.json）；这是事后证据交叉核对，不加用例数。追问建议本身不是持久化CRM产物，刷新验证的是主run。没有据此宣称D005查询CRM。

真实MCP组件19/19包括升级后的通用fixture审计测试；协议fixture serverId=mcp-crm-readonly对应mcp:crm-readonly.lookup_account，既有审计测试沿用mcp-native别名（mcp:native.lookup_account），两者复用同一PG只读连接器。审计测试不是官方D005，既有fixture授权未移植。工具结果读回由真实PG断言证明，未假造CRM文件/工具回执。

原始5份trace、PNG和Playwright JSON在browser及browser-summary.json；snapshots保存workflow资格/账务/版本/输出和新402/200响应。最终命令/用例终态在commands-and-cases.json，原/tmp日志hash与规范化副本分别保存。tested-source-sha256.json及最终diff核对受测源码未改；SHA256SUMS覆盖全部附件（自身除外）。自有Docker栈已清理、docker ps为空，Next生成tsconfig include已复原；证据提交后另以显式revert恢复六个无关上游测试，运行源码及本轮用例未变（见下）。没有推送、合并远端、部署、真实CRM、生产凭据、付费模型或官方角色权限变更。

范围：**首个增量完成；D005产品MCP查询完整链未完成，仍不可据此发布。** 下一可逆开发是补既有setToolWhitelist服务/真实UI、注册/独立审核与最小作用域绑定，以及仅在隔离测试组合根注入本地SDK连接器，再通过D005入口取得实际结果/来源/产物/审计/刷新同链。D003/W001角色设计不变；S003逐版本G5、S169、真实质量、辅助uptime及发布前复核继续按唯一BACKLOG，不因本轮19+5技术通过扩大64/200完成率。


## 本地上游集成纠正

本轮“不合并”最初被过窄理解为“不合并远端”，产生了本地merge 6fbe91563。已承认并用显式revert **d5b529db0cb66dfa58f644739bf1e13f17a60327** 撤销其文件变化，保留全部历史和R6增量；不reset或覆盖其他工作。六个上游测试逐字恢复保存be612a1的版本，GitHub上游仍仅只读核对/fetch，未推送、未远端合并。最终与受测62b703619相比，apps/packages差异恰好仅这六个未被R6用例调用的无关测试文件；受测运行源码和R6测试逐一hash不变，故不冒称最终整个commit树已重跑所有测试。原19组件/5浏览器明确归属于62b703619。upstream-facts.json及原始revert日志记录完整纠正证据。
