# Antigravity 实施交接 · WorkspaceX 品牌与组织首页

**第一项交付建议｜让成员打开 `/home` 就能继续手头的工作，看清哪件事需要自己处理。** 先做一个可独立验收的首页改动，保留后台配置、数据来源和权限。后续再按场景扩展品牌。请在现有应用中实施，不另建静态演示页。

**产品愿景｜人与人、人与 AI、AI 与 AI 的共创空间与协作引擎。** 用户能看见同事与 AI 分别做了什么、判断依据在哪里、接下来谁负责。工作坊是项目的一种形式。首页还要服务独立研究、客户跟进、团队设计和组织决策。

## 开工先核对版本

这份提案基于 `eeef0cf35`。入库时已对照 `develop` 的 `c228922af`。**保留已上线或正在开发的入口和行为，设计稿提供视觉参考。** 双方如有差异，以工作分支的路由、组件、数据权限及最新签核为准。

- 先查 [#8866 空间首页与经典视图](https://github.com/boardx/workspacex/issues/8866) 及相关 PR 的进展。确认要修改的视图，保留模式切换和降级逻辑，避免并行重写同一个首页。本文不授权部署。
- 保留 `LanguageSwitcher`、国际化文案和 `CollaborationQuickEntries` 中的咨询、AIDT 与白板去重逻辑。已有最近工作时沿用其优先排序。访客走本地数据分支，项目跳转复用 `projectWorkspaceHref`。
- 当前导航已含 `/workspace/messages` 和 `/workspace/meetings`。不要按早期截图重建导航。入口与固定偏好见 `apps/web/components/shell/rail-apps.tsx`。
- 在该版本额外运行 `pnpm --filter web test tests/ui/home-aidt-entry.test.tsx tests/ui/org-home-config-i18n.test.tsx`，覆盖新增入口与语言切换。下文列出的测试计数属于原始调研快照。

## 1　先看这几份材料

| 参考 | 采用方式 |
| --- | --- |
| [组织首页主稿](Organization.png) · [SVG 源稿](source/17.svg) · [深墨对照](Organization-Ink.png) | 以主稿的内容层级、留白和视觉重心为准。深墨版用于评审，无需做主题切换器 |
| [品牌提案](WorkspaceX-Brand.pdf) | 第 9–16 页看品牌与颜色，第 17–21 页看跨场景应用，第 22–24 页看工作坊、交互与深色主题 |
| [配色](assets/palette.json) · [对比度](assets/contrast.csv) · [交汇图形](assets/crossing.svg) | 将色彩角色映射到项目现有语义变量。交汇图形仅作装饰，保留原有官方标志 |
| [现有能力与证据](Capabilities.md) · [技能清单](Work-Skills.csv) | 查阅实现路径及限制。83 个技能编号描述仓库覆盖范围，界面按当前组织的发布、权限与就绪状态显示 |

上表链接相对本文件，后文代码路径相对仓库根目录。核对快照为 `eeef0cf35`。开始实施前，按目标仓库的 `AGENTS.md` 与 `.harness/instructions/project/PROJECT.md` 复核当前代码和开发流程。本次查到的集成基线是最新 `origin/develop`，PR 目标为 `develop`。先确认对应 issue、契约与人类签核状态。本文是设计交接，不代替签核。

完整目录与编辑说明见 [README](README.md)。

## 2　第一项改动怎么做

**范围**　组织首页和管理员对该页的实时预览。继续使用现有接口，不改全局导航、权限模型、数据库或工作流。

1. **保留组织身份。** 继续使用 `HomeView` 和 `HomeBanner`。问候、组织名、标题与文案来自现有配置。横幅沿用上传图片、有效自定义色、预设背景的优先顺序，图片读取失败时回退。仅在适合的默认背景留白处放置交汇图形，避开文字，作为装饰从读屏顺序中排除。
2. **首屏突出一件能继续的工作。** 宽屏将当前工作放左侧约三分之二，右侧放“当前任务”。空间不足时按阅读顺序排成单列。保留现有容器与间距规范。任务关闭时主内容铺满，不留空栏。不要把 1440 × 900 的画稿尺寸写成固定页面宽高。
3. **主按钮必须有真实去处。** 建议仅在 `recentWork` 开启且已有进行中研究时，选取最近更新的一项，显示真实标题、阶段或进度。用 `guidedResearchRoute(item.sessionId, item.stage)` 继续研究。没有合适研究时，优先显示已启用且按组织顺序排列的首个快捷入口，沿用原名称和链接。若也没有入口，保留欢迎语和可用内容即可。未加载完时先显示加载状态。不得推断 AI 找到反例、协作者人数或待确认原因。
4. **保留多种工作入口。** “继续你的工作”沿用对话、项目、深度研究、访谈、问卷五类卡片及各自跳转。快捷项由 `QuickActionKey`、开关和排序决定。保留数字人、技能推荐和反馈，不把样张中的四个人物或三个快捷项写死。无推荐时隐藏相应区块，不显示虚构在线状态。
5. **按已有范围展示任务。** 复用 `useHomeTasks`，保留来源项目名和空态。在本次核对的 develop 版本，首页从首个确认成员身份的工作坊项目读取任务，`/tasks` 看板依赖可访问的工作坊。样张右侧把转交、原型评审与审批合在一起是后续设计。首版不要拼接多个接口、显示全组织计数或填入示例任务。

### 代码入口

| 关注点 | 优先阅读 |
| --- | --- |
| 首页与预览 | `apps/web/app/home/page.tsx`、`apps/web/components/home/home-screen.tsx`、`apps/web/components/org-admin/home-config-screen.tsx` |
| 横幅与区块 | `apps/web/components/home/home-banner.tsx`、`apps/web/components/home/home-sections.tsx` |
| 真实数据和跳转 | `apps/web/components/home/use-home-work.ts`、`apps/web/components/home/home-work-cards.tsx` |
| 配置和主题 | `packages/contracts/src/home-config.ts`、`apps/web/lib/home-theme.ts`、`apps/web/app/globals.css`、`apps/web/components/ui/button.tsx` |
| 外壳与身份 | `apps/web/lib/navigation.ts`、`apps/web/components/shell/icon-rail.tsx`、`apps/web/components/shell/workspacex-logo.tsx` |

**与效果图有出入时**　当前 `/home` 使用 `hideTopBar`。首版沿用现有外壳，不复制稿中的通栏搜索和新建控件。保留 `OrgMenu` 的组织头像和切换行为、按角色过滤的导航、“全部应用”、固定偏好和移动端导航。管理员预览继续用同一个 `HomeView`，修改未保存配置即可看到变化。`orgId` 为空时不得请求个人数据。

## 3　颜色与交互决策

| 用途 | 实施规则 |
| --- | --- |
| 识别 | 沿用官方字标和橙粉渐变。渐变用于辅助图形。亮粉 `#FF0A7C` 配白字仅 3.76∶1，避免用于普通字号按钮 |
| 低风险创作 | 未自定义主题时，建议只强调一个主操作。浅色用 `action` 玫粉 `#DB0758` 搭白字，5.02∶1。深色读取对应 `action` 与 `onAction`。悬停、按下、禁用、焦点分别处理 |
| 审批与管理 | 采用现有中性主操作。浅色参考深墨 `#201F1D`。错误与删除使用独立的 `destructive` 语义，并写清原因、对象和后果 |
| 组织自定义 | `themeColors` 有值时继续由 `homeThemeStyle` 局部映射，保留自动前景、悬停与焦点派生。为空时沿用 Web 基础主题，只给本次创作入口单独着色。配置工具中的 `DEFAULT_HOME_THEME` 蓝色不是所有首页的实际颜色 |

不要全局替换 `--primary`、写死组件颜色或整份引入提案 CSS。优先复用主题机制，确需新颜色角色时在既有主题源中定义并补齐明暗两态与检查。若出现同屏错误，用深墨处理常规动作，避免玫粉与危险色争夺注意。图标和文字同时表达状态。

## 4　验收与回传

- [ ] 组织自定义主题、无主题、上传横幅失败、未保存预览分别验证。成员页和预览共用布局，切换组织后不残留上个组织的数据。
- [ ] 对话、项目、研究、访谈、问卷均可恢复到正确内容。无数据、单项失败、无任务权限、关闭任一区块时，其余功能仍可使用。最近工作关闭后，首屏不泄露其内容。
- [ ] 推荐数字人进入对应对话，技能挂载失败保留已有恢复入口。主页不会调用仅管理员可用的目录接口。
- [ ] 建议测试 1440、1024、390 px，覆盖明暗主题、长中文标题、键盘、200% 缩放和减少动态效果。检查普通文字至少 4.5∶1、关键控件边界至少 3∶1，焦点可见，无水平溢出。
- [ ] 补测试覆盖主卡选取、无数据回退、开关和自定义主题优先级。提交前提供真实运行截图、改动文件、测试结果与样稿偏差。截图需脱敏，明确尚未实现的内容。

从仓库根目录运行以下针对性检查，并按对应任务补齐项目验证。

```bash
pnpm --filter web test tests/lib/home-theme.test.ts tests/ui/home-page-v2.test.tsx tests/ui/home-config-admin-v2.test.tsx tests/ui/home-work-hook.test.tsx tests/ui/home-redesign-presentation.test.tsx
pnpm --filter web contrast
pnpm --filter web lint:design
```

上述命令在原始快照 `eeef0cf35` 上通过，共 5 个文件、53 项测试、48 组现有主题配色检查，设计规范检查通过。此记录仅作修改前基线。实施后重新运行，并增加 `pnpm --filter web typecheck` 与实际页面交互验证。

## 5　后续按独立任务扩展

| 后续场景 | 设计重点与依赖 |
| --- | --- |
| 研究、白板、设计 | 同一项目中保留原话、来源、反例与原型版本。AI 建议提供预览、采纳与撤销。见提案第 18 页 |
| 智能体协作 | 区分后台委派和用户确认的角色转交。转交前展示范围、资料引用和未决项，允许修改草稿后再发送。见第 19 页 |
| 审批、知识与业务 | 生成、批准、发布和写入组织记忆各有独立状态与权限。续约案例仅用于演示，不能自动报价或外发。见第 20–21 页 |
| [工作坊项目](WorkspaceX-Home.png) · [源稿](source/22.svg) | 仅在对应项目中使用空间插画与议程。普通项目仍以工作材料为主。见第 22–24 页 |
| 跨来源待办 | 先明确各来源的读取权限、去重键、计数、状态同步、深链接和失败处理，再落实第 17 页右栏。单独评审接口与用例 |

**首版验收问题**　一个从未参加过工作坊的成员，能否从首页直接回到正在做的研究，找到自己的项目，并准确判断下一步该由谁处理？
