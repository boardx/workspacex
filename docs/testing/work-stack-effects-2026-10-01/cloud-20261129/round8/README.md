# CLOUD-R8：D063候选产品运行与D005真实缺口

唯一账本为../../BACKLOG.md的CLOUD-R8，逐角色机器视图为../../roles/baseline.generated.json。本目录是证据附件，不是另一份backlog。

锚点b635c440e37caa9e6cd3f27e6da42982b5db0416，同worker/cloud-digital-human-r6b-binding-20261129。功能初稿da6a9433af3aafb5d8939b725574c15dacaf2025；执行回执可信度修正后冻结99c6b441a933ac763720f9529310946e7512609f。没有merge/reset/fetch/push/deploy、Mac操作、真实CRM、生产凭据或权限改动、收费模型调用或AIDT恢复。

## 实际产品入口与边界

正常登录→数字人目录→“控制底稿合成试运行”→选择有权限的项目→填写合成样本→运行保存→固定versionId URL→刷新。固定human/63 / D063，执行器work-stack/D063/control-field-checks@1.0.1，领域内核/PG适配器/pnpm-lock SHA全部固定在契约中，组件检查会对实际字节验证。这里的1.0.1是仓库原生组件坐标，和S003/S010等Skill版本无关；不假定S086为D063正式依赖。

正常项目成员通过现有Files写矩阵content.renameFile准入；读回通过read.allHands、wsx_visible_artifacts和artifact ACL，管理员无项目角色也不能读。没有新增角色、扩大白名单或用管理员覆盖内容权限。输入仅接声明的synthetic:样本，sourceProjectId必须同项目；服务器计算字段JSON摘要，不信任外部证据hash，不抓取或认证外部证据字节。

真实领域检查按样本判断审批人/复核日期是否填写，不验证审批事实、日期真实性或控制有效性，不形成审计意见。固定执行器运行后把输入、坐标、Markdown和摘要通过materializeArtifact写入现有不可变ArtifactStore：source=prototype-run，原生文件run.json；creator_kind=user、agent_run_id=null。SQL generated/control-draft-computed事件绑定确切artifact/version/actor/inputDigest/contentHash/executor。刷新重查权限、读取真实存储字节、验证版本hash和Markdown摘要，同时要求该服务器执行审计存在。复制合法JSON到普通上传或其它prototype文件，仍404，不能冒充执行回执。

这是正常认证产品功能中的**候选受控业务入口**，不是NativeSessionOwner原生Agent会话，不是已安装官方Agent、已资格通过Skill或完整角色验收。不能把候选产品通过加到原两条已安装角色受控旅程；机器视图单列candidateProductDefinition/Assessment/Evidence。

## 验证

99c6b441源码：22/22组件（8条实际HTTP/PG/ArtifactStore产品测试＋既有四个治理内核14条）通过。覆盖保存/同版本读取/不同输入不同产物/固定依赖字节、观察者与无项目权限管理员拒绝、跨项目/错误pin/非synthetic输入拒绝、存储read返回损坏字节的故障注入，以及合法JSON复制冒充回执拒绝。故障注入是对象存储读取适配器注入，不声称物理存储被篡改。

证据设施12/12另计，新增候选分类防止无浏览器回执、角色错配、重复产物或缺审计、借候选标记晋升安装/资格；这些是设施单元测试，不是12个角色。标准浏览器配置work-stack-r8保留之前6条代表回归，新增1条D063候选真实UI用例（两个不同输入仍是一条用例，setup/membership expect不计用例）。最终浏览器7/7、0skip/0flaky、exit0（整壳7m51s），新D063候选用例8.344s。前6条代表回归同提交通过，仍不表示D005执行查询。普通成员先保存缺审批人样本，再保存修正字段的不同产物，刷新同版本，旧产物仍不变；跨项目来源403且无额外写入，无项目角色的管理员在真实UI显示拒绝。浏览器主体F.member是项目member/org consultant，也持前置会签回归分配的安全审核职能；D063不读取该职能，纯无审核职能普通成员由HTTP测试覆盖。只实测既有隔离工作坊项目，其他容器种类未做本批浏览器验证。

首份原生产物artifact 0302de10-af3f-4aa7-9e2f-62d4e561bd38 / version 3f44dac6-b34e-4ca0-8abc-1c8d02e9d404，内容hash 2b04cd59ba3c5389d6eaaabca821121105674f67fe4148ed9189d0e83c2ab2aa；修正后artifact c50bf054-6093-4d2b-a551-f9030b2cf766 / version fd437d2f-8a64-425c-8ebc-fe19b14532ff，内容hash 14fc3005c9aa18942fac1c80ddfa391008d86bca717a79009d97662d69937132。receipt-artifacts中的Markdown从真实API回读结果提取，原生存储文件实际是prototype-run/run.json，不伪称存了另一份原生Markdown对象。数据库为真实隔离PG，存储复用正常ObjectStore的putOnce/读回和PG不可变版本；未验证云端OSS/ObjectLock/生产持久性。

保留失败：DB-free目录门阻止错误放置的DB测试（0条执行），修正文件归属；IdFactory类型错误；UI裸表单违反规范后改用公共Input/Select/Checkbox。为补执行审计绑定而主动中断第一次旧源码浏览器构建（3m36s，0条执行、exit1），不计成功或SDK失败；修正后重新冻结并验收。

## D005与下一批

D005仍未通过产品正向查询链。已核对：普通浏览器线路使用受控deep-agent HTTP上游，实际MCP snapshot capture在PgNativeSessionOwner.provision；本机虽有bwrap，却缺/opt/sandbox/session-seccomp.bpf及已构建原生沙箱镜像。需要工程组合根而非供应方授权：先把createHttpMcpExecution做成可依赖注入的端口（生产默认不变），在明确隔离的测试启动根接本地HTTPS SDK的TLS/DNS seams；按原沙箱安全策略构建并探针原生会话服务，再经真实原生上游/逐次许可→具名只读lookup_account→合成CRM→wx_artifact_publish→UI刷新和审计验证。不能用SQL造许可、把普通HTTP替身发来的ToolMessage当实际执行，或放宽生产网络/权限策略。该项尚未实现，不把它说成已证明无法推进的外部阻塞。

D064后续可复用产物/审计回读设施，但必须有不同的风险业务输入与输出、独立坐标；现有1–5评分内核不等于S010的三档似然、epistemic/claimIds等契约。D061/D062已有不同本地内核，正式入口/安装/依赖资格仍待做。D032/D048保持仅规格，在各自全部精确依赖有效前不跑冒名旅程；S086可按原组合需求为D008/D032/D048建立共用具名包，W038另需核对S083/S090/S158/S014。父任务固定develop比对的S010规格覆盖45/60只作后续优先级，不是运行验收；已复现的两份旧1.0.0 schema问题应以新不可变版本联合修复/资格验证，不改旧字节，不把schema修复算角色通过。


最终严格对账：64身份=7官方运行源码定义+53仅规格+3本地组件未接产品+1候选产品源码入口；原工程矩阵60。原角色受控业务样本仍2，新增候选产品旅程1，真实外部验证0，完整角色验收0，分支发布0。200 Skill库存仍0PASS/55FAIL/28BLOCKED/117NOT_IMPLEMENTED。D063候选通过不替代安装、正式组合、Skill资格、真实来源鉴权、原生Agent运行或专业质量验收。代码冻结99c6b441；测试后只更新文档/证据/派生视图，Next添加的临时dist include恢复原状。后台uptime fetch failed原日志保留；没有验证生产健康，也不声称历史辅助追问503已全部复核。
