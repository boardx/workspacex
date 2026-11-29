# GOAL-64 R37 — 四个剩余角色的受控候选

起点6903e77ad44a8b31238c8d88bb34fd58e17bce86，同一原云端/分支/单执行者。原64身份、矩阵、原规格与比较源码哈希见original-contracts.json；200 Skills资格分母不变。原R35探活时间线、R36窗口红灯/修复证据保持原处，不当成本轮新运行。

D025 human/25：合成报告按caseKey选唯一最高修订计一次，原3记录是2案例而非3病例。A修订1的非严重声明被修订2的严重声明替代；最新1→0使严重/非严重计数改变，留空保留未知。同一最高修订有歧义不选方便记录、不任意归因药物事件；归类分母与未归类歧义数分开。不是实际药物警戒判定、发生率/风险/因果信号，不包含真实病例，不建议诊断/用药，不提交不良事件。

D054 human/54：合成两组二元端点汇总，A allocated100/observed80/responders40，观察比例0.5，分配分母上极端界0.4–0.6；响应改60后0.75及0.6–0.8；响应未知不补0。零分母为未知率，全缺测极端界[0,1]，完整观察上下界合一；已知计数矛盾即使另字段未知仍拒绝。差按输入首组减次组，反序改变符号。不是个体题目成绩/相关或实际临床疗效，不证明随机化、显著性、优效/安全，不使用受试者数据或给真实试验/诊疗建议。

D055 human/55：共同profile与label/summary字段交叉核对，声明strengthMg10→20冲突，留空证据未知；summary精确引用label版本2/facts，文件存在也不能掩盖旧版本/缺锚点。不同于D030条件/期限清单和D009义务依赖图。profile只是输入，不是批准标签或剂量；不解释法规、审定真实产品/申报、提交监管系统或改真实文件。

D056 human/56：问题范围population/endpoint/30日，合成C1记录绝对比例差-200基点；沟通声明-200只算声明数值匹配，改+200不保真，未知不匹配。范围不同不通用，引用冲突估计或缺值不挑方便的一条，不擅自合并；只允许absolute_difference_bps，不混入HR/比值。匹配不证明真实来源、许可、科学质量或医学适用，不替代S067资格，不生成真实患者建议、联系KOL、抓真实文献或医学外发。

四项各是1.0.0未安装/未晋升原生项目候选，复用Files项目权限、ArtifactStore不可变版本、generated审计与精确源码/adapter/lock坐标。真实成员从/agent入口，隔离HTTP/PG和真实浏览器；上游仍受控合成。不创建AgentRun或伪造真实Skill执行，正式门仍缺批准依赖、Agent身份/版本、多Skill/10意图/交接/撤权/记忆/升级/avatar/KPI/G0–G6。即使覆盖64/64也不表示GOAL-64正式完成或可发布。

容量4.1GB，逐文件匹配后只清R36重复临时输出约129MB，原封存保留，余量约4.2GB。未知文件/旧回环进程不动。完整组件/HTTP保留旧候选与窗口裁剪；浏览器只关键产品组+本轮四项，旧候选浏览器未运行的不算本轮通过。源代码/测试冻结后再跑，不在运行时改代码。

固定/workspace/.tooling中Node22/pnpm/Docker配置与浏览器，仓库根复跑：

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round37/components.sh`

或browser.sh。既有镜像--no-build --pull never，独立Next缓存/seed unset、隔离真实PG/对象存储、合成身份。实际退出码、用例数、冻结和失败以commands-and-cases.json与原summary/log为准，setup expect/多输入/截图/trace不重复算case。

不触真实机构、医疗或账户数据，不提供实际医疗/投资/法律决定，不外部执行、购买、Mac、新环境、推送/合并/部署/代审批。S067、D005无合法新增证据不硬试，辅助503/探活不宣称修复。

首轮240/240绿灯后，纯probe发现合法字面标识null/null与内部未知值拼接碰撞：歧义案例被误归类，分母实际2/期望1，退出1、无API/DB。显式排除未知归因后再匹配pair，新增单元回归，source摘要更新。正在build的本轮浏览器主动停止143/0case，独立compose清理0；原组件summary/中断/红灯保留，全部以修复后冻结和最终验证计数为准。空值边界是单元/probe，不冒称专门UI输入边界。

终态：冻结daff47bd6d3b01dc95c802ff85eccadd456769b4；组件241/241（47文件）、浏览器12/12（11文件），退出0，无skipped/unexpected/flaky；新增业务21在241内。最终API/Web类型、API lint/完整Web构建0。源空值红灯/240旧绿灯/143中断/清理0分列保留。控制判定16/16另计，fixture不作角色资格证据。开发64/64=100%，正向受控业务59/64=92.1875%，正式0/64=0%；baseline.goal.isComplete=false，剩正向D001/D005/D006/D007/D011，仍64角色待完整门。GOAL-64不结项、不发布。

本轮小容量复跑额外步骤：浏览器完整build、Web Ready后另终端运行 `python3 docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round37/trim-completed-build-cache.py`，只清本轮可再生webpack缓存（约2.6GB），有BUILD_ID/所有权/Ready保护；不触运行文件、数据或证据。实际退出0记cache-trim.log/json。最终服务正常清理、闲置缓存移除、tsconfig恢复，约4.0GB。
