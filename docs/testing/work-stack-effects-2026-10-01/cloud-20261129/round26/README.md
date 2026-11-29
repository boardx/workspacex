# GOAL-64 / R26 evidence

唯一迭代账为../../BACKLOG.md，本目录仅为证据附件；roles/baseline.generated.json仍从同一账的原64身份、源码及真实回执派生，不另维护总表。基线1c8f3bb0937f56fb44c4d8b0315fa03ba1d9760c，原云端、原分支，开工干净且无活动测试/容器。第一冻结f42a5fd37b30ff7d6c3d699840d99503ecb7a1a2；项目审计修复后冻结a250fba0202f8676741fe7e9687df0bcf1cba174。最终实际状态以commands-and-cases.json及原始报告为准。

D012 / human12：声明可用分钟/需求的takt、增值/非增值处理与等待、lead time、流动效率、并行工位声明容量与超takt；缺需求/观察保留未知，未去现场或改变排班。D017 / human17：显式概率/收益矩阵的期望效用、最坏/最好与最大后悔值；缺概率或收益不补齐、不自动选赢家、不执行实际决策。D029 / human29：声明顺序的到达/等待/服务开始时间窗和载重，未知行驶时长向后传播但已知超载仍否决；未调用地图、不声称最优路线/真实司机法规核验、不调度运输。

三者均为原生candidate@1.0.0，源码/适配器/lock摘要明确，沿用既有项目Files权限、不可变原生产物及generated审计。真实普通成员从目录进入，每个各三种输入/不同产物、刷新同版本、审计与权限拒绝。跨组织具正常成员身份的拒绝为HTTP/PG；浏览器另有无项目权限管理员拒绝，不混称逐角色跨组织浏览器。未安装官方Agent/通过原多Skill/Workflow/完整10意图/记忆/头像/KPI等合同，不计正式角色。

W030保守预检是独立read-only API/UI，不是正式readiness阶段，也不是原E2工作流终态。真实读取精确文件/hash和批准，通过正常实例可见性；问题来自caller-declared-synthetic-questions，blocker source明确DECLARED_INPUT_NOT_S067。无阻塞只返回controlled_input_clear，绝不prd_ready；声明blocking问题返回prd_not_ready并停止UI，不POST下一工作流；过时批准stale_prd，缺批准prd_not_approved。qualification始终NOT_S067_READINESS。API/PG用两份独立G4获批文件证明各自可检查，声明问题及过时引用拒绝，工作流/文件/任务/effect计数不变；UI确认阻塞理由和无下游请求。源compact PRD尚无canonical openQuestions映射，故这些问题不是获批PRD内的真实问题字段；S067 readiness/逐版本资格和原规格E2仍BLOCKED。旧受控plan-only实际只保存内部文件，新增真实tasks计数不变断言；无S070/S142真实团队承诺、原型或看板能力。

项目创建P3事实更正：旧create-project.ts注释称共享枚举缺失，但现行枚举和DB约束已包含project-created。第一红灯atomic正确复现缺真实审计/无审计失败回滚，HTTP夹具误用已不合法lead角色导致3项未运行；修正为合法admin后，旧代码5失败/9通过（14）准确复现正常响应缺字段、审计和历史重放。所有失败保留，不冒称fixture错误是产品失败。局部修复只用现有类型，在既有tenant事务中插入真实项目创建事件；审计失败整体回滚项目/子类型/成员/创建指纹。公共响应完整契约验证真实event id；正常重放读取同一event，不重复写审计或恢复成员/状态。consultant/admin等现行创建规则保持，组织外仍拒绝；未新增共享枚举、迁移、许可或AIDT逻辑。历史creation request缺真实审计时明确500，无假id/静默回填；该发布兼容风险仍需决策，不能把P3所有历史场景宣称修完或可发布。

第一组件50/50、11文件及第一浏览器10/10、9文件退出0。第一纯领域9/9独立运行，不与50叠加。P3修复后的组件/真实HTTP/PG88/88、15文件退出0，包括并发幂等、组织角色、两类项目、蓝本和原子回滚；API typecheck/lint退出0。最终同一冻结a250fba0202f8676741fe7e9687df0bcf1cba174浏览器11/11、10文件、退出0，真实普通成员向导补全审计/刷新/重放/外组织拒绝。两次均真正完整next build和类型检查、fresh mktemp缓存、fresh测试库/API/服务，不共享服务或复用未完成缓存。setup expect或角色三种输入不额外计用例，多轮测试不相加为全绿总数。

复跑：仓库根将Node22路径/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin加到PATH；XDG_DATA_HOME=/workspace/.tooling、XDG_CACHE_HOME=/workspace/.tooling/cache、DOCKER_CONFIG=/workspace/.tooling/docker、PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round26/components.sh`或末尾换browser.sh。project-checks.sh仅项目专项；当前源码已修，重跑应为绿，历史红灯日志不是当前复跑承诺。

当前已验证开发覆盖39/64=60.9375%，正式0/64=0%；7运行源码定义、32累计受控候选、25仅规格，32非本轮全部重测。标准受控业务2、历史聊天7另列，真实外部0、发布0。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现；93 manifests格式lint通过不等于200 Skills资格，93manifest/84唯一、29套件/3注册口径保持。

S067独立合法参考/许可/预期产物及正常G3/G5仍缺；正式E2还需canonical获批openQuestions及真实readiness执行，不能用本声明预检替代。D005缺新容量与隔离证据，不重拉/重建、不接真实CRM。D003/W001预期403不改；uptime fetchfailed/辅助503独立未修复。kernel仅DI15行，现3982，GOAL64 worker豁免到2026-12-06且任何发布前须拆分，未借用旧豁免。无Mac、推送/合并/部署、生产权限、付费或真实租户。


最终应用源码与a250冻结完全一致；后续仅证据、唯一账本/派生视图和计划更新。第一10/10与最终11/11不相加；组件88/88、证据判定12/12分别计数。原始PNG/trace在browser与browser-first-pass，逐角色/预检/项目收据为本目录同名json。截图已查看三个独立业务产物及普通成员项目创建页。正常项目profile非AIDT，creator按既有规则成为owner；未替代任何生产人审。
