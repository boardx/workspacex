# 64 角色派生视图与证据设施

迭代任务、状态判断和下一批工作只在[唯一 BACKLOG](../BACKLOG.md)维护。本目录是该账引用的身份源、只读派生视图和可执行证据校验代码，不是平行backlog。

- `original-64-source.json`：原Roadmap All_64与Master Catalog 09_DigitalHumans_64的64行名字/序号逐项核对；保留原始human/01…human/64及D001…D064工程别名、来源Library ID/原行号。来源未返回version_id，不编造版本。身份确认不等于角色实现。
- `baseline.generated.json`：只由生成器更新。每角色包含源码运行定义、角色/Workflow/Skill精确来源版本与digest、历史普通对话证据、真实业务输入/持久化产物/回读、拒绝/配置证据、未验证项和阻塞。生产安装未检查、当前分支未发布；不从源码定义或目录存在推导部署/资格。
- `generate-baseline.mjs`：读取原身份、现行60项矩阵、实际角色包/内置Workflow定义、200项库存、原始Playwright JSON。优先最近实际结果，不覆盖老失败历史；业务技术通过与正式资格分开。旧CSV的NOT_RUN只作历史附件。新增规范业务用例可附`role-journey-evidence` JSON，状态从真实Playwright结果读取，不能用metadata自行指定PASS。
- `journey-evidence.mjs`及测试：校验角色、版本、原始输入/流程、产物和刷新一致性，拒绝借其他版本/其他digest类型的资格；跨角色相同Markdown即使存储hash不同也标记复核。校验器不批准角色、权限或发布；其单元fixture不是实际D061业务证据。
- `next-role-cases.json`：D061政策选项、D062资助资格/里程碑、D063控制底稿、D064风险登记的差异化合成输入及验收约束，不是角色通过结果。四条正式组合和安装仍未作者化。
- `local-components/`：D063/D064实际纯业务函数的输入、JSON、不同Markdown、真实测试报告和源码hash。仅本地文件读回；不是角色UI、原生Artifact存储、工作流、已安装Skill或G5资格。只核验调用方声明且已授权的元数据，不读取/认证外部证据字节，不出审计意见或接受风险。

```sh
# 仓库依赖已安装，pnpm9.15/Node22
node docs/testing/work-stack-effects-2026-10-01/roles/generate-baseline.mjs
node docs/testing/work-stack-effects-2026-10-01/roles/generate-baseline.mjs --check
node --test docs/testing/work-stack-effects-2026-10-01/roles/journey-evidence.test.mjs
pnpm --filter @repo/api exec vitest run tests/work-content/governance-drafts.test.ts
pnpm --filter @repo/api exec tsx scripts/render-governance-draft-samples.ts
```

源码contentDigest复用项目skillContentDigest；它包含manifest/files，与单个SKILL.md或运行指令SHA不同，视图明确保留各自语义。S0031.0.1不得替代执行的1.0.0资格。直接Skill pins、Workflow冻结版本、source包版本和实际环境安装是不同字段。

当前所有角色仍未满足完整验收；受控D002/W001、D003/W029技术通过仅计2个业务样本。D005配置申请成功仍不是CRM查询链。其余身份、规格和局部组件不计业务通过。目录64、工程矩阵60、角色运行源码7、Skill200及各类测试分母不相加。最新精确计数见生成文件和BACKLOG，不在此另维护状态表。

R7新增D061政策选项与D062资助资格/日程内核；本地组件样例覆盖四条不同业务，仍不代表角色安装或正式旅程。D005配置申请与双职责会签证据分别投影，双签不代表MCP已执行；只有原始浏览器结果及其真实PG回执存在才写入对应字段。原始64身份、矩阵60及200 Skills分母不变。

R8新增D063候选产品入口，使用固定仓库原生组件而非S086/官方Agent安装。来源分类单列CANDIDATE_PRODUCT_IMPLEMENTATION；浏览器通过后单列controlledCandidateProductJourneys，与原controlledBusinessJourneys、fullRoleAcceptance、真实外部验证分开。候选回执必须保留未安装/未资格通过标记，包含两份不同业务产物、刷新、项目拒绝和原生Artifact审计；目录、组件或仅源码入口不自动算产品旅程通过。

R9将D064、D061接入同一候选证据设施，分别运行风险登记与政策选项内核，使用不同固定依赖和实际输入产物。生成器逐一核对当前领域源码/适配器/锁文件摘要，只有真实原始浏览器结果满足现有回执校验才增加候选旅程数；官方角色安装、精确Skill资格、真实服务和完整角色验收仍独立。S086新窄候选仅使库存出现一个待资格包，不是D063依赖映射或任何角色完整通过。

R10增加D062独立资助资格/里程碑入口及三份真实产物。其资格声明、UTC时程与项目拒绝由原始浏览器JSON证明，候选旅程仍独立计数。S086试跑及实际G5拒绝、D005组合根SDK/PG组件证据见同一BACKLOG附件，不作为该角色或其他角色的完整通过。
