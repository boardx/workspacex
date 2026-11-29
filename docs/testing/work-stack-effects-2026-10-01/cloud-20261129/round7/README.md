# CLOUD-R7：D005会签及64角色下一批业务内核

唯一迭代账本为../../BACKLOG.md的CLOUD-R7节；本目录仅证据附件。锚点b45d7425a473749f470ec952a8416b78ca151881，运行源码冻结19d6a21f87241434bf1da9415c9ae207f0628d61；同一个worker/cloud-digital-human-r6b-binding-20261129分支。原worker/cloud-digital-human-five-rounds-20261128仍指向12390756e732057dd459030f4bd5ba6fe3614e76，无merge/reset/push/deploy、Mac动作、真实CRM、生产凭据或权限变更。

本段实现既有decideElevationRequest契约的HTTP/PG路径和`/agent/:id`会签面板；组织管理员配置页可进入。安全职能取现有组织级skill_reviewer_functions，管理员身份取组织成员表；两名合成身份通过正常职责分配与真实UI签署，不是代真实审核人审批。原始新增申请审计绑定申请人，他人重存不改变申请人；客户端不能冒充actor/职能；申请人、方法论职能、跨租户、撤销首签职能、工具变版/隔离均拒绝。单签pending不生效，双签后白名单生效，但原发布版本不变，任务逐次确认及运行时资格继续独立检查。

42/42真实HTTP/PG与既有双职能领域回归通过（四文件：绑定14、原SDK/PG快照10、合成CRM协议3、旧审核规则15；不等于42个角色）。14/14本地业务组件测试是D061/D062新增七条加D063/D064既有七条；7/7证据设施测试另计。D061计算预算可行性、覆盖与支配关系，未知影响不按零；D062区分false/未知、按DAG计算UTC日历天/截止风险，拒绝环/缺依赖/非法日期。四份不同Markdown有真实本地文件回读hash；未注册为Skill、未资格通过、未接产品入口或原生存储，不计角色旅程。

失败如实保留：指派端点201预期误写200；遗漏新reasonCode投影；投影中z只type-import造成拒绝响应无法结束，两个隔离运行被主动终止exit1，原日志保留。修正为运行时import后全42通过，故不把该等待说成MCP SDK/外部权限阻塞。一次直接--list未走隔离壳缺必需端口而失败，随后按标准壳执行，不放松隔离校验。

最终真实浏览器6/6、0skip/0flaky、exit0，整壳7m51s；新增会签案例17.749s。原5条回归均通过，实际两签刷新与两条审计保留、原发布版本不变、MCP执行0。6份trace ZIP/PNG未修改；r7-01包含真实拒绝面板，r7-02/03刷新PNG回到页顶，不能将它们当签名面板截图，签名刷新证据为真实trace DOM断言和PG JSON。本批并未完成D005 CRM查询全链。

源码测试后唯一app/package差异为测试文件顶部过时注释的纠正，移除注释后的编译JS相同证明见post-test-source-equivalence.json；其余后续变化仅账本、派生视图和证据。API/Web typecheck、完整lint、标准--list6、基线/库存--check通过。日志中的后台uptime fetch failed仍保留，不将其称为生产健康通过。辅助追问本轮402拒绝/合成200成功，不代表历史七条503都已逐条复验。受测配置playwright.work-stack-r7.config.ts保留原5条回归，并在同第6条管理员绑定案例中继续自审拒绝、独立安全签、独立管理员会签和刷新/PG审计，不把setup expect、两名审核者、单签/双签分支拆算额外用例。

D005完整产品旅程仍未完成。正常MCP冻结入口当前在PgNativeSessionOwner.provision→mcp.capture，普通受控deep-agent浏览器线路本身不证明原生MCP调用。下一步需要测试组合根通过依赖注入接入真实本地HTTPS SDK连接器（现有createHttpMcpExecution的testNetwork仅供隔离组合根），运行原生会话、实际逐次任务确认、调用具名只读lookup_account、输出原生文件/来源及审计刷新；不能把SDK组件receipt或本次双签与别处查询结果拼成完整旅程。生产默认SSRF/证书/权限拒绝保持；这仍是待开发和验证的工程缺口，不是已证明的外部授权阻塞。

D063/D064下一步须作者化精确角色组合、Skill/原生执行依赖和普通成员入口。S086库存无runtime包；S010现有1.0.0包在机器schema检查FAIL（$ref指向Markdown且带summary），不能直接借用或把本地计算器冒充已资格通过的S010。新版本须保留旧字节，按精确版本重跑资格，再接授权来源与原生Artifact持久化/刷新。53个仅规格中，D032 Accounting Specialist是可复用控制底稿的下一候选（S082/S083/S084/S086/S158；W033/W038/W058），D048 Compliance Officer随后复用控制检查（S112/S108/S109/S110/S111/S124/S125/S086）；它们均尚未实现，不新增权限/官方可用状态。

当前源码补验机器schema探针exit1（真实失败）：200分母、83源码实体、27 schema可编译、27 suite，均不是PASS资格数。S010的原契约是三档似然/严重度、claimIds/epistemic/多维依据，D064的输入声明1–5评分不能无适配地冒充此契约。D063本地metadata也不构成来源ACL或字节认证。原生入口集成必须先完成这些边界，不能只挂一个名字。
