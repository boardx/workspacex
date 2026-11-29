# 公开演示、平台限制与五维验收

复核于 2026-11-29。使用无登录 Chromium 访问公开课程、帮助页、视频播放器与只读预览。编辑权限、多人实时同步、盲测完成率和触控手感需要单独取证。

## 实际可开的材料

| 产品与材料 | 实际打开的场景 | 证据适用范围 |
|---|---|---|
| Miro Academy 新参与者课程，培训模板与 2 分 43 秒播放器 | 培训页已加载，列出建便签、输入、Tab 续建、框选、连接和缩放，并提供只读模板预览及独立播放器。无登录浏览器成功开始播放。 | 可还原课程规定的任务顺序。只读预览本轮未渲染可识别的画布，无法测它的热区或输入延迟。[课程页](https://miro.com/templates/miro-basics-guide-for-new-participants/) · [官方嵌入视频](https://fast.wistia.net/embed/iframe/lh33rqorv6?playerColor=111111) |
| Miro Lite，匿名产品入口及说明 | 本轮无登录 Chromium 从帮助列出的入口跳到注册页。公开说明仍列有左栏便利贴、右上分享、左上导出 PDF 或 JPG、24 小时临时保存。 | 用户当前能否进入取决于真实会话。Lite 的公开说明无法作为企业账户权限行为或此次匿名编辑成功的证据。[入口与说明](https://miro.com/online-whiteboard/tool/) · [实际落点](https://miro.com/signup/) |
| Mural Learning，20 分钟入门课程、便签章节与文字实录 | 点击公开页的便签课程标签后成功切换章节，正文出现两条路径：左栏选择形状、颜色后拖入，或双击目标位置创建、在编辑时 Tab 续建。导览课还说明通过成员头像跟随和撤销误操作。 | 可复查操作意图及顺序；课程本身不提供可写练习板。当前菜单位置仍需与最新版产品实测交叉确认。[课程及逐字稿](https://learn.mural.co/courses/getting-started) · [现行入门说明](https://support.mural.co/s/article/how-to-use-mural-your-quickstart-guide) |
| FigJam，官方工作流图解与嵌入视频 | 无登录进入 Guide to FigJam，浏览器确认 Section 创建及模板选择器图示已解码，截图可辨识紫色区域、左侧模板类别及底部工具栏。指南提供头脑风暴、整理和协作演示；其中头脑风暴视频嵌入与 Figma 官方教程链接一致。本轮直接打开 YouTube 未取得可见播放器正文。 | 可核对 Section 与创建工具的上下文、官方视频章节主题。视频入口加载无法证明逐帧观看或亲自在 FigJam 编辑。[官方图解](https://help.figma.com/hc/en-us/articles/1500004362321-Guide-to-FigJam) · [头脑风暴视频](https://www.youtube.com/watch?v=FxdoM1B7Wo8) |

## 五维结论与 WorkspaceX 产品判据

| 维度 | 来源中的具体操作 | WorkspaceX 应怎样验收 |
|---|---|---|
| 发现性 | Miro 课程从左栏开始；Mural 以对象种类分入口，右下导航掌管视野；FigJam 把文件、参与者和对象创建分区，Section 以独立对象呈现。 | 定位任务固定为建便签、建区域、找分享、找帮助。首屏可见或经一个语义明确的上级入口到达。让首次使用者自行找到，不提示坐标，同时记录误入次数；仅凭入口存在不计为易发现。[Miro 工具栏](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars) · [Mural 导览](https://learn.mural.co/courses/getting-started) · [FigJam 界面](https://help.figma.com/hc/en-us/articles/15300412458647-Explore-FigJam-files) |
| 操作效率与可逆性 | Miro、Mural 教程均演示从便签文字编辑连续创建；FigJam 快速创建能延续当前对象关系或样式，计时需区分创建新对象与复制对象。 | 首张落板后直接输入，再续建两张，检查恰好三张、内容独立、撤销和重做各一次的粒度。另验“只打开创建目录→改做全局操作→空白点击”不产生意外对象；工具若仍待落板，应持续显示可识别提示。[Miro 课程](https://miro.com/templates/miro-basics-guide-for-new-participants/) · [Mural 便签课](https://learn.mural.co/courses/getting-started) · [FigJam 快速创建](https://help.figma.com/hc/en-us/articles/1500004291601-Build-faster-with-quick-create-in-FigJam) |
| 键盘与辅助技术 | Miro 区分工具栏间 Tab 与栏内方向键。FigJam 提供区域切换、快速操作创建居中对象、Enter 编辑和 Escape 退出；读屏适配设置可改变对象顺序，自由绘制有独立输入限制。 | 从空板开始只用键盘完成落板、输入、改属性、退出及恢复操作；测到“打开菜单并选中预设”只能证明其中两步。粗细与线型都要验证方向键、提交及焦点返回；至少用一种真实读屏软件核对名称、选择状态和操作结果。[Miro 键盘导航](https://help.miro.com/hc/en-us/articles/11997028019858-Keyboard-navigation-while-working-on-boards) · [FigJam 读屏与键盘](https://help.figma.com/hc/en-us/articles/14477051168791-Use-FigJam-with-a-screen-reader) · [Mural 快捷键](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) |
| 屏幕与输入设备 | Miro 手机原生开放编辑工具，移动网页说明仅列查看和长按评论，移动端不支持整板导出和投票。Mural 大屏版可隐藏侧栏，保留笔绘和双击便签。2026-01-08 后 FigJam iPad 功能转入 Figma app；iPad 允许手势撤销和触按建便签，可导航页面，创建、改名和删除页面需桌面端。 | 390px Web、真实手机浏览器、iPad 和大屏分列。对每种设备记录可达的入口、替代路径、键盘/遮挡和触摸误操作。窄窗口几何检查不能代替 Apple Pencil、软键盘和手指试用。[Miro 移动端支持](https://help.miro.com/hc/en-us/articles/360017572834-Mobile-app) · [Mural 大屏操作](https://support.mural.co/s/article/using-mural-on-an-interactive-display) · [FigJam on iPad](https://help.figma.com/hc/en-us/articles/4502073572247-FigJam-for-iPad) |
| 协作状态与结果反馈 | Mural 以头像进入跟随；FigJam iPad 跟随后显示被跟随人颜色和确认提示，主动平移、缩放或选工具可退出。Miro Lite 分享链接给予编辑能力，FigJam 的开放会话按时限临时开放编辑。这些分享模型的权限范围不同。 | 用两账户分别担任编辑者和查看者。检查跟随对象身份持续可见、退出立即恢复视口控制；变更权限后另一账户读写行为匹配。导出验收另核文件可解码与内容范围，权限判断不能从下载提示或复制成功外推。[Mural 导览](https://learn.mural.co/courses/getting-started) · [FigJam 跟随](https://help.figma.com/hc/en-us/articles/4502073572247-FigJam-for-iPad) · [FigJam 开放会话](https://help.figma.com/hc/en-us/articles/4410786053911-Invite-visitors-to-an-open-session) · [Miro Lite 分享](https://miro.com/online-whiteboard/tool/) |

## 对本次交付的判读

官方教程可以确立可重复的任务和预期。本次各项实测见[十轮评审](review-2026-11-29.md)。要声明客观体验不低于三家，仍需相同角色、相同输入设备与任务下的比较数据，包括首次成功、操作数、错误恢复与辅助技术完成结果。可为某单项标记达到有据可查的工作流；不应把全部产品合成一个无样本的优劣分数。
