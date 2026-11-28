# CLOUD-R3 具体命令与证据

唯一五轮账继续使用[原BACKLOG](../../BACKLOG.md)，本目录不另建状态总表。基线a60c2b3affd0bfc6cf8e3a9b161df395e722b2fb，同一云端worker分支，不碰Mac。

核对来源：R2 trace/trigger/G1/最终projection与credit-blocker-snapshot；HTTP CreditExecutionContextInterceptor → creditModelGateway → PgCreditConsumption个人/团队规则；fullstack seed中guidedResearch为consultant、预置20000合成credits，原通用member未预置。R2临时DB已清理，不能声称读到其历史钱包余额；本轮以同规则隔离复现实证。

环境沿用Node22/pnpm9.15、workspace可写Docker配置及Chromium缓存。./init.sh快速检查exit0。标准verify:work-stack-research --list准确发现2条用例、exit0。API/Web typecheck exit0；完整API/Web lint exit0。

`DOCKER_CONFIG=/workspace/.tooling/docker pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-r3-components.sh`：exit0，3文件17/17，2026-11-28T16:15:09 UTC开始，Vitest20.96s、外壳31s。3项新真实PG计费归属/拒绝/有限账本耗尽，10项既有gateway反证及4项内容/W029必要回归。新账本仅对本次隔离合成user做一次2.02 INSERT，不UPDATE余额，不创建支付/充值，不改billing设置。正常gateway/PgCreditConsumption完成0.02与2.00扣费，余额0时dispatch不增加；payer始终本人，outsider被拒。

浏览器通过标准isolation+原fullstack配置，workspacex-r3-browser.sh复用已核云端PG镜像，以独立research配置运行。模型/检索材料仍为合成adapter，本轮增加声明的usage总数11（prompt7/completion4）以验证真实准入结算；不称供应商测量。角色问题保留D003拒绝，不扩白名单；D002正向路径用于原计费缺口复验，不冒充D003成功。

浏览器终态见下；两条已执行通过，正常计费门未关闭。


## 实际终态与交接

浏览器本次一次运行exit0：2026-11-28T16:18:52.372Z开始，Playwright405649.68ms，外壳6m57s，2/2通过、0skip/0flaky。D003拒绝用例16.1s；D002原案计费修复后的安全研究片段11.7s。不是D003/W001成功。

browser/r3-billing-before.json、browser/r3-billing-after.json、browser/r3-final-billing-snapshot.json记录实际组织/plan/membership和全部5条请求的正常准入/结算。组织organization，无enterprise plan，research actor与原member均consultant；原member无wallet，research既有fixture20000.00→19999.90，每个request debited_hundredths=2，credit transaction credits=0.02/direction=-1，5条settled且全绑定同一发起user/当前org/user wallet；admin钱包仍20000.00。没有充值、没有改余额UPDATE或配置；R2旧库钱包无法恢复，故结论以同规则的新隔离复现及正常Gateway/PG实证为限。

browser/r3-research-evidence.json含实际agentVersionId、W001v3 instance、G2 admin确认、5个1.0.0 Skill实际versionId/文件sha256、合成引用、原生artifact/version/contentHash及Markdown，刷新后逐项一致；scope/G1由普通成员确认，G2由独立admin确认。distribute保持awaiting_gate_decision，outcome=with_holds，仅publish/artifact.write finalized；不分发、不外发。截图已实际打开检查。

资格分开：S003查询同时请求1.0.0/1.0.1，本次仅返回1.0.0（G2 fail/G5 fail）；1.0.1未安装，未重用其证据。S169仍candidate/G5 fail。D002 profile direct pins仍空/pending10；无任何官方晋升。真实模型、真实检索效果、专业研究质量均NOT_VERIFIED，usage 11/7/4为声明的合成数，不是vendor实测。

browser/assertion-counts.json按trace的before(method=expect)/after同callId计数：D002 100条记录中95条完成无error、5条为等待review/distribute门的中间轮询未满足后成功；D003 28/28。合计123条成功expect记录包含setup/helper，不能当独立功能验收数；完整套件最终2/2、0flaky。原始两个trace.zip已归档，哈希见trace-sha256.json。

当前用户给出D003/W001与仓库白名单矛盾：本轮已询问并验证拒绝，未改白名单。后续若继续研究正向，应使用已允许的D002；如需D003新职责必须先明确设计意图。优先逐固定版本补资格与专业质量，不把1.0.1证据套给1.0.0，不晋升S169。辅助追问503仍独立未核。

工作区清理：Next自动tsconfig include恢复，标准外壳已释放本轮compose栈。测试及证据仅本地提交，不推送、不发布、不改生产权限。
