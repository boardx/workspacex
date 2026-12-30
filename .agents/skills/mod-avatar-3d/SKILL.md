---
name: mod-avatar-3d
description: >
  Profile 3D 化身与 ViewX 三维肖像雕刻引擎的活知识库：Bezier 曲面放样面部、Surface Nets
  连续 SDF 发型、半自发光插画材质、曲面贴合眼球视线与动态唇带口型同步、按需节流渲染与零贴图
  自包含 GLB 导出。动手改个人资料 3D Avatar、3D 办公室角色或数字专家三维形象之前必读。
---

# 3D 化身与三维肖像雕刻引擎（mod-avatar-3d） — 模块知识库

> 本文件是 `avatar-3d` 模块的**单一经验沉淀点**：把兄弟项目 ViewX（`viewx.us/avatar/`）经过
> 10,000 份合成画像验证的三维肖像雕刻、口型同步与零贴图 GLB 导出架构正式沉淀进 WorkspaceX，
> 让任何开发者（人类或 agent）都能跨模块（个人资料、3D 空间办公室、3D 会议室、数字专家访谈）
> 直接重用同一套三维角色能力，不再退回简陋几何体拼装。

## 一句话定位
承载个人资料页（`/profile#avatar-3d`）与全站空间协作场景（3D 办公室 / 3D 会议室）共用的参数化三维人物雕刻、语音口型神态驱动与 `.glb` / `.json` 资产导出引擎。

## 代码地图
- 页面与个人资料落点：`apps/web/app/profile/page.tsx`、`apps/web/app/profile/preview/page.tsx`、`apps/web/components/profile/profile-screen.tsx`、`apps/web/components/profile/profile-avatar-3d-section.tsx`
- ViewX 雕刻与口型核心库（跨场景可重用）：
  - `apps/web/lib/avatar-3d/viewx-sculpt.ts`（SVG Bezier 轮廓解析、超椭球曲面放样 `buildLoftedSolid`、扫描线曲面贴合 `buildProjectedSurface`、Surface Nets 连续 SDF 发型缓存 `getCachedViewxHairGeometry`、半自发光插画材质 `createViewxEditorialMaterial`）
  - `apps/web/lib/avatar-3d/viewx-head-rig.ts`（有机颌面头雕、曲面滑动视线虹膜与高光点、动态变形双层唇带 `SmileRibbon`、曲面贴合眼镜与空间配饰）
  - `apps/web/lib/avatar-3d/viewx-speech-motion.ts`（音节包络口型节奏 `buildSpeechRhythm` / `sampleSpeechFrame`、Web Speech 语音试听与静默降级、四维神态微调持久化）
  - `apps/web/lib/avatar-3d/viewx-export.ts`（零外部贴图 `GLTFExporter` 二进制 `.glb` 导出、Zod 严格校验的 `.json` 配方导入导出）
- 舞台、工作坊与空间复用消费方：`apps/web/components/avatar-3d/avatar-3d-stage.tsx`、`apps/web/components/avatar-3d/avatar-3d-studio.tsx`、`apps/web/lib/workspace-messaging/avatar-3d-catalog.ts`、`apps/web/lib/workspace-messaging/spatial-office-builder.ts`、`apps/web/components/workspace-messaging/avatar-customizer.tsx`、`apps/web/components/workspace-messaging/spatial-office-view.tsx`、`apps/web/components/workspace-messaging/spatial-meeting-scene.tsx`
- 契约与持久化单源：`packages/contracts/src/workspace-spatial-3d.ts`、`apps/api/src/infrastructure/workspace-messaging/pg-workspace-spatial-3d.ts`
- 回归测试：`apps/web/tests/ui/profile-avatar-3d.test.tsx`

## 关键契约与不变量（改代码前必读）
- **单一契约源**：所有持久化字段以 `packages/contracts/src/workspace-spatial-3d.ts` 的 `AvatarConfig` 为唯一权威；客户端播放与神态倍率（`speed` / `jaw` / `head` / `blink` / `pitch`）仅作本地表现层乘子，不污染服务端 schema（源自 ViewX `motion.js` 分层原则）。
- **二维插画坐标 → 网格边界一次性转三维**：面部、五官与配饰统一在二维肖像坐标系（`y` 向下、颈部枢轴 `y = 151`）采样，仅在写入 `BufferGeometry` 顶点时乘以 `VIEWX_UNIT = 0.00365` 转为世界米制 `Y-up`，保证 1.75m 全身骨骼、第一/三人称相机与 `.glb` 导出轴心完全一致。
- **共享缓存几何体禁止误释放**：Surface Nets SDF 发型网格带 `geometry.userData.sharedCached = true` 标记，任何场景释放函数必须使用 `disposeViewxSafe`（或跳过 `sharedCached`），严禁直接 `geometry.dispose()` 导致同屏其他角色发型缓冲区失效。
- **零外部贴图自包含原则**：五官、腮红、领口、镜框全部通过 `buildProjectedSurface` 与 `TubeGeometry` 沿 `skinAt(x, y)` 曲面网格化生成，不依赖 DOM `CanvasTexture`，确保 `GLTFExporter` 导出的单文件 `.glb` 在 Blender / QuickLook 中无贴图丢失。
- **设计系统与无障碍门禁**：舞台 `<canvas tabIndex={0}>` 必须保留左右/上下方向键旋转与 `Home` 复位；`IntersectionObserver` + `document.hidden` + `prefers-reduced-motion` 按需节流不可移除；UI 改动必跑 `apps/web/scripts/lint-design.sh`。

## 关联阶段 / ADR / 文档
- `.harness/instructions/uiux-standards.md`
- `.harness/instructions/deployment-verification-standard.md`

## 模块 SOP
1. 动手前：读本文件与 `packages/contracts/src/workspace-spatial-3d.ts`；确认改动是否同时影响 `/profile` 舞台、`SpatialOfficeView`、`SpatialMeetingScene` 与 `.glb` 导出。
2. 开发中：新增发型或配饰优先用 `viewx-sculpt.ts` 的轮廓/SDF 原语表达并接入缓存；UI 文案同步补齐 `apps/web/lib/i18n/namespaces/profile.ts` 中英双语；跑 `pnpm --filter web run lint:design` 与 `pnpm harness skills doctor`。
3. 交付：跑通 `apps/web/tests/ui/profile-avatar-3d.test.tsx` 及真实 Chromium WebGL 多视口（1280px 亮/暗 + 375px 移动端零溢出）截图走查。

## 踩坑与经验（append-only，最新在上）

- 2026-12-31：直接用 `SphereGeometry` + 标准 PBR 材质拼装 3D 头像会产生强烈的"塑料积木人"感与背光死黑阴影；迁移 ViewX 的三大核心做法——① Bezier 颌面超椭球放样 + `skinAt(x,y)` 曲面贴合五官，② Surface Nets SDF 连续网格化发型（按款式缓存），③ 半自发光插画材质（`color * 0.48 + emissive * 0.52, roughness 0.92`）配透明画布几何背景——能以极低包体实现插画级立体质感与流畅口型视线驱动（issue #8887 / PR #8922）。
- 2026-12-30：3D 预览舞台内的头顶 `THREE.Sprite` 铭牌在窄视口肖像景别下极易与顶部灯光/旋转悬浮按钮重叠或被上视锥裁切；舞台内部应传 `hideNameplate: true` 并改用顶栏下方独立分层的 Retina HTML 铭牌胶囊，仅在多人 3D 大空间保留三维空间 Sprite（issue #8887）。
- 2026-12-30：JSDOM 单测环境无 WebGL 上下文，直接 `new THREE.WebGLRenderer()` 会向 `stderr` 打印错误日志；必须先用离屏 `<canvas>` 探测 `webgl2`/`webgl` 可用性，不可用时无噪切换至立体矢量降级视图（issue #8887）。

## 知识回流规则（本文件怎么迭代——这是这个 skill 存在的意义）

1. **谁干活谁回流**：在本模块交付 feature/修 bug/做 review 时，踩到新坑、建立新做法、
   推翻旧假设 → 在同一个 PR（或紧随的小 PR）往上方"踩坑与经验"**追加**一条：
   `- YYYY-MM-DD：一句话结论（出处：PR/issue/postmortem 链接）`。append-only，不删旧条目
   （被推翻的旧经验标 ~~删除线~~ 并注明被哪条取代）。
2. **module coordinator 每 C-cycle 复盘**：检查本周期内本模块合并的 PR，有值得沉淀而
   没回流的，补写。
3. **结构变更**（新增章节/重组）走正常 review；追加"踩坑与经验"条目可随任意 PR 顺带。
4. 开源贡献者同权：任何人对本模块的经验修订都走 PR，以可验证事实为准，不看资历。
