# PB06 严格离线启动与缺件处理 — 验证证据（Closes #8896）

## 1. 交付与核验范围

按已签核的 `PB05` 决策（`D-PB-01 = Option A`、`D-PB-05 = Option A`），同时覆盖官网已发布的 **`v0.3.59` Tauri 2 + Rust `workspacex-core` 桌面栈** 与 **Electron + `packages/local-runtime` + `apps/api` 本地运行时栈（同步对齐至 `v0.3.59`）**：

1. **零外发与禁云端回退**：
   - 默认注入 `WORKSPACEX_STRICT_OFFLINE=1` 与 `COPILOTKIT_TELEMETRY_DISABLED=1`，阻断 CopilotKit `/api/copilotkit` 遥测、自动更新清单拉取（`files.workspacex.cn/workspacex/latest.json`）、模型在线拉取（`/_core/models/pull` / `pullModel`）及任何云端模型回退（BYOK / 托管云端 / AG-UI）。
   - `pnpm run lint:local-zero-egress` 静态扫描 53 个本地版源码文件，违规 **0** 处。
2. **断网首启免登录直达 `我的本地工作区`**：
   - Electron 本地栈通过受 `trustedLocalPage` 保护的一次性 `contextBridge` IPC 交接首启会话；`v0.3.59` `workspacex-core` 严格离线模式下由 `/_core/mode`（`strict_offline: true`）引导本地离线登录签发 `org-local-workspace`（`我的本地工作区`），保留对旧 `#wsx-local-session=` URL 片段的清理防护。
   - 修复无参 `GET /identity/me` 与 `GET /identity/local-org/runtime`：携带 Bearer 会话时按会话当前组织返回 HTTP `200`（不再出现空 `orgId` 导致的 `500`）。
3. **缺模型可操作引导与离线可读性**：
   - 缺本机聊天模型时不弹阻塞式系统框、不自动拉网、不回退云端，在聊天错误条与执行计划恢复卡均给出中文导入指引与一键按钮 `copilotkit-v2-open-local-models`（「打开本机模型管理 / 导入离线模型包」），同时已有对话文字、`/projects` 与 `/brain` 页面保持离线可读。
   - Apple Silicon 本机模型推荐面板将已安装的 `Qwen3.5 4B MLX`（`qwen3.5:4b-mlx`）正确识别为就绪推荐模型。

## 2. 真机 `sandbox-exec` 断网双态实测摘要

内核沙箱策略：`(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`（公网探测 `1.1.1.1`、`registry.ollama.ai`、`files.workspacex.cn` 均以 `EPERM` 阻断）。

| 栈与模式 | 证据文件 | 首启落点组织 | 外联尝试 / 非回环套接字 | 核心验证结果 |
|---|---|---|---|---|
| `v0.3.59` `workspacex-core` · `missing-weights` | `v0359-core-report.json` | `我的本地工作区` (`org-local-workspace`) | `0` | `/_core/health` 版本 `0.3.59`，`update/check` 零外发关闭，`models/pull` 403 `STRICT_OFFLINE_BLOCKED`，聊天返回 `LOCAL_CHAT_MODEL_UNAVAILABLE` +「导入离线模型包」，`/api/projects` 与 `/api/knowledge-graph/personal` 均 `200` |
| `v0.3.59` `workspacex-core` · `full-bundle` | `v0359-core-report.json` | `我的本地工作区` (`org-local-workspace`) | `0` | 本机 `qwen3.5:4b-mlx` 完全断网下流式回复 `"严格离线就绪"`（`RUN_FINISHED`） |
| Electron + `local-runtime` · `missing-weights` | `report.json` + `missing/*.png` | `我的本地工作区` | `0` | 冷启动 `58.8s` 自动登录 `/home`，无参 `/identity/me` 与 `/identity/local-org/runtime` 均 `200`，点击 `copilotkit-v2-open-local-models` 唤起本机模型管理，已有文字、`/projects`、`/brain` 离线可读 |
| Electron + `local-runtime` · `full-bundle` | `report.json` + `full/*.png` | `我的本地工作区` | `0` | 离线冷启动 + 热重启直达 `/home`，`Qwen3.5 4B MLX` 显示「当前使用中」，真实中文问答成功 |

## 3. 复现命令

```bash
pnpm run lint:local-zero-egress
cargo test --manifest-path crates/workspacex-core/Cargo.toml --test pb06_strict_offline --test isolated_mode_failclosed --test auto_updater --test local_workspace_api
cargo check --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml
pnpm --filter @repo/local-runtime test
pnpm --filter @repo/desktop test
pnpm --filter api exec vitest run --config vitest.identity-display-unit.config.ts tests/identity/pb06-parameterless-identity.test.ts
pnpm --filter web exec vitest run tests/session/pb06-desktop-handoff-and-missing-model.test.tsx tests/session/login-session-gate.test.tsx
node scripts/local-bundle/verify-pb06-v0359-core.mjs
node scripts/local-bundle/verify-pb06-strict-offline.mjs
```
