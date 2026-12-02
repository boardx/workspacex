# #7270 原生 Chat 与七步状态确认

用户要求：AIDT 复用 Chat、默认步骤 Agent 可切换、七步状态由 LangGraph 持久化；明确结束时询问补充方式，直接结束提供确认按钮。沿用既有 worktree，基线 develop `06df87ff3`。实现决策与原始验收见 [计划](../../../docs/superpowers/plans/2026-12-02-aidt-native-chat.md)。

## 已验证的边界

- UI：原生消息、输入、附件、重试与 Agent picker；旧授权 guide 历史仅折叠阅读，不复制进通用消息表。切换其他 Agent 用同一线程的普通 Chat，切回后恢复图。
- 运行：真实已发布 Agent ID 和线程精确 Skill pin。原生工具从实际租约/run/snapshot/原始 human message 读取作用域，拒绝跨组织、伪造身份、过期租约、非官方 Agent、过期/伪造工具回执。
- 状态：七步部分结束保留缺项，明确按钮后关闭但不生成正式产物、不解锁下一步；推理建议与事实分离。实际版本更新后刷新工作区；正式生成前再次 GET 并核对版本。

## 证据说明

同目录日志是实际执行输出：PG 测试使用各自隔离数据库，结束后释放；Python 原生 guard 包括同步和异步实际图调用。`native-ui.log` 为 5 文件 122 项组件回归；`guide-pg.log` 为 13 项真实 PG 回归。另两项原生 Agent PG 用例与一项真实接收/租约/授权工具回调覆盖独立运行边界。

生产构建浏览器使用真正的 Next/API/PG、native session 与授权工具回调；模型协议 provider 为受控回环，不能作为供应商语义测试证据。加强后的两轮浏览器均 7/7、零跳过/失败/重试，分别 8m39s、8m58s；独立数据库和 native socket，详见 browser-results-summary.json。两轮均覆盖实际普通 Agent 发送/切回、第一步补齐后正式 CAS/确认与下一步解锁。exact SHA `6494901bb3d43c11daa3c9e43946bd651edaae15` 独立审查无发布阻塞。

后续 CI 检出 execute-run 网关 1402 行超过既有 1393 行棘轮；未放宽门限。将原有提示/目录/工具排除选择提取到 prepare-run-instruction-context，网关降至 1379 行。原生提示原始字节摘要与原有 AIDT/普通 Agent 分支均有精确回归；前端、图和工具执行语义不变。提取后原生执行与网关回归另留证，发布后的真实模型验收用于核对最终运行时。发布及供应商模型验收结果在 [issue #7270](https://github.com/boardx/workspacex/issues/7270) 追加。

第一次试跑因测试误用不存在的 Agent testid 失败，改为真实可访问按钮后七步通过。审查中修复了普通 Agent 被步骤 selector 锁住、排队运行错误依赖当前发布版本、恢复后父级材料版本过期、直接结束被重复询问方式，以及应用层直接 SQL 读取的问题。

没有修改 feature_list 状态；本环境 coordinator gateway 未配置，tick 失败不视为通过。
