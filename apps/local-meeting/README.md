# WorkspaceX Local 三维工作空间

从 WorkspaceX 工作树根目录启动，需要 Rust/Cargo、Rust 的浏览器编译目标和支持 Opus WebCodecs 的 Chromium。

```sh
rustup target add wasm32-unknown-unknown
pnpm --filter @repo/local-runtime meeting
```

打开终端显示的地址（默认 http://127.0.0.1:3335）。在侧栏预览十种布局，在加入前定制角色的形态、服饰和肤色。按方向键或拖动视口转动视角。输入名字加入，房间最多 10 席。开启麦克风后，角色根据实际播放的声音开合嘴巴。每个席位都能举手、发文字、在共享白板上画线。在会议中选择空间会先在本机预览，点击「同步到会议」才会切换所有成员的布局。工作面视角快捷聚焦当前空间的主要协作面，回到全景或按 Home 恢复视角。十种空间的用途、分享规则和 AI 设计见 [空间方案](SPACES.md)，五轮评审见 [空间迭代](DESIGN-ROUNDS.md)。

Rust 渲染器通过 WebAssembly 在浏览器运行，直接生成 3D 空间的像素。它使用深度缓冲、透视投影和面光照。家具的几何数据静态嵌入 WASM，房间只同步布局、角色参数和动作。初次加载之后不会按帧传输这些场景或家具。

会议文字和笔迹保留于房间进程内存，重开进程会清空。原型白板独立于 WorkspaceX 项目白板。默认只绑定回环地址。如果团队需要从不同设备试用，可由已有的受信任 HTTPS 反向代理在私有网络发布整个站点，转发 WebSocket 升级并保留浏览器访问的 Host。请限制为本次试用人员可访问的私有入口，原型按进程提供一个共享房间。

## 可选摄像头

```sh
bash apps/local-meeting/install-pose-assets.sh
```

首次安装会下载指定版本并检查 SHA-256。此后浏览器从本机服务加载模型和 WASM。加入会议后按「开启表情跟随」才会申请摄像头权限。在参会端处理画面，房间同步张嘴、眨眼、倾头、抬眉和微笑的五个整数。关掉后立即停止摄像头。声音驱动、举手、白板和文字无需安装模型或授权摄像头。

## 验证

```sh
cargo fmt --manifest-path apps/local-meeting/Cargo.toml -- --check
rustfmt --check apps/local-meeting/renderer/lib.rs
cargo clippy --locked --manifest-path apps/local-meeting/Cargo.toml -- -D warnings
cargo build --locked --manifest-path apps/local-meeting/Cargo.toml
WSX_MEETING_SAMPLE_MS=30000 node apps/local-meeting/test/room.mjs
```

先安装 WorkspaceX 的 Playwright Chromium。也可用 `WSX_CHROMIUM_PATH` 指定已有 Chromium。设置 `WSX_MEETING_SCREENSHOT` 保存截图。用 `WSX_MEETING_URL=http://127.0.0.1:3335 node apps/local-meeting/test/spaces-review.mjs` 在已启动的空会议实例上复测空间迭代。设置 `WSX_DESIGN_EVIDENCE` 保存画面和检查记录。安装表情模型后设置 `WSX_MEETING_TEST_POSE=1`，同时验证显式启用虚拟摄像头、通过房间同步少量动作参数、关闭后释放设备。

Rust 进程接收 WebCodecs 编码的 Opus 包，在同房的 WebSocket 上转发给其他人。浏览器解码并在本地以实际播放音量驱动嘴形。白板、聊天、举手和表情使用同一条房间连接。原型测量的是本机多客户端，需要在真实设备和弱网上进一步验证效果。测试报告中的带宽统计 WebSocket 应用载荷，包括转发音频的席位前缀，排除传输层帧头。

## Sand3D 家具

[素材来源](renderer/assets/sources.json)保留了五件家具的作者、原始 ID、授权和校验值。几何源自 Sand3D 对 Objaverse 素材的重建。WorkspaceX 做了裁剪、简化、坐标转换和材质调整，衍生几何按 CC BY 4.0 提供。静态编译不需要 Blender 或在线素材服务。

素材清单中的路径可在 [Sand3D Objaverse 数据集](https://huggingface.co/datasets/Sandflow/sand3d-objaverse)找到。需要重建时，下载对应 USDA 文件并按素材清单中的角色命名，再运行 `python3 apps/local-meeting/renderer/assets/prepare.py <素材目录>`。转换器只读取这组经过哈希验证的静态网格。

- Circle Table，ViktorKom
- Booth，PabloMarquez
- Wood Library，ludovicocolucci
- Sofa，delinx
- QSEG Office Partition，exhibitbook

[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
