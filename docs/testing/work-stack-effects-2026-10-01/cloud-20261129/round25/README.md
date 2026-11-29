# GOAL-64 / R25 evidence

唯一迭代账为 `../../BACKLOG.md`（本附件非第二套 backlog）。基线 d696b655e25a8c9a943a5bd6c37795dc60d588f3；原云端、原分支。完整代码/测试坐标及实际命令在 `commands-and-cases.json`。

W030 采用可选 `prd-to-sprint:2`，不自动发布。隔离组织管理员通过正常发布 API 配置，普通发起人经过已有角色白名单、能力准入、项目授权、精确批准引用及现有 plan_gate。发布阶段通过 EffectGateway 逐次检查 artifact.write，fresh effect 内再次核验来源及项目写权限，使用真实项目原生文件保存 content.md 与 provenance.json；查读先核实例可见性、当前项目读权限和实际版本/对象字节哈希。只做受控声明容量草案，不声称完成原 W030 的五个 Skill、原型、真实团队估时、承诺或看板落卡。

API/PG: 合法批准来源保存/回读；审阅前读取409；错误精确引用失败；未经批准新源失败；旧源失效失败；撤销artifact.write后blocked_permission且无可读产物；其他普通成员404。源码在fresh写之前复核，不声称跨源版本修改和文件写入已由同一个数据库事务锁定；并发源头变化的原子提交语义及进程崩溃恢复未在本轮实际模拟。

D042 / human42：声明身份组图的传递路径、显式deny优先、环终止、策略不完整未知；不扫描或修改权限。D060 / human60：声明活动×因子，年份/单位不匹配未知，tCO2e到kgCO2e换算，已知小计与未知总量分开；不内置真实因子或声称ESG合规。两者均为1.0.0原生候选，精确源/适配器/lock摘要写入回执；实际项目Files权限、原生版本和生成审计，不是正式Agent安装或SkillRuntime资格。

第一浏览器冻结cb095ed38：15/16通过、退出1，新Sprint前置把默认项目中的facilitator/host误当普通项目成员。原始证据全部保留`browser-first-failure/`，没有降低断言。修正为正常新建专用合成项目并经正常成员API加入member/isHost=false，保留默认项目。新增角色组件第一次28/30通过、退出1：两条hash测试的源码路径错误，失败报告保留。后仅修正测试路径，30/30、8文件通过、退出0，不删除哈希门。

S067独立合法基线/预期产物/G3/G5仍缺，不使用替身晋升；D005仍缺VFS解包/峰值容量及等同隔离证明，不拉镜像或构建；D003/W001预期403保持。uptime fetchfailed及辅助503独立未修复。正式64/200分母和发布门保持，无推送/合并/部署/付费/真实业务数据。

复跑环境：Node22路径 `/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin`；XDG_DATA_HOME=/workspace/.tooling、XDG_CACHE_HOME=/workspace/.tooling/cache、DOCKER_CONFIG=/workspace/.tooling/docker、PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。仓库根执行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round25/components.sh` 或末尾换 `browser.sh`。浏览器脚本真正执行 next build，前两轮均unset seed，父目录虽相同但每轮mktemp新缓存子目录；此前复用缓存的说法已纠正，实际没有共享编译缓存或API/测试库；服务/组织/账户/数据库每轮隔离。设置的缓存路径是本轮私有目录，不可在活动构建期间删除。


最终聚焦浏览器：6/6、6文件、退出0（3项既有W029回归，受控Sprint、D042、D060各1项）。不把setup expect或一个角色的三种输入算成三用例，不将此前两轮15通过与本轮相加为总绿。完整18项未有全绿结果：第二轮15通过1失败2未运行，失败属上述前置合同问题；应用源码在d1b6bb97af5f35f8ecddf17432272256f4dfc7a0、组件50d8ac81bffad491951e8fb216997031287fec9c、聚焦eb8b1e907b586eb10e78d525abc3053d7a54b590之间完全相同，差异仅测试/测试配置。第三轮确实全新next build、类型检查和隔离API/PG/浏览器，不复用服务。

最终开发覆盖36/64=56.25%，正式验收0/64=0%；7个运行源码定义、29个累计受控候选、28个仅规格。29不是本轮全部重测；受控标准业务2、历史聊天7另列，真实外部0、发布0。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现，不将候选格式/算术通过算Skill资格。D042与D060证据见同名journey.json；普通项目成员真实浏览器入口、三种独立业务产物、持久化/刷新、实际generated审计和无项目权限管理员拒绝均验证；另一组织内具普通项目成员身份的拒绝由真实HTTP/PG验证，未声称各自另做跨组织普通成员浏览器旅程。

W030精确文件、来源hash、gate及刷新证据见W030-controlled-sprint.json；HTTP/PG未批准、失效、错引用、撤权、他人拒绝见sprint-api-receipt.json。原始PNG/trace全部在browser-focused；SHA256SUMS覆盖本轮封存文件（自身和校验结果除外）。现有effect投影finalizedAt为null（实现明确未暴露事件时间），不据邻近事件伪造完成时间；实际effect key、finalized状态、actor、冻结Agent及gate回执均保存。

下一批独立切片沿唯一Backlog：D012价值流/takt，D017概率/期望值/后悔值与未知界，D029声明路线的时间窗口和载重可行性。原Workflow/Skill全部正式版本和资格仍需独立逐项，不把这些候选替代正式依赖。S067需有合法独立参考输入、许可、期望产物和正常G3/G5程序；D005需同摘要镜像VFS解包/峰值余量与等同隔离证据；创建项目provenanceEventId合同问题需按既有P3正常解决，不能补造ID或借本夹具宣称其合同通过。保留D003/W001政策403、S010/S086等历史门，不重复旧实验。

API lint退出0，清单generator --check退出0；证据判定node测试12/12退出0，单独计数而非加入30组件/6浏览器。截图已人工查看Sprint保存页及D042/D060实际业务结果；生成tsconfig改动精确恢复，最终应用源码与聚焦冻结一致。
