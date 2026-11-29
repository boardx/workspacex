# R16：D033 日期现金、D037 工序产能与原生 Skill 版本歧义拒绝

本目录仅保存 canonical BACKLOG 证据，不另维护总表。基线4e9d83a1b49ffcb15463a01ad02a839237a8228d；应用冻结10e228943aceb6bde67c0e80da87fc6e2f59c622；后补测试探针提交47905c78577705146d0ff4d3e4b00dd4ade0c51d，不改任何受测运行代码。命令/退出码及最终计数见 commands-and-cases.json；截图/trace见browser，原始字节由SHA256SUMS核对。

D033 Treasury Analyst：普通成员 /agent→/work-stack/treasury。单币种、最小货币单位、明确评估日和最低现金，日期流入/流出按日终汇总。1000期初、12月1日支出1200产生现金-200/最低余额缺口400；12月2日收1500回到1300，不抹去早期缺口。同金额提前到12月1日，日终不缺但明确不证明日内流动性。初始负现金是评估日缺口，未知流量/期初传播为未知，不当作0。无融资承诺、付款或银行连接。

D037 Manufacturing Planner：普通成员 /agent→/work-stack/manufacturing。按[开始,结束)工序区间和每台设备并发产能逐区间计算冲突，同时独立检查工序前序结束约束。两工序[0,60)、[30,90)在产能1的设备上有30–60分钟超载1且前序不满足；把B改为60分钟开始同时消除两类冲突。提高设备容量2只消除超载、不修前序。未知容量或占用明确unknown，不当作可行；缺资源、超出窗口、重复ID、前序环拒绝。只是检查声明计划，不自动排程、不下工单、不连MES。

各自5条领域边界、5条真实HTTP/PG用例，独立输入/执行器摘要/产物/generated事件；复用现有Files项目读写矩阵、写前二次授权、不可变对象存储与真实执行审计。复制JSON但无执行审计404，跨项目源、无项目管理员、观察员拒绝；creator=user/agent_run_id=null，不伪造AgentRun。候选入口不等于正式角色、原生私有会话或合格Skill。D033规格W036/W034/W057和S092/S081/S083/S010/S093；D037规格W052/W053/W059和S144/S151/S141/S143/S164仍需精确依赖、业务与资格，未用领域组件代替Skill。

正式执行边界的小步代码：ToolExecutionAuthority现在拒绝同stableName挂载多个不同versionId的call_skill，reason=skill_version_ambiguous。远端只按stableName选择，不应任意选版或用另一版本判风险。相同versionId重复仍可用、单版原行为不变。contract单源生成Python JSON Schema并测试一致，没有加权限/白名单或改变Skill/生产pin。

S010独立真实拒绝证据在s010-evidence/s010-caller-coexistence.json：真实导入1.0.0/1.0.1、真实PG live run/lease/context隔离fixture，通过注册的内部HTTP检查接口证明双版拒绝、单版与同版重复原行为、错误密钥401、跨组织/过期租约/未挂载拒绝，检查前后PG步骤未增加。并由真实Python同步/异步中间件通过HTTP连接同一个活跃隔离API/PG，两次均收到精确歧义拒绝且dispatch=0。明确是原生pre-dispatch边界，不是完整Python图或真实Skill方法执行；fixture人工种运行上下文，不声称普通用户发起该原生会话。旧新版正常trial4次真实队列/UDS/L2/存储读回另作回归。

初始Python探测退出1缺langchain_core；随后按仓库uv.lock在独立临时环境uv sync --frozen补齐（不构建/拉取镜像），真实Python中间件→HTTP→API/PG拒绝链已通过，现有Python中间件26/26通过。完整LangGraph模型/Skill执行图未验证。正式S010源门命令也退出1：G3仍缺正式拒绝case，G5仍未通过；没有把内部HTTP403/200-denied偷换为正式G3 PASS，未改suite或基线、未代审批、未晋升。私有task结构化适配还未实现。下一步应将这个已可用的真实拒绝边界与可信的私有task/挂载上下文接入独立评测适配器，保留完整G3覆盖和独立G5基线。

辅助503继续单独待核。D005没有新的可信VFS累计解包/暂存/可写占用上界，保持DO_NOT_PULL_OR_BUILD；不连接真实CRM、不拉取/run/构建、不触发ACR或在线DevApp。所有上游回归为受控合成，不能证明真实模型质量或外部服务。

最终：同应用冻结标准浏览器17/17，0 skipped/flaky；组件34/34、schema1/1、Python中间件26/26、证据设施12/12分别计数。真实同步/异步Python拒绝探针在一个native集成用例内，不额外加2。类型/API lint/派生库存及角色检查均exit0。17trace、229原PNG含附件重复，两个业务原图已核对。64来源7运行源码+46规格+11候选，受控候选11；原受控业务2/历史聊天7单列，完整0/64、真实外部0、发布0。正式G3/G5依旧红灯，Skill严格分母200未改。下一批D036质量规则/D040聚合分母缺口与真实拒绝评测适配；不推送、合并或部署。
