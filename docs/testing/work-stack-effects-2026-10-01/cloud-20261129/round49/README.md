# GOAL-64 R49 — 原64角色依赖对账、真实UI审批的写入/失效验收

基线a99abdf74ecb223c84692835e12237d3f3a0f435；浏览器受测冻结302016f6f9428db8609429f6a8047e4a03604f04。原云端单执行者、干净开工；未采纳W004提案或改变权限/资格/生产pin。此次填补的是R48之后同提交的真实成员产品验收证据，不是重复新增预检模块。

## 实际结果

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round49/browser.sh` **exit0，7/7、6文件，0 skipped/unexpected/flaky**。一个完整next build+类型/有效性检查，Web Ready后执行；独立DB wsx_b6be39428f92a16ed9fe、compose wsx-b6be39428f92a16ed9fe、PG20810/API24810/Web25810，其他端口由既有隔离壳预留。全程原生API/PG/对象存储与真实浏览器，上游模型明确本地回环。构建/运行原日志browser.log、原报告browser-summary.json、7个trace和148个PNG（含附件副本，不是148用例）完整保存。总命令约9m13s，wrapper清理约1s。

- D003普通组织成员、项目member非host，从角色原生入口发起W029，实际四次UI确认，保存精确PRD并刷新；其他成员隔离保留。普通用户正常编辑成新版本，旧批准失效、未批准文件拒绝；正常G4再审后精确新版本读回。角色/版本/有限测试账本见`r21-member-revise--role-journey-evidence.json`与`r24-prd-user-revision--w029-human-revision-evidence.json`。
- R48现有canonical消费者走本轮实际UI输入、审批与immutable provenance。明确无blocking问题的精确获批来源，实际创建受控Sprint计划、正常UI审阅后保存，点击产物页真实API读回，新页显示文件ID/version/SHA256及批准来源，任务不增加。`normal-plan-artifact-from-trace.json`是本轮trace中**真实200响应**（instance/proposal/file）；`normal-plan-final-projection-from-trace.json`是实际succeeded投影；`normal-plan-approval-calls-from-trace.json`记录实际POST approve成功，不带token/header。
- 用户经正常UI提交另一问题版本并G4确认后，实际文件含Q-canonical；UI返回prd_not_ready且无Sprint请求/任何计数变化。直接正常启动入口的服务端防绕过验证只创建失败实例，intake=prd_not_ready，planning无输出/effects为空；这是预期拒绝，非产品失败。
- **新增R49断言**：再打开旧明确无问题但已失效的批准v3（当前v4），UI显示superseded_requires_reapproval，Sprint写按钮不存在；点击原批准交接检查得到正常重审拒绝，无新Sprint POST。前后文件9/tasks0/effects12/instances8完全一致，旧批准不能覆盖新版本。`r49-stale-no-write-evidence.json`及专属R49截图保留。

**批准来源区别**：这些状态由合成隔离身份经产品正常UI/API审批产生，没有seed approvedContent/approval行替代本轮审批；不同于R48只读依赖夹具。自动化扮演的是获准测试身份，不是替真实员工签核，亦非专业独立评测。原始case/截图中的R24/R27命名是继承测试标签，实际运行/DB/文件ID/trace均为本轮新生成。当前上游仍受控，不验证真实模型质量。Sprint仅plan-only内部草案，不执行合格S067/S076/S068/S070/S142或真实看板落卡；截图页已明示，不能计正式W030/1.1资格。

[正常计划截图](browser-artifacts/w029-canonical-questions-j-8c6ea-anning-stale-source-refuses-r27-canonical/R27-clear-approved-source-internal-plan-only.png) · [失效旧版本截图](browser-artifacts/w029-canonical-questions-j-8c6ea-anning-stale-source-refuses-r27-canonical/R49-stale-approved-version-hides-write-entry-and-preserves-counts.png)。`attachment-index.json`按project前缀保存所有JSON附件，避免不同case同名覆盖；原report所有body仍完整。归档检查见archive-check.json。

## 原64/200依赖对账

[派生依赖视图](../../roles/gate-dependencies.generated.json)只由原baseline、WORKFLOW-SKILL-MATRIX及200项inventory生成，`generate-gate-dependencies.py --check`一致；保留每角色直接/Workflow依赖并集、声明的精确pin、来源坐标、能力、已有证据与缺项。不是另一套Backlog，不手改状态；聚合inventory不能充精确版本资格。64原ID完整；60映射、4（D061–D064）未知，不把未知当无依赖。影响S010=45/60已映射角色、S158=33、S162=32、S007=30、S154=29；S067=6，S086=3，不代表执行/正式通过。

原baseline --check首次exit1报stale（baseline-first-failure.log），由既有生成器刷新，最终exit0；baseline-refresh-diff.json核对仅D002/D003新旅程与D005边界证据更新，所有计数不变。此后重生依赖视图与--check exit0。Python实际运行/64与200唯一性断言通过，无新产品测试红灯。一次探索源码定位字符串不存在（常量名实际为function）exit1，修正读取，无应用修改；不算浏览器失败。

## 精确范围与收尾

辅助uptime在Web Ready前记录7条fetch failed，Ready后本窗口0条，不代表已解决；旧辅助503仍未核。APPROVED_PRD_NOT_READY日志是预期拒绝断言。diagnostic-log-scope.json明确区分，不用7/7掩盖辅助问题。

只清理本轮已完成、确认Web Ready/BUILD_ID且归属本轮mktemp路径的webpack缓存，2,746,047,386 bytes，runtime/数据/证据保留（cache-trim.json）。Next自动添加的dist types include在JSON等价核对后逐字还原HEAD，未改strict/其他设置；wrapper释放专属服务与租约，最终Docker运行列表空。既有未知进程/历史证据未动，磁盘约5.4GB。浏览器后apps/packages/Skill/canonical suite相对冻结无变；API未改，不重算R48的22组件或重跑旧资格门。

按顺序可分配的**三项最小解锁**（D005平台容量隔离、S067独立评测材料、剩余角色原生执行）只维护在唯一Backlog的R49段。W004提案仍待用户决定，不实施；没有新材料/源码/明确不同产品缺口时，不再自动开同义预检或重跑本轮，goal=false保留。仍可独立实现的具体事项先列尽，不能笼统宣布所有工程只等一个决定，也不为轮次造标签。

开发64/64=100%、受控正向60/64=93.75%、正式0/64=0%，goal.isComplete=false。原64/200、真实外部/发布0不变。本轮验收补齐不增加重复角色计数。无Mac、push/merge/deploy、采购、真实租户、外部服务或D005镜像操作。
