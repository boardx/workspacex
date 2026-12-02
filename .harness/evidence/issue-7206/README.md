# AIDT 七步对话验收：发布前记录

对应 [issue #7206](https://github.com/boardx/workspacex/issues/7206)。本记录只说明发布前证据；最终发布 SHA、共享 devapp 复验和交付状态见该 issue 的交付评论。

## 覆盖与边界

隔离浏览器保留生产 Next 构建、真实 API、PostgreSQL、文件和版本写入，模型为协议回环。前置历史资料使用隔离夹具，核验中的对话、确认与持久化走实际 UI/API。不能用此车道证明真实供应商的语义理解。

| 运行 | 通过 | 跳过/失败/重试后通过 |
| --- | ---: | --- |
| 第一轮 | 25 | 0 / 0 / 0 |
| 第二轮 | 25 | 0 / 0 / 0 |
| 第五、六步补充后的追加回归 | 25 | 0 / 0 / 0 |

机器统计见 [browser-results-summary.json](browser-results-summary.json)。首次构建超过 600 秒、零用例执行，以及一次因继续修复而取消的构建，均未计入轮数。随后使用车道已有的启动超时配置 `FULLSTACK_E2E_SERVER_TIMEOUT_MS=1200000`，未跳过生产构建、类型或样式检查。

三轮使用同一命令，每轮创建独立数据库和对象存储，输出目录分别为 `/tmp/ws7206-round1`、`/tmp/ws7206-round2`、`/tmp/ws7206-final`：

```sh
FULLSTACK_E2E_SERVER_TIMEOUT_MS=1200000 NEXT_PUBLIC_ENABLE_AIDT=1 ENABLE_AIDT_MODULE=1 NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT=1 ENABLE_PROJECT_MEMBER_CHAT=1 AIDT_E2E_OUTPUT_DIR=/tmp/ws7206-final pnpm exec tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test --config playwright.aidt-native.config.ts --project=seeded --workers=1
```

追加回归覆盖七步字段恢复与持久化、第五步输入确认验证问题、第六步输入确认测试材料与生成记录、第七步输入生成报告、390px 输入/发送控件不遮挡、无成果时不显示右栏、有成果时只读及手机切换、权限与多实体隔离。

## 发现并修复

- 修改前置信息后清除失效的依赖草稿，保留无关草稿。
- 解释与实际保存一致；不把下一阶段任务当本步必填，始终给出服务端当前问题。
- HMW 可明确沿用唯一已确认画像的字段建议；缺失、多来源或归档时不自动推断。
- 已结束发散活动向模型提供已有点子准确选项，保留开放阶段自由输入与原生阶段约束。
- 第四步正式保存前先读取引导缺项，给出问题和回到对话的入口。
- 第五步补齐原生制作门控所需信息，通过对话明确确认当前版本的验证问题。
- 第六步通过对话准备并确认任务、问题和观察计划，绑定实际原型版本；不伪造测试反馈。改变计划后须重新确认材料。
- 各步支持明确的输入确认生成；扩展问题保留分区；移动端计时器移出输入区域。

S6 同轮修改计划并提交反馈的校验、扩展问题分区提示和当前问题显示的最后补充晚于追加浏览器构建，另有最新单元回归：API 129/129，前端 47/47。发布后仍需真实浏览器复验，不将上述回环绿灯等同最终线上结论。

```sh
pnpm --filter @repo/api exec vitest run --config vitest.aidt-stage-unit.config.ts
cd apps/web
./node_modules/.bin/vitest run tests/aidt-guide-test-materials.test.ts tests/aidt-guide-verification.test.ts tests/aidt-guide-confirmation.test.ts tests/aidt-guide-artifact.test.ts tests/ui/aidt-field-guide.test.tsx tests/ui/aidt-brainstorm-completion.test.tsx
```

## 移动端样式证据

真实 Chrome 600px 视口复现：收起计时器与输入框、发送按钮相交。390px 车道截图如下；新断言核验矩形不相交，包含查看产物后返回对话的路径。

| 修复前 | 修复后 |
| --- | --- |
| ![计时器遮挡输入](mobile-before.png) | ![计时器进入底部工具区](mobile-after.png) |

## 真实共享 devapp 基线

使用新建的独立合成验收项目 `prj-866dbbe1-98a1-4fd0-8257-2cd41f00b5a6`，未修改用户原有卡片。已逐步走完问题、访谈、意外发现/画像/HMW、发散与图文描述单、实际图片版本原型、测试计划/证据缺口/返回决定、六章报告。改变返回步骤会清除旧理由；回退链接带回真实原问题、理由和行动。报告追加反思保留原文，刷新后可读。

基线实际保存版本为 1→8、2→12、3→20、4→18、5→9、6→13；报告 `confirmedAtRevision=13`，引用六个阶段。对话明确这些是软件验收合成资料，尚未真实访谈或现场测试，不作为用户研究结论。该基线仍运行旧共享版本；新对话桥接与最终发布后链路需要另行复验并记录在 issue。

## 首次发布后的真实模型补充

PR #7212 全绿合入 `4b875211e4ac9604b09555038ffe53f9f523929b`，发布 run `46747880556` 全部成功，tag `46747880556-1`。第二轮独立项目为 `prj-7049c1d0-b262-49df-b47f-fc365b446680`。已实际验证扩展提纲3道主要/4道扩展分栏、第五步输入确认验证问题后刷新保留、第六步输入确认测试材料并绑定实际原型版本（第5步V9、真实Design/版本ID）。这些验证使用正常页面和真实配置模型，不是隔离回环结果。

第六步多信息反思暴露两项额外缺陷，补充回归后修复：同轮选择证据不足时，随后不适用的测试后看法不再使整个回答422回滚；原话保留并明确说明判断字段未保存。更改返回步骤后，模型复制的旧理由不再悄悄恢复，须重新说明；同轮明确新理由仍可保存。API最新132/132、类型检查通过。两次复杂修改语句返回503，尚无原始模型响应，不能断言是供应商故障；补充提示省略未提供的依赖答案，不使用空字符串清除。最终发布及原句复验仍由issue交付评论记录，不将本节当作已完成结论。
