# GOAL-64 R36 — D009 / D024

起点839714b9efdf799f9787b291d290a25f2d149471，同一原云端/分支/单执行器。原规格/hash及比较源码见original-contracts.json。原64稳定身份/200 Skills不变。

D009 human/09，合同条款版本与义务依赖影响候选1.0.0。invoice绑定payment2，notify绑定renewal1且依赖invoice；payment2→3使invoice直接过时，notify虽自身条款仍匹配也须依赖复核。未知版本沿链传播未知；多层/反序输入结果一致，缺引用/重复/环拒绝。不是D048规则适用性控制证据映射、D046经过时间SLA或D027问题/答复与局部工作包释放；不解释条款法律实质。已复核版本只是合成声明，不是真实审批，不修改合同、发通知、执行义务或作法律判断。

D024 human/24，非临床床位事件候选1.0.0。共同编号分钟观察[0,180)，B1初始就绪显式声明，事件0入住60离开、120再入住且到观察终点仍占用。周转30时占用120/间隔周转30/可用30；周转90时占用120/间隔周转60/可用0并另列提前入住冲突30，避免把清理与新占用重复计容量。未知周转不当0，未知离开状态不默认已走或仍住；初始就绪未知且有初段空档，不宣称可用。重叠入住/状态与日期矛盾/未知床位/倒置观察窗口拒绝。与通用kanban队列/takt不同。输入只有合成床位/事件ID；不是临床分诊、感染控制/医护标准、床位调度或实际接收患者能力，不接HIS/病历，不用患者资料或作医疗建议。

候选沿现有项目Files权限、ArtifactStore不可变产物和generated审计，source/adapter/lock精确1.0.0；不安装官方Agent、不伪造AgentRun或晋升Skill。正式门仍缺批准精确依赖、Agent生命周期/多Skill工作流、10意图、交接/撤权/记忆/升级、avatar/KPI和G0–G6，不计原角色完成。

真实红灯：首轮Web tsc发现浏览器配置自引用TS7022/7006，退出1（内部2）；修为继承R35，原日志保留。D009原身份human/09已在冻结前对账纠正；无重复human/9。所有产品测试都使用正式隔离外壳，不连共享库。

容量预检4GB；archived-output-cleanup.json记逐文件校验后清理R34/R35忽略临时输出重复副本，约399MB，原仓库历史证据保留；不匹配R30–R33输出未动。原旧回环服务不复用不杀。仅保留最小产品浏览器关键组+R35+新角色；R30–R34其它候选仍做组件/HTTP，旧浏览器回执不冒充本轮。R35时间线原证据不变，不把Web Ready后无日志当线上监控/辅助503已修复。

复跑：固定/workspace/.tooling中Node22、pnpm、Docker配置与浏览器，仓库根：

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round36/components.sh`

或browser.sh。已有镜像--no-build --pull never、独立Next缓存/seed unset、真实隔离HTTP/PG/对象存储、合成身份及受控上游。组件与浏览器退出码、实际列表以commands-and-cases.json和原始summary/log为准；setup expect、多输入、截图不增case。

S067无新增合法独立基线/许可或真实资格条件，D005无新增容量/隔离/普通准入证明，不重复失败；不触真实租户、不占Mac、不新环境、不推送合并部署、不付费或代审批。

窗口补测真实红灯：初冻结202f6cd的组件195/195未覆盖观察起点后移；纯probe在[150,180)仍计已在150结束的冲突30（期望0），退出1，无API/DB。停止仍在build的本轮浏览器退出143、0case，不当失败业务用例或通过；对应compose正常清理0，日志及初组件summary保留。修clip(next,ready)并新增完整窗口外=0/部分相交=15的单元回归，全部以修复后冻结和最终运行计数为准，新增纯业务变11条。
