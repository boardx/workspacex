# AIDT v2.2.83 单一源码同步与隔离预览构件 — Codex 独立验收交接文档

> **严格证据声明**：本文档所有状态均按 Codex 任务书第 13.1 节分类（`PASS` / `FAIL` / `BLOCKED` / `NOT TESTED` / `MOCK` / `STATIC`）。开发侧离线编译、单测、内核沙箱回环校验**绝不等于**完整真机/真实模型/跨平台端到端验收通过；缺失外置运行时/模型的功能已逐项标明为 `BLOCKED` 或 `NOT TESTED`。

---

## 一、15 项交接清单（对应 Codex 任务书 §13.2）

### 1. 开发基线与候选构件标识
- **WorkspaceX 工作树基线**：`develop @ 340b06c8e`（`0.3.19`，含未提交改动；落后 `origin/develop @ a5b32ed45` 19 提交，未合并/未提交/未推送/未发布）。
- **可识别隔离预览构件**：
  - 路径：`apps/desktop-tauri/src-tauri/target/isolated-preview/WorkspaceX-AIDT2283-Preview.app`（位于 `.gitignore` 忽略目录）
  - `buildId`：`0.3.19-aidt2283-preview-340b06c8e`
  - **编译期 Tauri Identifier**：`com.workspacex.local.aidt2283preview`（`apps/desktop-tauri/src-tauri/preview-config/tauri.conf.json` + `--features isolated-preview`，已通过 `tauri::generate_context!("preview-config/tauri.conf.json")` 单测与二进制 `strings`/`--verify-isolation-only` 双重验证；生产 `tauri.conf.json` 保持 `com.workspacex.local` 不变）
  - **Fail-Closed 隔离启动保护**：未配置 `WORKSPACEX_ISOLATED_PROFILE_DIR` 或路径为相对路径/根路径/重叠受保护用户目录时，在创建任何目录、Tokio、Gateway 或 WebView 前直接以退出码 `2` 拒绝启动；WebView 以 `.incognito(true)` + `.data_directory(iso.webview_dir)` 创建。
  - **二进制指纹（`Contents/Resources/BUILD_IDENTITY.json`）**：
    - `workspacex-desktop-tauri`：`27,220,816 B` · SHA-256 `3ec337493aba92a2e3457b274cddb4a3666afd69bb368594d19250322e76e123`
    - `aidt-engine`（release）：`6,710,976 B` · SHA-256 `87584d5fe2fb02cc9da8a0f30bf0287b94f7a1b89eee1e382372d9b89f8d2728`
    - `aidt-pdf`（单源码 `swiftc -O`）：`126,184 B` · SHA-256 `901c17a4d78e7b992cc026eb13861897e1d4f362b667cca9a80ef1ade48e2f1e`
    - 签名：`codesign --verify --strict` 通过（ad-hoc）。

### 2. 独立 AIDT v2.2.83 上游权威基线（已独立复核）
- 仓库：`/Users/shenyanbin/Documents/projects/aidt`
- Branch：`main` · Tag：`v2.2.83` · Full SHA：`a6f8d9fe2dc6c5b7e6839994b596c8dd65c9365b`
- 共同历史基线：`v2.2.79`（`85ef8c04902872fc3107d6c196f913ac7588d80d`）
- 复核 Git Tree ID：
  - Root: `6577eb55f9aa9ce767bd4370912c7c7c7063e366`
  - `web`: `029f3f64a43c7a7ede434c4a7cad5153f9d2179d`
  - `rust-server/src`: `03245e5c4a56200c0fd5ffdd4d1699b46c9199f6`（`rust-server` 目录树：`7751fc5341310fbfd2a407c597b68bb372e1a11f`）
  - `public`: `83f7b5552d886068d03d58c54990093ab4381d0f`
  - `macos`: `4daa61658a6a634a6d07b7a5089fb99832172c0a`
  - `windows`: `eae72739e6cb48b07561a96c91ef474e1f3809e4`
- 版本边界声明：本机已安装 `/Applications/AIDT.app` 为 `2.2.82 (Build 69)`、`/Applications/WorkspaceX.app` 为 `0.3.22`，均**未触碰**且不作为 `v2.2.83` 构件替代证据。

### 3. 新增、修改与保留文件清单（AIDT 同步与隔离范围）
- **新增**：
  - `apps/aidt-studio/public/` 下补齐 347 份教学静态资源（共 351/351）
  - `apps/aidt-studio/docs-guide/`（`AIDT-10-Min-Quickstart.md`、`AIDT-User-Guide.html`、`AIDT-User-Guide.pdf` + 12 张 `guide-assets/*.png`）
  - `crates/aidt-engine/native/scripts/{image-engine/sd15_lcm_server.py,image-engine/README.md,voice/minicpm_o_server.py,voice/README.md}`
  - `apps/desktop-tauri/src-tauri/preview-config/tauri.conf.json`
  - `apps/desktop-tauri/src-tauri/resources/{aidt-studio,aidt-engine}/.gitkeep`
  - `apps/desktop-tauri/scripts/{stage-aidt-bundle.mjs,assemble-isolated-macos-preview.mjs}`
  - `docs/testing/{workspacex-qa-backlog.md,aidt-v2.2.83-sync-handoff.md}`
- **修改**：
  - `apps/aidt-studio/{package.json,vite.config.ts,UPSTREAM_SYNC.json,web/{academy.ts,activity.ts,index.html,main.ts,templates.ts,voice.ts,runtimeConfig.ts}}`
  - `crates/aidt-engine/{Cargo.toml,src/{main.rs,image.rs,cloud_tts.rs,voice.rs,pdf.rs}}`
  - `crates/workspacex-core/src/{gateway.rs,supervisor.rs,voice.rs}`
  - `apps/desktop-tauri/src-tauri/{Cargo.toml,build.rs,src/lib.rs,tauri.conf.json,.gitignore}`、`apps/desktop-tauri/shell-ui/index.html`
  - `apps/web/next.config.mjs`、`.github/workflows/desktop-tauri.yml`、`scripts/sync-aidt-upstream.sh`
- **完整保留未动**：
  - `apps/web/public/aidt/academy/`（旧学院 46 文件未删未改）
  - 升级提示切片与 Rust Core 策略切片改动
  - Codex 并行 8 个文件（`copilotkit/route.ts`、`chat-capability-router.ts`、`runtime-executor.ts`、`unified-executor.ts`、`guest-mcp-turn.ts`、`egress-regression.test.ts`、`guest-mcp-turn.test.ts`、`evidence/wsx-offline-validation-20261215.md`）
  - `--no-checkout` 工作树 `/Users/shenyanbin/.codex/worktrees/aidt-studio-2283/workspacex` 与 24 条 stash。

### 4. 尚未合并的并行变更说明
- 本工作树基于 `340b06c8e`（`0.3.19`），落后 `origin/develop @ a5b32ed45`（`0.3.22`）19 个提交；且 Codex 在 `340b06c8e` 上维护的 8 个未提交路由/隐私修复文件（修复了 `a5b32ed45` 上 32/61 项模拟回归）尚未合并。合入前需做三方集成审查与版本号齐升，避免回退路由修复或降级 `0.3.22`。

### 5. Web 与 Rust 差异及保留理由（由 `scripts/sync-aidt-upstream.sh` 只读核验通过）
- **Web（44 文件中 38 个字节一致，6 个受保护宿主适配差异）**：
  - `academy.ts`、`activity.ts`、`voice.ts`、`templates.ts`、`index.html`：统一通过 `resolveApiUrl` / `resolveMediaUrl` 与 `./assets/` 解析双入口路径。
  - `main.ts`：双入口 API/媒体/封面/3D/Sand3D 解析 + 内嵌模式禁用独立自更新检查 + `?view=workshop|academy|models` 与同源 `postMessage` (`workspacex:aidt:navigate`) 导航桥接；已回退此前基于 `0.3.13` 观察添加的 `stepHasProgress`，确保业务行为 100% 对齐 `v2.2.83`。
  - monorepo 专属桥接：`runtimeConfig.ts`、`vite-env.d.ts`。
- **Rust（11 个核心源文件中 6 个字节一致，5 个受保护内嵌适配差异）**：
  - `Cargo.toml`：包/二进制名 `aidt-engine`，版本 `2.2.83`。
  - `main.rs`：`AIDT_EMBEDDED_MODE=1` 下 `/api/update/check` 返回 `managedByHost: true, hasUpdate: false`，`/api/update/{download,install,web-sync}` 返回 `403`（禁绝覆盖 `WorkspaceX.app`）；平铺静态目录回退（打包 PDF 导出读本地图片）。
  - `image.rs`：`AIDT_DATA_DIR` 下隔离 venv/python、`exe_dir` 发现 `image-engine/sd15_lcm_server.py`、`AIDT_ISOLATED_MODE=1` 禁扫宿主 `~/Library/Application Support/AIDT`。
  - `cloud_tts.rs`：`AIDT_DATA_DIR` 下隔离 `dashscope.env`。
  - `voice.rs`：`AIDT_MODELS_DIR` / `exe_dir` 发现 `stt-runtime` 与 `voice/minicpm_o_server.py`。
  - `pdf.rs`：`exe_dir/runtime/aidt-pdf` 发现。
  - 原生源码 `PDFExporter.swift`、`aidt_kokoro.c` 与辅助脚本 `sd15_lcm_server.py`、`minicpm_o_server.py` 共 6 项均与上游字节一致。

### 6. 351 项运行时静态资源清单与 SHA-256（已独立复核 100% 匹配）
| 分组 | 文件数 | 实测 SHA-256（`apps/aidt-studio/public/`） | 对照 Codex 任务书基线 |
|---|---:|---|---|
| 全部运行时资源 | 351/351 | `f6e3fde22ac9228e9d49830eae40df3a4ddd6c069ecbca9308ab88d2a2080f78` | 一致 |
| `academy-audio/` | 272/272 | `8509da5eabb45ce3802ff27083ce49d2cbfdf5676f2e6d85adb83f5ab7a6f07a` | 一致 |
| `assets/audio/` | 70/70 | `d1419d1340adec2107ab51c47fb5e208633b7e217e77f6a711111b1b4f9a7a30` | 一致 |
| `assets/samples/` | 4/4 | `d45247dc6a232d9b96d703a8eab9d128155473f67a38353111fa2844b9183332` | 一致 |
| Logo / 图标 | 5/5 | 已含在 `ALL_351` 清单内（含 `logo-icon.ico`） | 一致 |

### 7. 学院内容索引、用户指南与旧版学院盘点
- **学院内容索引（`tsx` 实时解析 `apps/aidt-studio/web/academy*`）**：**7** 历史节点、**6** 思维模式、**24** 概念（按 6 阶段分布 `4+5+4+4+4+3`，0 重复 ID）、**4** 基础微视频（16 幕）+ **24** 概念微视频（120 幕）= **28** 微视频（136 幕）、**272/272** 双语 `.m4a`（136/136 完整配对，0 缺失、0 零字节）。
- **用户指南（`apps/aidt-studio/docs-guide/`，与 351 运行时资源分列）**：
  - 已同步离线文件（15 个）：`AIDT-10-Min-Quickstart.md`（`dd96ed6d…`）、`AIDT-User-Guide.html`（`91ead17b…`，8/8 相对图片链接本地可解析）、`AIDT-User-Guide.pdf`（5.73 MB，`c9ccee10…`）与 12 张 `guide-assets/*.png`。
  - 未入仓库大文件（1 个）：`AIDT-User-Guide-Video.mp4`（44.34 MB，`f89e0f4303b553a08f0e4a8daed9018c75bcdbde42af3d59951bc36794e0617e`）。
  - **版本漂移诚实说明**：独立 AIDT 上游 `docs/` 原稿停留在 Dec 3–4（`v2.2.3`，仍写 Kokoro TTS / 四格故事板，未涵盖 v2.2.83 的 Qwen3-TTS / 24 概念学院 / 缩放控件），且独立版 `web/` 与 `rust-server/` 本身未提供 `/docs` UI 路由；如需在 WorkspaceX 内提供用户指南入口并更新至 `v2.2.83` 文案，需单独排期。
- **旧版学院 `apps/web/public/aidt/academy/`**：完整保留 46 文件（6 代码 + 40 音频），`apps/web/` 源码 0 活跃引用（入口已指向 `/aidt/studio?view=academy`）；旧 10 工具 → 新 24 概念映射与退役项 `vid-proto` 已登记。

### 8–10. 启动方式与路径配置
- **独立模式构建**：`pnpm --filter @workspacex/aidt-studio run build:standalone`（输出至 `apps/aidt-studio/dist-standalone/`，根路径 `/`、API `/api`）。
- **内嵌模式构建与暂存**：`node apps/desktop-tauri/scripts/stage-aidt-bundle.mjs --offline`（输出 `VITE_AIDT_ENTRY_MODE=embedded`、`VITE_AIDT_API_BASE=/_aidt/api`、351 资源 + `aidt-engine` release + `aidt-pdf` + 辅助脚本 + `aidt-bundle-manifest.json`）。
- **隔离预览构建**：`node apps/desktop-tauri/scripts/assemble-isolated-macos-preview.mjs --skip-stage`（使用 `--features isolated-preview` + `preview-config/tauri.conf.json`）。
- **强制隔离运行边界**：必须配置 `WORKSPACEX_ISOLATED_PROFILE_DIR=<tmp>` 并在内核沙箱 + 合成 `HOME` 下运行；禁止以真实 `$HOME` 或受保护用户目录启动。
- **API / 媒体 / Engine 配置**：`apps/aidt-studio/web/runtimeConfig.ts`（`/_aidt/api` 与 `.` 相对路径，0 默认外网媒体请求）、`apps/web/next.config.mjs`（`/_aidt/*` 转发）、`crates/workspacex-core/src/gateway.rs`（`/_aidt` 308 跳转 + 静态目录 + 缺失媒体扩展名 404 + `/_aidt/api/*` 代理）。

### 11. 可复现离线/沙箱校验命令与结果
| 校验项 | 证据分级 | 命令 | 结果 |
|---|---|---|---|
| 只读上游同步与 351 资产 SHA-256 | `STATIC` | `scripts/sync-aidt-upstream.sh` | `PASS`（38 Web + 351 public + 6 Rust + 6 native 一致；4 个 SHA-256 全匹配） |
| 双入口构建 | `STATIC` | `pnpm --filter @workspacex/aidt-studio run build:standalone && build:embedded` | `PASS`（`dist-standalone` `/assets/`，`dist` `./assets/` + `/_aidt/api`） |
| Tauri 隔离单测（双编译模式） | `STATIC`/`MOCK` | `cargo test --offline --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml --lib`（默认 & `--features isolated-preview`） | `PASS`（4/4 + 4/4，验证 `com.workspacex.local` vs `com.workspacex.local.aidt2283preview`） |
| Seatbelt 内核沙箱 + 合成 HOME 拒绝与回环验证 | `MOCK` / 本机回环 | `sandbox-exec`（禁写非 `/tmp`、禁读真实 `~/.workspacex`/`~/.aidt`/`~/.ollama`/`~/Library/...`、禁非环回外网）+ 合成 `HOME` 测 5 组负向拒绝（均 exit 2）、`--verify-isolation-only`、`aidt-engine` 2.2.83、`/api/update/*` 403、缺失媒体 404、合成工作坊写入、`aidt-pdf` 15,654 B `%PDF-` 实渲染 | `PASS`（0 残留进程，**未启动 GUI 窗口**） |
| `workspacex-core` 全量 Rust 离线套件 | `MOCK` / 本机回环 | `cargo test --offline --manifest-path crates/workspacex-core/Cargo.toml` | `PASS`（69/69） |
| `AidtStudioFrame` 组件单测 | `MOCK` | `vitest run tests/ui/aidt-studio-frame.test.tsx` | `PASS`（4/4） |

### 12–14. 多端状态、缺失组件/未完成项与回滚
- **Mac 隔离预览**：二进制与 `.app` 组装签名完成、内核沙箱回环与 `aidt-pdf` 实渲染通过；**GUI 窗口实测与真实模型七步 E2E 为 `NOT TESTED`**。
- **Windows**：`BLOCKED`（无 Windows 宿主机；未测 WebView2 / NSIS / Edge PDF）。
- **浏览器**：`NOT TESTED`（本次隔离预览未内置 `web-standalone`，避免干扰 Codex 在 `apps/web` 的并行改动）。
- **明确缺失的外置原生侧车（未入 git，manifest 均标 `present: false`）**：
  1. `forma`（第 5 步 3D CAD）
  2. `sd-cli` / `sdcpp-runtime`（FLUX.2 Klein 4B 本地生图）
  3. `sherpa-onnx-offline` + `libonnxruntime.dylib` + `sensevoice`（本地离线 STT）
  4. 内置 `ollama-runtime`（宿主有 `/usr/local/bin/ollama` 时可探测，沙箱隔离下未连宿主模型）与可选 `python-runtime` / `aidt-kokoro`
  5. 独立原生应用壳（`AIDTApp.swift`、`windows/aidt-installer.iss` 等）未迁入 monorepo。
- **49 项核心验收用例状态汇总（任务书 §12）**：
  - `SYNC-01..08`：源码与 351 资源静态/哈希核对 `STATIC PASS`（音频解码播放实机听测 `NOT TESTED`）
  - `SYNC-09`：指南文件已同步与链接静态核对 `STATIC`（上游内容仍为 `v2.2.3` 且无应用内入口）
  - `ENTRY-01..10`：仅 `ENTRY-09`（缺失媒体 404 非 HTML）在沙箱回环通过；其余跨端/GUI 入口 `NOT TESTED` / `BLOCKED`
  - `AIDT-01..10`：仅合成创建与 `aidt-pdf` 导出在沙箱回环验证；完整七步真实模型工作坊为 `NOT TESTED`
  - `MODEL-01..10`：Rust Core 策略环回单测为 `MOCK PASS`；真实 8 模型推理与云端切换为 `BLOCKED`（缺模型/联网授权）
  - `NATIVE-01..03` / `DATA-01..04` / `UPDATE-01..03`：缩放/历史项目导入/真机升级为 `NOT TESTED`（内嵌自更新禁用 403 已在沙箱回环验证）。
- **数据兼容与回滚**：未修改任何已安装应用与真实用户数据；发布回滚策略沿用 `docs/testing/workspacex-qa-backlog.md` 第三节。

### 15. 可供 Codex 独立复核的隔离构件与入口
- 隔离预览构件：`apps/desktop-tauri/src-tauri/target/isolated-preview/WorkspaceX-AIDT2283-Preview.app`
- 构件身份文件：`Contents/Resources/BUILD_IDENTITY.json` 与 `Contents/Resources/aidt-engine/aidt-bundle-manifest.json`
- 只读核验脚本：`scripts/sync-aidt-upstream.sh`
- 统一 QA 台账：`docs/testing/workspacex-qa-backlog.md`
