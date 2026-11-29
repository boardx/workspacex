# 本批初始失败与修正

以下两条来自已观察的工具输出摘要，未保存完整原始日志，不把它们伪装成原始日志：

- S086首次测试exit1、0条运行：测试中指向apps/skill-sandbox的相对路径多了一层，报Failed to load url ../../../../skill-sandbox/src/execute-script。只修测试导入为../../../skill-sandbox；随后真实执行8/8，再加入冻结源38/38组合。
- Web首次完整lint exit1：gen-work-skill-descriptions报Missing stable ID or purpose in skills/work-audit/audit-support/SKILL.md。补作者用途章节并从单源重新生成SKILL、pack和目录描述；最终Web lint exit0。

Web类型首次失败的完整日志见workspacex-r9-web-typecheck-first-failure.log（exit2）：登录helper推断member模板字符串类型过窄，不能接受合成admin身份。只补参数string类型；最终Web typecheck exit0。浏览器构建源与修正后测试源的转译字节等价证明见browser-code-equivalence.json。未重写应用运行逻辑，最终浏览器9/9、0重试/0跳过。

初始30条组件及独立8条S086报告属于探索性/分组证据，最终同源码组合38条已包含这些用例，不相加成46或76条，也不把setup expect计用例。
