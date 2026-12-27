# 第 4 轮 · 组织首页配置与平台运营设置

关联 #8762。2026-12-28 使用独立本地环境和两个管理员账号，通过 Chromium 操作组织首页配置、上报设置与运营状态。组织首页临时标题通过真实 API 写入，重新打开页面后核对，再恢复原值并重新读取。测试未写入生产数据。

| 项 | 走查问题 | 修复后验收 |
|---|---|---|
| 1 | 必填标题为空时切到布局页，无法看出保存受阻原因 | 提示外观错误数，点击后回到外观并聚焦第一个错误字段 |
| 2 | 预览页按 Ctrl+S 无法保存，浏览器会接管快捷键 | 预览和编辑共用保存逻辑，测试标题写入后重载可见 |
| 3 | 主题已是默认值时仍提供可点击的恢复操作 | 默认值下禁用，修改主色后可恢复，恢复后再次禁用 |
| 4 | 推荐候选多时需逐个辨认 | Skill 名称、数字人名称和角色可检索，支持全角输入、显示匹配数量、无结果清空 |
| 5 | 长列表撑开整页，原候选按钮仅约 24 像素高 | 测试 45 条候选在限定区域内滚动，点击区域高度至少 36 像素 |
| 6 | 打开选择器后焦点留在添加按钮，Esc 无法退出 | 焦点进入搜索框，Esc 先清空再收起并返回触发按钮 |
| 7 | 键盘用户需多次 Tab 定位具体候选 | 向下键定位可选项，Enter 选取唯一可用结果，输入法确认不会误选或保存整页 |
| 8 | 已选推荐项需要删除重选才能调整顺序 | 数字人和 Skill 支持上下移动，首尾禁用越界动作，重排保留备注 |
| 9 | 未配置上报地址时，已启用数量看起来像正在发送 | 显示已选信号数量，未开启时弱化标记，实际发送状态独立展示 |
| 10 | 粘贴多行告警邮箱后原单行框会合并行 | 支持分行和中英文逗号、分号混用 |
| 11 | 重复地址会重复提交，大小写或分隔符变化也触发保存 | 统一邮箱格式后去重并显示数量，纯格式变动不触发写入 |
| 12 | 错误提示无法区分无效地址和数量超限，焦点留在保存按钮 | 聚焦输入框，指出错误地址或超出 10 位收件人的限制，仅输入分隔符也无法关闭告警 |
| 13 | 改动收件人后需整页刷新才能恢复 | 撤销更改回填服务端已保存列表，焦点回到输入框 |
| 14 | 清空后保存即关闭了所有异常及恢复邮件 | 二次确认说明移除人数和影响，取消无写入，确认后只提交一次空数组 |
| 15 | 读取和保存失败共用错误文案，重试操作不明确 | 保存失败保留原输入，重试保存按原内容重发并更新回执 |

![调序与检索](recommendations.png)
![关闭告警确认](confirm.png)

## 验证范围

- 本机 960×640 实测功能路径，390×844 复测推荐条目不引起主区域横向溢出。浏览器脚本读取真实的首页配置、上报设置与运营告警设置。测试组织没有已启用的 Skill，长列表用 Playwright 拦截目录读取并注入 45 条可选和 1 条已停用记录。数字人按角色查找、调序和中英切换由组件测试覆盖。
- 本机未配置探活地址，先确认收件人输入框禁用，再拦截服务告警设置接口模拟可配置、保存失败、重试及关闭。无真实外发邮件，未改变实际告警名单。
- 六个测试文件共 100 项通过，相关 TypeScript 文件 ESLint 零警告。复跑使用隔离环境，登录会话文件为本机测试生成的 org.state.json、platform.state.json，均不入库。只在使用临时数据库时设 ADMIN_DISPOSABLE=1，未设时跳过真实标题写入。脚本需要中文界面、默认首页主题和未配置探活及上报地址的管理员环境。

```sh
cd apps/web
ADMIN_URL=http://127.0.0.1:33895 ADMIN_SESSIONS=/path/to/test-sessions ADMIN_DISPOSABLE=1 node evidence/admin-five/4/settings.mjs
pnpm exec vitest run --no-file-parallelism tests/ui/{home-config-admin-v2,org-home-config-i18n,service-alert-settings,telemetry-settings-screen,telemetry-settings-i18n,ops-status-screen}.test.tsx
pnpm exec eslint --max-warnings 0 components/admin/{service-alert-settings,telemetry-settings-screen}.tsx components/org-admin/home-config-{recommend-sections,screen,theme-section}.tsx lib/i18n/namespaces/{org-home-config,service-alerts,telemetry-settings}.ts tests/ui/{service-alert-settings,org-home-config-i18n}.test.tsx
```
