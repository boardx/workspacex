---
name: mod-user-interview
description: 用户访谈流程与数字访谈能力；修改访谈主题、专家、问题、访谈执行或报告时使用。
---

# 用户访谈模块

负责用户访谈从主题确认、专家角色、问题生成、访谈执行到报告的业务边界。

## 代码地图

- 前端：`apps/web/app/itv`、`apps/web/app/itv/live`、`apps/web/app/itv/[interviewId]`
- API：`apps/api/src/application/interview`、`apps/api/src/domain/interview`、`apps/api/src/interface/controllers/interview-*`
- 契约：`packages/contracts/src/interview.ts` 及相关研究契约

## 迭代约束

- 专家卡片优先展示专业角色和能力描述；材料边界放在详情中。
- 专家、问题和回答发送模型前必须经过 actor 可见性与版本校验。
- 重新生成会影响下游步骤时，必须保留旧版本并明确确认，不覆盖用户已确认内容。
- 访谈报告的引用只能来自已保存的访谈事实、转录或来源，不能让模型编造 URL。

修改前先读对应 application/domain/controller 和现有测试；涉及实时录音时转用 `mod-realtime-transcription`。

## 模块 SOP

先读本文件与 feature 验证契约，在独立 worktree 中修改；完成后运行访谈 API/UI 测试并在 PR 中写明权限、版本和报告证据影响。

## 踩坑与经验（append-only）

- 2026-09-19：专家卡片使用专业角色和能力描述，材料边界放在详情中（出处：issue #3739）。
- 2026-09-27：专家展示偏好需同时接入目录、独立详情与访谈工作台；头像键按 expertId 固定绑定，本地保存边界在编辑器明示，不能冒充服务端档案更新（出处：issue #4338 / PR #4339；对应 UI 与 Chromium 回归）。
- 2026-09-28：issue #4483 用 canonical Markdown 串联六个具名步骤；身份、权限、版本、执行状态和复核为元数据，不复制研究正文到旧 JSON 工作流。执行租约与 CAS 防止旧响应回写新修订；已确认正文只能分支新修订。
- 2026-09-28：issue #4483 将 authenticated SVG 头像偏好持久化到服务端（替代上一条 authenticated 浏览器保存边界）；目录绑定 org/actor/expert，虚拟专家绑定已保存的访谈 expert anchor，不伪造目录 agent。
- 2026-09-28：canonical 报告复核绑定 revision/document/version/hash，独立元数据表而非伪造旧 reportId；模拟报告不可批准，缺乏可信质量投影时失败关闭。导出保留证据边界；版本绑定权限内分享不等于公开发布。附件先鉴权再消费 multipart，原件与提取 Markdown 引用持久化，保存草稿不自动确认（issue #4483）。
- 2026-09-28：导入页隐藏手动保存草稿入口后，「下一步」仍先持久化 canonical Markdown、再确认并生成分析；文件上传仍独立持久化而不自动确认（issue #4539，`interview-markdown-create` / `interview-markdown-intake` 回归）。
- 2026-09-28：报告 Word 导出必须标明当前 canonical Markdown 文档版本与内容哈希；浏览器回归先保存旧版再保存新版，核对下载的 OOXML 与 PDF 打印根节点只引用新版，且保留模拟证据和未批准提示（issue #4564，`digital-interview-report-export-live`）。
- 2026-09-28：全栈 Chromium 默认开启假麦克风与自动授权，权限查询即使为 denied 仍可能成功采音；验收拒绝路径需在页面的 `getUserMedia` 边界注入 `NotAllowedError`，并明确标注为故障注入。真实登录、上传、canonical Markdown API/DB 存取与刷新恢复保持不模拟（issue #4557，`digital-interview-intake-failure-live.spec.ts`）。
- 2026-09-28：专家检索空态需合并已发布目录与维护画像两组结果判断；生成失败的部分 Markdown 即使解析出专家 heading，也仍要展示完整只读恢复上下文，不能用已解析专家数推断草稿完整（issue #4540 / PR #4543，`interview-markdown-editing` 回归）。
- 2026-09-28：虚拟专家 AI 仅返回未保存的 Markdown 提案；结构化字段编辑会撤销人工审阅状态。选入 canonical 专家文档时，字段标题必须嵌套为 `###`，不可把提案的 `#` / `##` 直接拼入专家 `## [名称](#expert-id)` 块，否则会破坏稳定专家锚点的解析与后续问题关联（issue #4576）。
- 2026-09-28：模型返回的虚拟画像提案即使非空也可能过短/过长；输出契约校验失败须转换成可重试的 `AI_GENERATION_UNAVAILABLE`，不能让 ZodError 越过 controller 成为 HTTP 500（PR #4580 review，隔离 API/DB 回归）。
- 2026-09-28：运行摘要的“观点/发现/风险/追问”仅由明确的 Markdown 章节标题投影；问题标题包含“风险”不等于风险洞察。章节计数仅数解析出的列表条目，正文或表格不推断为一条（PR #4575 review，`interview-source-runs` 回归）。
- 2026-09-28：执行页的已完成专家数必须来自 durable execution.tasks，而非把 1/1 的占位任务单位称作真实问题数；观点/发现/风险/追问卡片只投影已保存 runs Markdown 对应章节及其条目，保留原文与专家锚点，不填充示例统计（issue #4571，`interview-source-runs`）。
- 2026-09-28：报告页统计只读当前修订的 canonical Markdown 与执行元数据；二级“核心发现/建议行动”章节的列表条目可计数，普通正文或表格不自动等于一条，嵌套三级标题下的列表仍属上层章节。已选专家 ID 与完成任务 ID 要求交集，不能把模拟任务数称为真人样本（issue #4581）。
- 2026-09-29：报告缺少标准标题时，必须先对模型原始章节验证跨回答综合、决策影响和边界/反例，再补齐正式结构；兜底模板注入的固定短语不能作为模型输出质量证据（PR #4643 review）。
- 2026-09-29：访谈报告不能仅凭章节齐全判为完成；流式报告与 canonical Markdown 报告共用分析质量门，至少包含跨回答综合、决策影响、边界或反例。逐条改写回答的“访谈纪要”应返回可重试的 `AI_GENERATION_UNAVAILABLE`，不得覆盖上一版报告（issue #4639）。

## 知识回流规则

- 2026-10-14：专家库添加和查看画像是两个独立 Dialog，宽度验收必须分别覆盖，不能凭详情通过推断表单一致；表单还需验证窄屏留白、滚动到保存按钮及保存刷新（issue #5701，375/1280 真实浏览器验收）。

- 2026-10-14：人类指定专家库“查看画像”加宽并去掉底部“局限与材料边界”展示，覆盖内置和自建画像；这属于展示调整，原字段存储、表单与访谈证据保留。仅覆盖详情容器宽度，不能改全局 Dialog（issue #5697，375/1280 与关闭焦点回归）。

- 2026-10-14：完整私有专家资料从既有 DigitalExpertCatalogRow 派生可选 profile，兼容七字段旧行并明确缺失；内置详情直读原始 persona JSON。Markdown 编辑需用 CommonMark 根标题位置转换层级，不能正则改写代码内标题；列表拼接后也要检测 setext 注入（issue #5693，真实 PG/浏览器保存重载与选用回归）。

谁修改本模块，谁在 PR 中追加可验证经验；不删除旧条目，推翻时注明替代来源。
- 2026-10-09：报告有孤立引用或断言失败时，在有界模型修复后排除整个不受支持的 Markdown 块，整篇仍通过原分析、归属和逐字引用检查才能保存；保留失败版本、模拟证据标记与 actor/source CAS。不能只删引用留下断言，也不能把无可用证据的正文标成功（issue #5516，`interview-report-recovery-db` 验证保存/重读及零额外模型调用）。
- 2026-10-13：访谈首页专家目录必须同时区分组织已发布 Agent、既有 persona-library 内置模拟画像与账号/组织私有的自建画像；自建画像不创建 Agent/user 身份，存储经 Guarded owner 披露并在账号/组织切换时清除界面缓存。访谈选用复制到已授权 canonical 专家文档，保留模拟与材料边界（issue #5661，真实 PG 与浏览器刷新/选用验收）。
- 2026-10-14：canonical 访谈步骤和报告的主操作统一消费 research-workflow-actions，并与修订入口共用正文后的唯一操作区；局部编辑不迁移。专家/问题步骤的 immutable 会并入禁用 pending，展示 loading 必须只来自实际 pending/session，避免只读页伪装处理中；不复制颜色或尺寸规则（issue #5671，操作栏/只读/重复点击回归）。

- 2026-10-16：手机端问题编辑不能仅以文档无横溢判体验通过；局部排序/删除控件可能把单行输入挤到数个字。换行textarea须保留单问题字符串（Enter/粘贴/IME语义），新增问题只在本次插入后聚焦，三宽真实编辑→保存→刷新重读验收（issue #5781）。

- 2026-10-20：创建访谈弹窗的窄屏验收需叠加多长标签与服务失败提示；375×667十标签+503会让无高度上限的弹窗上下越界，局部视口高度上限与内部滚动修复后top16/bottom651，错误聚焦和重试仍可达。完成卡保留真实专家完成数，不重复满进度；浏览器HTTP/session夹具证据不代表真实鉴权、DB或模型链路（#5843，docs/evidence/interview-ui-5843/README.md）。

- 2026-10-23：步骤条完成态不能以空数组代替尚未加载的 canonical 状态；跨 stage 用当前访谈 layout 的身份隔离投影保留，初载未知与失败重试独立表示，新修订用返回状态立即清除下游完成。浏览器 HTTP 夹具必须放行 Next RSC 路由请求，否则硬导航会伪造缓存丢失（#5890，docs/evidence/interview-ui-5890）。

- 2026-10-28：跨步骤缓存必须共享 canonical source、metadata 与目录，不能只缓存完成图标；后台 GET 需统一报告身份/版本 guard，错误状态使用独立 key。dirty Markdown 与专家弹窗各自保存编辑基线，遇远端变化不得用最新 CAS 静默重放旧字段。可见轮询与 focus/online 刷新应只读且去重，身份切换销毁 scope（#5967，docs/evidence/interview-session-5967）。

- 2026-11-06：报告模型调用前两次 context 后即失败时，核对 professional report 的技能加载，而非直接调模型参数；生产镜像必须打包 starter-packs、显式配置读取根目录并在镜像构建中用真实摘要校验器读取报告技能。回答展示只过滤已识别的生成标题和前置声明，专家角色来自已保存专家字段，保留 canonical 原文及锚点（#6330，docs/evidence/interview-6330/README.md）。

- 2026-11-06：执行单个专家时只发送该专家的已确认experts/outline节选，共享intake/analysis保留；续写只取该expertId的可信answerSpans且校验文档/片段hash，不能把全部runs作为partial。访谈页同名重复可能是另一任务里生成的无锚点专家标题；只读投影去掉该外来分组及其发现，不能在同级普通标题处恢复，更不能改写canonical正文或报告证据身份。开头模拟声明按用户要求在记录页隐藏（#6337，docs/evidence/interview-expert-scope-6337/README.md）。

- 2026-12-14：用户研究 20 轮 9.3/10 升级（R5–R8）：新增 `apps/api/src/domain/interview/interview-research-quality.ts`，提供中英双语访谈提纲审计（引导性/双管/是非题比例/开场收尾检查）、专家面板多样性与模拟材料边界分析、逐字引用防串人/防编造 URL 核验及跨专家共识/分歧矩阵，并经 44 项单测与真实 `qwen3.8-max` E2E 验证（出处：`docs/testing/user-research-20-round-benchmark.md`）。
