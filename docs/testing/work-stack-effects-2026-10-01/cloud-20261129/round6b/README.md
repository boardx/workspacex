# CLOUD-R6B：管理员绑定申请与64角色基线

唯一迭代账：[BACKLOG](../../BACKLOG.md)。本附件保存实际命令、退出状态、原始截图/trace和数据库回执；角色派生视图在roles，不另建tracker。

原分支保留12390756e732057dd459030f4bd5ba6fe3614e76不动；专用本地分支worker/cloud-digital-human-r6b-binding-20261129。评审净范围12390756..本批HEAD，未merge、reset、push、远端合并或部署。不要直接把含历史撤销的整条旧分支当develop PR，本段只交付上述净补丁。

## 产品切片与边界

实际复用/org-admin/agent/:id详情，新增只读工具绑定申请/记录区；GET /mcp-tools、PUT /agents/:id/tool-whitelist复用既有契约。管理员检查和agent/tool/server锁在同一真实tenant事务内，返回经统一Guarded披露；不用allowlist豁免。新条目只登记越权申请待确认/elevationDecision=null，不能授予执行权限、不生成会签；已有决策原样保留，不从其他工具借用。半签名仍不生效，elevationRequests仍阻止未完成审核。

审核后的真实工具schema与当前fingerprint不符、服务器隔离、跨组织或未知资源均拒绝，幂等save不改updated_at/重复审计；实际变化写既有capability-updated、effectiveAuthorizationIssued=false。role instructions、published version、toolPolicy、三层权限、SSRF和生产默认未改变。普通成员没有配置控件，合法直接PUT也403，配置/审计不变。

隔离fixture单独child进程，须wsx_ DB/回环host/隔离ID/合成身份前缀；真实MCP SDK与PG合成连接器经既有发现服务登记，再由另一真实登录的合成管理员经原server-review API建立“需人工确认每次”前置。其test DNS/CA seam不进入生产组合根；它不是角色会签，也不是本段签发D005权限。配置记录仍pending，MCP实际执行0。**没有完成D005 CRM产品UI→执行→产物/审计全链，不计3/3。**

## 实际验证

- 最终受测产品/浏览器源码commit：c932cc727a98aa99485283b2d43c90642f9eaf7e。
- **26/26 API真实HTTP/PG组件exit0**：新增7绑定边界＋原19（真实SDK/合成PG、MCP审批/执行审计、追问HTTP）。最终6条浏览器0skip/0flaky、exit0，8m6s命令/8m7s含清理。
- 浏览器精确6用例：D005原安全边界17.565s；D003/W001预期拒绝5.859s；D002/W001受控研究10.884s；D003/W029受控产品9.443s；D005追问无额度402/有限钱包200的单用例14.827s；新增管理员申请/刷新/普通成员拒绝单用例11.219s。setup、两个身份分支及expect不计额外用例。
- 首个6e3ade140产品UI版本6/6通过保留first-browser-pass；随后统一Guarded规范修正后再从fresh库重跑上述6条。两次不相加为12项或新增角色通过。
- **7个D063/D064纯业务组件测试exit0**、真实本地文件写入/读回hash；未安装角色/Skill，不计角色业务通过。**7个证据设施校验exit0**，其中合成元数据unit-fixture也不是D061的实际实现。源码/样例/JSON/测试报告在roles/local-components，角色facility输出在roles/baseline.generated.json。
- API/Web最终typecheck与完整lint、init、标准--list（6条）、原200库存--check均exit0；原64基线generate/--check按最终报告更新，不能把source存在记通过。

完整失败历史保留：前两次新7 API用例因fixture指纹构造错误在review前置失败（原19通过）；改为标准fingerprint精确schema投影，不放宽review。第一次API lint指出Guarded缺口，补正式披露路径后通过。新业务单测有6处TS数组索引类型错误，修正后7条复验/typecheck通过；没有runtime行为变化。初次基线生成误把SKILL.md digest与skillContentDigest比较，复用项目权威函数后通过。失败不删、不标通过。

受测C932后仅本地组件测试的非空类型注解、契约旧“零实现”注释、证据/派生视图与文档更新；产品运行及浏览器用例保持。最终源码差异/必要的TypeScript发射等价校验另存附件，不冒称整个最终树重跑所有测试。

## 可复现命令

```sh
export PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH
export DOCKER_CONFIG=/workspace/.tooling/docker
export PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r6b-components.sh
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.work-stack-r6b.config.ts --list
pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r6b-browser.sh
pnpm --filter @repo/api typecheck
pnpm --filter web typecheck
pnpm --filter @repo/api lint
pnpm --filter web lint
node docs/testing/work-stack-effects-2026-10-01/roles/generate-baseline.mjs --check
node --test docs/testing/work-stack-effects-2026-10-01/roles/journey-evidence.test.mjs
```

shell副本在本目录。标准wrapper只复用自己的本地镜像栈，真实API/PG/Redis/MinIO/Chromium；上游模型和检索仍是合成，不证明供应商/研究/PRD真实质量。辅助uptime down仍出现，不据主路径通过标修复。旧版本Skill资格不晋升，200库存保持0PASS/55FAIL/28BLOCKED/117NOT_IMPLEMENTED。日志Git副本只去行尾空白，raw-log-sha256.json保留/tmp原字节hash，原zip不修改。SHA256SUMS校验全部附件，source/hash/实际PG配置审计见snapshots。

下一关：D005正式角色会签/任务许可、真实SDK执行及原生文件/来源/审计/刷新同链；原版64的必要Skill/Workflow按源逐个作者化、安装/验收，原生治理组件接入前须真实授权来源和存储，不给假模板换角色名。D061/D062继续政策选项/资助资格特定实现；D063/D064已有业务内核但仍缺正式组合和入口。具体任务只维护在BACKLOG。
