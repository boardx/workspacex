# WorkspaceX 分布式会议与 Rust 语音混音

快速会议提供可选的设备间媒体传输模式。语音优先，其次是屏幕共享，最后是摄像头。[普通会议](meeting-media.md)的默认选项不变。

## 如何使用

1. 从「快速会议」进入视频会议，勾选「分布式视频（实验） · 不使用服务器中继」。只需要声音时可选择语音会议，勾选「分布式语音（实验）」。两个选项都可使用会议密码和邀请链接。
2. 入会页说明同场参会设备可能处理语音、屏幕共享和摄像头画面。主持人和访客都可以直接加入，无需另行勾选。系统默认自动选择协助设备，入会前可以关闭本机协助。该选项只对本场有效，关闭后仍可通过其他设备接收媒体。
3. 入会后可开麦、静音、举手、查看成员。遇到浏览器暂停播放，点击「恢复本机声音」。视频模式还可开关摄像头、共享屏幕。共享只采集图像，避免将会议声音再传一次。
4. 本场模式固定。分布式语音会议不能中途开启视频或共享。预约、数字人、会话内会议以及普通会议保持原有行为。需要转录时请开普通会议。

## 约束与选择

- 两种分布式会议都不使用 LiveKit，不申请 TURN 凭据，不启用转录或录音。信令、客户端 CPU、上行和电量仍有成本。STUN 只用于发现地址。直连可能向对端暴露网络地址。两端没有可用路径且没有双方都能到达的协助节点时，明确告知本机无法连接。不能承诺任意网络互通。
- 全连接时，每个人直接给其他人发送自己的语音。十人共 45 条双向 PeerConnection。每人持续发言时按每路 24 kbit/s 估计共 216 kbit/s 上行，另有协议、纠错等开销。静音和网络波动会改变实际值。
- 混音设备会接触解密后的声音，画面转发设备会收到相应画面。协助仅限本场已入会的设备，离会或信令断开立即释放。浏览器仍管理麦克风、摄像头和屏幕采集权限。检测到省流量、2G 或更慢网络时不让本机承担协助。
- 100 人的计算示例是 10 组各 10 人。90 条组内连接加 45 条节点间连接，共 135 条。每个节点同时有 9 条组内连接和 9 条组间连接。这个数值只说明拓扑，实际容量要看编解码、丢包、设备发热和多跳延迟。

## 组件与接入点

| 职责 | 技术 | 在 WorkspaceX 的位置 |
| --- | --- | --- |
| 入会、密码和身份 | NestJS、PostgreSQL、Zod | 复用会议 API 和 [席位注册表](../../apps/api/src/application/workspace-messaging/presence-registry.ts) |
| 同步会议状态 | HTTPS 快照、WSS 事件 | [MeetingCall](../../apps/web/lib/workspace-messaging/meeting-call.ts) 和 [信令客户端](../../apps/web/lib/workspace-messaging/yjs-client.ts)。Yjs 可用于笔记，声音不进入文档 |
| 协商媒体 | RTCPeerConnection、SDP、ICE | [MeetingMedia](../../apps/web/lib/workspace-messaging/meeting-media.ts) 按整场模式选择[分布式语音适配器](../../apps/web/lib/workspace-messaging/meeting-distributed-voice.ts) |
| 采集和播放 | getUserMedia、Web Audio、AudioWorklet | 浏览器申请 AEC、降噪、自动增益，保留系统的抖动缓冲、Opus 编解码、丢包补偿 |
| 混音内核 | Rust、wasm32-unknown-unknown | 节点本机按块求和、排除自身、限制峰值。只处理 PCM，避免把媒体送到服务器 |
| 调度与恢复 | 服务端分配拓扑、客户端 getStats | [调度器](../../apps/api/src/application/workspace-messaging/meeting-voice-router.ts)为每个席位分配邻居，校验目标和拓扑版本 |

[入会契约](../../packages/contracts/src/workspace-messaging.ts)用 `distributedVoice: true` 表示分布式模式。创建和加入均要求 `record: false`，`mode` 可为 `audio` 或 `video`。服务端在活跃会话中固定模式，访客预览和已登录账号均能读取。模式不匹配、申请中继凭据、开启转录或在纯语音会议中开启画面都会被拒绝。会议表保存参会记录，语音拓扑仅在进程内维护。

[应用网关](../../apps/api/src/interface/ws/workspace-messaging.gateway.ts)复用原有会议 WebSocket。每个连接先通过 `meeting-attendance` 绑定入会时间和席位，再用 `huddle-signal` 中的 `voice-v1` 发送加入、质量、SDP 和 ICE 等控制消息。网关按连接、会议、用户和入会时间确认身份，忽略客户端自报的发送者，拒绝伪造计划和旧版本消息。信令断开时关闭旧连接和混音图，重连时先重新绑定席位。

[实验环境](../../crates/meeting-voice/)另有独立的回环信令入口。它复用应用的调度器、音频引擎和 Rust 内核，只供受控测试。

## 画面如何传递和降级

分布式视频会议中，六至十人且有两台可用的协助设备时优先按五人一组混音，十人时可把语音连接从 45 条降至 9 条。没有足够的可用节点时沿用普通语音拓扑。只有发布画面或需要协助转发时，相关设备才单独建立一条仅含视频的 WebRTC 连接，为摄像头、共享和各自的单跳转发预留独立轨道。信令携带 `directVideo` 标记，仅限在席设备之间定向发送。音频继续使用独立的语音拓扑。画面重试、关闭或切换来源时保留语音连接。十人全部开启摄像头时，视频会增加 45 条双向连接，需评估终端负载。

- 摄像头优先直连。直连中断时可借用同场设备单跳转发，转发者最多协助两个摄像头接收方向。画面与共享使用独立的标识和视频轨道，直连恢复出画后切回。隐藏的摄像头画面可以暂停，弱网时首先放弃摄像头。
- [共享路由](../../apps/web/lib/workspace-messaging/meeting-share-routing.ts)由共享者选择至多两台协助设备，每台最多协助四个观看者。协助设备只能转发直接收到的共享轨道，限一跳。观看者核对本次共享标识和指定设备，收到未静音的转发轨道后确认，共享者才停止向它重复发送。协助退出或转发轨道静音时恢复直连尝试。重新接收可以跳过本次协助路径。设备的上行带宽和耗电会增加。
- [质量控制](../../apps/web/lib/workspace-messaging/meeting-quality.ts)每两秒按连接检查语音反馈、带宽、延迟、丢包和编码压力。仅编码负载高时降低画面预算。语音或网络连续两次受限先暂停该方向的摄像头，严重拥塞持续两次再暂停共享。连续四次改善恢复一级，共享先恢复。无画面发送且语音健康时可低码率试探，避免浏览器停留在旧带宽估计。共享优先分配画面预算，画质上限会随人数和拥塞降低。
- 没有共同可达的协助节点时，画面或声音可能不可用。禁止自动切换到付费中继。单个用户的网络异常不向其他人显示全局警告。

## 一次通话如何建立

```mermaid
sequenceDiagram
    participant A as 手机 A
    participant S as 会议控制服务
    participant B as 电脑 B
    A->>S: 入会并声明是否愿意混音
    B->>S: 入会并声明是否愿意混音
    S-->>A: 版本号、角色和相邻席位
    S-->>B: 版本号、角色和相邻席位
    A->>S: Offer
    S->>B: 校验后转发
    B->>S: Answer
    S->>A: 校验后转发
    A->>S: 发送 ICE 候选
    S->>B: 转发校验后的候选
    A->>B: ICE 检查和 DTLS 握手
    A->>B: SRTP 音频
    B->>A: SRTP 音频和 RTCP 反馈
    Note over A,B: 连接建立后还要检测远端收到并播放的音频
```

同一条边由 ID 较小的一端发起 Offer。远端描述尚未就绪时暂存候选。变更拓扑时对消息做版本检查，忽略过期的异步回调。音频卡顿只影响本机提示。入会后尝试启动 AudioContext，浏览器拦截播放时提供手动恢复操作。

## 一句话从 A 组传到 B 组

```mermaid
flowchart LR
    X["手机 X<br/>采集、AEC、Opus"] -->|SRTP| A["电脑 A<br/>解码并混合 A 组"]
    A -->|只发送 A 组| B["电脑 B<br/>解码并排除 Y"]
    B -->|SRTP| Y["手机 Y<br/>解码并播放"]
    AL["A 组其他成员"] --> A
    BL["B 组其他成员"] --> B
    C["其他组的组内流"] --> B
    classDef client fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef mixer fill:#dbeafe,stroke:#2563eb,color:#172554
    class X,Y,AL,BL client
    class A,B,C mixer
```

1. X 的话筒经浏览器采集。每条连接由 WebRTC 协商编码器，优先使用 Opus，传输经过 DTLS-SRTP 保护。
2. A 把本机和本组成员的单声道样本相加，生成一条本组流。发给其他组时绝不混入收到的组间流，防止回环。
3. B 把本组样本与其他组的来流求和。给 Y 的下行在限幅前减掉 Y 的原始信号。混音节点自己的扬声器同样排除自己的麦克风。
4. 每条路径只播放一次。数字自返由 Mix-Minus 消除，扬声器漏入麦克风仍依赖浏览器 AEC 和设备条件。多跳会增加编码次数、延时和音质损失。

### Rust 与 Web Audio 的边界

每个混音节点使用一个[混音 AudioWorklet](../../apps/web/public/meeting-voice/processor.mjs) 和一个独占的 Wasm 实例。输入按本机、本组其他成员、其他组依次排列，输出按本机监听、本组成员专属下行、本组公共上行排列。静音或缺失的输入要写零。图切换后释放旧节点、轨道和连接。若浏览器不支持所需能力，不能选为混音者。

内核每帧只求一次本组和与总和。逐个减去接收者信号后限幅，计算量随总通道数线性增长。预分配内存，在音频回调中不编译模块、不发网络请求。48 kHz 下 128 帧约有 2.67 ms 预算。应单独测内核、跨 Wasm 边界的拷贝、浏览器音频和网络。原生 Rust 的速度不能代替手机端数据。

## 网络变化和切换策略

- 纯语音会议十人以内默认全连接。入会时，系统按设备能力和网络提示计算初始分数。只有未关闭协助且成功加载 Wasm 与 AudioWorklet 的设备可以混音。调度器排除已知失败路径，按最弱链路的健康分和设备能力选择节点。混音设备连续三次低于 45 分且有至少 70 分的替补时可换机，两次主动换机至少间隔 30 秒。
- 每两秒采样一次。按区间计数计算丢包率，单个麦克风的发送上限从 24 kbit/s 开始，混音设备发送的合成语音从 48 kbit/s 开始。连续两次弱网下调一级，按 48、24、16、12 kbit/s 逐级回退，连续四次稳定后恢复一级，不超过各自上限。具体阈值见[自适应策略](../../apps/web/public/meeting-voice/topology.mjs)。浏览器拒绝码率设置时保留原生控制。
- 每次最多采用三个经过校验的 STUN 地址，过滤 TURN、无效端口与凭证。切换网络、回到前台和手动重连均可请求对受损语音连接执行 ICE 重启。
- 六人以上直连时，向新席位发起的协商按已有席位顺序错开，每个间隔 180 毫秒，首个连接立即发起。发起端在连接失败时尝试一次 ICE 重启。若仍失败，调度器记住受阻的两端，优先寻找双方均可到达的协助节点。即使第三台设备稍后才加入，也会重新评估。没有可用节点时保留其他正常直连，不自动转用服务器中继。
- 支持预切换的参会端在原路径仍可用时并行建立新连接，新监听输出先静音。各端确认远端音频轨道可用并检查到收包后，信令服务按当前版本通知切换，释放旧连接。若有参会端超过 13 秒没有就绪，已就绪的端可先切换。设备突然离线、网络完全阻断、浏览器挂起或旧客户端都可能造成中断。
- 每台设备只播放一份监听输出。麦克风沿用现有的回声消除、降噪和语音处理。监听输出还会给本机语音处理器提供音量提示，帮助衰减远端发言时的低强度回声，不会将监听音频接到麦克风。

## 验收

- 单测覆盖自己的声音不回传、其他组不回灌、静音、突发大音量、非法输入和节点离开。
- 本机浏览器用合成信号检查双向语音、跨组来源、静音与离会。验证接收端实际音频能量，不能只看连接图标。
- 上线前还需两地设备分别在 Wi-Fi、蜂窝网、微信和 Safari 上验证。记录首段可听时间、口到耳延迟、音频中断时长、实际上下行和耗电。在十人连续发言、节点退出和丢包情形下复测。百人容量另行压测。

参考 [WebRTC 的连接协商](https://webrtc.org/getting-started/peer-connections)、[TURN 的适用范围](https://webrtc.org/getting-started/turn-server)、[RTP 拓扑](https://www.rfc-editor.org/rfc/rfc7667.html) 和 [Opus RTP 封装](https://www.rfc-editor.org/rfc/rfc7587.html)。

## 本地运行

已编译的工作区可以从仓库根目录执行下面的命令。服务只绑定本机回环地址，结束进程即关闭房间。

```bash
node crates/meeting-voice/server.mjs 5
```

数字 5 是演示用的每组上限。打开终端打印的同一个完整地址，在 6 到 10 个标签页里分别入会。所有席位勾选同意分组，前两台设备额外勾选承担混音。第六个席位入会时切换为两组。要体验十人直连，去掉参数即可。请佩戴耳机，同时打开多支真实麦克风会产生物理回声。实验采用临时邀请链接，知道链接的人均可入会，请勿公开分享。

从源码重建需要支持直接加载 TypeScript 的 Node 22（本次使用 22.23.2）、仓库已有的 ws 依赖、Rust 和 wasm32-unknown-unknown 标准库。浏览器测试还需仓库的 Playwright 和 Chromium。内核没有第三方 Rust 依赖。

```bash
cd crates/meeting-voice
rustup target add wasm32-unknown-unknown
cargo build --release --locked --target wasm32-unknown-unknown
cargo test --locked
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo clippy --locked --target wasm32-unknown-unknown -- -D warnings
node bundle.mjs
VOICE_SOAK=1 node --test --test-concurrency=1 topology.test.mjs browser.test.mjs project.test.mjs
node bench.mjs
```

`bundle.mjs` 将编译结果复制到应用的 `apps/web/public/meeting-voice/voice.wasm`。普通会议页按需加载静态资源。运行集成测试还需要工作区已有的 tsx、esbuild 和 PGlite。十页媒体测试建议单独运行，避免同时执行全仓编译影响定时器。单机资源受限时可以用 `VOICE_SHARED_CONTEXT=1 VOICE_SOAK=1 node --test --test-concurrency=1 topology.test.mjs browser.test.mjs` 共享一个 Chromium 上下文并限制渲染进程数量。在该配置下全直连测试等上一位连通后再让下一位入会，验证稳态容量。各席位仍有独立页面、音频图和 WebRTC 连接，检测阈值不变。默认配置保留独立浏览器上下文与连续入会。

从仓库根目录单独运行会议相关回归测试。数据库入会套件单列，按项目隔离规则需要可用的 Docker PostgreSQL。

```bash
(cd apps/web && pnpm exec vitest run --maxWorkers=1 --minWorkers=1 tests/lib/meeting-*.test.ts tests/ui/meeting-*.test.tsx)
(cd apps/api && pnpm exec vitest run --maxWorkers=1 --minWorkers=1 tests/workspace-messaging/{meeting-guests,spatial-3d-gateway-multiplayer,meeting-ice}.test.ts)
(cd apps/api && pnpm exec vitest run tests/workspace-messaging/meeting-admission.test.ts)
```

如需在隔离测试网验证两台真机，可将 `VOICE_ORIGIN` 设为独立 HTTPS 来源，例如 `https://voice.example.org`。反向代理指向启动时打印的回环端口，保留 Host、Origin、WebSocket Upgrade 和子协议头。不要记录邀请链接或 WebSocket 子协议值。可选的 `VOICE_STUN` 仅允许单个 `stun:主机:端口`，默认不向第三方请求地址。没有可用的直连或协助路径时会失败。实验入口没有正式会议的登录、主持人权限或审计机制，限受控测试使用。

## 本次验证记录

| 检查 | 观察到的结果 |
| --- | --- |
| [Rust 内核](../../crates/meeting-voice/src/lib.rs) | 3 项单测通过，包含 100 种有效通道组合以及越界、无效采样、削波和静音 |
| [调度](../../crates/meeting-voice/topology.test.mjs) | 6 项通过，覆盖 1 至 100 人的对称拓扑、授权、弱网滞回、拒绝 TURN、迟到的混音节点和视频会议的分组回退 |
| [浏览器收发](../../crates/meeting-voice/browser.test.mjs) | 使用合成采集权限与不同频率的测试音。十人两组逐席位检测到其余九个频点，自己的频点低于阈值。十人全直连复测未稳定通过。另测静音、混音者退出、拒绝分组、模拟直连失败后改走协助节点及界面操作。扩展测试每 5 秒采样一次，共 12 次，随后让 10 台设备轮流单独发声 |
| [项目集成测试](../../crates/meeting-voice/project.test.mjs) | 三个 Chromium 页面，覆盖真实大厅的主持人与访客的自动协助选项、已有账号和访客的席位校验、应用网关、直连、模拟故障转混音、静音、反向收听、断线重连和资源释放。使用合成设备，检测扬声器输出前的信号和回声抑制所用的电平提示。视频场景另用合成摄像头和移动色块验证解码，模拟协助链路失败和单个观看方向的带宽变化。未调用中继凭据接口，未配置 TURN 连接 |
| 数据库 | 内存 PGlite 运行 5 个会议迁移。使用真实会议服务写入 3 条参会记录，核对租户隔离及模式限制。账号解析、非会议表及组织冻结钩子使用测试替身。未运行 Docker PostgreSQL 全量迁移和正式入会套件 |
| 既有会议回归 | Web 会议测试 392 项、API 会议访客、信令网关与 ICE 相关测试 23 项通过。后者使用隔离的内存注册表与数据库替身 |
| 实际网络和真机 | 未测蜂窝网、微信、Safari、长时间通话、扬声器回声、真实跨网故障恢复或百人媒体负载 |

本次十端全直连在独立浏览器上下文下多次超时，出现 ICE 候选地址未就绪和已建连接断开的情况。共享浏览器上下文并限制渲染进程后也观察到过一个席位只连上八人的情况。加入错峰协商后，逐席位入会的十个页面在第一轮都连上其余九人并通过收听检查，但 4.5 秒后的再次检测超时，诊断采集时手动结束该浏览器。首轮连通无法证明持续稳定，单机结果无法代表十台真机的表现。

排查时有两次值得保留的反例。第一，网络连接成功时接收端分析器可能仍然静音。[客户端](../../apps/web/public/meeting-voice/voice.mjs)在远端轨道上额外绑定一个静音媒体元素，音频只从 Web Audio 监听输出播放。第二，只有振荡器、没有采集授权的十页测试出现了未连通的席位。最终用浏览器合成麦克风模拟真实的授权入会，保留默认网络隐私设置。没有验证拒绝麦克风权限后只收听的场景。

### 性能测量

[基准脚本](../../crates/meeting-voice/bench.mjs)先校验 JavaScript 和 Wasm 输出一致。每次预热 3000 块，再测 300 批，每批 100 块，记录每批的平均耗时并取中位数。在 ARM64、Node 22.23.2、Rust 1.100.1 release 环境下，用 10 路本组输入和 9 路组间输入，每块 128 帧，连续三轮得到以下结果。

| 单块中位耗时 | 第一轮 | 第二轮 | 第三轮 |
| --- | ---: | ---: | ---: |
| JavaScript 参考实现 | 10.283 µs | 8.950 µs | 7.431 µs |
| Rust/Wasm 含输入输出拷贝 | 6.092 µs | 4.540 µs | 4.554 µs |
| Rust/Wasm 仅内核 | 5.235 µs | 3.550 µs | 3.553 µs |

包含拷贝后，三轮的耗时降幅约 39% 至 49%。此结果只涉及分组混音计算，未计入设备采集、浏览器渲染、Opus、多跳网络和系统调度。直连模式仍由浏览器原生音频图播放各条远端轨道。

### 适用范围

现有验证覆盖本机 Chromium 十端语音、三端音视频和独立测试环境中的业务逻辑。尚未验证十端同时共享和开摄像头。测试页由 esbuild 打包，未运行整套 Next.js 与生产反向代理。信令房间依赖同一进程内的活跃会议注册表。尚未验证多副本迁移、预热备用混音节点、真实手机后台行为和大规模并发。设备能力分数采用浏览器提供的粗略提示，未直接测量 CPU 负载和电量。若所有候选路径都被网络阻断，严格禁用中继时仍会出现无法互通的情况。
