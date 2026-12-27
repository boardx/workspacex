# 第五轮 · 从工具绑定到组织检索

在本机隔离的 Next、Nest 和 PostgreSQL 环境用两个独立账号跑 Chromium，窗口 960 × 640。逐项执行同一脚本，改动前 15 项未通过，改动后 15 项通过。截图使用测试组织。工具绑定只填写和取消，未提交授权。未变更套餐或积分。

| 编号 | 操作与预期 | 复测 |
| --- | --- | --- |
| 1 | 组织后台输入无效能力类别，离开字段即提示格式错误 | 通过 |
| 2 | 工具标识只输入空格，失焦即报错 | 通过 |
| 3 | 输入长标识显示去除首尾空白后的长度和 255 字符上限 | 通过 |
| 4 | 选择拒绝时显示对工具使用的影响，关闭开关也给出说明 | 通过 |
| 5 | 表单底部可取消，收起后焦点回到绑定入口 | 通过 |
| 6 | 从绑定进入连接再切换到常驻授权，后退一次返回连接 | 通过 |
| 7 | 再后退回到绑定，先前填写的工具标识仍在 | 通过 |
| 8 | 平台后台组织检索框可按方向键进入结果 | 通过 |
| 9 | 在组织行用方向键、Home 或 End 移动，实测 End 到最后一行 | 通过 |
| 10 | 在结果按 Esc 回到检索框 | 通过 |
| 11 | 选中组织的网址与详情中的成员入口指向同一组织，关闭后恢复行焦点 | 通过 |
| 12 | 从详情复制组织 ID，核对剪贴板实际内容 | 通过 |
| 13 | 修改查询但还未提交时，禁止按旧条件刷新 | 通过 |
| 14 | 已提交查询按 Esc 清空，未提交编辑先回退到已提交值 | 通过 |
| 15 | 零匹配可一键显示所有组织并返回检索框 | 通过 |

![清空筛选后返回检索框](./organizations.png)

## 复跑

准备已登录的 org.state.json 和 platform.state.json，保存在仓库外。平台测试数据包括至少两个正式组织，其中只有一个名称匹配 Platform QA。使用中文界面和具备工具绑定权限的组织管理员。三个组件与国际化测试文件共 35 项通过，覆盖切换操作员后清除上一账号组织选择和迟到响应。

```sh
cd apps/web
ADMIN_URL=http://127.0.0.1:33895 ADMIN_SESSIONS=/path/to/test-sessions node evidence/admin-five/5/cross-admin.mjs
pnpm exec vitest run --no-file-parallelism tests/org-admin/organization-tools-screen.test.tsx tests/ui/platform-organizations-screen.test.tsx tests/ui/admin-nav-i18n.test.tsx
```
