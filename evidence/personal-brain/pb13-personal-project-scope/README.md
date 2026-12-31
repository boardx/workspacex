# PB13 选择本人授权的项目集合断网真机验收证据

- **关联需求与 Issue**：`M2 · P0 · PB13`（[Issue #8958](https://github.com/boardx/workspacex/issues/8958)）
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb13-personal-project-scope.mjs
  ```
- **实测退出码**：`0`
- **结构化原始报告**：`./report.json`

## 核验覆盖矩阵

1. **默认未选且需显式确认（`initialDefaultUnselectedAndNeedsConfirm = true`）**：新建本机项目在首次打开范围列表时均处于 `selected = false`、`needsAuthorizationConfirm = true`、`eligibleForRetrieval = false`。
2. **组织管理员无项目内容读权静默剔除（`adminWithoutContentRoleExcludedZeroOracle = true`，`D-18`）**：同组织其他成员创建的 `暗礁非授权工作坊`，即便调用方为组织 `admin`，因不在 `project_memberships` 中且 `authorizeProjectViewer` 判 `ADMIN_NOT_SUPERUSER`，在范围列表、计数与显式提交回执中均 `0` 暴露。
3. **跨组织硬隔离（`crossOrgProjectExcludedZeroOracle = true`，`I-PB-1`）**：同一自然人在 `orgBeta` 创建并全选的 `远山异组织项目`，切回 `orgAlpha` 后 `0` 出现、`0` 入列；冷重启后两组织各自独立保持所选集合，零串扰。
4. **逐项勾选与防存在性探测（`explicitSelectionDropsUnauthorizedIds = true`）**：`mode = "explicit"` 夹带无权工作坊、异组织项目与不存在项目 ID 时，仅本人可读项目落库生效，越权/不存在 ID 零落库、零回显。
5. **全选当前可读与新增项目再授权（`selectAllCurrentReadableWorks = true`、`newlyCreatedProjectAfterSelectAllRequiresReauth = true`）**：执行 `select_all_current_readable` 后全部当前可读活跃项目入列；其后新建的 `新芽增量项目` 仍保持 `selected = false`、`needsAuthorizationConfirm = true`，绝不自动入检索。
6. **关闭项目 AI 来源即时剔除（`disabledChatAiSourceExcludedFromRetrieval = true`）**：通过 `PUT /projects/:id/ai-settings` 关闭 `杉木战略工作坊` 的 `chat` 来源后，该项目立即从 `eligibleProjectIds` 移入 `excludedByAiSourceProjectIds`。
7. **冷重启保持与严格离线零外联（`persistedAcrossColdRestart = true`）**：完整关闭 NestJS + PGlite 冷重启后授权集合与未授权状态均保持一致；`sandbox-exec` 预检外联全阻断，`lsof` 非回环套接字为 `0`。
