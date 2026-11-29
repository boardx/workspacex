# R27 — 受控候选与已批准问题输入桥

基线 c5ad2567d168fc2141e6944233a77253b8648a05；应用/测试源码冻结 63cb93c79f83ff81d472c55e379d16cb3be351fe。仅原云端隔离合成身份、真实 API/PG/ArtifactStore，无外部模型质量、CRM、生产授权或发布证据。

D004（human/4）是渠道漏斗与获客成本候选：已知漏斗顺序校验，CPA/ROAS 用实际加总分母，缺值与零分母显式未知。D014（human/14）是流程改造候选：串行处理/等待时长与独立声明现金成本分开，正节省才计算简单回收期，亏损或未知不冒称回本。各自 1.0.0 源码/适配器/锁摘要固定；不是矩阵中全套 Workflow/Skill 的正式实现，也不是官方 Agent 原生对话。

W029 可选人工修订 v4 将问题记录写入原生 provenance 与 Markdown，沿用现有正常 G4 审阅；没有默认发布或生产 pin 变更。读取复用同一次内容哈希校验的字节，已复现旧实现可在二次读取替换问题的有效红灯，修复后反证通过。旧 v3 文字修订保留已存在 canonical 问题；历史缺记录不假设无问题。

W030 受控 v2 intake 再查批准精确版本和实际问题。blocking 问题 failureKind=prd_not_ready；过期源 failureKind=stale_prd；技术实例终态仍 failed/stage_attempts_exhausted，不冒充原 Skill E2 的终态合同。规划阶段不得执行，拒绝不得新增文件、计划、任务或 effect。清楚标注 APPROVED_PRD_INPUT_NOT_S067；无问题仅允许既有受控 plan-only，不代表真实 readiness、团队估算、看板或 S067 资格。

正式资格仍缺合法独立参考/许可/预期基线及正常 G3/G5；人工问题桥不替代资格。D005 无新增 VFS 容量证明，不拉取/构建；历史缺项目审计仍 fail closed，无伪造/回填；辅助 503/uptime fetch failed 独立未解决。R26 原 88/88 组件与 11/11 浏览器回执保持。

组件最终 40/40、13 文件，退出 0；API/Web 类型检查及 API lint 退出 0；证据判定测试另计 12/12。首次夹具错误、准备脚本错误、快照夹具导入错误及有效快照红灯分别保留，不与最终绿灯相加。最终浏览器结果以 commands-and-cases.json 与原始 summary/trace 为准，未验证不提高覆盖。

复跑使用 Node22 与既有 /workspace/.tooling 路径（同 R26 README），仓库根执行：

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round27/components.sh`

或末尾换 `browser.sh`。浏览器使用新缓存、现有镜像 --no-build --pull never，隔离真实测试库与正常 API 权限；上游合成/回环。不把 setup expect 或单用例多个输入单独计用例。

首轮浏览器9/9退出0，但D004身份对账发现human/4与原目录human/04不一致，判定器拒绝计入；首轮只支持40/64=62.5%。已修正三处身份与适配器摘要，新冻结bbbd79edd145658878b79d6ef9aadfb419ce3af6，组件40/40退出0，API类型检查退出0；完整浏览器重验中。首轮原始截图/trace保留在first-identity-run。

最终第二轮浏览器9/9、8文件退出0；冻结bbbd79edd145658878b79d6ef9aadfb419ce3af6。D004/D014身份与证据判定均通过，开发41/64=64.0625%，正式0/64=0%。原生候选累计34、运行源码7、仅规格23，真实外部0、发布0。测试租约已清理，Docker运行容器为空；构建缓存已删除，tsconfig仅还原构建自动新增项并经JSON一致性核对。
