# GOAL-64 R35

起点6b4479ba94e900c43769b28392d523c327be39e2，同一云端/本地分支。原64稳定身份及200 Skills不变。原规格/hash见original-contracts.json。

D010 human/10 候选1.0.0：逐项比较岗位版本的0–5目标和可归因证据，必需差距、必需证据未知、明确达到目标分开；可选项超额不抵消必需项缺口，未知不当0，重复/矛盾证据不随意选。默认analysis目标4/等级2有差距2，改4达到声明目标，留空证据未知。不是D047教学目标/活动覆盖或D018人机工作量。不读取真人简历/敏感属性，不排名、筛选、招聘/晋升/解聘或作绩效决定，不把声明证据当真实能力认证。

D023 human/23 候选1.0.0：整数最小货币单位，同币种损失逐项扣免赔、按单项上限截断，再按输入显式顺序分配累计限额。默认A损失3000→免赔后2000，B6000→单项5000、累计仅分4000；A改8000→5000，B只余1000，不能把单项合计当累计赔付。任一相关损失/保障声明未知，全组累计分配未知；明确排除不消耗额度。零额/免赔相等、反序、重复ID、小数金额和未知源有边界测试。不同于D030材料检查或财务对账。不核真实保险条款/法律责任/欺诈，不作保障、赔付或报价认定，不付款、报案、联系客户或写保险服务。

原生项目候选复用Files权限、ArtifactStore不可变版本和generated审计；从/agent普通成员入口进入。source/adapter/lock精确1.0.0，不创建AgentRun或晋升Skill。不是原角色完整实现；原始合同仍需正式Agent身份/版本、批准依赖、多Skill流程、10意图、交接、撤权、记忆隔离、升级、avatar/KPI及G0–G6。外部模型、服务和真实批准均未验证。

首个裸Vitest被隔离保护拒绝，退出1、0测试，无共享库连接；first.log保留原始失败。后续用正式隔离外壳、Node22和专用PG/对象存储。旧15小时前回环服务不复用不清理。正常重跑命令（仓库根、已有/workspace/.tooling中Node22/pnpm、Docker配置与浏览器）：

`pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round35/components.sh`

或browser.sh；已有镜像--no-build --pull never，独立Next缓存、unset seed。用例总数与退出码以commands-and-cases.json及原summary/log为准，setup expect、多输入/截图/trace不增计case。

uptime现有worker可选且捕获错误；APP_PUBLIC_URL是测试Web回环，API先启动而完整Web build后才监听，准备期间fetchfailed不等于业务API失败。新增真实本地HTTP503→200探活，内存遥测记录和logger替身显式限界，不算真实PG遥测或当前环境目标已修复；现有record/config/probe测试一同保留。辅助追问503另项未修。不改生产配置/禁用探活，不请求新资源。

保留跨轮业务、W029→W030问题字节/重审/缺口与过期拒绝/内部plan-only、新旧项目只读审计，候选回归不能冒充正式资格。S067缺合法独立基线，D005缺VFS容量与隔离/准入，无新增材料不重试。不用Mac、不推送/合并/部署/购买，不接真实租户或外部数据。
