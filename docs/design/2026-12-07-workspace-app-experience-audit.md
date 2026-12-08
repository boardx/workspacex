# WorkspaceX 跨应用体验走查与迭代台账

2026 年 12 月 7 日。Chrome 已登录工作区中打开了 16 个不同入口。基线是 [devapp](https://devapp.boardx.us/home)，开发基线为 `56df02bb680dc5455009c222f4ef6ef249282b08`。进展跟踪见 [#7993](https://github.com/boardx/workspacex/issues/7993)。

## 页面清单

| 场景 | 已打开和核对的入口 |
| --- | --- |
| 我的工作 | 首页 `/home` · 对话 `/chat` · 任务 `/tasks` · 个人资料 `/profile` |
| 团队协作 | 项目 `/projects` · 项目概览 · AIDT `/aidt` |
| 创作工具 | 白板 `/studio/board` · 研究 `/research` · 访谈 `/itv` · 录音 `/rec` · 问卷 `/studio/survey` · 设计 `/studio/design-workbench` · 反馈草稿 `/studio/feedback-drafts` |
| 知识与治理 | 大脑 `/brain` · 组织后台 `/admin` · 平台后台 `/platform-admin/agent` |

项目概览来自单独已打开的详情标签。因此一共覆盖 16 个独立应用入口及 1 个项目详情。基线记录使用当前组织、项目及用户可见的内容。候选版浏览器的本机预览使用产品现有的任务预览数据。

## 竞品实践及对应决策

- Slack 将工作区切换、全局目的地和对话列表分开，并支持图标加文字。候选版保留全局侧栏与模块内列表的两层结构，桌面侧栏直接显示名称。[Slack 官方帮助](https://slack.com/help/articles/212596808-Adjust-your-sidebar-preferences)
- Teams 将高频入口、分组浏览和快捷筛选分层。候选版把模块的创建动作统一到页头，并将研究与问卷的搜索放入结果区域。[Microsoft 官方帮助](https://support.microsoft.com/en-us/teams/teams-channels/explore-the-new-chat-and-channels-experience-in-microsoft-teams)
- Zoom Workplace 在手机上用主标签加应用目录承载不同入口。候选版保留快捷标签，在「应用」中提供当前角色可访问的入口。[Zoom 官方发行说明](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0061222)

## 十轮审查提纲与当前处置

每轮 10 项，覆盖 UIUX、信息架构、设计思维。✅ 表示已记录对应改动及该项采用的验证方式。◐ 表示已有实页观察或实现证据，仍需独立改动或复验。○ 表示下一轮验证问题，尚无证据判定缺陷。这里记录了 100 个审查项，实际关闭数和出现问题的数量以各项证据为准。

### 01 全局定位

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 组织横向标识只显示中间一截 | ✅ 完整缩放，沿用当前组织图 |
| UIUX | 图标-only 导航要求记住 14 个符号 | ✅ 桌面显示应用名<br>![实页截图 07](workspace-app-experience-shots/07-home-desktop.jpg)<br>![devapp 恢复后的文字导航](workspace-app-experience-shots/devapp-nav-20261208-restored.jpg)<br>![devapp 覆盖后仅显示图标](workspace-app-experience-shots/devapp-nav-20261208-before.jpg) |
| UIUX | 导航分组仅靠横线判断 | ✅ 增加分组名<br>![实页截图 07](workspace-app-experience-shots/07-home-desktop.jpg)<br>![devapp 恢复后的文字导航](workspace-app-experience-shots/devapp-nav-20261208-restored.jpg) |
| UIUX | 当前项只靠浅色底区分 | ✅ 同时使用字重及可访问当前状态<br>![实页截图 01](workspace-app-experience-shots/01-org-admin-desktop.jpg) |
| 信息架构 | 当前项目与项目入口如何关联 | ✅ 子路由高亮所属应用 |
| 信息架构 | 白板入口用 Board，项目内容用白板 | ✅ 导航、列表及标签页统一 |
| 信息架构 | 编排容易与工作流运行混淆 | ✅ 外层分组用协作 |
| 设计思维 | 新成员想找访谈，必须先猜图标 | ✅ 名称可直接扫描<br>![实页截图 02](workspace-app-experience-shots/02-mobile-app-directory.jpg) |
| 设计思维 | 切换工作区后如何辨认身份 | ◐ 缩放已改，待多组织图复验 |
| 设计思维 | 短窗口从直达链接打开时找不到选中项 | ✅ 选中项自动进入滚动区 |

### 02 手机应用发现

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 桌面侧栏隐藏后没有等价入口 | ✅ 增加「应用」<br>![实页截图 02](workspace-app-experience-shots/02-mobile-app-directory.jpg)<br>![devapp 375px 应用目录](workspace-app-experience-shots/devapp-nav-20261208-mobile.jpg) |
| UIUX | 手机底栏在 320px 的点击余量 | ✅ 320px 和 375px 已测，320px 弹层宽 288px，无横向溢出<br>![实页截图 02](workspace-app-experience-shots/02-mobile-app-directory.jpg) |
| UIUX | 弹层内容过高时底部入口容易出视口 | ✅ 弹层内部滚动<br>![实页截图 02](workspace-app-experience-shots/02-mobile-app-directory.jpg)<br>![实页截图 03](workspace-app-experience-shots/03-mobile-admin-selected.jpg) |
| UIUX | 模态关闭后键盘位置容易丢失 | ✅ 真实浏览器验证返回触发按钮<br>![实页截图 04](workspace-app-experience-shots/04-mobile-focus-return.jpg)<br>![devapp 375px 应用目录](workspace-app-experience-shots/devapp-nav-20261208-mobile.jpg) |
| 信息架构 | 手机端访谈、问卷、白板缺集中入口 | ✅ 目录复用导航树<br>![实页截图 02](workspace-app-experience-shots/02-mobile-app-directory.jpg) |
| 信息架构 | 手机端 AIDT 是否挤占其他入口 | ✅ 窄屏放应用目录，宽一些的屏幕保留快捷入口 |
| 信息架构 | 两端管理入口是否按同一规则显示 | ✅ 复用组织角色与平台准入<br>![实页截图 01](workspace-app-experience-shots/01-org-admin-desktop.jpg)<br>![实页截图 03](workspace-app-experience-shots/03-mobile-admin-selected.jpg) |
| 设计思维 | 带键盘的手机能否独立切换应用 | ✅ Enter 打开，Esc 关闭 |
| 设计思维 | 到白板详情后还能否确定所在应用 | ✅ 目录内白板带当前状态 |
| 设计思维 | 退出目录后再打开能否快速找回应用 | ✅ 组织管理员手机端打开白板后重开目录，白板保持当前标记 |

### 03 列表页头与主动作

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 七个资源列表页头分别实现 | ✅ 九个入口共享字号、分隔、间距及折行规则<br>![实页截图 08](workspace-app-experience-shots/08-whiteboard-desktop-light.jpg)<br>![实页截图 11](workspace-app-experience-shots/11-research-desktop.jpg)<br>![实页截图 13](workspace-app-experience-shots/13-survey-desktop.jpg) |
| UIUX | 文件数量的位置和字号不一致 | ✅ 共享标题旁说明位置 |
| UIUX | 新建的图标尺寸不一致 | ✅ 统一常规创建图标尺寸 |
| UIUX | 小屏长标题可能挤压创建按钮 | ✅ 标题与动作可换行 |
| 信息架构 | 项目创建与刷新、视图切换同排 | ✅ 提升到共享主动作区<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg) |
| 信息架构 | 研究的搜索与新建在同一区 | ✅ 分离到结果区<br>![实页截图 11](workspace-app-experience-shots/11-research-desktop.jpg) |
| 信息架构 | 问卷搜索位置早于当前资源导航 | ✅ 放在资源导航之后<br>![实页截图 13](workspace-app-experience-shots/13-survey-desktop.jpg) |
| 设计思维 | 访谈历史和专家页都需要可找到新建入口 | ✅ 保留页头唯一新建动作<br>![实页截图 12](workspace-app-experience-shots/12-interview-desktop.jpg) |
| 设计思维 | 用户打开录音页后不清楚可查看什么 | ✅ 普通成员实页说明跨项目历史、内容、总结和洞察，空列表可打开新建表单。<br>![实页截图 20](workspace-app-experience-shots/20-member-recordings-empty.jpg) |
| 设计思维 | 管理台是否应与工具库共享动作位置 | ✅ 桌面组织总览在页头右侧提供组织设置，跳转组织资料后组织后台入口仍高亮；工具库同位置保留创建 |

### 04 搜索、筛选和找回结果

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 各列表的搜索位置难以预测 | ✅ 研究与问卷对齐，其他列表仍需复核 |
| UIUX | 缩窄时搜索和创建容易互相压缩 | ✅ 研究与问卷分行 |
| UIUX | 白板筛选用独立描边容器，视觉权重偏高 | ✅ 去除外框，保留分隔和可访问的筛选区；320px 实测无横向溢出<br>![实页截图 05](workspace-app-experience-shots/05-whiteboard-desktop-empty.jpg)<br>![实页截图 06](workspace-app-experience-shots/06-whiteboard-mobile-no-results.jpg) |
| UIUX | 窄屏的多标签溢出是否可读 | ✅ 管理员创建真实中英文长标签并在 320px 下同时选中，中文换成两行，按钮高度随内容增加，两种标签和页面均无横向溢出 |
| 信息架构 | 研究状态筛选藏在折叠行 | ✅ 普通成员有草稿时看到结果上方的进行中、需要处理和已完成，以及对应计数。<br>![实页截图 33](workspace-app-experience-shots/33-member-research-draft.jpg)<br>![实页截图 34](workspace-app-experience-shots/34-member-research-no-results.jpg) |
| 信息架构 | 项目状态与标签分别分布在两行 | ✅ 搜索、状态和标签统一在同一个筛选区域；项目列表组件回归通过<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg) |
| 信息架构 | 同时过滤标题和标签的范围是否清楚 | ◐ 研究、问卷、项目、设计、访谈和转写实页写明名称或标签，对话明确限定标题。跨列表的检索结果样本仍待补验。<br>![实页截图 11](workspace-app-experience-shots/11-research-desktop.jpg)<br>![实页截图 13](workspace-app-experience-shots/13-survey-desktop.jpg)<br>![实页截图 23](workspace-app-experience-shots/23-member-design-empty.jpg)<br>![实页截图 20](workspace-app-experience-shots/20-member-recordings-empty.jpg)<br>![实页截图 18](workspace-app-experience-shots/18-member-chat-title-match.jpg) |
| 设计思维 | 用户输错关键词时能否一键恢复 | ◐ 白板、对话和研究均已实测清除并回焦。研究使用真实草稿复验状态加关键词一次清除、记录恢复，标签组合另有组件回归。问卷空列表已有实页：输入关键词可看到 0 / 0，没有独立清除动作。本次普通成员提交新建后列表未显示草稿，带记录的恢复待复验。<br>![实页截图 06](workspace-app-experience-shots/06-whiteboard-mobile-no-results.jpg)<br>![实页截图 16](workspace-app-experience-shots/16-member-chat-search-empty.jpg)<br>![实页截图 17](workspace-app-experience-shots/17-member-chat-search-restored.jpg)<br>![实页截图 34](workspace-app-experience-shots/34-member-research-no-results.jpg)<br>![实页截图 35](workspace-app-experience-shots/35-member-research-filters-restored.jpg)<br>![实页截图 36](workspace-app-experience-shots/36-member-survey-zero-search.jpg)<br>![devapp 对话搜索恢复入口](workspace-app-experience-shots/devapp-47736820124-chat-search.jpg)<br>![devapp 白板搜索与筛选恢复入口](workspace-app-experience-shots/devapp-47736820124-whiteboard-search.jpg) |
| 设计思维 | 有权限但没有数据时能否完成第一步 | ✅ 组织管理员已走通白板、问卷、访谈及反馈草稿的首步。普通成员打开转写创建表单，并从空列表建立研究草稿。计划生成失败后可从历史列表重新打开同一草稿，原输入保留。<br>![实页截图 05](workspace-app-experience-shots/05-whiteboard-desktop-empty.jpg)<br>![实页截图 11](workspace-app-experience-shots/11-research-desktop.jpg)<br>![实页截图 12](workspace-app-experience-shots/12-interview-desktop.jpg)<br>![实页截图 13](workspace-app-experience-shots/13-survey-desktop.jpg)<br>![实页截图 20](workspace-app-experience-shots/20-member-recordings-empty.jpg)<br>![实页截图 21](workspace-app-experience-shots/21-member-recordings-create.jpg)<br>![实页截图 32](workspace-app-experience-shots/32-member-research-plan-failed.jpg)<br>![实页截图 33](workspace-app-experience-shots/33-member-research-draft.jpg) |
| 设计思维 | 研究进行中和完成态是否容易区分 | ◐ 真实草稿显示第 1 / 3 步与继续动作。已完成记录和真实任务耗时待补。<br>![实页截图 33](workspace-app-experience-shots/33-member-research-draft.jpg) |

### 05 从链接继续工作

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 研究恢复动作看起来可打开，却不能用浏览器原生链接菜单 | ✅ 变为真实链接 |
| UIUX | 从目录打开应用后能否回到正确位置 | ◐ 手机目录打开白板后可重开目录并定位当前项；从项目内打开白板后可返回原项目，通用浏览器历史仍需按模块走查 |
| UIUX | 对话列表长标题被截断，难扫相似结果 | ◐ 普通成员保存长标题后，可在标题末尾用「杭州校区第一批」精确找回该记录，选中后页头显示完整标题。多条相似样本和触屏仍待测。<br>![实页截图 18](workspace-app-experience-shots/18-member-chat-title-match.jpg) |
| UIUX | 返回列表时滚动与筛选是否被保留 | ○ 待按模块验证 |
| 信息架构 | 研究详情之前依赖局部导航事件恢复 | ✅ 增加规范深链接 |
| 信息架构 | 项目内新开研究报告可能丢失项目来源 | ✅ 深链接携带原项目上下文 |
| 信息架构 | 录音页面、浏览器标签、侧栏使用不同名称 | ✅ 统一应用名，记录详情沿用记录名称 |
| 设计思维 | 用户如何继续进行中的研究 | ✅ 从历史列表点「完善研究内容」打开同一草稿 ID，恢复原输入。<br>![实页截图 33](workspace-app-experience-shots/33-member-research-draft.jpg) |
| 设计思维 | 用户能否将研究链接直接复制给同事 | ✅ 有可复制的规范地址，接收方权限待真实账号验收 |
| 设计思维 | 用户可否在两条研究之间新开标签对照 | ✅ 采用链接语义，保留修饰键的浏览器行为 |

### 06 卡片与列表的可扫描性

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 大面积白板与设计占位图挤压首屏信息 | ◐ 两类缩略图采用 2:1 比例；管理员在 320px 白板实测 286 × 143，设计列表待实页测量 |
| UIUX | 研究按钮的视觉权重高过状态与标题 | ✅ 查看与继续用次级描边样式，页面新建保持主动作；研究列表组件回归通过 |
| UIUX | 混合行高是否影响日期对齐 | ○ 待桌面宽度复验 |
| UIUX | 缩略图加载前后的视觉跳动 | ◐ 白板各阶段使用同一 2:1 容器；真浏览器延迟损坏的预览响应，加载前后的宽高一致。成功缩略图和设计页慢网截图待补 |
| 信息架构 | 卡片更新时间、状态和所有者优先级不同 | ◐ 多类列表已有共享卡片，待统一排序 |
| 信息架构 | 白板空内容与预览失败的语义需要区分 | ✅ 真浏览器中空白白板显示空白提示，损坏图像显示预览无法加载，加载中提示独立；失败时白板卡片仍保留 |
| 信息架构 | 卡片和列表视图可用性在各应用不一致 | ◐ 白板在 320px 可切换并保留记录，项目和设计实页显示两种视图。设计有记录时的对照和其他应用的列表任务待验证。<br>![实页截图 23](workspace-app-experience-shots/23-member-design-empty.jpg)<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg) |
| 设计思维 | 用户能否在多条相近记录中快速识别目标 | ○ 用无敏感的长标题测试 |
| 设计思维 | 从状态能否推断下一步应查看还是继续 | ◐ 研究已有专用动作，待其他应用 |
| 设计思维 | 管理员能否分辨个人、团队和项目资源 | ◐ 普通成员的个人资料和大脑显示个人范围，组织管理员的组织资料显示组织范围。仍需验证同一个管理员在项目与组织之间切换。<br>![实页截图 29](workspace-app-experience-shots/29-member-profile.jpg)<br>![实页截图 25](workspace-app-experience-shots/25-member-brain.jpg)<br>![实页截图 01](workspace-app-experience-shots/01-org-admin-desktop.jpg)<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg) |

### 07 首页与对话

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 首页横幅占据先看到的主要区域 | ✅ 组织管理员在 375px 观察到横幅高度约 144px，首组快捷入口从约 253px 开始<br>![实页截图 09](workspace-app-experience-shots/09-home-mobile.jpg) |
| UIUX | 聊天栏与全局组织标识同屏重复 | ◐ 对话栏为产品字标，外层左上角为当前组织切换入口。普通成员实页可见两者外观和交互不同；仍需带自定义组织图复验。<br>![实页截图 15](workspace-app-experience-shots/15-member-chat-empty.jpg) |
| UIUX | 首页快捷卡大，低屏上入口分布过深 | ✅ 375 × 700 实页中两列快捷卡共八项全部出现在首屏，无横向溢出<br>![实页截图 07](workspace-app-experience-shots/07-home-desktop.jpg)<br>![实页截图 09](workspace-app-experience-shots/09-home-mobile.jpg) |
| UIUX | 宽屏对话默认态的内容分布偏在中央 | ◐ 已拍宽屏普通成员对话空态，建议区与输入区之间的留白明显；窄屏及不同会话列表宽度待比较。<br>![实页截图 15](workspace-app-experience-shots/15-member-chat-empty.jpg) |
| 信息架构 | 首页称「聊天」，应用入口称「对话」 | ✅ 首页、组织配置和侧栏共享应用名称、图标和目的地 |
| 信息架构 | 推荐、继续工作和快捷入口的顺序是否合适 | ✅ 无最近工作时先呈现快捷入口，在创建项目后的复访首页先呈现继续工作，管理员实测两个状态 |
| 信息架构 | 对话标题搜索是否容易被当作内容搜索 | ✅ 普通成员实页输入框与可访问名称均为「搜索对话标题」。无匹配提示明确匹配标题，且长标题末尾词可找到正确记录。<br>![实页截图 16](workspace-app-experience-shots/16-member-chat-search-empty.jpg)<br>![实页截图 18](workspace-app-experience-shots/18-member-chat-title-match.jpg)<br>![devapp 对话标题搜索无结果与清除操作](workspace-app-experience-shots/devapp-47736820124-chat-search.jpg) 2026 年 12 月 8 日正式上线版本仍显示「搜索对话」，标题提示及清除动作等待本后续 PR 发布。 |
| 设计思维 | 首次进入如何知道该从对话还是项目开始 | ◐ 普通成员看到两种入口说明，并成功创建首条对话。测试组织未配置可用 Agent，未验证首条任务执行；复验确认无 Agent 时现在提示联系组织管理员。第 30 图记录修复前旧操作抵达的平台拒绝页。<br>![实页截图 09](workspace-app-experience-shots/09-home-mobile.jpg)<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg)<br>![实页截图 14](workspace-app-experience-shots/14-member-home.jpg)<br>![实页截图 15](workspace-app-experience-shots/15-member-chat-empty.jpg)<br>![实页截图 30](workspace-app-experience-shots/30-member-platform-denied.jpg)<br>![实页截图 31](workspace-app-experience-shots/31-member-chat-agent-guidance.jpg) |
| 设计思维 | 复访能否从最近工作直接续上 | ✅ 普通成员创建并改名后，回到首页，最近工作卡出现在快捷入口之前。点击一次回到同一对话 ID 和完整标题。<br>![实页截图 19](workspace-app-experience-shots/19-member-home-resume.jpg)<br>![实页截图 18](workspace-app-experience-shots/18-member-chat-title-match.jpg) |
| 设计思维 | 任务是否应加入桌面高频入口 | ◐ 普通成员从实际任务页看到「我的今天」和空列表；高频入口的位置待用有待办的场景验证。<br>![实页截图 26](workspace-app-experience-shots/26-member-tasks.jpg) |

### 08 项目与 AIDT

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 项目详情成员卡占据最新进展之前的位置 | ✅ 将最近更新提到项目成员之前 |
| UIUX | 概览内容卡各自重复「查看项目中的」 | ✅ 精简为类型、图标及数量 |
| UIUX | 设置标签离其他标签过远 | ✅ 设置紧跟成果，同一标签组内；管理员手机工作台验收 |
| UIUX | 长项目标题在窄屏是否挤压返回 | ✅ 管理员在 375px 实测长标题两行，返回按钮宽约 90px，页面无横向溢出 |
| 信息架构 | 全局大脑和项目大脑同名，范围靠上下文判断 | ✅ 项目标签显示「项目大脑」；管理员手机工作台实测 |
| 信息架构 | 内容与成果的归属边界取决于用户判断 | ○ 需两条任务验证 |
| 信息架构 | AIDT 的小组、课程、项目与普通项目如何分层 | ◐ 普通成员实页确认小组大厅、项目总览、按课程查找互相区分，普通项目保留独立入口。真实小组及课程记录仍待对照。<br>![实页截图 22](workspace-app-experience-shots/22-member-aidt.jpg)<br>![实页截图 10](workspace-app-experience-shots/10-projects-desktop.jpg) |
| 设计思维 | 新项目如何走到第一个有价值的产物 | ✅ 管理员创建真实项目和白板，打开白板后返回项目，白板标签保留已创建记录 |
| 设计思维 | 用户能否从工作项返回同一项目，不丢过滤 | ✅ 管理员通过普通项目进入访谈和转写，取消新建并返回同一项目后分别保持访谈和转写筛选 |
| 设计思维 | 负责人能否辨认项目中需要处理的阻塞 | ○ 角色化走查待做 |

### 09 录音、任务及异常恢复

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 有一条录音列表显示超长时长且处于转录中 | ◐ 超过一小时显示 HH:MM:SS。当前普通成员空列表及新建弹窗已补图；原异常超长记录和持续转录状态仍待诊断。<br>![实页截图 20](workspace-app-experience-shots/20-member-recordings-empty.jpg)<br>![实页截图 21](workspace-app-experience-shots/21-member-recordings-create.jpg) |
| UIUX | 任务提醒有高三位数未读，易压过其他信息 | ✅ 角标显示 99+，组件测试确认读屏仍读取准确的 123 条未读 |
| UIUX | 暂停、失败和等待的状态色可否区分 | ○ 测亮色、暗色和非颜色线索 |
| UIUX | 反馈草稿为空时主动作是否清楚 | ✅ 管理员和普通成员均看到唯一创建按钮；普通成员也能看到草稿只有自己可见。<br>![实页截图 24](workspace-app-experience-shots/24-member-feedback-drafts.jpg) |
| 信息架构 | 录音过程和已保存的转录位于同一应用 | ✅ 统一命名并说明历史列表用途 |
| 信息架构 | 任务区和未读提醒容易被看作两份收件箱 | ◐ 普通成员在任务页看到「我的今天」，从全局通知弹层经「打开站内信」到达独立站内信。含待办和未读的跨角色验收待补。<br>![实页截图 26](workspace-app-experience-shots/26-member-tasks.jpg)<br>![实页截图 27](workspace-app-experience-shots/27-member-notices-from-tasks.jpg)<br>![实页截图 28](workspace-app-experience-shots/28-member-inbox.jpg) |
| 信息架构 | 草稿返回反馈、设计和平台收件箱的关系 | ◐ 普通成员在草稿页看到私有与正式提交的区别，在独立设计页看到收件箱反馈的设计入口；平台角色接收链路待验。<br>![实页截图 24](workspace-app-experience-shots/24-member-feedback-drafts.jpg)<br>![实页截图 23](workspace-app-experience-shots/23-member-design-empty.jpg) |
| 设计思维 | 停止录音失败时用户是否知道哪些已保存 | ○ 真实失败链路待测 |
| 设计思维 | 用户能否从过期未读快速回到有效工作 | ○ 使用测试账号验证 |
| 设计思维 | 修订、重试和取消会不会丢失已输入内容 | ◐ 研究计划生成失败后，原目标仍在。返回历史列表并重新打开仍有原输入。其他应用的重试和取消保留待补。<br>![实页截图 32](workspace-app-experience-shots/32-member-research-plan-failed.jpg)<br>![实页截图 33](workspace-app-experience-shots/33-member-research-draft.jpg) |

### 10 治理、无障碍和发布验收

| 视角 | 问题或检查项 | 处置 |
| --- | --- | --- |
| UIUX | 短窗口长导航如何兼顾底部账户和反馈 | ✅ 独立滚动区与固定底部 |
| UIUX | 在暗色界面分组和当前状态是否可辨 | ✅ 管理员在同一真实页面切换亮暗主题，当前项均有独立前景、背景和较高字重，分组保留；48 对令牌通过对比度检查<br>![实页截图 05](workspace-app-experience-shots/05-whiteboard-desktop-empty.jpg)<br>![实页截图 08](workspace-app-experience-shots/08-whiteboard-desktop-light.jpg) |
| UIUX | 键盘切换时是否能定位跳过链接和当前项 | ◐ 管理员实测 Escape 后回到「应用」，英文桌面跳过链接将焦点移到正文，当前项仍带可访问标记；待逐路由走查<br>![实页截图 04](workspace-app-experience-shots/04-mobile-focus-return.jpg) |
| UIUX | 英文译名在 76px 侧栏的截断风险 | ✅ 1024 × 640 英文实测白板、录音转写、反馈草稿和组织后台四项由截断改为换行，各项可视宽度与内容宽度一致，页面无横向溢出 |
| 信息架构 | 组织后台与平台后台入口应根据角色区分 | ✅ 目录原样复用可见性规则<br>![实页截图 03](workspace-app-experience-shots/03-mobile-admin-selected.jpg)<br>![实页截图 30](workspace-app-experience-shots/30-member-platform-denied.jpg) 线上平台运营账号进入 Agent 目录，独立平台模块导航可见。<br>![devapp 平台后台 Agent 目录入口](workspace-app-experience-shots/devapp-nav-20261208-platform.jpg) |
| 信息架构 | 大脑、个人资料和组织设置需要清楚作用范围 | ✅ 普通成员个人资料显示「我的记忆」，大脑显示个人记忆与会话。组织管理员的组织资料在组织后台下。<br>![实页截图 29](workspace-app-experience-shots/29-member-profile.jpg)<br>![实页截图 25](workspace-app-experience-shots/25-member-brain.jpg)<br>![实页截图 01](workspace-app-experience-shots/01-org-admin-desktop.jpg) |
| 信息架构 | 外部共享、详情、预览和用户应用如何分层 | ◐ 已按真实导航和内部详情取样 |
| 设计思维 | 所有入口的改动后实页截图是否齐全 | ◐ 当前归档 36 张含普通成员、组织管理员。线上已另补手机目录及平台后台正向入口，仍缺平台运营完整流转、部分有数据和故障恢复状态。 |
| 设计思维 | 权限不足、网络失败和返回的恢复路径是否可预测 | ◐ 组织管理员仅看到组织后台入口。普通成员直接访问平台 Agent 目录收到角色限制提示；对话页已改用角色对应的指引，平台拒绝页本身及网络失败的恢复待复验。<br>![实页截图 03](workspace-app-experience-shots/03-mobile-admin-selected.jpg)<br>![实页截图 30](workspace-app-experience-shots/30-member-platform-denied.jpg)<br>![实页截图 31](workspace-app-experience-shots/31-member-chat-agent-guidance.jpg) |
| 设计思维 | devapp 发布后是否可从普通角色复现完整路径 | ○ 需要发布后复验 已登录工作区使用具管理入口的账号完成线上冒烟，普通成员完整路径仍待复验。<br>![devapp 对话搜索](workspace-app-experience-shots/devapp-47736820124-chat-search.jpg)<br>![devapp 白板搜索](workspace-app-experience-shots/devapp-47736820124-whiteboard-search.jpg)<br>![devapp 恢复后的文字导航](workspace-app-experience-shots/devapp-nav-20261208-restored.jpg) |

## 验收方式

每轮在实施前记录至少一条真实屏幕或交互证据，实施后以同尺寸和角色复验。优先确认能否找到应用、识别当前工作区、继续上次已有对象、在界面内处理错误以及用键盘返回。同一组任务可比较点击数、失败次数及完成所用时间。需要测量的项目保留为待验证。

图片是视觉验收的必交证据。每轮把真实浏览器截图关联到对应条目，并记录候选提交、路由、角色、视口和页面状态。需要比较的变化保留同角色、同视口的前后图。缺少对应图片的条目保留为图片待验，键盘回焦、权限和持久化同时保留行为验证。devapp 发布后用实际发布版本重拍关键路径。

本次直接走查的基线和本机候选版是不同环境。类型、设计门禁、导航可达性和组件回归仅证明对应范围，devapp 的实际发布和上线后浏览器回归单独取证。

## 组织管理员真实浏览器复验

使用独立组织管理员测试账号，在连接真实本地 API 和数据库的候选版验证。桌面进入组织总览后可查看组织成员并打开组织资料。320px 和 375px 下的应用目录显示组织后台入口，平台后台入口均未出现。在组织资料页，桌面与手机目录都保留组织后台的当前标记。按 Escape 关闭手机目录后，键盘焦点返回「应用」。

创建普通项目后，从内容新建白板，再通过白板返回入口回到原项目并找到已保存记录。从同一项目打开访谈和录音转写，取消创建并返回后，各自保留对应内容筛选。窄屏白板从无匹配结果清除筛选后重新出现原记录，切换列表视图仍可打开它。

候选版主回归有 18 个测试文件、352 项通过。另有 2 个反馈草稿测试文件共 27 项通过，4 个侧栏和浏览器标题测试文件共 17 项通过（与主回归有重叠）。明暗两套主题的 48 对设计令牌达到对比度要求。

仓库全栈浏览器用例运行通过。使用 `pnpm run verify:self-service-profile org-admin-keyboard-navigation.spec.ts` 复现同一个组织管理员在电脑和 320px 窗口的当前页标记、平台入口隔离、Escape 回焦和无横向溢出，并保留原有成员权限修改后刷新读回的验证。合并冲突解决后，首批 PR 的 4 个定向测试文件共 77 项通过，后续候选的 6 个定向测试文件共 134 项通过。

白板故障用例在真实浏览器中创建两个白板。一个保留 API 的空响应，另一个延迟返回无法解码的 PNG，验证等待、空白和失败的提示不同，且失败没有改变预览宽高。此次本机复跑使用临时专用 Docker 子网，并将冷启动断言超时从 20 秒调整到 60 秒，提交内的测试配置保持原设置。

## 真实浏览器图片验收

截图于 2026 年 12 月 7 日取自本机隔离候选版 `4cfb77699a78c46e098245f90b3872e0ec0e9b4d`，使用真实 API、数据库和组织管理员测试会话。尺寸为浏览器视口的 CSS 像素。截图文件未经拼接或重绘。

| 路由或页面 | 视口及状态 | 图片 | 核对结果 |
| --- | --- | --- | --- |
| `/org-admin/profile` | 1280 × 850，深色 | [01 桌面组织资料](workspace-app-experience-shots/01-org-admin-desktop.jpg) | 一级组织后台和二级组织资料均有选中状态。 |
| `/org-admin/profile` | 320 × 640，深色目录打开、滚到治理、关闭 | [02 目录顶部](workspace-app-experience-shots/02-mobile-app-directory.jpg) · [03 治理与选中项](workspace-app-experience-shots/03-mobile-admin-selected.jpg) · [04 关闭后焦点](workspace-app-experience-shots/04-mobile-focus-return.jpg) | 手机目录可滚动，组织后台为当前项。同步检查平台入口数量为 0、横向溢出为 0，按 Escape 后焦点返回「应用」。 |
| `/studio/board` | 1280 × 850，空列表，深浅两套主题 | [05 深色白板](workspace-app-experience-shots/05-whiteboard-desktop-empty.jpg) · [08 浅色白板](workspace-app-experience-shots/08-whiteboard-desktop-light.jpg) | 标题、创建按钮、筛选区和空态在两套主题中位置一致。 |
| `/studio/board` | 320 × 640，深色，搜索无匹配 | [06 无匹配及清除按钮](workspace-app-experience-shots/06-whiteboard-mobile-no-results.jpg) | 首屏清除按钮接近底栏，滚动后可完整看到，按 Enter 清除并返回空白板初始状态。 |
| `/home` | 1280 × 850 和 375 × 700，浅色，无最近记录 | [07 桌面首页](workspace-app-experience-shots/07-home-desktop.jpg) · [09 手机首页](workspace-app-experience-shots/09-home-mobile.jpg) | 快捷入口放在继续工作之前，手机首屏可以看到全部八个入口，页面无横向溢出。 |
| `/projects` | 1280 × 850，浅色，空列表 | [10 项目空列表](workspace-app-experience-shots/10-projects-desktop.jpg) | 搜索、状态和视图位于同一筛选区，空态另有「先去对话」入口。 |
| `/research` | 1280 × 850，浅色，空列表 | [11 研究空列表](workspace-app-experience-shots/11-research-desktop.jpg) | 页头创建动作和结果区搜索分开；有记录时的状态筛选待补图。 |
| `/itv` | 1280 × 850，浅色，历史列表为空 | [12 用户访谈](workspace-app-experience-shots/12-interview-desktop.jpg) | 历史和专家属于同一个应用页头，新建入口可见。 |
| `/studio/survey` | 1280 × 850，浅色，问卷列表为空 | [13 问卷空列表](workspace-app-experience-shots/13-survey-desktop.jpg) | 问卷和两类模板在本应用二级导航，搜索位于导航之后。 |

仍待归档的场景包括平台运营角色的正向流程、项目工作台详情、有代表性数据的列表，以及录音和缩略图的故障恢复。白板预览故障已有行为验证。对应的基线图及 devapp 发布版截图仍待取得。

普通成员追加图 14–30 取自 2026 年 12 月 7 日的本机隔离候选版 `8ede3d505dad60d7e92794bd4deb2dbb1235f97b`。使用真实登录、API 和数据库，图像为 1920 × 1050 的 Chrome 原窗口截图。对话与研究的清除和回焦共通过 38 项组件回归，其中对话清除及回焦另经实际浏览器复验。各图直接嵌在对应条目。首批图 01–13 仍使用上文记录的候选提交。

图 31 取自候选版 `9e53ceb2b`，记录 1920 × 1050 Chrome 窗口中普通成员的无 Agent 状态。组织管理员的对应分支通过组件测试，正向浏览器流程待补。

图 32–35 使用同一普通成员及 Chrome 窗口，覆盖 `/research` 和持久化的研究草稿。图 32 记录计划生成失败且需求输入保留，图 33 记录返回列表后仍可恢复草稿，图 34 和 35 记录组合条件无匹配和清除后回焦。

图 36 为同一 Chrome 窗口的普通成员问卷空列表，记录有关键词时的 0 / 0 状态。

## devapp 发布后实页验收

2026 年 12 月 7 日，镜像 `47736820124-1` 已发布到 devapp，来源提交为 `3d2c8c6028940353f206c752c33f726e9e83f508`。线上数据库健康检查通过。[部署回执](https://github.com/boardx/workspacex/actions/runs/47780465806)

使用已登录 Chrome 检查新版全局导航与项目搜索。在对话及白板中输入专用验收词，分别观察到无结果提示。点清除后核对输入框为空，焦点回到对应搜索框。两张线上截图见对应条目。

### 2026 年 12 月 8 日导航恢复

PR #8070 合入 develop。devapp 于 15:57 发布镜像 `48010449446-1`，来源 `9e008c37e0d1a00b1126e95d7a81e3e774d7c004`，数据库健康检查通过。[部署回执](https://github.com/boardx/workspacex/actions/runs/48010449446)

在同一个 Chrome 首页前后截图。新版侧栏显示应用名称和分组，组织字标完整。点白板进入对应页面，并核对该入口的当前页标记。该线上版本尚未包含后续候选的对话标题搜索文案。

同一已登录 Chrome 会话以 375 CSS 像素复验「应用」目录和 Escape 回焦。已授权的平台运营账号从侧栏打开 Agent 目录，截图只截取导航。
