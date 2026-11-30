# Board 快捷键与菜单审计

审计对象为 WorkspaceX Board 第 71–90 轮候选。竞品键位来自官方说明，具体触发、焦点回退、操作成功率及耗时均待验证。示例中的 `⌘` 指 macOS Command，`Ctrl` 指 Windows Control。

## 竞品的键位和作用范围

| 任务 | Miro | Mural | FigJam |
|---|---|---|---|
| 查帮助 / 搜命令 | 帮助入口或 F1 打开键位表。Mac 用 ⌘K、Windows 用 Ctrl+K 查找并启动命令，需编辑权限和标准白板模式。 [键位表](https://help.miro.com/hc/en-us/articles/360017731033-Shortcuts-and-hotkeys) · [命令面板](https://help.miro.com/hc/en-us/articles/10389262146706-Command-palette) | Mac 指南注明 `?` 打开键位列表，工具栏帮助同样可达。Windows 课程说明帮助菜单按设备给键位。内容查找为 ⌘F / Ctrl+F。 [Mac 键位](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) · [课程演示](https://learn.mural.co/lessons/faster-co-creation-with-shortcuts) · [查找面板](https://support.mural.co/s/article/find-content-in-a-mural) | 通用键位示例为 Mac ⌘/ 或 ⌘P、Windows Ctrl+/ 或 Ctrl+P 打开 Quick actions。键盘布局可重新映射，完整键位表位于帮助入口。 [辅助导航](https://help.figma.com/hc/en-us/articles/14477051168791-Use-FigJam-with-a-screen-reader) · [键盘布局](https://help.figma.com/hc/en-us/articles/5665442977431-Select-keyboard-layout) |
| 工具与创作 | Mac/Windows 都有 V/H 选择和平移、N 便签、T 文字、S 形状、L 连接线、P 画笔、E 橡皮、C 评论。 [键位表](https://help.miro.com/hc/en-us/articles/360017731033-Shortcuts-and-hotkeys) | Mac 用 Control+Option 加字母创建，如 N 新建方便签、R 矩形、U 上传。课程演示双击创建便签、对象文字编辑时用 Tab 续建。 Windows 具体创建组合键未在本次资料核实。 [Mac 键位](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) · [课程演示](https://learn.mural.co/courses/getting-started) | 文档示例 S 创建便签、L 直连线、X 或 Shift+L 肘线、Shift+S 区域。快速续建相邻对象使用 ⌘Enter / Ctrl+Enter。 [白板工具](https://help.figma.com/hc/en-us/articles/1500004362321-Guide-to-FigJam) · [快捷续建演示](https://help.figma.com/hc/en-us/articles/1500004291601-Build-faster-with-quick-create-in-FigJam) |
| 菜单、焦点与读屏 | Tab 跨工具区、方向键走菜单。Mac ⌘Enter、Windows Ctrl+Enter 从对象进上下文菜单，Esc 回工具区。单字符快捷键可关闭。 [焦点与菜单键位](https://help.miro.com/hc/en-us/articles/11997028019858-Keyboard-navigation-while-working-on-boards) | Mac ⌘Enter 打开对象菜单、方向键浏览、Esc 关闭，Option+= 可回画布。已核实 Mac 说明，Windows 对象菜单键位待确认。 [Mac 键位](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) | Mac F6、Windows Ctrl+F6 在画布、选区属性、文件、协作与工具区循环。主菜单用上下键、Enter/Space，并说明对象 Tab 按同层顺序浏览。 [区域与读屏导航](https://help.figma.com/hc/en-us/articles/14477051168791-Use-FigJam-with-a-screen-reader) |
| 选择、层级与编辑 | ⌘/Ctrl+A 全选、⌘/Ctrl+D 复制、⌘/Ctrl+G 编组；Shift+对应编组键解组。键位表把 Windows Backspace 与 Mac Delete 标为删除。 [键位表](https://help.miro.com/hc/en-us/articles/360017731033-Shortcuts-and-hotkeys) | Mac ⌘A 全选、⌘G 编组、Shift+⌘G 解组、⌘] 置前。方向键移动已选对象，Shift+方向键加速。 Windows 对应组合键待确认。 [Mac 键位](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) | ⌘/Ctrl+A 全选，`]` 置顶、`[` 置底，⌘/Ctrl 修饰时移一层。⌘/Ctrl+Shift+L 锁定；对象层级和编辑权限影响动作。 [对象层级](https://help.figma.com/hc/en-us/articles/1500004292221-Select-move-and-order-objects-in-FigJam) · [对象锁定](https://help.figma.com/hc/en-us/articles/1500004291361-Lock-and-unlock-objects-in-FigJam) |
| 视口导航 | Mac Option+1 / Option+2、Windows Alt+1 / Alt+2 分别适应全板和选区。按住 Space 拖动可平移。 [导航键位](https://help.miro.com/hc/en-us/articles/360017731033-Shortcuts-and-hotkeys) | Mac Shift+⌘+0 适应全板、Option+2 适应选区。官方 Windows 风格课程记载 Shift+Ctrl+0 适应全板，并演示按住 Space 拖动。 [Mac 键位](https://support.mural.co/s/article/Keyboard-shortcuts-Mac) · [导航教程](https://learn.mural.co/courses/getting-started) | Shift+1 适应全板、Shift+2 适应选区，按住 Space 暂时切到手形。可输入确定缩放百分比。 [平移缩放图文](https://help.figma.com/hc/en-us/articles/1500004414582-Pan-and-zoom-in-FigJam) |

## WorkspaceX 已有作用范围及审计缺口

| 区域 | 实际入口或行为 | 检查重点 |
|---|---|---|
| 白板壳与画布 | V/H 选择和平移，N/Shift+N 便签和批量便签，T/S/P/L/E 切到对应默认工具，I 打开加图。画布上 Space 切手形。Esc 优先处理当前临时态。 | Dock 的图标动作可能先打开选择器，单字母会直接切工具。提示应明确动作和作用范围。白板外、可编辑输入、模态、浏览器原生菜单和 IME 有独立所有权。 |
| Dock 与菜单 | Tab 遍历入口，Enter/Space 激活。创作选项支持横向方向键、Home/End，网格还支持纵向键。普通下拉菜单使用其原生焦点管理。打开属性或连接器弹层后 Esc 应回到触发器。 | 不同时把方向键当导航和提交。弹层内键盘动作结束后，原触发器、明确后继控件或画布应获得焦点。 |
| 选区与上下文 | ⌘/Ctrl+A、C、V、D、G、Shift+G、Z 和 Shift+Z；另有 Ctrl+Y。特定画布焦点下支持 Delete、⌘/Ctrl+↑ 置顶、Shift+方向键多对象微移。当前候选包含 Shift+F10/ContextMenu 路线。单选域内曾以 Tab 续建。 | 复制和粘贴区分白板对象和编辑器原生文本。锁定或只读对象不得因键盘路径绕过命令约束。无可续建对象时，Tab 需保留前向焦点移动。回放验证原对象和一次撤销。 |
| 视口与小地图 | +/− 按钮、缩放预设菜单、适应全板和选区按钮。小地图内方向键平移，Shift 加快，Esc 关闭并回地图入口。 | 在正常视口、窄屏和文本放大下检查比例、焦点及控件相交。适应与返回视图均为摄像机动作，保持对象文档不变。 |
| 文件与协作 | 帮助窗可搜索键位，图表源码复制有选中预览的手动兜底。分享、导入导出、评论与权限主要通过可聚焦控件操作。 | 帮助匹配应显示键位和适用区域。批量菜单无需为每个动作硬绑一套全局键，原生输入的文字、组合输入和读屏导航应保留。 |

### 本轮独立 Chromium 已复现的差距

1. 白板画布焦点下，适应白板提示含 `(1)`，按数字 1 后比例仍为 120%，点击同一工具后变为 258%。键位和提示需连到同一适应操作，或更新提示。另检查没有选区时不响应适应选区键，以及所有输入范围下数字可正常输入。
2. `L` 已正确启用连接线，底部连接线入口的标题和 `aria-keyshortcuts` 缺少该键。工具栏、帮助、可访问属性应共享定义，并明确键位直接启用默认直线。
3. 选中连接线并聚焦画布后，连续三次 Tab 都停留在画布，未创建对象，Shift+Tab 才离开到连接线手柄。续建动作要在对象确实能续建时才消费键事件，且正常前后遍历保持可用。
4. 选中便签并聚焦画布时，浏览器的 Backspace 保留 1 个对象，只有 Forward Delete 删除。Mac 键帽标作 Delete 的常用后退删除会生成 Backspace。删除提示须明确哪些物理键可用，并保证输入中的原生删除仍由输入区域处理。
5. 适应 258% 后可回到原 120%，但随后调整窗口尺寸会触发旧适应请求，变为 222%。返回视角需结束旧请求，并保留下一次适应全板的能力。

以上为改动期间的独立观察。最终产品绑定和端到端结果以冻结提交的复跑凭据为准。竞品各键的适用范围以官方说明为线索，未执行同设备实际测试。

## 合并版本的改进与回归

- `?` 在白板内打开可搜索帮助，查找工具、对象编辑、视口和菜单键位；Esc 关闭并将焦点交还原控件。帮助键位、按钮提示与无障碍属性一并更新。
- `1` 适应白板，`2` 适应选区。两键避开文本输入、其他应用区域和打开的菜单。恢复上一个视图后，窗口尺寸变化不会重新触发上次适应命令。
- `L` 在工具按钮上显示并由读屏读取。它直接选择默认直线工具。键盘操作按钮本身仍可打开完整选择器。
- `Delete` 和 `Backspace` 在画布的有效选区执行删除。文本输入里的 Backspace 仍编辑文字。无法续建的选区按 Tab 可继续原生焦点顺序。
- Ctrl/⌘+Shift+C、Ctrl/⌘+Shift+V、Ctrl/⌘+Shift+D 不触发白板的普通复制、粘贴或复制对象。原有 Ctrl/⌘+D 和撤销、重做保留。
- 缩放菜单用 Enter 打开、方向键浏览、Esc 恢复入口。第 79–82 轮额外验证图片键位的焦点边界、多行粘贴取消、输入法候选和删除后的撤销。

本机 Chromium 在 1440px 和 390px 对新增快捷键审计的六组行为各回放一次，共 12/12 通过。Miro、Mural、FigJam 来自官方产品说明；Windows 实机、实体键盘布局与读屏的独立实测仍待验证。本次没有占用 Ctrl/⌘+K 或 Ctrl/⌘+F。
