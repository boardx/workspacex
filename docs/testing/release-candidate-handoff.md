# WorkspaceX 本轮发布候选交接与最终控制点（候选目标：`v0.3.24`）

> **交接日期**：`2026-12-15`  
> **当前状态**：**发布候选已整理就绪，待 Codex 独立复验与人类在最终控制点签核后执行合入与发布**（本轮未执行 `git commit`、`git push`、OSS 上传、安装或覆盖任何现有线上发布）。  
> **优先级顺序**：1) 独立 AIDT `v2.2.83` 同步及隔离预览复核（[aidt-v2.2.83-sync-handoff.md](./aidt-v2.2.83-sync-handoff.md)） → 2) 冻结升级切片复核（14 文件 SHA-256） → 3) 合并 `0.3.19` 工作树与 `0.3.22` 上游基线并构建/发布 `v0.3.24`。

---

## 一、`0.3.19` 工作树 vs `0.3.22` 上游基线差异核实

| 项目 | 本地工作树 | 上游 `origin/develop` |
|---|---|---|
| Commit SHA | `340b06c8e`（+ 86 项未提交变更） | `a5b32ed45`（领先 19 个提交 / 23 个变更文件） |
| 桌面/Core 版本号 | `0.3.19` | `0.3.22`（本机已安装 `/Applications/WorkspaceX.app` = `0.3.22`） |
| 独立 AIDT 同步源 | `/Users/shenyanbin/Documents/projects/aidt @ a6f8d9fe2dc6c5b7e6839994b596c8dd65c9365b`（`v2.2.83`，351 资产 4 组 SHA-256 全匹配） | 仍停留在 `v2.2.79`（缺 347 项教材资源） |

### 1.1 上游 `340b06c8e..a5b32ed45` 必须保留的 6 个已合入 PR
1. `#8336`（`0b071ded6`）：版本对齐 `v0.3.20`；
2. `#8337`（`c5b6666e3`）：`NODE_OPTIONS=--max-old-space-size=6144` + **macOS 打包后 `codesign --force --deep --sign -` + `codesign --verify --deep --strict` + `hdiutil create`**（防 Apple Silicon 报“已损坏”）；
3. `#8338`（`e9599431b` / `a1746ec81`）：Windows NSIS 260 字符 `.pnpm` MAX_PATH 修复 + 预编译 `@tauri-apps/cli@^2` + `Swatinem/rust-cache@v2` + Next.js 缓存；
4. `#8339`（`4ec5a569e` / `94bab3005`）：3D 会议相机视角与 HiDPI 修复（`v0.3.21`）；
5. `#8340`（`c83d4aed4`）：`publish-desktop-oss.yml` 切换 Aliyun OSS Global Accelerate（`oss2` 16 线程）+ 进度条修复；
6. `#8341` / `#8342`（`665cd39d8` / `7f98cdc89`）：8 模型本地清单（提示安装、永不打进安装包，`v0.3.22`）与云端模型最新官方 ID。

### 1.2 本地工作树与上游 `a5b32ed45` 的全部 8 个直接重叠文件（合并处置清单）

| 重叠文件 | 上游 `a5b32ed45` 内容 | 本地 `340b06c8e` 未提交内容 | 合并策略 |
|---|---|---|---|
| `.github/workflows/desktop-tauri.yml` | rust-cache、OOM 6144MB、Windows MAX_PATH 修复、prebuilt tauri-cli、macOS ad-hoc 签名门禁 | 新增 `cargo check crates/aidt-engine` 与 `node apps/desktop-tauri/scripts/stage-aidt-bundle.mjs` | **以上游为基线，叠加本地 `aidt-engine` 检查与 `stage-aidt-bundle.mjs`** |
| `apps/desktop-tauri/shell-ui/index.html` | `v0.3.22` 版本号、8 模型清单与进度条修复 | `BL-016` Tauri v2 `camelCase` IPC 参数（`expectedSha256` / `filePath`） | **保留上游 8 模型/进度条，合并本地 `camelCase` IPC 并升版本号至 `0.3.24`** |
| `apps/desktop-tauri/src-tauri/Cargo.toml` | `version = "0.3.22"` | `isolated-preview` feature + `[dev-dependencies] tauri { features = ["test"] }` | **保留两者，升至 `0.3.24`** |
| `apps/desktop-tauri/src-tauri/tauri.conf.json` | `version = "0.3.22"` | `bundle.resources` 映射 `aidt-studio` 与 `aidt-engine` | **保留两者，升至 `0.3.24`** |
| `apps/web/lib/desktop-update.ts` | `WORKSPACEX_CURRENT_VERSION = "0.3.22"` | 冻结升级切片 `BL-016`/`BL-017`/`BL-018`/`BL-020` 修复 | **采用本地冻结实现，仅将默认版本号升至 `0.3.24`** |
| `apps/web/next.config.mjs` | 上游构建配置 | AIDT 静态/代理路径适配 | **三方合并保留双方配置** |
| `apps/web/tests/ui/version-update-pill.test.tsx` | 旧版测试 | 冻结升级切片 `14/14` 回归 | **采用本地冻结测试** |
| `crates/workspacex-core/tests/policy_voice_multimodal_integration.rs` | 8 模型清单测试 | `BL-006` 策略越权护栏集成回归 | **三方合并保留双方用例** |

---

## 二、本轮变更清单与冻结来源哈希

### 2.1 四大并行工作包归属（全部完好保留，互不覆盖）
1. **Bucket A — AIDT `v2.2.83` 单一源码同步 + 编译期隔离预览**（最高优先，详单见 [aidt-v2.2.83-sync-handoff.md](./aidt-v2.2.83-sync-handoff.md)）：
   - 独立源：`a6f8d9fe2dc6c5b7e6839994b596c8dd65c9365b`（351 运行时资产总清单 SHA-256 `f6e3fde22ac9228e9d49830eae40df3a4ddd6c069ecbca9308ab88d2a2080f78`）；
   - 隔离预览构件（gitignored）：`apps/desktop-tauri/src-tauri/target/isolated-preview/WorkspaceX-AIDT2283-Preview.app`（`com.workspacex.local.aidt2283preview`，已随 `BL-027`–`BL-029` 重编纳入最新 `config.rs`/`gateway.rs`/`updater.rs`/`lib.rs`/`shell-ui/index.html`；权威最终签名后 Mach-O 哈希见同级 `WorkspaceX-AIDT2283-Preview.BUILD_IDENTITY.json`：`workspacex-desktop-tauri` `c3c45e61...`、`aidt-engine` `7eefa2ec...`、`aidt-pdf` `38b51295...`、`CodeResources` `1cdf0a3e...`，已过 `codesign --verify --deep --strict`；固化沙箱模板 `apps/desktop-tauri/scripts/isolated-preview.sb.tmpl` SHA-256 `3e7f1bba...`）。
2. **Bucket B — 升级切片冻结候选（`BL-016`–`BL-021` + `UPD-P2-01`，14 个文件已冻结）**：
   - `apps/desktop/src/desktop-updater.ts`: `7d210bb6dfc33cb1aec1c4b4d3ab6745ca0c096e2c1fb3408ac46d3647448a9f`
   - `apps/desktop/src/workspace-model-preload.ts`: `9225db60cbb2ea054acb0065df5f090357eb01ec7d772a9eb5431c10727b4aa4`
   - `apps/desktop/src/main.ts`: `38c9a93f3b071341a412ddea2ec2dd46f8287a2817664bdf5e4229d3b4c6e519`
   - `apps/desktop/test/desktop-updater.test.ts`: `c5b9dcbd062266111dd6b4831f44b590afc894732ef6bff3c07d5d473283ae81`
   - `apps/web/lib/desktop-update.ts`: `49ed9b623e7aa4f28e8f10ae9583a9a58db91980b93e1f5655dfda551eb295d7`
   - `apps/web/components/shell/version-update-pill.tsx`: `feffdeedfcf5e6254bcbd2358cdfe247c5393b9945db284b3f42ffc51c10a295`
   - `apps/web/tests/ui/version-update-pill.test.tsx`: `3bdbcc1f0d2c26d2a4f71a7de6138c435f8df01f32fa87e32d2c05f7c4dcfe31`
   - `apps/web/tests/ui/edition-banner.test.tsx`: `e3bba816ae3228b4007a161d87095ccd841807f0e767c51947204a44cf265ff7`
   - `crates/workspacex-core/src/updater.rs`: `508da0f6ee67c27ffa48f7a824fdf088fbe10b9b578fd01574ea62e8386f25a8`
   - `crates/workspacex-core/tests/auto_updater.rs`: `43b52a5b623ecb3e4bff1766091fd26c83dbafb42a8bc4b776d273bc7b0fde1f`
   - `crates/workspacex-core/tests/gateway_integration.rs`: `de038a0c008563329a41b0b9dffd6d60f23877996994731b256458f984cf820a`
   - `apps/desktop-tauri/shell-ui/index.html`: `4acc1f22622a7562c7bef0907a059b552061308ead2d83562ba4e2e4f300c0c5`
   - `apps/desktop-tauri/src-tauri/Cargo.toml`: `1f145dc3b162b24cc98130a5a58cf6ac6d15569dc0933d8b576f06d23c1b626f`
   - `apps/desktop-tauri/src-tauri/src/lib.rs`: `1def0dc4ee1accc11c6e59ab7ebaac3ccc15c8c27607715f3be628b9df5c4db5`
   - `apps/desktop-tauri/scripts/isolated-preview.sb.tmpl`: `3e7f1bbae5114ae924c7eb3ddba892af15ea4683693dfaa5f3a2ea3681d2bfd2`
   - `crates/workspacex-core/src/config.rs`: `64a576dc1c8c98526ed48222495e28520ecd6972456e5346dfac4405d58ccad8`
   - `crates/workspacex-core/src/gateway.rs`: `8411db09fed382fcb462d193707b62a7d275fae38bac670b7655c58cb1ffcd28`
3. **Bucket C — Codex 并行未提交切片（8 个文件，原样保护未触碰）**：
   - `apps/web/app/api/copilotkit/[[...slug]]/route.ts`、`apps/web/lib/chat-capability-router.ts`、`apps/web/lib/runtime-executor.ts`、`packages/local-runtime/src/unified-executor.ts`、`apps/web/lib/guest-mcp-turn.ts`、`apps/web/tests/local-runtime/{egress-regression,guest-mcp-turn}.test.ts`、`evidence/wsx-offline-validation-20261215.md`。
4. **Bucket D — 其余已自测工作树切片**：
   - `BL-002` 聊天公式安全渲染（`markdown-math.tsx`、`markdown-prose.tsx`，离线 6/6 + 7/7）；
   - `BL-006` Rust Core 策略越权边界收口（`runtime_v2.rs`、`gateway.rs`，70/70）；
   - `BL-011` 运行条终态修复（`use-run-trace*.ts`，5/5）；
   - 本地同步持久化/契约补充（`local-sync.controller.ts` 等，需按 Codex Round-2 报告单列审查，不混入首轮升级发布范围或单开 PR）。

---

## 三、实际发布渠道、构件、签名现状与回滚路径

### 3.1 实际发布渠道与目标构件（目标版本：`v0.3.24`）
- **唯一桌面发布渠道**：
  - OSS 目标：`oss://cn-boardx/workspacex/`（阿里云杭州，`acs:ram::1177216024653153:role/workspacex-desktop-oss-publish`，上游 `a5b32ed45` 已切换 Global Accelerate 16 线程）；
  - 对外 CDN：`https://files.workspacex.cn/workspacex/`；
  - 触发链：`.github/workflows/desktop-tauri.yml`（`workflow_dispatch`, `build_bundles=true`）→ `.github/workflows/publish-desktop-oss.yml`（`workflow_dispatch`, `version=0.3.24`）。
- **产出构件**：
  - macOS Apple Silicon：`WorkspaceX-0.3.24-arm64.dmg` + `WorkspaceX-0.3.24-arm64.dmg.sha256`（由 `WorkspaceX-Tauri-macOS-dmg` 产出）
  - Windows x64：`WorkspaceX-Setup-0.3.24-x64.exe` + `WorkspaceX-Setup-0.3.24-x64.exe.sha256`（由 `WorkspaceX-Tauri-Windows-exe` 产出）
  - 版本清单：`https://files.workspacex.cn/workspacex/latest.json`（建议在发布前补两项小加固：写入显式 `"arch": "arm64"/"x64"`，并在覆盖 `latest.json` 前归档 `oss://cn-boardx/workspacex/manifests/latest-<prev>.json`）。
- **绝对不覆盖的渠道**：
  - 独立 AIDT 渠道 `https://files.workspacex.cn/aidt/`（`oss://cn-boardx/aidt/`，保持 `v2.2.83` 原样）；
  - Web 线上生产（CN/US）走独立 Web 发布流水线，不经由桌面 OSS 渠道。
- **需要统一齐升的 7 处版本号（`0.3.22` → `0.3.24`）**：
  1. `apps/desktop-tauri/package.json`
  2. `apps/desktop-tauri/src-tauri/Cargo.toml`
  3. `apps/desktop-tauri/src-tauri/tauri.conf.json`
  4. `apps/desktop/package.json`
  5. `crates/workspacex-core/Cargo.toml`
  6. `apps/web/lib/desktop-update.ts`（`WORKSPACEX_CURRENT_VERSION`）
  7. `apps/desktop-tauri/shell-ui/index.html`（`#ver` 与 `currentVer`）

### 3.2 签名与公证现状（如实披露）
- **macOS**：上游 `desktop-tauri.yml` 当前仅执行 **ad-hoc 签名**（`codesign --force --deep --sign -` + `codesign --verify --deep --strict`），`tauri.conf.json` 中 `"signingIdentity": null`，**未配置 Apple Developer ID 签名与 Apple Notarization**。
  - 影响：通过浏览器下载的 `.dmg` 在全新 Mac 上可能触发 Gatekeeper 隔离提示；而应用内自更新脚本（`updater.rs`）已校验 `codesign --verify --deep --strict` 并在启动健康检查失败时自动回滚 `$BACKUP_APP`。
- **Windows**：`desktop-tauri.yml` 当前**未配置 Authenticode 代码签名证书**，NSIS `.exe` 在 Windows 上可能触发 SmartScreen 警告；自更新脚本已对齐 Tauri NSIS `/S` 参数与非零 `EXIT_CODE` 保留旧版。

### 3.3 回滚路径
1. **发布前强制备份**：覆盖 `latest.json` 前，先将线上现役 `https://files.workspacex.cn/workspacex/latest.json` 保存至 `oss://cn-boardx/workspacex/manifests/latest-0.3.22.json`（记录旧版 `.dmg`/`.exe` URL 与 SHA-256；历史安装包按带版本号文件名永久保留，不被覆盖）。
2. **分钟级止血回滚**：将备份 `latest-0.3.22.json` 覆盖写回 `oss://cn-boardx/workspacex/latest.json`（`Cache-Control: no-cache, no-store, must-revalidate`），验证 `curl -fsS "https://files.workspacex.cn/workspacex/latest.json?t=$(date +%s)"` 返回旧版本与有效 64 位 SHA-256，阻止未升级机器继续拉取新包。
3. **已升级终端回退边界**：客户端严格按 `latest > current` 判定更新，回滚 `latest.json` 仅阻止新增升级；已升级终端通过发布 `v0.3.25` 前向修复包，或下载保留在 OSS 的历史版本安装包手动重装回退（macOS 自更新脚本在启动崩溃时自动回滚 `$BACKUP_APP`）。

---

## 四、真实未测阻碍与已通过范围（严格区分）

### 已完成离线/沙箱/真实 IPC 证据（全部绿灯）
- AIDT `v2.2.83`：351 资产 4 组 SHA-256 全匹配、学院索引 `7/6/24/28/272`、`sandbox-exec` + 合成 `HOME` 隔离证明（5 负向全 exit `2`、`aidt-engine 2.2.83`、`/api/update/* 403`、缺失媒体 `404`、`aidt-pdf` 15.6 KB `%PDF-` 实渲染）。
- 升级切片冻结 14 文件：Web **23/23**、Electron **17/17 + `tsc`**、Rust Core **70/70**、真实 Tauri 2.13.0 (`tauri-macros 2.8.0`) IPC **5/5 + 5/5**（`install_launch_count == 0`）。

### 真实未测阻碍（发布前必须在控制点明确验收或显式豁免）
1. **Codex 统一基线独立复验尚未完成**：
   - AIDT `v2.2.83` 隔离预览与 49 项 E2E（[aidt-v2.2.83-sync-handoff.md](./aidt-v2.2.83-sync-handoff.md)）；
   - 升级切片冻结 14 文件（`BL-016`–`BL-021` + `UPD-P2-01`）。
2. **实机签名、真实下载、安装重启与回滚未测**：未连公网 `latest.json`、未在真实 Mac/Windows 机器跑 `.dmg` 自替换回滚与 NSIS `/S` 升级、未具备 Developer ID 公证与 Windows Authenticode 签名。
3. **AIDT 4 类外置原生侧车未随包内置**：`forma`、`sd-cli`、`sherpa-onnx-offline`+SenseVoice、内置 `ollama-runtime`（及 `python-runtime`/`aidt-kokoro`）当前标记 `present: false`，仅内置 `aidt-engine` + `aidt-pdf` + 351 教材资产；发版说明须明确“高级图片/3D/离线复转按需安装”，不得宣称离线开箱即用。
4. **既有单测与未修项边界**：`BL-005`（`chat-multimodal-pipeline.ts` T1/T2 OCR 来源证明）与 `BL-009` 其余 2 条旧单测（`project-aidt-chat`、`admin-mcp-catalog`）本轮未改动，需确认是否随后续轮次修复。

---

## 五、最终发布控制点（请人类与 Codex 按序审阅与放行）

| 控制点 | 责任方 | 审阅 / 放行内容 | 通过后动作 |
|---|---|---|---|
| **CP-1：冻结基线独立复验** | Codex | 按 [aidt-v2.2.83-sync-handoff.md](./aidt-v2.2.83-sync-handoff.md) 与上方 14 个冻结 SHA-256 独立复验 AIDT 同步 + `BL-016`–`BL-021` | 给出升级切片与 AIDT 离线复验通过结论 |
| **CP-2：合入范围与签名策略决策** | 人类 | 确认：1) 是否将 AIDT `v2.2.83` + 升级切片 + Codex 8 文件一起变基/合并到 `origin/develop @ a5b32ed45` 并统一升至 **`v0.3.24`**；2) 是否接受当前 ad-hoc macOS / 未签名 Windows 作为本轮测试发布（或先注入 Developer ID / Authenticode 密钥）；3) 是否顺手给 `publish-desktop-oss.yml` 加上 `arch` 字段与 `latest-<prev>.json` 自动备份 | 授权执行合并、升版本号与提交推送 |
| **CP-3：CI 产出实机构件** | GitHub Actions | 在合入后的分支手动触发 `desktop-tauri.yml`（`build_bundles=true`），产出 `WorkspaceX-Tauri-macOS-dmg` 与 `WorkspaceX-Tauri-Windows-exe`（含 `web-standalone` + `aidt-studio` 351 资源 + `aidt-engine` + `aidt-pdf`） | 拿到真实 `run_id` 与双端构件哈希 |
| **CP-4：实机安装与回归抽检（上传 OSS 前）** | 人类 / Codex | 从 `run_id` 下载双端实机构件，在授权测试机验证安装打开、AIDT 七步/教材加载、普通浏览器零升级提示、桌面升级检测与取消恢复 | 确认无启动/安装阻断 |
| **CP-5：正式发布与回滚快照** | 人类授权触发 | 先备份当前 `latest.json` → 手动触发 `publish-desktop-oss.yml`（`version=0.3.24`）→ 核验 `files.workspacex.cn/workspacex/{latest.json,*.dmg,*.exe,*.sha256}` 均为 HTTP 200 且摘要一致；独立 AIDT 渠道 `files.workspacex.cn/aidt/` 保持不变 | 完成 `v0.3.24` 正式发布 |
