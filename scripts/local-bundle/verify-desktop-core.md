# WorkspaceX 客户端核心验收

已经运行过仓库初始化的环境，使用下列命令列出或执行验收项目。

```sh
node scripts/local-bundle/verify-desktop-core.mjs --list
node scripts/local-bundle/verify-desktop-core.mjs --lane chat-and-suggestions --lane projects-recording-whiteboard
node scripts/local-bundle/verify-desktop-core.mjs --executable "/path/to/WorkspaceX.app/Contents/MacOS/WorkspaceX"
```

Windows 安装包使用 `--lane installed-model-chat --executable "C:\\path\\to\\WorkspaceX.exe"`。安装包测试需要使用有桌面会话的测试机，包内应有可用的本机对话模型。未随包提供模型时，传入 `--model-store "/path/to/test-models"`。脚本将 Ollama 夹具目录中的 `blobs` 和 `manifests` 复制到本次测试资料目录。脚本使用独立资料目录，验收本机模型管理和推荐、真实推理、退出再启动后的聊天恢复。现有本机服务占用所需端口时，此项会报告阻塞。

用 `--lane installed-voice --voice-fixture "/path/to/microphone-fixture.wav"` 验证本机语音。WAV 中读出「请用数字回答二加三等于几，只说结果」。脚本检查转写、真实回复、音频播报完成一次和重启后的聊天记录。

浏览器测试在 macOS 或 Linux 上使用仓库的隔离脚本启动 Web、API 和数据库，依赖 Docker 和 Playwright Chromium。对话和录音测试使用仓库的可重复模型与音频夹具。白板使用真实服务端协作连接和独立的账号会话。

每次运行在 `outputs/desktop-core/` 下生成独立目录，可用 `--output` 更换父目录。查看 `report.json`、各项日志、PNG 和 Playwright 失败追踪。命令只在所有选中项目的断言通过且各项都有图片证据时返回 0。指定 `--lane` 会生成部分报告。完整报告中的未接入项目或不可用环境标为 `blocked`。

验收人员复看图片时对照该项断言，例如对话换题后建议内容是否变化，白板重连前后两个账号看到的对象是否一致。记录截图路径和复现步骤后再把具体问题纳入一轮修复。
