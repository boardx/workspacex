# Board 第 91–110 轮性能调研

Figma 公开工程材料涵盖 Figma Design 渲染、Figma 多人协作以及无障碍架构。它们提供已公开的机制和设计取舍。FigJam、Miro、Mural 的同题成功率、完成耗时、帧时间和协作延迟均为**待验证**。下列经验没有提供可代入 WorkspaceX 的竞品实测值。

## 官方公开机制

| 来源 | 可以据此判断的机制 | WorkspaceX 验证边界 |
| --- | --- | --- |
| [Figma 渲染工程说明](https://www.figma.com/blog/figma-rendering-powered-by-webgpu/) | Figma Design 公开了从 WebGL 到增加 WebGPU 后端的渲染演进及抽象层取舍。 | 按 Canvas CPU、GPU、布局和资源占用先定位当前瓶颈；保留 Fabric.js 既有兼容性，用测量决定后端迁移的价值。 |
| [Figma 画布无障碍工程说明](https://www.figma.com/blog/building-accessibility-into-a-canvas-based-product/) | Figma 说明了为画布场景维护可辅助访问的 DOM 表示。 | 绘制剔除、对象索引与辅助技术可发现性须分别验收，验证焦点、键盘访问及对象语义。 |
| [Figma 多人协作工程说明](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/) | 公开文章解释客户端和服务器通过 WebSocket 交换状态，并描述重连读取现状后重放离线变更的历史方案。 | 继续以 WorkspaceX 的 Yjs 事务为持久化事实。单独测断网重连、冲突收敛、撤销以及重载，不从公开架构推定 FigJam 当前部署。 |
| [Yjs Awareness 文档](https://docs.yjs.dev/getting-started/adding-awareness) | 光标与在线状态是随会话变化的临时状态，与持久化 Y.Doc 分开。 | 临时动画可以覆盖过时样本，文档事务仍依现有传输及顺序规则操作。验收明确分开光标接收、可见更新、文档收敛和重载。 |
| [W3C Pointer Events Level 3](https://www.w3.org/TR/pointerevents3/) | 指针事件可暴露合并样本和预测样本，并有指针取消与捕获丢失事件。 | 平移和对象拖动按帧合并中间预览，保存实际终点。绘笔和橡皮保持真实路径样本，预测若采用只用于短暂显示；分别验证取消、捕获丢失和完成。 |
| [Mozilla requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)、[Mozilla Long Animation Frames](https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Long_animation_frame_timing)、[W3C Event Timing](https://www.w3.org/TR/event-timing/) | rAF 跟随屏幕刷新且受可见性影响；LoAF 报告超过 50ms 的渲染更新；Event Timing 仅覆盖规范定义的事件及交互。 | 独立记录 rAF 间隔、LoAF 和真实输入到首个可观察画面。报告注明连续手势的测量方式，避免用 rAF 回调或自动化工具耗时作为显示器实际上屏测量。 |
| [Mozilla OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) | 部分 Canvas 工作可移到 Worker，具体能力和兼容性取决于部署环境。 | 如果独立计算或绘制占用足够高，再比较主线程与 Worker，纳入消息复制、跨线程取消和浏览器回退成本。 |
| [Gaffer on Games 固定步长](https://gafferongames.com/post/fix_your_timestep/)、[快照插值](https://www.gafferongames.com/post/snapshot_interpolation/) | 固定时间步的模拟和渲染可以解耦，补算需设上限；远程快照插值用少量展示延迟换取平滑。 | 固定步长适用于确实需要按时间积分的动画。远程光标可使用有上限的插值与过期处理，阈值必须来自本站抖动样本。准确的本地手势和 Yjs 文档变更仍由真实输入、事务和提交时间驱动。 |

## 研发轮组与核对方式

| 体验维度 | Miro 官方演示 | Mural 官方演示 | FigJam 官方演示 | WorkspaceX 的差距与验证 |
| --- | --- | --- | --- | --- |
| 菜单可发现性与键盘 | 主菜单按编辑、视图、偏好等用途组织，提供命令面板和 F1。 [工具栏](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars) [快捷键](https://help.miro.com/hc/en-us/articles/360017731033-Shortcuts-and-hotkeys) | 问号打开快捷键帮助，有画布焦点回归快捷键。 [Mac 快捷键](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) | 选择与手形工具有独立入口，帮助可查看快捷键。 [快速入门](https://help.figma.com/hc/en-us/articles/15300412458647-Explore-FigJam-files) | 已有可搜索帮助，继续验收打开时间、窄屏跟随、键盘焦点回归和编辑输入冲突。 |
| 多选与编辑效率 | 支持框选、全选计数和对象分布。 [整理白板](https://help.miro.com/hc/en-us/articles/360017730973-Structuring-board-content) | 支持累加框选与包含锁定对象的选择，支持多张便利贴共同缩放。 [Mac 快捷键](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) [便利贴](https://support.mural.co/s/article/Customize-sticky-notes) | 框选、Shift 加减选，支持整理、等距排列和交换位置。 [选择与移动](https://help.figma.com/hc/en-us/articles/1500004292221-Select-move-and-order-objects-in-FigJam) | 测框选、十张便利贴整体拖动、重载与撤销。算法耗时之外记录全选真实路径。 |
| 视觉层级与专业反馈 | 板面控制支持减少动画、精确选择和隐藏协作光标。 [工具栏](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars) | 主持工具按角色显示，计时器和展示反馈共享给参与者。 [快速入门](https://support.mural.co/s/article/how-to-use-mural-your-quickstart-guide) [计时器](https://support.mural.co/s/article/use-the-timer-to-time-box-activities) | 默认以选框、间距线、控制点表达选择和布局反馈。 [选择与移动](https://help.figma.com/hc/en-us/articles/1500004292221-Select-move-and-order-objects-in-FigJam) | 优先让菜单位置稳定、绘笔预览跟手、缩放后手柄密度适合。 |
| 多人协作与恢复 | 通过协作栏跟随、召集，并按权限区分操作。 [协作注意力控制](https://help.miro.com/hc/en-us/articles/360013358479-Attention-management) | 主持人可以召集参与者，也能在私密模式下暂缓展示内容。 [主持指南](https://support.mural.co/s/article/introduction-to-facilitation) | Spotlight 用于跟随，文件并发规模上升时会调整多人体验。 [Spotlight](https://help.figma.com/hc/en-us/articles/360040322673-Present-to-collaborators-using-spotlight) [多人限制](https://help.figma.com/hc/en-us/articles/1500006775761-How-many-people-can-be-in-a-file-at-once) | 分别追踪临时状态、耐久编辑、ACK 和重载，测自己的撤销保持他人的修改。 |
| 压力下的响应与渲染 | 官方说明高密度板和多人密集编辑都有掉速风险，建议控制对象复杂度。 [性能说明](https://help.miro.com/hc/en-us/articles/360013588560-Board-performance-and-loading-issues) | 官方材料给出多人主持与操作流程。内部渲染算法与同题帧率待验证。 [快速入门](https://support.mural.co/s/article/how-to-use-mural-your-quickstart-guide) | Figma Design 公开渲染后端演进。FigJam 同题帧率和后端待验证。 [Figma 工程说明](https://www.figma.com/blog/figma-rendering-powered-by-webgpu/) | 同设备采样 rAF、慢帧比例、接收到投影和确认延迟，并记录大文件输入的长帧。 |

| 轮组 | 优先验证 | 延续使用体验 |
| --- | --- | --- |
| 91–94 锚定菜单与快捷键 | 测菜单重定位、布局读取、监听器或焦点重置次数，以及打开后首帧和快捷键完成耗时。重定位订阅按生命周期收束，同帧集中读写。 | 窄窗、滚动、缩放和焦点返回，保持菜单可见与键盘可达。 |
| 95–98 吸附、选区、寻路、布局算法 | 固定不同对象量和分布，测候选项扫描量、索引维护、单步算法耗时与手势帧时间。确认边界盒、叠放优先级、连线和无效化之后的结果。 | 对照旧版的吸附终点、跨组选择、连接锚点与布局撤销，保存后重开复核。 |
| 99–102 临时状态、Yjs 与远程节奏 | 区分临时状态发送频次、接收到呈现、持久化事务确认和双端收敛。用双客户端、运行期网络抖动及断线重连测量。 | 光标在抖动时连续并能过期，重连后文档内容正确，多人撤销和重载语义正确。 |
| 103–106 绘制、橡皮、控制柄、缓存 | 分别测绘制预览次数、场景候选数和缓存命中，测 pan/zoom/drag/draw/erase 的 rAF 间隔与慢帧率。 | 检验高 DPR、缩放、不在视口再进入、复杂笔画、细橡皮命中和手势中断。 |
| 107–110 可移植导入导出、报告和评论 | 测首个进度状态、任务完成时间、可交互间隙及中间对象大小。只有仍能保持输入及报告语义时才切片或异步化。 | 失败可重试，取消可清理，报告可复核，已有草稿和导入对象能跨重载保持。 |

## 证据约定

- 度量表分别记录任务成功率和完成耗时、各阶段 rAF 帧间隔 p50/p95、按预注册阈值计算的慢帧比例、输入到画面、远程事件到可见状态及保存重载。每项附分母、计时点、失败和中止定义。
- 冻结基线与候选 commit。对同一机型、浏览器版本、视口、缓存状态、数据种子和明确的网络参数逐一比较，保留重复尝试和异常。报告注明本地真后端、Devapp 旅程计时和受控夹具的各自设备、负载与浏览器模式。
- 使用仓内生产验收的 1k / 5k / 10k 混合对象、真实持久图片、冷/热进入、拖动/平移/缩放、两个实际客户端、重连和重开的独立轨道。任何未完成的档位显式留待验证。Devapp 浏览器控制记录的端到端工具耗时归至任务旅程，不用于 FPS 或渲染管线延时。
