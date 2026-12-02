# AIDT 原生 Chat 与步骤收轮

对应直接交办 #7270；用户已明确要求自主实现、验证、合入并发布 devapp。沿用现有 worktree，开发基线为 develop 06df87ff3（同步读取 main）。

## 交付行为

七步卡片使用原生 Chat 的消息、输入、附件、重试和可切换 Agent。进入时默认选择按当前线程精确 Skill 版本发布的本步骤 Agent。切换其他 Agent 时沿用同一线程，走普通 Chat；切回后恢复步骤状态。旧 guide 对话经当次授权读取后显示为折叠历史，不复制私有原文到通用 Chat 历史。

学生明确要求结束本轮，图进入 choosing：推理补充或直接结束。直接结束无需模型，进入 review 并显示确认按钮；只有明确点击确认才关闭本轮。缺项与推理建议分别保存，未完成的本轮摘要不虚构正式成果或解锁下一步。可取消/继续修改；源版本、证据授权、并发版本和幂等回执继续有效。

## 接线选择

使用现有原生 Agent run 的授权工具回调执行现有 LangGraph，不在原生发送之前另调一次引导模型。原生 Chat 保留唯一消息历史、运行、租约和计费链路；状态图只保存状态和关联回执。工具的身份、输入、卡片和步骤来自持久 run / 原始 human message / 已授权 AIDT snapshot，不接受模型提供的 actor/project/entity。

现有共享 UI 的 conversationSurface 替换无法满足实际 Chat 复用；另建 parallel transport 会产生双历史/双答复；这两条不采用。

## 实现单元与验证

1. contracts/aidt-workshop/guide 与 API guide-round/save-workflow：持久收轮分支、补充建议与缺项分离。每步/恢复/幂等/并发/撤权单测；真实 PG 确认部分关闭不写产物。
2. Agent bootstrap：复用 ensureSystemAgent，按授权线程精确 Skill 版本创建真实发布的七步 Agent。默认 ID 由 entityThread 返回；实际 PG 验证七步、并发幂等、跨租户、非官方 Agent 拒绝和先判权后初始化。
3. standard-aidt-tool API + native Python 工具/guard：实际租约、原始输入与可信上下文绑定，拒绝模型 confirmRound/伪造或旧 ToolMessage，不为其他 Agent 强加步骤约束。PG callback 与 Python 原生 guard / factory 测试。
4. ProjectAidtChat/FieldGuide：原生 Chat 及 Agent 选择，guide 仅作为尾部状态与确认控件；保留获授权访谈操作、报告来源初始化及撤权清除。组件测试覆盖单一输入、真实 Host capture、选择恢复、历史和确认。
5. 生产构建浏览器：新 native-round lane，真实 API/PG/native session + 授权 callback，七步发送和部分收轮/确认/刷新；协议 provider 为受控回环，不作为真实模型证据。共享 devapp 发布后再做真实配置模型验收。
6. 最终 exact SHA 独立 review、相关类型/样式/契约生成校验、PR 全绿合入 develop。按项目发布通道构建五镜像并核对运行时回执与真实页面。

## 范围与事实边界

不改组织/项目权限模型，不从文本推断受访者授权、原话、现场发现、投票、真实测试结果或成效数据。UI 默认选择并不锁死 Agent。未改 feature_list 状态。coordinator gateway 在本环境未配置，tick 的失败不伪装为通过；进度与最终证据记录在 #7270 和本 PR。
