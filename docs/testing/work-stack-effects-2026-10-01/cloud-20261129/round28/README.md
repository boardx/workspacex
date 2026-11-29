# GOAL-64 R28

基线 c6ef75654e4f317f0e66935732c60ea34a50b175；应用/测试冻结 9e95995dfe7d9c62b82006181194c7d668b9e86e。仅原云端、独立合成组织与身份、真实浏览器/API/PG/ArtifactStore，无外部真实服务或生产授权。

D013（human/13）候选 1.0.0：声明顺序单值 I-MR，以 MRbar/d2（d2=1.128）估计局部 sigma，三西格玛点超界；规格与控制界限分开。Cp/Cpk 仅描述性估计，不代表完整 SPC 规则、正态性、独立性、稳定性或长期能力资格。缺测不折叠序列，零方差标未评估，不输出无限能力。普通入口可改变末次测量，产生信号或明确未知的不同产物。

D016（human/16）候选 1.0.0：群体 eligible 人数为分母的采用率、回应覆盖、声明目标人数与缺口、未解决阻碍责任分层；合计按人数加权。回应数不超过 eligible，采用数不超过回应数；未知不变为零，未回应不推断为拒绝。无联系、人员或真实业务动作。普通入口改变采用人数，产物独立于 D013。

两项复用当前项目 Files 权限、不可变产物版本和 generated 审计；源码/适配器/锁摘要固定。并未安装官方 Agent 或实现矩阵全部 Workflow/Skill，不视为正式角色资格。原64/200分母与所有正式红灯保持。

只读兼容使用独立 GET /projects/:projectId/creation-audit，不修改已封闭的 overview 响应。read.published 授权加 guard/disclose 后，只呈现 recorded（唯一实际事件 ID/时间）、missing（缺原记录）、ambiguous（无法唯一归因）。故障不伪装缺失，拒绝不泄露状态。工作坊/通用项目概览均显示说明，不猜创建者或时间、不回填、不写历史数据。新创建原子审计不变；缺审计历史创建重放仍 500 fail closed，读取兼容不宣称写重放已修复。

原始问题：准备脚本截取旧脚本字符串导致 SyntaxError，修正后因跳过导入前缀缺 root 导致 NameError，均在 UI/DI 接线之前修正；未删除或重建已有文件。首组组件42/42退出0。API lint 首次及二次误报单行采用度测试的 toHaveLength 与字面15为设计分母，拆分断言行解决；未改门控规则。随后架构门指出 controller 直接依赖 PG，改为应用端口与组合根 DI；原始日志分别保留。正式冻结后重新跑完整组件组。

最终组件/API/PG 42/42、12文件退出0；API类型检查和API lint退出0；证据判定12/12另计。浏览器最终结果以 commands-and-cases.json 和原始 summary/trace 为准，未过不计覆盖；setup expect、多输入不是独立case。R27问题字节/旧客户端保留/零规划拒绝/仅内部计划回归仍纳入；不代替S067资格或W030全部验收。

复跑：Node22路径与 /workspace/.tooling 环境变量沿用R27；仓库根执行：

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round28/components.sh`

或换 browser.sh。使用既有镜像 --no-build --pull never、新构建缓存 seed unset，正常隔离测试库与权限。上游合成回环，不验证真实模型质量。

S067合法独立资格基线仍缺；D005无新容量与隔离证据不重试；辅助503/uptime fetchfailed独立未修复。无推送、合并、部署、付费、Mac或真实租户操作。

最终：同冻结浏览器10/10、9文件退出0，完整Web构建/类型检查退出0；D013/D016两个身份及证据判定均通过。开发43/64=67.1875%，正式0/64=0%；累计7运行源码+36受控候选+21仅规格。旧项目读取不回填，新项目通过正常创建写入真实事件后回读；外组织界面拒绝。隔离租约已清理、Docker运行列表为空，原始证据保留；仅删除本轮闲置缓存和还原构建自动添加的tsconfig项。
