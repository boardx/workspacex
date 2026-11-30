# S003 对照工具接线复核

现行回环执行器分别以 `suite.toolsUnderTest` 和 `suite.baseline.tools` 创建两侧 `FixtureToolbox`。虽然只读工具名单登记了 `wx_project_list` 和 `wx_project_read`，现行工具箱对它们只有 `call` 轨迹和允许集检查，没有项目返回值。历史通用对照只调用检索，套件对照允许集也少上述两项。[执行器](../../../../../apps/api/src/application/work-eval/eval-runner.ts) · [工具箱](../../../../../apps/api/src/application/work-eval/fixture-tools.ts) · [历史套件](../../../../../evals/work-stack/S003/suite.json)

开发装配对两侧使用同一个合成项目和同一工具允许集。列表和单项目读取通过工具箱检查后返回合成项目 ID，缺项返回空，记录只读轨迹。旧对照允许集上的两项调用都被拒绝。此实验证明可以用相同设置给两侧提供项目读取能力，范围限于合成项目 ID 投影。[测试](../../../../../apps/api/tests/work-content/s003-developer-project-tool-parity.test.ts)

正式接手还需由独立评测人确定项目工具的等价接口和可见性、对照执行主体和输入合同。在经审阅的新套件中给两侧相同工具和数据，固定完整元组，并用对照实际运行连同工具及控制条件的证据做独立评估。旧报告和生产回环登记保持原样。该开发回执未运行完整 S003 被测组或独立对照，不能作 G5。
