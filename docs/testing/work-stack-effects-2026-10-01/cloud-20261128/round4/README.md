# CLOUD-R4：D005 只读 MCP 授权缺口与安全边界

基线 `0d9f04a652ed98b4677a485d4bad53bb9b4ab8a9`，继续同一云端分支；没有访问 Mac、生产、外部 CRM、真实客户资料，没有推送、部署、销售 Workflow 注册或权限扩大。

## 契约核对与本轮取舍

`apps/api/src/domain/agent/official-role-packs.ts` D005 保留 `toolPolicy:["crm.read"]`，其说明明确 CRM 接入及销售流程尚未启用。`packages/contracts/src/agent-role.ts` 明确 toolPolicy 只声明能力分类。`PgMcpExecutionSnapshot.capture` 则要求实际逐工具 whitelist、已批准的精确 schema、服务器授权及请求人范围，后续 invoke 另经运行授权。不能把 crm.read 标签解释为 MCP 授权。

当前 `deriveCapabilityReadiness` 是诚实退化：分类统一 unknown / grantedToolNames=[]，不能单靠这个展示字段证明无授权；浏览器另以真实隔离库只读查询 agents.tool_whitelist 核对具体配置。

因此不添加工具、不放宽 whitelist、不注册销售图，按用户允许的退路验证当前产品边界和独立组件。D005 浏览器 CRM 查询→工具结果→审计→刷新完整链仍 **BLOCKED / 未完成**；独立 SDK 协议回显不是 CRM 数据查询，不计为 D005 工具成功。

## 可复现命令

环境与前轮相同：Node22/pnpm9.15、可写 Docker config、Chromium 缓存、标准隔离数据库与现有本地 PG/AGE 镜像。每项真实 PG/浏览器命令都由 `.harness/scripts/with-test-isolation.ts` 包裹，自动销毁其自有栈。镜像预启动使用 `--no-build --pull never`，其后仅设置既有 `WORKSPACEX_REUSE_INFRA=1`；不复用其他测试库。

```sh
export PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH
export DOCKER_CONFIG=/workspace/.tooling/docker
export PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r4-components.sh
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.work-stack-sales.config.ts --list
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r4-browser.sh
pnpm --filter web typecheck
pnpm --filter web lint
```

两个 shell 的原样副本在本目录。初次裸跑 --list 缺 WORKSPACEX_API_PORT 而 exit1，修正为标准隔离外壳后发现1条用例、exit0；初次 `pnpm lint` 因根目录无此脚本 exit254，改用已有 web lint。失败不删除、不记通过。

## 已完成的独立 MCP 检查

五文件 **32/32 PASS、exit0**：真实 SDK worker 5、执行快照/审批/权限/收据 10、真实 PG server persistence 3、新发现工具默认关闭 8、工具范围不得超过服务器 6。检查通过原生产模块与已有测试 fixture；未改这些组件测试或产品权限。

真实 HTTPS SDK 测试的 `query_contact` 只是已存在合成回显（`queried full-chain`），不读取联系人/CRM。冻结 PG 审批→共享执行授权→真实内部 HTTP controller→SDK→PG `mcp_tool_executions` 成功回执形成组件链。已有通用 agent fixture 自带专用测试 whitelist，不是 D005，不把其审批/授权移植给官方角色。隔离回环通过既有 testNetwork/DNS/测试 CA seam，生产私网拒绝规则仍在，另有真实拒绝断言。跨组织组件证明 B 看不到 A 的服务器；它不证明 CRM 供应商的行级过滤。

## 浏览器范围

新增 `d005-mcp-boundary.spec.ts` 与独立 `playwright.work-stack-sales.config.ts`，不清理旧研究/W029证据。使用正式 guidedResearch 普通成员（既有有限20000合成 credits），没有充值或模型调用。预期验证管理员常规启用角色、实际 capability readiness 与持久化 whitelist、普通成员角色详情/无销售可运行图、管理员只读配置拒绝、刷新同一 profile、另一工作区的真实合成记录对合法主体可读而当前成员不可读，以及钱包/whitelist/执行数不变。它不向任何工具提交写操作；空授权加默认关闭组件断言的是写工具未开放，不宣称已尝试外部写入。

辅助 uptime probe down 在本轮再次出现，保留原日志，仍为独立待核；不据主路径结果把辅助追问503或 uptime 标为修复。D003/W001 的预期403与角色设计待确认继续保留；本轮无权限修复。

## 下一动作

D005 缺口先需要产品确认具体只读 MCP 工具、数据来源、最小租户范围与正式审批入口，再由获授权主体按既有流程完成配置；本轮没有该授权，不代审批。之后用真实合成数据查询（非回显）补浏览器→D005真实执行器→工具收据→来源回查→刷新与跨工作区/写拒绝同链验收。无需重复 W029。本轮实际浏览器终态、截图/trace、快照及 SHA 清单见下方后续记录。


## 首轮浏览器失败记录

标准 fresh 构建后真正执行1条，0PASS/1FAIL、exit1（13.6s）；新增证据 SQL 错把 agent_versions.tool_policy 当成 agents 列，报42703。没有执行后续成员边界，不归因产品缺陷。移除该证据查询中的错误列，toolPolicy 仍经正式管理API读取，逐工具白名单仍读 agents.tool_whitelist；已归档首轮完整trace/截图/JSON，使用全新隔离库重跑。未改产品、权限或迁移。


## 最终终态（第二次 fresh 浏览器）

**1/1 PASS、0FAIL/0SKIP/0FLAKY、exit0**，用例19.5s、标准外壳6m41s。真实 Chromium / Nest / PG / Redis / MinIO；本用例不发起模型或 MCP 调用，沿用正式 guidedResearch 的有限合成测试钱包。

- D005 agentId=`agent-64c3c597-d88f-459e-a391-8bf6a01bbe2a`，publishedVersionId=`agent-version-05bc7b59-27a0-4c5f-97c3-d973c1b16a1f`。正式管理API返回crm.read分类及unknown readiness；实际PG逐工具whitelist=[]。普通成员从真实目录点击卡片/详情进入销售代表，运行列表items=[]，未注册销售Workflow、不代配置。
- 普通成员读取管理角色配置403/ROLE_INSUFFICIENT（traceId=`ff5f09d1-6733-4cc8-a78a-5039685b82ff`）；另一合成组织合法成员真实UI看到自己的两条持久化目标记录，本组织普通成员请求其中同一instance得到404/workflow_not_found，响应不含目标文本。这里验证的是既有Workflow资料租户边界，**不是MCP/CRM行过滤**。那两条记录是正式只读UI fixture，不是本轮真实执行的Workflow。
- 整页刷新后成员profile相同；独立PG连接前后读同一发布版本、whitelist=[]、钱包20000.00不变、全组织MCP执行数0。没有工具调用/工具结果可供D005回查，不能把零执行当成查询成功。写工具未开放由空白名单及默认关闭/范围组件断言共同支持；未尝试外部写入，未宣称实际CRM写拒绝链已跑。
- Trace中30条expect完成、0error，含管理员setup/helpers，不是30个独立功能分母；真正用例分母仍1/1。组件分母另为32/32。Web typecheck、完整Web lint、init、隔离--list均exit0；首轮SQL失败与两个命令使用错误原样保留，未被最终通过覆盖。
- 完整原始失败trace/截图/JSON在first-failure，最终trace/截图在browser，最终browser-summary.json、r4-boundary.json和r4-foreign-synthetic-records-exist.json可直接复核。日志副本仅规范化行尾空白以满足diff检查，原/tmp日志字节SHA见raw-log-sha256.json；所有交付文件hash见SHA256SUMS。测试结束自有隔离栈已清理，docker ps为空；Next生成的tsconfig include已复原，无产品配置更改。

本轮结论 **PARTIAL：安全边界及独立协议/审计通过，D005实际只读MCP完整链BLOCKED**。下一步仍是明确具名只读工具、来源及正式角色授权后，用实际合成查询替换协议回显并补同链刷新/来源/跨租户与写拒绝；本轮不代做这个产品决定。下一轮可继续不依赖该授权的统一门槛/回归和剩余分母核实。
