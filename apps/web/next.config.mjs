import {boardProviderReceiptBuild} from './scripts/board-provider-receipt-build.mjs';
import { cpSync, existsSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareDesign3DAssets } from "./scripts/prepare-design-3d-assets.mjs";
import { releaseTypeCheck } from "./scripts/release-typecheck.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const releaseBuild = process.env.WORKSPACEX_RELEASE_BUILD === "1";
const desktopBuild = process.env.WORKSPACEX_DESKTOP_WEB_BUILD === "1";

/**
 * #1884：Monaco Editor 自托管（不接 CDN）——与仓库既有的 `mermaid`/`fabric` 走同一条路子：
 * npm 装的包被静态复制进 `public/`，浏览器不对外发起脚本请求。`@monaco-editor/react`
 * 默认行为是从 jsdelivr CDN 拉 `vs/loader.js`，那条路径在离线/CSP 受限环境下不可用——
 * 本仓门控与真栈 e2e 常跑在隔离环境里，不能依赖外网可达。
 *
 * 选择「复制预构建的 `monaco-editor/min/vs`（AMD 版）到 `public/monaco-editor/vs`，
 * 由 `@monaco-editor/react` 的 `loader.config({ paths: { vs: ... } })` 指过去」，
 * 而不是走 `monaco-editor-webpack-plugin` + ESM 打包：后者需要额外处理 Monaco 自带的
 * CSS（`editor.main.css`）与 worker chunk 命名/`MonacoEnvironment.getWorkerUrl` 手动接线，
 * 在 Next 14 app router 下两处都有已知坑；`min/vs` 是 monaco 官方发布的可直接部署产物，
 * AMD loader 自己处理 worker 加载，不需要额外的 webpack 配置。
 *
 * 复制发生在 `next.config.mjs` 求值期（`next dev`/`next build` 每次启动都会跑到这里）而
 * 不是 npm 生命周期钩子（`predev`/`prebuild`）——pnpm 默认不保证会跑除
 * `install`/`start` 外的 pre/post 钩子，写在这里则与 Next 的启动路径绑死，不依赖
 * 包管理器的钩子配置。`existsSync` 短路：源目录不变时跳过复制，不拖慢日常 `next dev`。
 */
const monacoVsSrc = join(__dirname, "node_modules/monaco-editor/min/vs");
const monacoVsDest = join(__dirname, "public/monaco-editor/vs");
if (existsSync(monacoVsSrc) && !existsSync(monacoVsDest)) {
  cpSync(monacoVsSrc, monacoVsDest, { recursive: true });
}

// Config-only checks import this module before the Web dependencies are installed.
if (existsSync(join(__dirname, "node_modules/next/package.json"))) {
  prepareDesign3DAssets(__dirname);

  // Ship only the classic worker runtime, not the unrelated mask tracker.
  // Both standalone images and desktop packages already bundle public/.
  for (const file of ["vision_bundle.js", "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm", "LICENSE", "NOTICE"]) {
    const source = join(__dirname, "node_modules/@mediapipe/tasks-vision", file);
    const target = join(__dirname, "public/meeting-background/vendor", file);
    if (!existsSync(target) || !readFileSync(source).equals(readFileSync(target))) cpSync(source, target);
  }

  // Offline vision trials use only the single-thread WASM backend, never a CDN.
  for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
    const source = join(__dirname, "node_modules/onnxruntime-web/dist", file);
    const target = join(__dirname, "public/local-vision/vendor", file);
    if (!existsSync(target) || !readFileSync(source).equals(readFileSync(target))) cpSync(source, target);
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Mirror the configured Studio rewrite without exposing the engine URL to the client.
  env: { NEXT_PUBLIC_AIDT_EXTERNAL_ENGINE: process.env.AIDT_ENGINE_URL?.trim() ? "1" : "0" },
  // Serve original images without the optional sharp/libvips optimizer.
  images: { unoptimized: true },
  // Both release images and desktop builds use a traced standalone runtime; dev/e2e keep their current output.
  ...(releaseBuild || desktopBuild ? {
    output: "standalone",
  } : {}),
  ...(releaseBuild || desktopBuild ? {
    // E2E fixtures reference server workspaces absent from the Web builder.
    // Development/CI still typecheck the full tsconfig.json, including tests.
    typescript: {
      tsconfigPath: "tsconfig.release.json",
      ...(desktopBuild && process.env.WORKSPACEX_DESKTOP_SKIP_TYPECHECK === "1"
        ? { ignoreBuildErrors: true }
        : {}),
    },
    ...(desktopBuild && process.env.WORKSPACEX_DESKTOP_SKIP_TYPECHECK === "1"
      ? { eslint: { ignoreDuringBuilds: true } }
      : {}),
  } : {}),
  /**
   * ⚠ 2026-08-18 实测（真栈 + 真实百炼 `qwen3.8-max` 跑 pptx skill 试跑）：
   * Next 的 rewrite 代理**默认 30s 就掐断连接**（`proxyTimeout` 未配时的内建默认），
   * 而一次把 20KB 的 `SKILL.md` 当 system prompt 的真实模型调用，实测
   * 开思考 200-300s、关思考也要 33.5s——**两种都超过 30s**。
   *
   * 掐断之后的症状极具误导性：不是超时报错，而是 `socket hang up` →
   * 代理回一个**纯文本** `Internal Server Error` → 前端 `JSON.parse` 崩掉，
   * 界面上显示 `Unexpected token 'I', "Internal S"... is not valid JSON`。
   * 看起来像前端解析 bug，实际是代理超时。（解析那一半已在
   * `lib/api-client.ts` 一并修掉，见那里的长注释；但**根因是这条超时**。）
   *
   * ⚠ 这条 rewrite 代理只在 e2e / 同源代理部署里生效（`FULLSTACK_E2E_API_ORIGIN` /
   *   `CHAT_READ_E2E_API_ORIGIN`），生产里浏览器直连 API。所以这条改动修的是
   *   **门控与本地验证够不够得着长模型调用**，不是生产超时——生产那一半的正解是
   *   把长调用转异步（同 `AgentRun` 已有的提交→轮询形态，R9「>10s 转异步任务」），
   *   不是把每一层网关超时都往上调。
   *
   * 300s 取自实测上界（开思考的最坏情况）再留一点余量，不是拍脑袋。
   */
  experimental: {
    // Our custom webpack hook disables Next's default workers. Isolate each
    // compiler so a cold full build can release its heap between targets.
    webpackBuildWorker: true,
    // Next 14 traces its optional optimizer's top-level require even when images
    // are unoptimized. Exclude only that unused server-trace dependency family.
    outputFileTracingExcludes: {
      'next-server': [
        '**/node_modules/sharp{,/**}',
        '**/node_modules/.pnpm/sharp@*{,/**}',
        '**/node_modules/@img/sharp-*{,/**}',
        '**/node_modules/.pnpm/@img+sharp-*{,/**}',
      ],
    },
    proxyTimeout: 300_000,
    // The release builder shares its host with other images. Allow a second
    // page worker when available, but keep memory-heavy server builds serial.
    ...(releaseBuild || desktopBuild ? {
      // Next 14 traces workspace packages and pnpm links from the monorepo root.
      outputFileTracingRoot: join(__dirname, "../.."),
    } : {}),
    ...(releaseBuild || desktopBuild ? {
      cpus: releaseBuild && !desktopBuild ? Math.min(2, availableParallelism()) : 1,
      parallelServerCompiles: false,
      parallelServerBuildTraces: false,
    } : {}),
  },
  eslint: { dirs: ["app", "components", "lib"] },
  // 生产门控校验用独立的 dist 目录：否则 `next dev` 与 `next build` 争抢 .next，
  // 会出现 "Cannot find module ./vendor-chunks/..." 这类假故障。
  distDir: process.env.NEXT_DIST_DIR || ".next",
  /**
   * DA-19 —— `@copilotkit/react-core/dist/v2/index.mjs`（`@copilotkit/react-core/v2`
   * 的唯一公开入口，`CopilotKit`/`useAgent`/`useCopilotKit` 都从这里导出，见
   * `package.json` 的 `exports` 表——没有能绕开它单独拿到这些 API 的子路径）在模块
   * 顶层无条件 `import "./index.css"`，那份 CSS 是 Tailwind v4 编译产物
   * （`@layer properties`/`@layer base` 等语法）。本仓 `postcss.config` 走的是
   * Tailwind v3 一代插件，处理到这份文件时报
   * `` `@layer base` is used but no matching `@tailwind base` directive is present ``
   * ——不是某个具体组件的 bug，是两代 Tailwind 语法在同一条 PostCSS 管线里天然不兼容，
   * 实测（DA-19 e2e 三轮：直接删本仓自己的 import 无效，因为 import 在依赖包内部；
   * 清空 webpack 持久化缓存无效，因为它是模块图的一部分，不是缓存伪影）。
   *
   * 用 `NormalModuleReplacementPlugin` 把这一个资源路径换成本仓自己的空 CSS 文件
   * （`lib/empty-copilotkit-v2-styles.css`）——只影响这一份样式表的内容，不改变
   * `CopilotKit`/`useAgent` 等运行时 API 的任何行为（它们都不依赖这份样式），也不
   * 影响其它任何路由或依赖包的 CSS 处理。`@copilotkit/react-ui/styles.css`
   * （`globals.css` 已引入的那份，见其头注）是完全独立的另一个包/文件，不受影响。
   */
  webpack(config, { webpack, isServer, dev }) {
    if (releaseBuild && !desktopBuild && !dev && !isServer && nextConfig.distDir === ".next") {
      config.plugins.push(releaseTypeCheck(__dirname, nextConfig.typescript.tsconfigPath));
    }
    const receiptBuild=boardProviderReceiptBuild(process.env);
    if(receiptBuild){
      // Replace only the no-op observer dependency; actual provider/host code remains unchanged.
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^\.\.\/\.\.\/lib\/whiteboard-provider-observer$/,join(__dirname,'e2e/support/board-provider-receipt-adapter.ts')));
      config.plugins.push(new webpack.DefinePlugin({'process.env.WSX_BOARD_RECEIPT_BINDING':JSON.stringify(receiptBuild.binding),'process.env.WSX_BOARD_RECEIPT_MARKER':JSON.stringify(receiptBuild.marker)}));
    }

    /**
     * #2926: `@copilotkit/runtime/v2` currently depends on
     * `@ai-sdk/google-vertex@3.x`, whose latest compatible
     * `@ai-sdk/provider-utils@3.0.36` still contains `import(id)` as a Node 18
     * fallback. Webpack cannot statically resolve that expression and reports
     * this warning while compiling the server-only CopilotKit route.
     *
     * Upstream tracks the same expression at vercel/ai#18545. Its first v6
     * backport is provider-utils 4.0.42 (vercel/ai#18559); provider-utils 5 also
     * removes the parsed expression. Neither major is compatible with the
     * provider@2 contract used by google-vertex@3, and CopilotKit 1.70.1 still
     * declares google-vertex ^3.0.97. Keep the working dependency graph and
     * ignore precisely this module/message pair until CopilotKit moves to a
     * compatible AI SDK line. This does not suppress warnings from any other
     * module or any other warning emitted by provider-utils.
     */
    config.ignoreWarnings = [
      ...(config.ignoreWarnings ?? []),
      {
        module: /@ai-sdk[\\/]provider-utils[\\/]dist[\\/]index\.mjs$/,
        message: /^Critical dependency: the request of a dependency is an expression$/,
      },
    ];
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(
        /@copilotkit[\\/]react-core[\\/]dist[\\/]v2[\\/]index\.css$/,
        join(__dirname, "lib/empty-copilotkit-v2-styles.css"),
      ),
    );
    /**
     * 深度 S8（#3988）：幻灯片导出在浏览器里用 pptxgenjs。它的 ES 构建在**只有 node 才走**的
     * 写文件分支里 `import("node:fs")` / `import("node:https")`；包自己的 `browser` 字段已经把
     * `fs` / `https` 映射成 false，但 webpack 先拒掉了 `node:` 这个 scheme，映射没机会生效，
     * 整个 Next 构建就挂了。这里只对 pptxgenjs 发出的这两个请求去掉 `node:` 前缀、只在客户端
     * 构建里——之后交给包自己的 `browser` 映射，别的依赖、服务端构建都不受影响。
     */
    if (!isServer) {
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:(fs|https)$/, (resource) => {
          if (/[\\/]pptxgenjs[\\/]/.test(resource.context ?? "")) resource.request = resource.request.slice("node:".length);
        }),
      );
    }
    return config;
  },
  /**
   * 2026-08-25（#2044，人类原话「路由要改为 chat，不要 chat/copilotkit-v2，潜入到
   * 整体框架」）：方向对 #2026 翻转过来——CopilotKit v2 体验现在**原生**住在
   * `/chat`（`app/chat/page.tsx` 直接渲染，不再 redirect），旧灰度地址
   * `/chat/copilotkit-v2{,/:threadId}` 反向薄跳转到新地址（路由文件保留，兼容
   * 书签/在途 PR，下一轮再清）。
   *
   * 仍放 HTTP 层而不是页面组件里——#2026 两次实测的教训原样适用：App Router 的
   * 组件级 `redirect()` 在 dev 动态渲染下退化成 meta-refresh 客户端跳转，
   * Playwright `page.goto()` 因原导航被新导航中止而报 `net::ERR_ABORTED`
   * （预热 API 路由无效，是渲染层跳转机制本身）。
   *
   * Project and personal deep links now share the workbench. Query scope is
   * resolved by CopilotKitV2ShellRoute; legacy URLs remain compatible.
   */
  async redirects() {
    return [
      { source: "/m/:ticket", destination: "/workspace/meetings?invite=:ticket", permanent: false },
      { source: "/chat/legacy", destination: "/chat", permanent: false },
      {
        source: "/chat/copilotkit-v2",
        destination: "/chat",
        permanent: false,
      },
      {
        source: "/chat/copilotkit-v2/:threadId",
        destination: "/chat/:threadId",
        permanent: false,
      },
    ];
  },
  // Keep inference workers (including SDK metrics) strictly on-origin.
  async headers() {
    return ["/meeting-background/segmenter.js", "/meeting-background/face.js", "/local-vision/infer.js"].map(source => ({
      source,
      headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'" }],
    }));
  },
  async rewrites() {
    // Keep personal bookmarks canonical; project query links are handled by
    // the same workbench route without losing their project/thread scope.
    const beforeFiles = [{
      source: "/aidt-cloud-bridge/:path*",
      destination: "/api/aidt-cloud/:path*?projectWorkshop=1",
    }, {
      source: "/chat",
      has: [{ type: "query", key: "thread", value: "(?<threadId>.+)" }],
      missing: [{ type: "query", key: "projectId" }],
      destination: "/chat/:threadId",
    }];

    const aidtOrigin = process.env.AIDT_ENGINE_URL?.trim().replace(/\/+$/, "");
    const aidtEngineRewrites = aidtOrigin
      ? [
          { source: "/_aidt/api/:path*", destination: `${aidtOrigin}/api/:path*` },
          { source: "/_aidt/:path*", destination: `${aidtOrigin}/:path*` },
        ]
      : [
          { source: "/_aidt/api", destination: "/api/aidt-cloud" },
          { source: "/_aidt/api/:path*", destination: "/api/aidt-cloud/:path*" },
          { source: "/_aidt", destination: "/_aidt/index.html" },
          { source: "/aidt-studio", destination: "/_aidt/index.html" },
          { source: "/aidt-studio/:path*", destination: "/_aidt/:path*" },
        ];

    const fullstackApiOrigin = process.env.FULLSTACK_E2E_API_ORIGIN;
    const apiOrigin = fullstackApiOrigin ?? process.env.CHAT_READ_E2E_API_ORIGIN;
    if (!apiOrigin) {
      return aidtEngineRewrites.length > 0
        ? { beforeFiles, afterFiles: aidtEngineRewrites }
        : { beforeFiles };
    }
    const brokenFilesRoute = process.env.FULLSTACK_E2E_BREAK_CONTROLLER === "artifacts";
    const prefix = fullstackApiOrigin ? "/__fullstack_api" : "";

    // Browser E2E gates must traverse the real API; the test-only same-origin proxy
    // 跨端口 CORS 配置扩张成产品运行时改动。正式 `/chat` 页面本身不被改写。
    const afterFiles = [
      ...aidtEngineRewrites,
      // AIDT course registry: only the three approved API resource paths. Native
      // /aidt and /aidt/:projectId remain frontend workspaces.
      { source: `${prefix}/aidt/courses`, destination: `${apiOrigin}/aidt/courses` },
      { source: `${prefix}/aidt/courses/:courseId/groups`, destination: `${apiOrigin}/aidt/courses/:courseId/groups` },
      { source: `${prefix}/aidt/courses/:courseId/groups/:projectId`, destination: `${apiOrigin}/aidt/courses/:courseId/groups/:projectId` },
      // Already covered by the ingestion-runs family below; keep the approved raw
      // byte route explicit for the controller-literal coverage check as well.
      { source: `${prefix}/ingestion-runs/:ingestionRunId/content`, destination: `${apiOrigin}/ingestion-runs/:ingestionRunId/content` },
      { source: `${prefix}/report-files`, destination: `${apiOrigin}/report-files` },
      { source: `${prefix}/report-files/:path*`, destination: `${apiOrigin}/report-files/:path*` },
      { source: `${prefix}/surveys/:path*`, destination: `${apiOrigin}/surveys/:path*` },
      { source: `${prefix}/public/surveys/:path*`, destination: `${apiOrigin}/public/surveys/:path*` },
      { source: `${prefix}/auth/:path*`, destination: `${apiOrigin}/auth/:path*` },
      { source: `${prefix}/identity/:path*`, destination: `${apiOrigin}/identity/:path*` },
      // 首页项目预览（#4698）：`/home` 同时是前端页面前缀，所以只逐条放行这一个 API 路径，
      // 不写 `/home/:path*` 通配——通配会吃掉以后 `/home` 下的前端子页面。
      { source: `${prefix}/home/project-previews`, destination: `${apiOrigin}/home/project-previews` },
      // #3967: Board HTTP follows the same-origin full-stack proxy while its authenticated
      // WebSocket uses NEXT_PUBLIC_API_WS_URL directly. Both the collection and nested
      // resource routes are needed; :path* does not cover the bare collection.
      { source: `${prefix}/whiteboards`, destination: `${apiOrigin}/whiteboards` },
      { source: `${prefix}/public/whiteboard-shares/:path*`, destination: `${apiOrigin}/public/whiteboard-shares/:path*` },
      { source: `${prefix}/whiteboards/:path*`, destination: `${apiOrigin}/whiteboards/:path*` },
      // Public operations, AI proposals and room APIs share the authenticated proxy.
      { source: `${prefix}/v1/whiteboards/:path*`, destination: `${apiOrigin}/v1/whiteboards/:path*` },
      // Iteration 02 library uses the organization tag catalog through the same
      // authenticated proxy. Keep bare list/create and nested rename/delete routes.
      { source: `${prefix}/whiteboard-tags`, destination: `${apiOrigin}/whiteboard-tags` },
      { source: `${prefix}/whiteboard-tags/:path*`, destination: `${apiOrigin}/whiteboard-tags/:path*` },
      // F965：审计检索唯一面 `GET /provenance`（identity 与 artifact 两束共写、
      // provenance.controller.ts 唯一读端）。裸路径、无 `:path*`——同上面 `/capabilities`
      // `/blueprints` `/skills` 那个坑：这条路径此前**从未有过前端真实调用方**
      // （`lib/live-provenance.ts` 的 `queryProvenance` 在 F965 之前零调用点），所以
      // 缺这条 rewrite 一直没被撞到过。实测（F965 真栈截图取证，issue #1627）：缺了它，
      // 前端打到 Next 自己的 404 HTML，`成果沉淀 · 审计与反馈` 区显示
      // 「审计事件读取失败：HTTP 404」——看起来像后端没实现，实际是路由没接（与
      // `/blueprints`/`/messages` 那两条注释描述的同一类坑，只是这次真的踩上了）。
      { source: `${prefix}/provenance`, destination: `${apiOrigin}/provenance` },
      // #458：Agent 目录的读与写。`/capabilities` 自己是 GET 列表，`/capabilities/mutate`
      // 是写——两条都要写出来，`:path*` 匹配不到没有后缀的那一条。
      { source: `${prefix}/capabilities`, destination: `${apiOrigin}/capabilities` },
      { source: `${prefix}/capabilities/:path*`, destination: `${apiOrigin}/capabilities/:path*` },
      // #496：画布模板注册表的读与写。`/canvas/templates` 自己既是 GET 列表也是
      // POST 新建（两个方法一条路径），`:path*` 匹配不到没有后缀的那一条 ——
      // 与上面 `/capabilities` 逐字同一个坑，所以同样写两条。
      { source: `${prefix}/canvas/templates`, destination: `${apiOrigin}/canvas/templates` },
      /**
       * issue #3492：`/canvas/:path*` 是通配，它同样会吃掉 `app/canvas/[screen]/page.tsx`
       * 这个**前端动态路由**——afterFiles rewrites 在动态路由**之前**匹配，于是
       * `/canvas/template-admin` 被代理到 API，整页刷新拿到 `{"error":"not_found"}`
       * 的 **JSON 文档**而不是页面（实测 25022 端口，`Content-Type: application/json`）。
       * **这是 #2021（`/chat/:path*` 吃掉 `/chat/copilotkit-v2/[threadId]`）的同型第二次**，
       * 那条注释就在本文件下面，写着同样的成因。
       *
       * 这次不走 #2021 的解法（把通配收窄成 API 命名空间枚举）：`/canvas/` 下的 API
       * 命名空间今天有 9 个（templates / instances / agenda-segments / ai-rounds / claims /
       * conflicts / orgs / projects / whitespace-rules，契约 `canvas.operations` 实测），
       * 枚举表会漏——#2090 就是 `/chat/${ns}` 那张枚举表漏掉 `asr-draft` 栽的。
       * 改为**放行前端屏**：屏是有限且封闭的一张表（`lib/canvas-screens.ts` 的
       * `CANVAS_SCREENS`，`[screen]` 路由认不出就 `notFound()`），新增 API 路由不需要
       * 动这里。放行规则的 `destination` 是内部路径，afterFiles rewrite 自带
       * `check: true`，命中后立刻解析到 `app/canvas/[screen]/page.tsx`。
       *
       * ⚠ 必须排在通配**之前**：afterFiles 按声明顺序匹配，通配先命中就直接代理走了。
       * ⚠ 这张屏清单与 `CANVAS_SCREENS` 的一致性由
       *   `tests/canvas-screen-rewrite.test.ts` 机械核对（少放行一个屏就红），
       *   不靠谁记得两边一起改。
       */
      ...["template-admin", "template-editor", "segment-binding", "editor", "ai-draft", "backflow"]
        .map((screen) => ({ source: `${prefix}/canvas/${screen}`, destination: `/canvas/${screen}` })),
      { source: `${prefix}/canvas/:path*`, destination: `${apiOrigin}/canvas/:path*` },
      // F173（#991 BP-01）：蓝本的读与写。`/blueprints` 自己既是 GET 列表也是
      // POST 新建 —— 与上面 `/capabilities`、`/canvas/templates`、`/skills` 逐字
      // 同一个坑：`:path*` 匹配不到没有后缀的那一条，所以**两条都要写**。
      // 缺了裸路径那条，前端打到的是 Next 的 404 HTML，症状是
      // `Unexpected token '<'`（JSON.parse 到了 `<!DOCTYPE`），而不是一个像样的报错。
      { source: `${prefix}/blueprints`, destination: `${apiOrigin}/blueprints` },
      { source: `${prefix}/blueprints/:path*`, destination: `${apiOrigin}/blueprints/:path*` },
      // #520：Skill 目录的读与写。`/skills` 自己既是 GET 列表也是 POST 建草稿，
      // `/skills/:id` 与 `/skills/:id/disable` 走 `:path*` ——
      // **这是同一个坑的第三次**（前两次就写在上面 `/capabilities` 与
      // `/canvas/templates` 的注释里）。缺了裸路径那一条，`/skill` 前端会静默打到
      // Next 自己的 404 而不是 API，表现成「后端没实现」，而不是「路由没接」。
      { source: `${prefix}/skills`, destination: `${apiOrigin}/skills` },
      { source: `${prefix}/skills/:path*`, destination: `${apiOrigin}/skills/:path*` },
      // F176：消息级评价（`POST /messages/:messageId/rating`，F68 契约）。
      // ⚠ path 前缀是 `/messages` 而不是 `/chat/...`——契约把它挂在消息本身上，
      //   因为评价的主语是消息，而消息同时属于 chat（可见性）与 skills（归因）两束。
      //   少了这条 rewrite，前端拿到的是 Next 返回的 404 HTML，
      //   报错长成 `Unexpected token '<'`——一个看起来像 JSON 解析 bug 的路由缺失。
      { source: `${prefix}/messages/:path*`, destination: `${apiOrigin}/messages/:path*` },
      /**
       * #595：`/admin/*` —— 后台管理面（`/admin/skills/url-imports`、
       * `/admin/skills/starter-pack-imports`、`/admin/agents/starter-pack-imports` …）。
       *
       * ⚠ 这一条是**接 controller 时才发现必须补的**，发现方式值得记下来：
       *   `admin` 原本整个前缀都躺在 `rewrite-coverage-allowlist.json` 的棘轮名单里，
       *   ⇒ 门是**绿的**，而那个绿的含义是「这条缺口是已登记的历史债」，
       *   **不是**「前端够得到」。⇒ 新写的 `/admin/skills/url-imports` 从浏览器打过去
       *   会被 Next 自己接住返回 404 HTML，前端 `JSON.parse` 报
       *   `Unexpected token '<'`，看起来完全像「后端没实现」。
       *
       * ⚠ 这直接卡住 #595 的验收第 4 条（导入后能在 `/chat` 里选中并调用）——
       *   段 3 的前端根本发不出这个请求。所以补 rewrite 不是顺手整理，是前置条件。
       *
       * 🔴 ⚠⚠ **这里必须逐条写 `/admin/skills` 与 `/admin/agents`，绝不能图省事写
       *        `${prefix}/admin/:path*`。**
       *
       * 我第一版就是那么写的，实测发现它会**吃掉前端自己的页面**：
       *   · `apps/web/app/admin/page.tsx` 与 `app/admin/[module]/page.tsx` 是**真实前端路由**
       *     （`/admin/agent`、`/admin/skill`、`/admin/model`、`/admin/mcp`、`/admin/members` …，
       *     `core-loop.spec.ts:128` 与 `capability-mutate-smoke.spec.ts:51` 都在 `page.goto` 它们）；
       *   · `chat-read` 那套 e2e 的 `prefix` 是**空字符串**（只有 fullstack 那套才是
       *     `/__fullstack_api`）⇒ `${prefix}/admin/:path*` 会变成裸的 `/admin/:path*`，
       *     把上面那些**前端页面**整片代理到 API 去。
       *
       * ⚠ 之所以今天没炸，纯粹是**单复数不同**：前端是 `/admin/skill`、`/admin/agent`（单数），
       *   API 是 `/admin/skills/…`、`/admin/agents/…`（复数）。这是一条**很细的区别**，
       *   ⛔ 谁要加 `/admin` 下的新 API 路由，请先确认它不会撞上 `app/admin/[module]`
       *   那个动态段，并在这里**逐条**加，而不是放宽成通配。
       *
       * ⚠ 没有配裸 `${prefix}/admin/skills`：本仓当前没有 controller 注册裸的
       *   `/admin/skills`（只有 `/admin/skills/url-imports` 与
       *   `/admin/skills/starter-pack-imports`）。⛔ 哪天有了，必须同时补裸路径那一条——
       *   `:path*` 匹配不到没有后缀的那一条，这个坑本文件上面已经栽过三次。
       */
      // Display metadata has an independent administrator read/write surface.
      // Keep both exact paths; never proxy the frontend /admin/:module pages.
      { source: `${prefix}/admin/entity-display-updates`, destination: `${apiOrigin}/admin/entity-display-updates` },
      { source: `${prefix}/admin/entity-display-updates/:path*`, destination: `${apiOrigin}/admin/entity-display-updates/:path*` },
      { source: `${prefix}/admin/skills/:path*`, destination: `${apiOrigin}/admin/skills/:path*` },
      { source: `${prefix}/admin/agents/:path*`, destination: `${apiOrigin}/admin/agents/:path*` },
      { source: `${prefix}/admin/tools/:path*`, destination: `${apiOrigin}/admin/tools/:path*` },
      // #552：双重门禁的三条路径（`/skill-versions/:versionId/security-scan|submit|review`）。
      // `SkillReviewController` 是 `@Controller()`（空前缀），所以路径是**裸的**
      // `/skill-versions/...`，**不在 `/skills/` 下面** —— 上面那条 `/skills/:path*`
      // 匹配不到它。少这一条不会失败在网络层，而是被 Next 自己接住返回 404 HTML，
      // 前端 `JSON.parse` 报 `Unexpected token '<'`，看起来像「后端没实现」。
      // **这是同一个坑的第六次**（前五次是 /capabilities、/canvas/templates、/skills、
      // /agent-runs、/recording，注释都还在上面）。裸 `/skill-versions` 今天没有任何
      // 操作命中，仍然写出来 —— 这正是 `/threads` 那条留下的教训。
      { source: `${prefix}/skill-versions`, destination: `${apiOrigin}/skill-versions` },
      { source: `${prefix}/skill-versions/:path*`, destination: `${apiOrigin}/skill-versions/:path*` },
      // F962：试跑异步轮询读，`GET /skill-trial-runs/:trialRunId`。`SkillTrialRunController`
      // 也是 `@Controller()`（空前缀），路径是裸的 `/skill-trial-runs/...`——**不在**
      // `/skill-versions/` 下面（提交 `POST .../trial-run` 挂在 `skill-versions` 下、
      // 结果轮询读挂在独立的裸路径下，两者前缀不共享，与上面 `/workshops` vs `/projects`
      // 同一种"同一件事两个路径空间"的形状）。**这是同一个坑的第 N+1 次**（本文件前面
      // 十几条注释都在讲同一件事：漏了裸路径不会失败在网络层，会被 Next 自己接住
      // 返回 404 **HTML**，前端表现成"查不到"而不是"路由没接"）。
      // 实测复现（2026-08-19/20，`skill-agent-import-usecase-audit.spec.ts` ③，issue #1608）：
      // 加了轮询逻辑后 GET 仍然稳定 404，一度怀疑是提交后短暂不可见的竞态——用
      // Playwright trace 网络快照核对响应体才发现 `mimeType: text/html`，是 Next 自己的
      // 404 页，不是 API 的 JSON 404。轮询逻辑本身没有问题，问题在这一条缺失的 rewrite。
      { source: `${prefix}/skill-trial-runs/:path*`, destination: `${apiOrigin}/skill-trial-runs/:path*` },
      // 实测（真栈 e2e，`skill-agent-import-usecase-audit.spec.ts` ②）——**这是同一个坑
      // 的第 N 次，且这次没有任何一条注释提前警告过**：`asset-directory.controller.ts`
      // 的五个端口（`GetAssetDirectory`/`ReadAssetFile`/`WriteAssetFile`/`DeleteAssetFile`/
      // `RenameAssetFile`，全部挂在 `/assets/:assetKind/:assetId/files...` 下）此前
      // 没有任何一条 rewrite。在这套「同源代理前缀」的浏览器门控下，`AgSkillEditor`
      // 打出去的每一次真实数据读写都被 Next 自己接住返回 404 HTML，`apiRequest` 的
      // `JSON.parse` 崩在 `<!DOCTYPE`，界面表现为「接口错误……已回退 mock」——
      // 症状与上面五次一模一样，只是这次连累的是 #848/#881 那条"文件浏览器 +
      // code editor"链路：它在任何走这套代理的环境里（包括这条 e2e 本身）从未真的
      // 读到过一次真实文件。不存在裸 `/assets` 路径，一条 `:path*` 够。
      { source: `${prefix}/assets/:path*`, destination: `${apiOrigin}/assets/:path*` },
      // #548：模型池。`/models` 裸路径是 POST 接入（**凭据进入系统的唯一入口**），
      // `/models/:id/admission-tests` 走 `:path*` —— **同一个坑的第七次**（含上面
      // `/skill-versions` 那条，这两条是同一天先后撞上的），前五次的注释就在本文件
      // 上下：/capabilities、/canvas/templates、/skills、/agent-runs、/recording。
      // 缺了裸路径那一条不会失败在网络层，而是被 Next 接住返回 404 **HTML**，
      // 前端读到的是「后端没实现」，查起来极贵。
      { source: `${prefix}/models`, destination: `${apiOrigin}/models` },
      { source: `${prefix}/models/:path*`, destination: `${apiOrigin}/models/:path*` },
      // `/model-calls` 的两条一并写下：`routeModelCall` / `assembleSystemPrompt` 尚未接线
      // （见 `model.controller.ts` 文件头），但前缀在这里缺位正是上面那个坑的复现条件，
      // 而 rewrite 指向一条不存在的后端路由只会得到后端自己的 404 JSON —— 那是**正确**
      // 的失败形态，比 Next 的 404 HTML 好查。
      // fb2（产品反馈闭环）：`feedback-loop.ts` 挂了 5 条 operation，裸路径 `/feedback`
      // 与 `/feedback/counts` 缺位是同一个坑的复现——见上面 `/models` 那条注释的完整
      // 论证，这里不重复：缺了裸路径不会失败在网络层，会被 Next 接住返回 404 HTML。
      { source: `${prefix}/feedback`, destination: `${apiOrigin}/feedback` },
      { source: `${prefix}/feedback/:path*`, destination: `${apiOrigin}/feedback/:path*` },
      // UC-17.8 B3.2（统一收件箱）：`inbox.ts` 挂了 `listInbox`（裸 `/inbox`）与
      // `getInboxCounts`（`/inbox/counts`）——同一个坑的复现，理由同上面 `/feedback` 那条。
      { source: `${prefix}/inbox`, destination: `${apiOrigin}/inbox` },
      { source: `${prefix}/inbox/:path*`, destination: `${apiOrigin}/inbox/:path*` },
      // UC-17.8 B4.3（PM 设计工作台）：`design-workbench.ts` 挂了裸 `/pm-designs`
      // 与 `/pm-designs/:projectId` 等——同一个坑的复现，理由同上面 `/inbox` 那条。
      { source: `${prefix}/pm-designs`, destination: `${apiOrigin}/pm-designs` },
      { source: `${prefix}/pm-designs/:path*`, destination: `${apiOrigin}/pm-designs/:path*` },
      // 迭代 22（发布与分享）：分享链接是给**没登录的人**点的，同 `/public/surveys` 那条。
      // 少了它，分享页在同源代理的部署上拿到的是 Next 自己的 404 HTML——而症状是
      // `Unexpected token '<'`，看起来像前端解析 bug（api-client 里那段注释说的就是这个）。
      { source: `${prefix}/public/design-shares/:path*`, destination: `${apiOrigin}/public/design-shares/:path*` },
      { source: `${prefix}/model-calls`, destination: `${apiOrigin}/model-calls` },
      { source: `${prefix}/model-calls/:path*`, destination: `${apiOrigin}/model-calls/:path*` },
      // issue #2664（异步子任务派发）：`subtask-run.controller.ts` 挂了
      // `POST /internal/subtask-runs`——deep-agent-service 用它回调子任务结果。
      // 同一个坑的又一次复现：缺了这条，`lint-rewrite-coverage.mjs --strict` 判定
      // 这条 controller 路由前端够不到（会被 Next 接住返回 404 HTML）。
      { source: `${prefix}/internal/:path*`, destination: `${apiOrigin}/internal/:path*` },
      // #466：recording controller（#465 暴露）。**这是同一个坑的第五次** ——
      // 前四次分别是 /capabilities、/canvas/templates、/skills、/agent-runs，
      // 注释都还在上面。缺了这条，`/recording/sessions` 不会失败在网络层，
      // 而是被 Next 自己接住返回 404 HTML，前端拿到 `Unexpected token '<'`，
      // 表现成「后端没实现」而不是「路由没接」。
      // recording 的路径永远带后缀（/sessions、/sessions/:id/segments …），
      // 没有裸路径那一条，所以这里只需要 `:path*`。
      { source: `${prefix}/recording/:path*`, destination: `${apiOrigin}/recording/:path*` },
      // issue #652：`FilesRetentionController` 是 `@Controller()`（空前缀），GET/PUT
      // 都打同一个裸路径 `/retention-policy`（无子路径、无 `:path*` 可用）——
      // 与上面 `/capabilities`、`/canvas/templates` 那几条同一个坑：不写这条，
      // `startRecording` 前置的“配置保留期”从浏览器根本发不出请求，会被 Next 自己
      // 接住返回 404 HTML，而不是 API 的 403/422。
      { source: `${prefix}/retention-policy`, destination: `${apiOrigin}/retention-policy` },
      // Cloud file compliance jobs are polled by id; keep both the task and receipt reads
      // on the API origin so Next never turns a valid controller route into a 404 HTML page.
      { source: `${prefix}/deletion-tasks/:path*`, destination: `${apiOrigin}/deletion-tasks/:path*` },
      // Phase 04 Interview Studio：集合路由承载历史列表，子路由承载专家与快捷访谈。
      // 两条都需要，否则 Next 会把请求接成 404 HTML，客户端表现为 Unexpected token '<'。
      { source: `${prefix}/interviews`, destination: `${apiOrigin}/interviews` },
      { source: `${prefix}/interviews/:path*`, destination: `${apiOrigin}/interviews/:path*` },
      // 2026-09-08 全局通知中心（contracts/notifications.ts）：裸路径 + 子路径双条目，
      // 少任一条都会被 Next 接成 404 HTML（`lint-rewrite-coverage` 门控实测抓到）。
      { source: `${prefix}/notifications`, destination: `${apiOrigin}/notifications` },
      { source: `${prefix}/notifications/:path*`, destination: `${apiOrigin}/notifications/:path*` },
      // Phase C: Local-First 访客资产认领与离线 Outbox 同步路由（local-sync.controller.ts）
      { source: `${prefix}/sync/:path*`, destination: `${apiOrigin}/sync/:path*` },
      // ⚠ 2026-08-25（issue #2021 实测抓到）：这里原来是一条 `/chat/:path*` 兜底——
      // Next 的 afterFiles rewrites 在**动态路由之前**匹配（官方文档明写的顺序：
      // afterFiles = after pages/public files, BEFORE dynamic routes），于是新增的
      // `/chat/copilotkit-v2/[threadId]` 页面永远轮不到：整页刷新拿到的是 API 的
      // `{"error":"not_found"}` JSON 文档。静态路由（`/chat/copilotkit-v2` 裸段）
      // 不受影响，这就是"发消息正常、刷新即坏"这个形态的全部成因——也是该 spec
      // 此前从未绿过的真根因（不是机器负载）。收窄为 API 侧真实存在的 9 个
      // `/chat/*` 命名空间（grep controllers 实测清单），每个裸路径 + `:path*`
      // 双条目（`/capabilities`/#458 同一个坑的同一个解法）。
      // issue #2090：上面这份枚举是「grep controllers 实测清单」——`AsrDraftGateway`
      // 是 `WS @WebSocketGateway`，不是 `@Controller()`，没被那次 grep 扫到，
      // `/chat/asr-draft` 漏出了枚举表。浏览器发起的 `WS /chat/asr-draft` 握手落在
      // Next dev 自己身上（没有这个路由），`waitForSocketOpen` 走 error 分支 reject，
      // composer 麦克风表现为"点了没反应，紧接着报『无法启动语音识别，请重试』"。
      ...[
        "approval-requests", "artifacts", "citations", "messages", "presets",
        "projects", "tasks", "threads", "visibility", "asr-draft",
        // 2026-09-29：契约里有、此前漏掉的三个 `/chat/*` 命名空间（`chat.ts`）。
        "agent-runs", "observer-grants", "realtime-digital-human", "shares",
      ].flatMap((ns) => [
        { source: `${prefix}/chat/${ns}`, destination: `${apiOrigin}/chat/${ns}` },
        { source: `${prefix}/chat/${ns}/:path*`, destination: `${apiOrigin}/chat/${ns}/:path*` },
      ]),
      // #467：对话内临时挂载 skill。`SkillMountController` 是 `@Controller()`（空前缀），
      // 路径就是裸的 `/threads/:threadId/skill-mounts` 与 `/threads/:threadId/skill-deviations`
      // —— **不在 `/chat/` 下面**，与下面 `/agent-runs` 同一个形状。
      // 裸 `/threads` 那一条今天没有任何操作命中，仍然写出来：这是 `/capabilities`、
      // `/canvas/templates`、`/skills` 三次踩过的同一个坑，缺了它，将来有人加一条
      // `GET /threads` 时会得到 Next 自己的 404 HTML 而不是 API 的响应。
      { source: `${prefix}/threads`, destination: `${apiOrigin}/threads` },
      { source: `${prefix}/threads/:path*`, destination: `${apiOrigin}/threads/:path*` },
      // #435：AgentRun 的轮询读。**它不在 `/chat/` 下面** —— `AgentRunController` 是
      // `@Controller()`（空前缀），路径就是裸的 `/agent-runs/:runId`
      // （`apps/api/src/interface/controllers/agent-run.controller.ts:35`）。
      //
      // 漏了这一条的表现极具误导性：请求不会失败在网络层，而是被 Next 自己接住返回
      // **404 的 HTML**，前端 `JSON.parse` 于是报 `Unexpected token '<', "<!DOCTYPE "`。
      // 界面上看起来像「AgentRun 读不出来」，实际上 run 在服务端跑得好好的 ——
      // 实测就是这么红了一次（步骤 8b，2026-08-05）。
      { source: `${prefix}/agent-runs/:path*`, destination: `${apiOrigin}/agent-runs/:path*` },
      { source: `${prefix}/agent-artifacts/:path*`, destination: `${apiOrigin}/agent-artifacts/:path*` },
      // Phase 18 F09：会话知识面板 / 来源抽屉 / 每轮「已记下 N 条」读 API（漏了同上：404 HTML）。
      { source: `${prefix}/knowledge-graph/:path*`, destination: `${apiOrigin}/knowledge-graph/:path*` },
      // #3282: the E2E notification center must reach the API collection and read action.
      { source: `${prefix}/schedule-notifications`, destination: `${apiOrigin}/schedule-notifications` },
      { source: `${prefix}/schedule-notifications/:path*`, destination: `${apiOrigin}/schedule-notifications/:path*` },
      // issue #3068：「以后都允许」的组织级授权清单与撤销。`ToolPermissionGrantController`
      // 同样是 `@Controller()`（空前缀），路径是裸的 `/tool-permission-grants` —— 与上面
      // `/agent-runs` 同一个形状、同一个坑，`lint-rewrite-coverage` 已经把这两条标红。
      // 裸路径与 `:path*` 各一条：前者匹配不到子路径为空的清单读。
      { source: `${prefix}/tool-permission-grants`, destination: `${apiOrigin}/tool-permission-grants` },
      { source: `${prefix}/tool-permission-grants/:path*`, destination: `${apiOrigin}/tool-permission-grants/:path*` },
      // 工作流权限授予（组织 admin）：`WorkflowCapabilityGrantController` 同样是 `@Controller()`（空前缀），
      // 裸路径 `GET /workflow-capability-grants` + `PUT/DELETE /workflow-capability-grants/:capabilityCategory`。
      { source: `${prefix}/workflow-capability-grants`, destination: `${apiOrigin}/workflow-capability-grants` },
      { source: `${prefix}/workflow-capability-grants/:path*`, destination: `${apiOrigin}/workflow-capability-grants/:path*` },
      // #3440：composer「自动批准文档生成所需权限」开关。`DocumentGenerationAutoApproveController`
      // 同样是 `@Controller()`（空前缀），路径是裸的 `GET/PUT /document-generation-auto-approve`——
      // 与上面 `/tool-permission-grants` 同一个形状同一个坑，没有 `:path*` 子路径，只需一条。
      { source: `${prefix}/document-generation-auto-approve`, destination: `${apiOrigin}/document-generation-auto-approve` },
      // #654 阶段1b：AG-UI SSE 桥接端点。`CopilotkitAguiController` 是 `@Controller()`
      // （空前缀），路径是裸的 `POST /copilotkit/agui` —— 与上面 `/agent-runs`、
      // `/threads` 同一个形状、同一个坑（第九次）。`lint-rewrite-coverage` 已经把这条
      // 标红（`.harness/scripts/lint-rewrite-coverage.mjs` 实测：不补这条，
      // `init.sh` 基础验证本身就红），不是新引入的探测，是补一个已存在的真实缺口。
      { source: `${prefix}/copilotkit/:path*`, destination: `${apiOrigin}/copilotkit/:path*` },
      // #595 Line A：`POST /agents/:agentId/trial-run`。`AgentTrialRunController` 是
      // `@Controller()`（空前缀），路径是裸的 `/agents/:agentId/trial-run` ——
      // 与上面 `/agent-runs` 同一个形状，同一个坑（第七次）。
      // #617：这里就是上面那条注释预告的「将来加一条裸 `POST /agents`」——
      // `createAgent`（`AgentController`）现在挂了裸的 `POST /agents`，
      // `listAgents`（`GET /agents`，仍未接线）将来也落在同一条裸路径上。
      // 补上裸路径这一条，不能只靠 `:path*` 兜底（同一个坑的第八次）。
      // AG06：`POST /agent-interrupts/:interruptId/escalation-decision`（升级卡片裁决）。
      // `EscalationDecisionController` 是 `@Controller()`（空前缀），与上面 `/agent-runs` 同一个坑。
      { source: `${prefix}/agent-interrupts/:path*`, destination: `${apiOrigin}/agent-interrupts/:path*` },
      { source: `${prefix}/agents`, destination: `${apiOrigin}/agents` },
      { source: `${prefix}/agents/:path*`, destination: `${apiOrigin}/agents/:path*` },
      { source: `${prefix}/projects`, destination: `${apiOrigin}/projects` },
      { source: `${prefix}/projects/:projectId/artifacts`, destination: brokenFilesRoute
        ? `${apiOrigin}/__broken/projects/:projectId/artifacts`
        : `${apiOrigin}/projects/:projectId/artifacts` },
      { source: `${prefix}/projects/:path*`, destination: `${apiOrigin}/projects/:path*` },
      // #853 实测发现：议程环节三条路由（`createAgendaSegment`/`listAgendaSegments`/
      // `advanceAgendaSegment`，`project.controller.ts` 逐字）都挂在 `/workshops` 前缀下，
      // 不是 `/projects` 前缀——超类型模型下 `workshops.id ≡ projects.id`，但**路径前缀
      // 不共享**（同一件事在 URL 层面被处理成了两个空间）。这一条此前**完全缺失**：
      // #627 补齐 `createAgendaSegment` 的 controller 那次没人从浏览器真的打过它，
      // 缺口一直不可见——直到 #853 写 `agenda-segment-create-smoke.spec.ts` 第一次
      // 让浏览器真的发一次 `POST /workshops/...`，同源代理直接把它 404 成一页 HTML
      // （`apiRequest` 把 `<!DOCTYPE ...` 当 JSON 解析失败，界面上显示成一句读取失败）。
      // 少了这一条，`/workshops/*` 下任何一条契约操作在**任何**走同源代理部署的产品里
      // 都打不到后端，不只是本地 e2e。
      { source: `${prefix}/workshops/:path*`, destination: `${apiOrigin}/workshops/:path*` },
      // 引导式研究的历史集合与全部检查点共享 `/research` 前缀。
      // Dynamic workflow pages resolve after afterFiles. In the empty-prefix proxy
      // lane, release only the six UI stages before the API wildcard; API namespaces
      // remain open-ended. research-rewrite.test.ts checks this list against the
      // authoritative GUIDED_RESEARCH_SIX_STEPS and every research API contract.
      // The legacy GET /research/:researchId/plan shares the plan page path.
      // apiRequest explicitly sends Accept: application/json; preserve that API
      // before releasing HTML/RSC navigation to the frontend page.
      ...(!prefix ? [{ source: "/research/:researchId/plan", destination: `${apiOrigin}/research/:researchId/plan`,
        has: [{ type: "header", key: "accept", value: "application/json" }] }] : []),
      ...(!prefix ? ["import", "topic", "plan", "research", "chapters", "report"]
        .map((stage) => ({ source: `/research/:sessionId/${stage}`, destination: `/research/:sessionId/${stage}` })) : []),
      // 两条都必须存在：集合列表/创建命中裸路径，恢复、方向与大纲命中深路径。
      { source: `${prefix}/research`, destination: `${apiOrigin}/research` },
      { source: `${prefix}/research/:path*`, destination: `${apiOrigin}/research/:path*` },
      { source: `${prefix}/artifacts/:path*`, destination: `${apiOrigin}/artifacts/:path*` },
      { source: `${prefix}/agent-artifacts/:path*`, destination: `${apiOrigin}/agent-artifacts/:path*` },
      { source: `${prefix}/artifact-versions/:path*`, destination: `${apiOrigin}/artifact-versions/:path*` },
      { source: `${prefix}/artifact-aliases/:path*`, destination: `${apiOrigin}/artifact-aliases/:path*` },
      { source: `${prefix}/export-jobs/:path*`, destination: `${apiOrigin}/export-jobs/:path*` },
      // #363：组织管理面。`OrgInviteController` 与 `OrgAdminManagementController` 都是
      // `@Controller()`（空前缀），完整路径写在方法上：`/organizations/:orgId/invites`、
      // `…/invites/:inviteId/{review,resend,revoke}`、`…/teams`、`…/members/:userId/remove`。
      //
      // ⚠ 裸 `/organizations` 那一条今天没有任何操作命中，仍然写出来 —— 这是
      //   `/capabilities`、`/canvas/templates`、`/skills` 三次踩过的同一个坑：
      //   缺了它，将来有人加一条 `GET /organizations`（列组织）时拿到的是 Next 自己的
      //   404 HTML，前端报 `Unexpected token '<'`，看起来像「后端没实现」。
      //   `apps/web` 下**没有** `/organizations` 页面（`app/org-admin` 才是那个界面），
      //   所以这两条改写不遮挡任何前端路由。
      // ⚠ 补上之后必须把 `.harness/state/rewrite-coverage-allowlist.json` 里的
      //   `organizations` 删掉：棘轮名单只能变短，留着一条已补好的豁免
      //   等于给未来的回归留一扇没人看守的门（`lint-rewrite-coverage` 会报陈旧并变红）。
      { source: `${prefix}/organization/core-model/:path*`, destination: `${apiOrigin}/organization/core-model/:path*` },
      { source: `${prefix}/organization/core-model`, destination: `${apiOrigin}/organization/core-model` },
      { source: `${prefix}/organizations`, destination: `${apiOrigin}/organizations` },
      { source: `${prefix}/organizations/:path*`, destination: `${apiOrigin}/organizations/:path*` },
      // invite-link-and-reads delta ①：激活落地页 `/auth/activate` 现在真的会打
      // `POST /org-invites/activate`（此前该前缀只有 API、没有前端调用方，挂在
      // #539 棘轮名单里）。补上改写并从 `.harness/state/rewrite-coverage-allowlist.json`
      // 删掉 `org-invites`——棘轮只能变短。裸前缀一条同样写出来（同上
      // `/organizations` 的第四次同坑说明）；`apps/web` 没有 `/org-invites` 页面，
      // 不遮挡任何前端路由。
      { source: `${prefix}/org-invites`, destination: `${apiOrigin}/org-invites` },
      { source: `${prefix}/org-invites/:path*`, destination: `${apiOrigin}/org-invites/:path*` },
      // 项目中枢 R2 / R10：项目邀请落地页 `/projects/join?t=` 打 `POST /project-invites/accept`。
      // 真栈 e2e（旅程⑥）第一次跑就撞上：缺这条，前端拿到 Next 的 404 HTML，落地页停在错误态。
      // 同 `/org-invites` 的做法，裸前缀与 `:path*` 各一条。
      { source: `${prefix}/project-invites`, destination: `${apiOrigin}/project-invites` },
      { source: `${prefix}/project-invites/:path*`, destination: `${apiOrigin}/project-invites/:path*` },
      // #4787 通用项目邀请：受邀人落地页 `/projects/join?invite=` 打 `POST /project-invitations/{preview,accept,activate}`。
      // 注意是 `project-invitations`（邀请实体）不是上面的 `project-invites`（工作坊邀请链接），两个前缀互不遮挡。
      // 负责人一侧的 `/projects/:projectId/invitations…` 已被上面的 `/projects/:path*` 覆盖。
      // 没有裸 `/project-invitations` 路由，只补 `:path*`（同 `/plan-control` 先例）。
      { source: `${prefix}/project-invitations/:path*`, destination: `${apiOrigin}/project-invitations/:path*` },
      // F977：`PlanControlController` 是 `@Controller()`（空前缀），路径是裸的
      // `GET /plan-control/threads/:threadId/ledger` —— 与上面 `/agent-runs`、
      // `/threads`、`/copilotkit` 同一个形状、同一个坑（lint-rewrite-coverage 实测
      // 标红：不补这条，Next 会把请求接成 404 HTML 而不是 API 的响应）。
      // 只有一个子路径、没有裸集合路由，只需要 `:path*`。
      { source: `${prefix}/plan-control/:path*`, destination: `${apiOrigin}/plan-control/:path*` },
      // #2490：phase-02 任务看板（`board.controller.ts`，`@Controller()` 空前缀）挂的是裸的
      // `GET/POST /tasks`、`GET /tasks/today`、`PATCH /tasks/:id/status`——**不在 `/chat/` 下面**
      // （上面枚举表里的 `chat/tasks` 是另一个命名空间），与 `/agents`、`/projects` 同一个形状：
      // 裸路径 + `:path*` 双条目缺一不可。`lint-rewrite-coverage` 自 08-31 起在 main 上一直
      // 标红这两条，只是那道门当时不在 PR 门控上（见 #2490）。`apps/web/app/tasks` 页面存在，
      // 但这里是 `afterFiles`，文件系统路由先命中，与 `/projects` 页面并存的方式相同。
      { source: `${prefix}/tasks`, destination: `${apiOrigin}/tasks` },
      { source: `${prefix}/tasks/:path*`, destination: `${apiOrigin}/tasks/:path*` },
      // #2490 / #2444：系统异常入库的读写面（`system-error-log.controller.ts`，空前缀）：
      // `GET /system/error-logs`、`POST /system/client-error-reports`。没有裸 `/system` 路由，
      // 同 `plan-control` 先例只补 `:path*`。
      { source: `${prefix}/system/:path*`, destination: `${apiOrigin}/system/:path*` },
      // 2026-09-20（权限 review）：平台级成员管理与「我有没有平台运营准入」的自查
      // （`platform-member.controller.ts` / `platform-access.controller.ts`，都是空前缀）：
      // `GET /platform/members`、`PATCH /platform/members/:userId/organizations/:orgId/role`、
      // `POST|DELETE /platform/members/:userId/platform-admin`、`GET /platform/access`。
      // ⚠ 这条**此前一直缺**：`/platform/members` 走同源代理时被 Next 自己接住返回 404 HTML，
      //   `PlatformMembersScreen` 那屏因此在 fullstack e2e 里从没真的打通过。
      //   `lint-rewrite-coverage` 没抓到它，是因为这些 controller 的路径来自契约常量
      //   （`C.operations.x.path`）而不是字面量字符串，扫描器看不见——这条的补法照
      //   `/system` 的先例：没有裸 `/platform` 路由，只补 `:path*`。
      { source: `${prefix}/platform/:path*`, destination: `${apiOrigin}/platform/:path*` },
      // 2026-09-29：契约里定义、却一直没有同源代理规则的路由族。实测缺口：workflow-runtime
      // 整族（`/workflow-instances`、`/workflow-approvals`、`/workflows/:key/instances`…）走
      // `/__fullstack_api` 时被 Next 接住返回 404，运行列表 / 运行详情 / 审批列表 /「运行 Workflow」
      // 全部报「操作失败」。`lint-rewrite-coverage` 只扫 controller 字面量，这些路径来自契约常量
      // （`C.operations.x.path`）——与上面 `/platform` 同一个盲区。现在该 lint 也按
      // `packages/contracts` 的 path 定义逐条核对（`lib/contract-rewrite-coverage.ts`），漏一条就红。
      // 生产不受影响：云 ingress 把 `/api/` 整体剥前缀转给 API（`packages/cloud-deploy/src/nginx.ts`），
      // 不按前缀枚举；缺口只在这份枚举式同源代理里。
      // 同 `/organizations` 的做法，每族裸前缀与 `:path*` 各一条（将来补裸集合路由时不再踩坑）。
      ...[
        "workflow-instances", "workflow-approvals", "workflow-triggers", "agent-handoffs",
        "agent-interrupts", "admin-access-log", "anomalies", "audit",
        "blueprint-change-requests", "board", "call-chains", "collaboration", "context-packs",
        "design-facet-definitions", "ingestion-runs", "live", "materialization-specs",
        "materializations", "messaging", "mcp-servers", "mcp-tools", "org",
        "org-audit", "private-chats", "research-conclusions", "research-conflicts",
        "routing-decisions", "security-policy", "skill-bindings", "skill-proposals",
        "skill-suggestions", "task-permission-grants", "thread-skill-mounts", "tool-calls",
      ].flatMap((head) => [
        { source: `${prefix}/${head}`, destination: `${apiOrigin}/${head}` },
        { source: `${prefix}/${head}/:path*`, destination: `${apiOrigin}/${head}/:path*` },
      ]),
      // `/workflows/*` 不能写 `:path*`：`apps/web/app/workflows/{runs,approvals,board}` 是前端页面，
      // 其中 `runs/[instanceId]` 是动态路由，afterFiles 通配会把它整页代理走（#3492 同坑）。
      // 只逐条写契约里的 API 形状。
      { source: `${prefix}/workflows/:key/versions`, destination: `${apiOrigin}/workflows/:key/versions` },
      { source: `${prefix}/workflows/:key/instances`, destination: `${apiOrigin}/workflows/:key/instances` },
      { source: `${prefix}/workflows/catalog`, destination: `${apiOrigin}/workflows/catalog` },
      { source: `${prefix}/workflows/catalog/:path*`, destination: `${apiOrigin}/workflows/catalog/:path*` },
      // 管理面契约里的三族（`/admin/[module]` 是前端动态页，所以不写 `/admin/:path*`，同上面
      // `/admin/skills`、`/admin/agents` 的逐条写法）。
      { source: `${prefix}/admin/nav`, destination: `${apiOrigin}/admin/nav` },
      { source: `${prefix}/admin/work-stack/:path*`, destination: `${apiOrigin}/admin/work-stack/:path*` },
      { source: `${prefix}/admin/skill-development/:path*`, destination: `${apiOrigin}/admin/skill-development/:path*` },
      // ── Phase 21 billing-payment（契约束 billing-credits / billing-subscription）──
      // 契约路由逐条代理，不写 `/billing/:path*` 通配：afterFiles 在动态路由
      // **之前**匹配，通配会先把将来任何 `/billing/*` 前端页面整页代理走（同
      // `/chat/:path*`（#2021）与 `/workflows`（#3492）两次同型事故）。缺任一条 =
      // 同源代理部署下被 Next 接住返回 404 HTML（`lint-rewrite-coverage --strict` 实测抓到）。
      { source: `${prefix}/billing/config`, destination: `${apiOrigin}/billing/config` },
      { source: `${prefix}/billing/catalog`, destination: `${apiOrigin}/billing/catalog` },
      { source: `${prefix}/billing/checkout`, destination: `${apiOrigin}/billing/checkout` },
      { source: `${prefix}/billing/subscription/entitlement`, destination: `${apiOrigin}/billing/subscription/entitlement` },
      { source: `${prefix}/billing/consumption/settings`, destination: `${apiOrigin}/billing/consumption/settings` },
      { source: `${prefix}/billing/packages`, destination: `${apiOrigin}/billing/packages` },
      { source: `${prefix}/billing/orders`, destination: `${apiOrigin}/billing/orders` },
      { source: `${prefix}/billing/orders/:orderNo`, destination: `${apiOrigin}/billing/orders/:orderNo` },
      { source: `${prefix}/billing/orders/:orderNo/cancel`, destination: `${apiOrigin}/billing/orders/:orderNo/cancel` },
      { source: `${prefix}/billing/orders/:orderNo/mock-paid`, destination: `${apiOrigin}/billing/orders/:orderNo/mock-paid` },
      { source: `${prefix}/billing/wallet`, destination: `${apiOrigin}/billing/wallet` },
      { source: `${prefix}/billing/organizations/:orgId/catalog`, destination: `${apiOrigin}/billing/organizations/:orgId/catalog` },
      { source: `${prefix}/billing/organizations/:orgId/entitlement`, destination: `${apiOrigin}/billing/organizations/:orgId/entitlement` },
      { source: `${prefix}/billing/organizations/:orgId/quotes`, destination: `${apiOrigin}/billing/organizations/:orgId/quotes` },
      { source: `${prefix}/billing/organizations/:orgId/checkout`, destination: `${apiOrigin}/billing/organizations/:orgId/checkout` },
      { source: `${prefix}/billing/organizations/:orgId/purchases/:purchaseRef`, destination: `${apiOrigin}/billing/organizations/:orgId/purchases/:purchaseRef` },
      { source: `${prefix}/billing/usage`, destination: `${apiOrigin}/billing/usage` },
      { source: `${prefix}/billing/usage/calls`, destination: `${apiOrigin}/billing/usage/calls` },
      { source: `${prefix}/billing/transactions`, destination: `${apiOrigin}/billing/transactions` },
      { source: `${prefix}/billing/admin/wallets/:ownerType/:ownerId`, destination: `${apiOrigin}/billing/admin/wallets/:ownerType/:ownerId` },
      { source: `${prefix}/billing/admin/credits/grant`, destination: `${apiOrigin}/billing/admin/credits/grant` },
      { source: `${prefix}/billing/org-settings/:orgId`, destination: `${apiOrigin}/billing/org-settings/:orgId` },
      { source: `${prefix}/billing/subscription`, destination: `${apiOrigin}/billing/subscription` },
      { source: `${prefix}/billing/subscription/history`, destination: `${apiOrigin}/billing/subscription/history` },
      { source: `${prefix}/billing/subscription/upgrade-link`, destination: `${apiOrigin}/billing/subscription/upgrade-link` },
      { source: `${prefix}/billing/subscription/management-link`, destination: `${apiOrigin}/billing/subscription/management-link` },
      { source: `${prefix}/billing/webhooks/wechat`, destination: `${apiOrigin}/billing/webhooks/wechat` },
      { source: `${prefix}/billing/webhooks/stripe`, destination: `${apiOrigin}/billing/webhooks/stripe` },
    ];
    // #930: the static /projects page wins before afterFiles. API callers send
    // Accept: application/json; browser navigation and RSC requests must keep the page.
    const projectsApiRewrites = prefix === "" ? [{
      source: "/projects",
      has: [{ type: "header", key: "accept", value: "application/json" }],
      destination: `${apiOrigin}/projects`,
    }] : [];
    return { beforeFiles: [...beforeFiles, ...projectsApiRewrites], afterFiles };
  },
};

export default nextConfig;
