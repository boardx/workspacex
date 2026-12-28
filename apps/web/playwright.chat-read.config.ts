// #512：本 config 此前**不被任何 npm script 或 CI job 调用** —— 于是 chat-read.spec.ts
// 在 main 上红了很久无人发现。现在它由根 `verify:chat-read` 调用，并由 harness-verify.yml
// 的 `e2e-full` job 跑（不是新 job，是既有 job 里的一步：单自建 runner 是硬瓶颈）。
// 「不存在这种没人跑的 spec」本身也已成为机械门控：.harness/scripts/lint-spec-gate-coverage.mjs。
import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import {createHash} from "node:crypto";
import { CHAT_READ_E2E } from "./e2e/chat-read-fixture";

// 端口不再写死 3211/3198。写死的端口在 CI 上是 #468 那类偶发红（EADDRINUSE）的来源，
// 而 #74 的隔离外壳本来就按 worktree 分配了一组互不相撞的端口 —— 与
// playwright.fullstack-smoke.config.ts:11-12 同一套做法。缺变量即抛，不猜默认值：
// 猜出来的默认值会让「以为隔离了、其实没有」这类失效重新变得不可见。
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required; run through the root #74 isolation wrapper (pnpm run verify:chat-read)`);
  return value;
}

const apiPort = required("WORKSPACEX_API_PORT");
const webPort = required("WORKSPACEX_WEB_PORT");
// Explicit CI production assets; local development remains unchanged.
const productionComparison = process.env.WSX_CHAT_REFRESH_PRODUCTION_WEB === "1";
const productionDist = productionComparison ? `.next-chat-refresh-${createHash('sha256').update(required('WORKSPACEX_ISOLATION_ID')).digest('hex').slice(0,16)}` : undefined;

/**
 * 五个确定性上游替身的端口。
 *
 * ⚠ **2026-09-10 起，这里不再算偏移量。** 旧写法是 `webPort + 5_000 / + 6_000 /
 * + 7_000 / + 10_000 / + 14_000`（fullstack-smoke 那份同角色却写成 `+ 5_000 /
 * + 10_000 / + 15_000 / − 35_000`）。三个问题，都不是理论上的：
 *
 *   ① `webPort + 5_000` 与隔离外壳的 `SKILL_SANDBOX_PORT` **逐位相同**——两者都是
 *      `50000 + m`，共用同一次哈希抽签。chat-read 车道只是碰巧不起真沙箱才没炸，
 *      `e2e-up.sh` 那条真实模型链两个都起。
 *   ② 算出来的端口**从来没有被 OS 探测过**：隔离外壳的 probe-and-bind 只覆盖它自己
 *      那张表里的角色，这五个不在表里。
 *   ③ 全部落在 50000–63999，深在 Linux（32768–60999）与 macOS（49152–65535）的
 *      临时端口区里——run 34454123556 attempt 1 的 `EADDRINUSE :::47474`（零用例、
 *      仍报 failure）就是这一类，详见 `lib/test-isolation.ts` 的 `PORT_BASE` 头注。
 *
 * 现在五个角色都是隔离外壳里的一等公民，和 pg/redis/api/web 同一套 probe-and-bind
 * 待遇，且**只声明一次**。缺变量即抛，不猜默认值。
 */
const modelProviderPort = required("WORKSPACEX_MODEL_PROVIDER_PORT");
const deepAgentProviderPort = required("WORKSPACEX_DEEP_AGENT_PROVIDER_PORT");
const skillSandboxPort = required("WORKSPACEX_LOOPBACK_SANDBOX_PORT");
const asrProviderPort = required("WORKSPACEX_ASR_PROVIDER_PORT");
const visionProviderPort = required("WORKSPACEX_VISION_PROVIDER_PORT");

export default defineConfig({
  testDir: "./e2e",
  /**
   * #3002 —— **每条 journey 必须有自己的 outputDir**，否则 CI 上取不到失败产物。
   *
   * Playwright 在每次 run 开始时会**整个删掉** outputDir（`createRemoveOutputDirsTask`，
   * playwright/lib/runner/index.js `removeFolders([outputDir])`，除非 `--preserve-output`）。
   * `harness-verify.yml` 的 `e2e-full` job 里**顺序**跑三趟 playwright：
   *   ① `verify:full` → `verify:fullstack-smoke:raw`
   *   ② `verify:chat-read`
   *   ③ `verify:self-service-profile`
   * 三份 config 此前都用默认 outputDir（`apps/web/test-results`）⇒ 后一趟开跑就把前一趟的
   * `error-context.md` / `trace.zip` / 失败截图删干净。上传步骤在最后，只可能看见第③趟的产物；
   * 而第③趟通常是绿的、产物为空 ⇒ artifact 里只剩 `evidence/ci/e2e.log`。
   * 这正是 #3000 调查「卡死在没有 trace、只能靠猜、猜出一个被反证推翻的假设」的原因。
   *
   * 放在 `test-results/` **子目录**下：删除只作用于自己这一层（`removeFolders` 收的是
   * 具体 outputDir，不碰兄弟目录），同时仍被 `.gitignore` 里覆盖 test-results 的那条规则与
   * workflow 的 `path: apps/web/test-results/` 一起罩住，上传路径不用改。
   * 机械门控见 `.harness/scripts/lint-e2e-artifact-isolation.test.ts`。
   */
  outputDir: "test-results/chat-read",
  /**
   * #1310 —— 新增 `chat-agent-skill-context.spec.ts` 由**本 config** 接住，不新建第四个
   * playwright config：它已经把这条主流程需要的全部编排都起好了（确定性 model provider +
   * deep-agent provider + 真 Postgres + 真 API + 真 web），单自建 runner 是硬瓶颈，
   * 再起一份等于把同一套 webServer 又跑一遍。根 `pnpm run verify:chat-read` 调用本 config
   * ⇒ 新 spec 自动落在 harness-verify.yml 的 `e2e-full` job 里，
   * `.harness/scripts/lint-spec-gate-coverage.mjs` 那道「不存在没人跑的 spec」门控随之满足。
   */
  /**
   * chat-persona-roundtrip（confirmed 2026-08-18）—— 新增
   * `chat-diagram-save-reopen-roundtrip.spec.ts` 同样由本 config 接住（理由与 #1310
   * 逐字相同：这里已经起好了这条链路需要的全部编排——确定性 provider + 种好的 chat
   * 线程 + facilitator 账号；verification.md 点名的 fullstack-smoke seeded 链没有任何
   * chat 线程种子，要挂那边得把整套 chat 夹具复制一份）。
   */
  /**
   * #1560 P1 e2e —— 新增 `chat-attachment-image-vision-extraction.spec.ts` 同样由本 config
   * 接住（理由与上面两条逐字相同）：这里已经起好了真登录 + 真线程 + 确定性 provider 全套
   * 编排，单自建 runner 是硬瓶颈；新增的是视觉理解这一条上游替身，其余全部复用。
   */
  /**
   * DA-17（UX-9 Line D3）—— 新增 `copilotkit-agui-state-snapshot.spec.ts` 同样由本 config
   * 接住（理由与上面几条逐字相同）：这里已经起好了 deep-agent loopback 替身
   * （`CHAT_READ_E2E.deepAgentId` 走真实 `DeepAgentModelProvider` 代码路径，会真的产出
   * `write_todos` 步骤）+ 真登录，唯一新增的断言目标是 `/chat/copilotkit-preview`
   * 这个既有路由，不需要新的 webServer 编排。
   */
  /**
   * F05 —— 新增 `chat-keyboard-navigation.spec.ts` 同样由本 config 接住（理由与上面
   * 几条逐字相同）：这里已经起好了真登录 + 真线程全套编排，单自建 runner 是硬瓶颈；
   * 唯一新增的是键盘可达性这条断言维度，复用既有 `keyboardThreadAId`/`keyboardThreadBId`
   * 两条专属线程（`chat-read-fixture.ts` 头注），不需要新的 webServer 编排。
   */
  /**
   * DA-19 —— 新增 `copilotkit-v2-runtime-adapter.spec.ts` 同样由本 config 接住（理由与
   * `copilotkit-agui-state-snapshot.spec.ts` 逐字相同：同一个 deep-agent loopback 替身，
   * 同一条真登录）。唯一新增的编排是 web webServer 多下发一个 `COPILOTKIT_V2_AGENT_ID`
   * 环境变量（见下面那个 webServer 条目自己的注释），不需要新的进程。
   */
  /**
   * DA-19f —— 新增 `copilotkit-v2-agent-context.spec.ts` 同样由本 config 接住（理由与
   * `copilotkit-v2-runtime-adapter.spec.ts` 逐字相同：同一条 `/chat` 路由、
   * 同一条真登录，唯一区别是断言目标从「回复文字」换成「上行请求体的 `context` 字段」）。
   * 不需要新的进程或新的环境变量。
   */
  /**
   * DA-19c —— 新增 `copilotkit-v2-tool-rendering.spec.ts` 同样由本 config 接住（同一条
   * `/chat` 路由、同一条真登录、同一个 deep-agent loopback 替身）。断言
   * 目标是 `useRenderTool` 注册的 `write_todos`/`search_documents` 定制卡片真的渲染出来，
   * `search_documents` 分支复用已有的 `LOOPBACK_DEEP_AGENT_MULTISTEP_TRIGGER` 环境变量
   * （上面已经下发给替身进程），不需要新的进程或新的环境变量。
   *
   * DA-19d（issue #1987）—— 新增 `copilotkit-v2-hitl.spec.ts` 同样由本 config 接住
   * （理由与 `copilotkit-v2-runtime-adapter.spec.ts` 逐字相同：同一条 `/chat`
   *  路由、同一条真登录、同一个 deep-agent loopback 替身）。复用既有
   * `LOOPBACK_DEEP_AGENT_APPROVAL_TRIGGER` 环境变量（下面那个 webServer 条目本来就
   * 已经下发给替身进程，服务于 `chat-read.spec.ts` 的旧 REST 审批场景），不需要新的
   * 进程或新的环境变量。
   *
   * DA-19e —— 新增 `copilotkit-v2-suggestions.spec.ts` 同样由本 config 接住（理由与
   * `copilotkit-v2-agent-context.spec.ts` 逐字相同：同一条 `/chat` 路由、
   * 同一条真登录，唯一区别是断言目标换成 `useConfigureSuggestions`/`useSuggestions`
   * 接线是否走了同一条 `/api/copilotkit/` 连接）。不需要新的进程或新的环境变量。
   *
   * DA-19g（issue #1996）—— 新增 `copilotkit-v2-hitl-dialog-dismiss.spec.ts` 同样由
   * 本 config 接住（同一条 `/chat` 路由、同一条真登录、复用既有的
   * `deepAgentApprovalTrigger` 触发词）。断言目标是 `SendEmailApprovalDialog` 终态
   * 弹窗关闭后模态遮罩真的从 DOM 移除、发送按钮点击后真的发出新请求——回归
   * `.harness/state/copilotkit-v2-ux-acceptance-score.md` 判据 #10 记录的模态遮罩
   * 永久锁死界面的 bug。不需要新的进程或新的环境变量。
   *
   * DA-19g（另一条同名 backlog，评分循环第 1 轮第 5 项缺口——两者是同一简写号意外
   * 撞车，互不相关，见 `copilotkit-v2-panel.tsx` 同名段落头注）—— 新增
   * `copilotkit-v2-voice-input.spec.ts` 同样由本 config 接住（同一条 `/chat`
   *  路由、同一条真登录）。麦克风/假音频源/ASR loopback 三个前提
   * （`permissions`/`launchOptions`、下面的 `loopback-asr-provider.ts` webServer
   * 条目、`LOOPBACK_ASR_EMIT_DELTA`）本 config 早已具备（`chat-read.spec.ts` 步骤 5c
   * 语音输入场景已在用），不需要新的进程或新的环境变量。**这条 testMatch 白名单是
   * 手写的**（`.harness/scripts/lint-spec-gate-coverage.mjs` 头注明确警告"手写的
   * 匹配器迟早漂移"）——新 spec 不加进这个正则就是"写了但没人跑"（#512 同一个失效
   * 模式），加的时候留意别漏。
   *
   * DA-19g 评分循环第 4 轮（issue #2012）—— 新增 `copilotkit-v2-stream-frame-timing.
   * spec.ts`（第 1 项"流式反馈"UI 帧级独立复核）与 `copilotkit-v2-error-banner.spec.ts`
   * （第 7 项"错误处理透明度"真实失败横幅断言）同样由本 config 接住：同一条 `/chat`
   *  路由、同一条真登录、复用既有的 `deepAgentFailureTrigger`
   * （下面 `LOOPBACK_DEEP_AGENT_FAILURE_TRIGGER` 早已下发给替身进程）。不需要新的
   * 进程或新的环境变量。
   *
   * issue #2021 —— 新增 `copilotkit-v2-thread-persistence.spec.ts`（消息持久化 +
   * 多线程管理：发消息→整页刷新→消息仍在；新建对话→线程列表两条→切回第一条→历史
   * 正确恢复）同样由本 config 接住：同一条真登录、同一个 deep-agent loopback 替身
   * （`loopback-deep-agent-provider.ts` 的用户原文回显剧本，既有 `copilotkit-v2-
   * runtime-adapter.spec.ts` 已在用）。不需要新的进程或新的环境变量。
   *
   * issue #2023（差距清单第 4 项，Agent 选择/切换）—— 新增
   * `copilotkit-v2-agent-switch.spec.ts` 同样由本 config 接住：同一条 `/chat`
   *  路由、同一条真登录，复用本 config 早就种好的两个真实已发布 agent
   * （`CHAT_READ_E2E.agentId` 走 loopback-echo、`CHAT_READ_E2E.deepAgentId` 走
   * deep-agent，两者都已经在 `capability_listings` 里，是本 spec 唯一需要的两个
   * 互相区分得开的候选）——`COPILOTKIT_V2_AGENT_ID` 环境变量固定指向
   * `deepAgentId`（见下面那个 webServer 条目），本 spec 断言的是"切到另一个
   * agent（`agentId`）后 wire 上的请求真的带着它，回复也真的换了来源"，不需要新的
   * 进程或新的环境变量。
   *
   * chat-parity-attachments（issue #2022）—— 新增 `copilotkit-v2-attachments.spec.ts`
   * 同样由本 config 接住：同一条 `/chat` 路由、同一条真登录、真实
   * `POST /chat/threads/:id/attachments` 上传端点（`chat-attachment-image-vision-
   * extraction.spec.ts` 早已在用同一端点）、`loopback-deep-agent-provider.ts` 的
   * 默认回显剧本（`copilotkit-v2-runtime-adapter.spec.ts` 早已在用）。不需要新的
   * 进程或新的环境变量。
   *
   * issue #2020（差距清单第 3 项，v2 Skill 挂载）—— 新增
   * `copilotkit-v2-skill-mount.spec.ts` 同样由本 config 接住：同一条 `/chat`
   *  路由、同一条真登录、同一个可挂载 skill 种子
   * （`CHAT_READ_E2E.mountableSkillId`，`chat-agent-skill-context.spec.ts` 早已在用）。
   * 新增的只有 deep-agent 替身的两个哨兵回显环境变量（见该 webServer 条目），
   * 哨兵串复用 `mountedSkillSentinel` 同一个，不是第二份事实。
   *
   * issue #2038（默认 agent 服务端动态解析 + env 配错容错）—— 新增
   * `copilotkit-v2-default-agent.spec.ts` 同样由本 config 接住：同一条真登录、
   * 同一个 Next rewrite（`/copilotkit/:path*`）、同两个已发布 agent 种子。
   * `COPILOTKIT_V2_AGENT_ID` 保持配成有效的 `deepAgentId` 不变——env **有效**时
   * 逐字节向后兼容由 `copilotkit-v2-agent-switch.spec.ts` 的既有用例继续钉住，
   * 「不设 / 配错」两个 webServer 级环境差异场景由该 spec 直接打服务端解析本体
   * 取证（理由见该 spec 头注），不需要新的进程或新的环境变量。
   *
   * issue #2046（CK-P1+P2）—— 新增 `copilotkit-v2-right-panel.spec.ts` 同样由本
   * config 接住：同一条 `/chat`（#2044 原生化后）路由、同一条真登录、同一个附件
   * 上传端点与 loopback 回显替身；直连 API 落草稿产物走 `CHAT_READ_E2E_API_ORIGIN`
   * 同源代理的既有 `/chat/artifacts|threads` rewrite。不需要新的进程或新的环境变量。
   *
   * issue #2052（CK-P7 编制）+ issue #2050（落地为产物）—— 新增
   * `copilotkit-v2-roster-landing.spec.ts` 同样由本 config 接住：同一条 `/chat` 路由、
   * 同一条真登录、同一个 loopback 回显替身；编制用例用的 `CHAT_READ_E2E.
   * catalogOnlyAgentId` 是该 fixture 早就为「加入一个尚不在编制里的 agent」备下的种子
   * （`chat-read.spec.ts` 已在用），直连 AG-UI/编制/产物端点走的都是
   * `CHAT_READ_E2E_API_ORIGIN` 同源代理的既有 rewrite。不需要新的进程或新的环境变量。
   *
   * ⚠ 忘了往下面这条白名单里加名字的后果是**静默的**：playwright 报
   * `No tests found`、退出码 1，看起来像 spec 写坏了。本轮实测踩到一次。
   *
   * issue #2068（Chat 任务工作台验收卡）—— 新增 `chat-task-workbench-*.spec.ts`
   * 共 11 个 spec（**实测 `playwright --list`，不是数出来的**——本 config 自己的头注
   * 曾写错成 11，issue #2114 复述时又笔误成 12；两处口径不一致本身就是本仓那条
   * 「同一事实不得声明在两处」纪律要挡的失效，这里以 Playwright `--list` 的真实
   * 输出为准）同样由本 config 接住（理由与上面几条逐字相同）：这里已经起好了
   * 这条链路需要的全部编排——真登录 + 真 Postgres + 真 API + 真 web + 确定性
   * deep-agent 替身（`deepAgentMultiStepTrigger` / `deepAgentApprovalTrigger` /
   * `deepAgentFailureTrigger` 三个触发词本 config 早已下发给替身进程），单自建
   * runner 是硬瓶颈，再起一份等于把同一套 webServer 又跑一遍。不需要新的进程或
   * 新的环境变量。
   *
   * ⚠ 这批 spec 的**设计意图就是现在会红**：它们把人类 2026-08-26 那份
   * 「/chat 打 4/10」的界面审计逐条转成可判定的断言，红的条目 = 尚未实现的差距，
   * 判据单一事实源在 `.harness/instructions/chat-task-workbench-acceptance.md`。
   * 不许改成 `test.skip` 来「让 CI 变绿」——skip 掉的差距等于不存在，那正是这批
   * 用例要消灭的失效模式。收敛路径是实现能力，不是删断言。
   *
   * issue #2825 —— 新增 `copilotkit-v2-run-restore-after-switch.spec.ts`（提交任务→切走
   * →切回，run 事件流不可用时恢复仍要靠权威读收尾）同样由本 config 接住：同一条真登录、
   * 同一个 deep-agent loopback 替身（复用既有 `LOOPBACK_DEEP_AGENT_MULTISTEP_TRIGGER`
   * 让那一轮 run 真的跑一段时间），不需要新的进程或新的环境变量。已加进下面
   * `chat-read` project 的 testMatch 白名单。
   *
   * issue #3463（来源 #3413 T29/T30，F5「停止生成」）—— 新增
   * `chat-stop-generation-sidebar-status.spec.ts`：真实点击 composer 的「停止生成」
   * 按钮，断言 run 落成 `cancelled`（不是 `failed`）、侧边栏文案是「已停止」（不是
   * 「未能完成」）。同一条真登录、同一个 deep-agent loopback 替身
   * （`deepAgentMultiStepTrigger`，本 config 早已下发），停止走的是
   * `agent-workbench-control-acceptance.spec.ts` 已经在用的同一条真实
   * `POST /agent-runs/:runId/cancel`，不需要新的进程或新的环境变量。
   *
   * ⚠ 上面那条警告在这里再说一遍：**这条 testMatch 白名单是手写的**，新 spec 不加
   * 进这个正则就是「写了但没人跑」（#512 同一个失效模式），本次 11 个逐个加过。
   *
   * issue #2114（2026-08-26）—— 这 11 个 spec **设计上就该大面积红**（记分牌，不是
   * 回归门：本 PR 实测全量跑完 20 通过 / 24 失败，零条死在 setup。issue 正文引用的
   * 更早一次实测是 14/30——两次数字不同是因为期间已有其它 PR（如 #2097/#2103）修了
   * 部分 chat 界面缺陷，属正常漂移，不是判据变了）。#2108 把 `e2e-full`
   * 的超时从 35 提到 75 之后它第一次真的能跑完，于是这批必红的记分牌会把 `e2e-full`
   * 从"跑不完"变成"跑得完但永远红"——本仓对"恒红的门"有案底（#848，
   * `.harness/scripts/lib/pr-queue.ts:116`：「恒红的门比没有门更糟，因为它同时消耗
   * 信任并训练所有人跳过它」）。摘出阻塞路径的做法是**同一个 config、同一套已经起
   * 好的 webServer 编排，只把 testMatch 切成两个 project**——不新建 config、不复制
   * webServer：`chat-read` project 跑其余全部（阻塞 e2e-full），`chat-task-workbench`
   * project 只跑这 11 条（只在 workflow_dispatch 手动车道跑，见
   * `.github/workflows/harness-verify.yml` 的 `chat-task-workbench` job 与根
   * `package.json` 的 `verify:chat-task-workbench` 脚本）。两个 project 共享本文件
   * 下面的 webServer 数组，互不重复起进程。
   *
   * ⚠ **上面这段描述的是 #2114 当时的分法，已被人类 2026-09-08 裁决取代。**
   * 「记分牌里是哪几条」的当前事实源只有一处：下面 `chat-task-workbench` project
   * 自己的 testMatch 与它头上的注释。别拿这一段推断今天的车道成分。
   */
  projects: [
    {
      name: "chat-read",
      testMatch: /(chat-r5-recovery|chat-r4-overview|chat-r3-messages|chat-r2-input|chat-r1-sessions|i18n-chat-workspace|chat-task-workbench-(?:empty-state|capability-cards|composer|copy|polish|scroll-overshoot)|chat-skill-picker-viewport|chat-read|chat-agent-skill-context|chat-diagram-save-reopen-roundtrip|chat-canvas-guidance-render|chat-attachment-image-vision-extraction|chat-attachment-preview-download|context-engine|copilotkit-agui-state-snapshot|copilotkit-v2-runtime-adapter|copilotkit-v2-agent-context|copilotkit-v2-tool-rendering|agent-chat-core-paths|agent-task-clarification-result|agent-task-planning-hitl|agent-workbench-scroll-acceptance|agent-workbench-control-acceptance|agent-workbench-ui-refinement|agent-workbench-steering-acceptance|copilotkit-v2-hitl|copilotkit-v2-hitl-dialog-dismiss|copilotkit-v2-suggestions|copilotkit-v2-active-file-panel|copilotkit-v2-voice-input|copilotkit-v2-stream-frame-timing|copilotkit-v2-error-banner|copilotkit-v2-thread-persistence|copilotkit-v2-run-restore-after-switch|copilotkit-v2-agent-switch|copilotkit-v2-attachments|copilotkit-v2-composer-attachment-thumbnails|copilotkit-v2-skill-mount|copilotkit-v2-default-agent|copilotkit-v2-right-panel|copilotkit-v2-materials-drop-upload|copilotkit-v2-persona-archived|copilotkit-v2-uiux-shots|copilotkit-v2-message-actions|copilotkit-v2-roster-landing|chat-keyboard-navigation|chat-path-a5-cold-start-first-paint|chat-path-a3-long-session-fact-survival|chat-path-c4-two-canvases-one-turn|chat-path-c5-consecutive-artifact-turns|chat-path-d4-skill-three-states|chat-path-f6-concurrent-runs|chat-path-f7-upstream-stream-abort|chat-read-plan-surface-visibility|chat-stop-generation-sidebar-status)\.spec\.ts$/,
    },
    {
      /**
       * 路径矩阵车道（`.harness/instructions/chat-path-coverage-matrix.md`）——
       * 把矩阵里此前**零覆盖**的路径逐条补成断言的那批 `chat-path-*.spec.ts`。
       *
       * ## 为什么是第三个 project，而不是塞进 `chat-read`
       *
       * `chat-read` 是**阻塞 `e2e-full`** 的回归门。这批用例第一次落地时还没有在
       * CI 上跑绿过（本机没有 docker daemon，整套真栈起不来，见 PR 正文的诚实边界），
       * 直接塞进阻塞车道等于拿别人的合并路径赌自己的新断言——本仓对「恒红的门」有
       * 案底（#848：恒红的门比没有门更糟）。同一个 config、同一套已经起好的 webServer，
       * 只切 testMatch，做法逐字沿用 issue #2114 摘出记分牌车道那次。
       *
       * ## 搬家已经发生过一次（2026-09-08）
       *
       * `chat-path-a5-cold-start-first-paint`（三跑三绿）与 `chat-path-d4-skill-three-states`
       * （二跑、三跑连绿）已按矩阵文档「首跑与搬家」的条件搬进上面的 `chat-read` 车道，
       * 从此阻塞 `e2e-full`。这条车道就是这么用的：**跑绿了就走，不在这里养老**。
       *
       * ## 它与 `chat-task-workbench` 车道的区别（两者都不阻塞，含义不同）
       *
       * 那批是**记分牌**：红是预期状态，收敛路径是实现能力。这批是**回归门**：红是
       * 意外状态，一条在 CI 上跑绿之后就该被搬进 `chat-read` 车道去阻塞 `e2e-full`
       * ——搬家动作本身由矩阵文档的「车道」列跟踪，不靠人记。
       *
       * ⚠ 同上面那条警告：这条 testMatch 白名单是手写的，新 spec 不加进来就是
       *   「写了但没人跑」（#512 同一个失效模式）。
       */
      name: "chat-path-coverage",
      /*
       * 2026-09-09 新增三条：**C6 / C8 / F5**——矩阵里这三条 chat 侧此前一条 spec
       * 都没有。按上面「首跑与搬家」的规矩，新 spec **一律先进这条非阻塞车道**，
       * 连绿两次再谈搬家（F6 刚这么走过一遍）；不许直接进 `chat-read`。
       *
       * 2026-09-10 再新增三条，全部对着人类 devapp 人肉验收报出来的真实缺陷：
       *   · **C1** `c1-canvas-survives-run-finalization` —— #3243「生成过程中一个一个
       *     都看见了，run 一结束全部消失、刷新后一个也没有」。PR #3248 修了它，但修它
       *     的是一条单元测试；这是它在浏览器这一层的门。
       *   · **C2** `c2-canvas-fence-identity` —— #3252 同一消息内两个同模板画布互相
       *     认领保存版。当初按既有先例挂 `test.fixme`（不删、不改宽、不 skip）；围栏级
       *     身份补上后（2026-09-21）按说好的转回真断言，现在是这条缺陷的回归门。
       *   · **D1** `d1-failed-tool-card-status` —— #3204 ① 失败工具卡发绿勾。轨迹面板
       *     那一半已修（这条是回归门），实时消息流那一半仍在（挂 `test.fixme`）。
       */
      /*
       * 2026-09-10 再新增一条：`chat-path-ab-hitl-continuity`（A4/A5/B1/B4/B5/B6）。
       * 同样按「首跑与搬家」的规矩先进这条**非阻塞**车道，连绿两次再谈搬家——它断言的
       * 三条真实缺陷（#3186 / #3207 / #3244 ①）里有一条至今未修，首跑很可能红，
       * 那正是这条车道存在的意义（红是意外，但意外要能被看见）。
       */
      /*
       * 2026-09-26 新增 `first-value-citation-loop`（issue #4260）：第一个价值时刻的引用闭环
       * （检索 → wx_cite → 可点 [1] → 漏斗）。同一条「首跑与搬家」规矩——作者本地没有
       * docker，首跑在 CI 上，先进这条非阻塞车道，连绿两次再搬进 `chat-read`。
       */
      testMatch: /(deepagent-plan-execute-reliability|chat-run-always-lands|first-value-citation-loop|chat-path-(f2-network-drop-reconnect|c6-office-artifacts|c8-subtask-artifact-writeback|f5-cancel-propagates-to-subtask|c1-canvas-survives-run-finalization|c2-canvas-fence-identity|d1-failed-tool-card-status|f1-failure-cause-distinguishable|f3-pause-resume-retry-step|ab-hitl-continuity))\.spec\.ts$/,
    },
    {
      /**
       * issue #2114 —— 记分牌车道。只被 `pnpm run verify:chat-task-workbench`
       * （`--project=chat-task-workbench`）与 workflow_dispatch 的
       * `chat-task-workbench` job 显式点名，不在 `chat-read` 默认项目里，因此不会
       * 随 `verify:chat-read`（`e2e-full` 阻塞路径）一起跑。
       *
       * ⚠ **人类 2026-09-08 裁决：本车道改为「逐条升门控」。**（出处：该裁决直接
       * 针对 #2114 这条「设计上允许恒红」的记分牌车道下达。）原文口径：**已实现且
       * 稳定绿的用例搬进阻塞车道成为真回归防线；未实现能力的用例留在记分牌，等实现
       * 完成再搬。** 全绿是渐进达成的——不把「尚未实现的能力」变成永久红线，也不把
       * 「已经实现的能力」继续养在没人拦的车道里（后者正是 #512 的失效模式：绿了但
       * 没有任何东西会因为它变红而拦住合并，于是它随时可以被静默改坏）。
       *
       * 搬家的判据（**不看验收报告，看 CI 的真实执行结果**）：该 spec 文件里的**全部**
       * 用例，在 `chat-task-workbench` job 的**连续两趟**执行中都通过。要求两趟而不是
       * 一趟，是因为本车道实测有约 25% 的顺序相关红（#3047 已重开）——一趟绿不足以
       * 与「这一趟恰好排到了好顺序」区分开。
       *
       * 本轮（2026-09-08）依据的两趟：
       *   趟 1 = run 34210929521 job 102011484968（branch `verify/acceptance-303d00224`，
       *          34 passed / 13 failed）
       *   趟 2 = run 34226380391 job 102061423988（`main` 上
       *          `workflow_dispatch -f run_chat_task_workbench=true -f run_e2e_full=false`，
       *          本 PR 为取证专门派发的一趟，35 passed / 12 failed）
       *
       * 两趟差异本身就是证据：`approval` 与 `a11y` 两个文件的失败集合在两趟之间发生了
       * 移动（A11Y-5 趟 1 红、趟 2 绿），这就是 #3047 说的顺序相关红——**一趟绿不能判稳定**。
       *
       * 本轮**搬进 `chat-read`（阻塞 `e2e-full`）**的 6 个 spec 文件（两趟中每一条用例都绿）：
       *   empty-state / capability-cards / composer / copy / polish / scroll-overshoot
       *
       * 本轮**留在记分牌**的 6 个 spec 文件，以及各自在等哪个能力落地：
       *   - `workflow-states`  六态工作流指示器 + 计划面板可编辑 + 条件性确认门 +
       *                        执行态进度/暂停 + 失败态恢复（TW-P0-3①②③④⑤⑥ 六条全红）。
       *                        ⚠ 注意：`evaluatePlanGate`（`packages/contracts/src/plan-control.ts`）
       *                        与 `PlanFailureRecovery`（`apps/web/components/plan-control/
       *                        plan-failure-recovery.tsx`）**契约与组件层确已存在**（#3100），
       *                        但 e2e 两趟都红——「代码里有这个符号」不等于「/chat 上这条
       *                        路径通」，这正是本仓「静态痕迹 ≠ 动态事实」那条纪律。等的是
       *                        把这两件接进 /chat 真实渲染路径。
       *   - `tool-events`      TW-P0-7① 事件行面向用户的措辞、TW-P0-7③ 子 Agent 可折叠树。
       *                        ⚠ 2026-09-09（#3100 D6）：TW-P0-7③ 那条链路已补齐——替身
       *                        真的调 `spawn_async_task`、真的打 `POST /internal/subtask-runs`、
       *                        面板从折叠区里挪出来。本条目留在记分牌等一趟 CI 判决，
       *                        「一趟绿不能判稳定」那条纪律照旧适用，别凭本地绿就搬车道。
       *   - `p1-efficiency`    TW-P1-3 工具事件/子 Agent 摘要刷新后持久化、TW-P1-4 产物四件
       *                        （预览/来源/版本/导出）、TW-P1-5 暂停/恢复/重试单步/检查点恢复。
       *   - `inspector`        TW-P0-4② Inspector 按任务阶段自动切换页签。
       *   - `approval`         TW-P0-6③ 风险分级生效（纯读操作不得弹审批，反证面）。
       *   - `a11y`             TW-A11Y-5 审批弹窗焦点锁定 + Esc 关闭 + 焦点返回原处。
       *                        ⚠ **这一条正是「为什么要两趟」的活样本**：A11Y-5 趟 1 红、
       *                        趟 2 绿（同一个 SHA 段、同一套替身，只是执行顺序不同），
       *                        即 #3047 那 ~25% 顺序相关红。只看趟 2 会把整个 a11y 判成
       *                        稳定绿搬进阻塞车道，然后它会在 main 上随机把 `e2e-full`
       *                        打红——恰好是本裁决要避免的那种「恒红/随机红的门」。
       *                        该文件另外 7 条两趟都绿，但 `testMatch` 的粒度是**文件**、
       *                        不是用例，所以整个文件一起等。想更早搬走那 7 条，正确动作是
       *                        把 A11Y-5 拆成独立 spec 文件（或先修掉它的顺序依赖），不是在
       *                        这里加一条按用例名过滤的第二套匹配器（第二套匹配器 = 同一
       *                        事实两处声明）。
       *
       * ⚠ 与上面每条车道同样的警告：**这两条 testMatch 白名单都是手写的**。搬家 =
       * 从下面这条正则里删名字 **且** 往上面 `chat-read` 那条里加名字，两边各改一次；
       * 只删不加 = 那条 spec 从此没人跑（#512），只加不删 = 同一条 spec 在两个 project
       * 里各跑一遍、白付一份自建 runner 的钱。
       */
      name: "chat-task-workbench",
      testMatch: /(chat-task-workbench-(workflow-states|inspector|approval|tool-events|p1-efficiency|a11y)|chat-ux-eval)\.spec\.ts$/,
    },
  ],
  fullyParallel: false,
  retries: 0,
  /*
   * #733 —— test 1（"formal Chat writes ..."）在 main 上不稳定，`POST /messages`
   * 有时报 `Expected 202, Received 500`。
   *
   * 实测（本轮排查，4 次独立 `pnpm run verify:chat-read` + 2 次绕开浏览器的裸
   * curl 回归）：`chat.controller.ts` → `acceptHumanMessage` → `PgChatMessageCommandRepository`
   * 这条链路本身是好的 —— 直接对 API 打 curl、以及经由下面第二个 webServer（Next dev
   * 的 rewrite 代理）打 curl，两条路径**各自独立复现了两次**，全部 202，从未见过一次
   * 应用层的 500（应用层的每一条错误响应都必然带 `traceId`，见
   * `apps/api/src/interface/filters/all-exceptions.filter.ts` 的 `@Catch()` 兜底 —— 一个不带
   * `traceId` 的裸 `Internal Server Error` 纯文本响应，只可能来自 Next dev 的反向代理，不可能
   * 来自这个应用）。#651/#661 已经修过一次这条链路真实的根因（`chat_wave2_fixture` 夹具表
   * schema 漂移），那次修复至今没有被后续改动碰过。
   *
   * 4 次官方跑法里，1 一直是失败的那条（2、3 从未失败过），但**每次失败的具体表现都不一样**
   * ——一次卡在 `page.goto('/chat?...')` 30s 超时，两次卡在登录后 `toHaveURL(/\/projects$/)`
   * 5s 超时——这是「时序竞态」的指纹，不是「同一行代码每次都算出同一个错」的指纹。根因：
   * `apps/web/app/layout.tsx` 引入了 `next/font/google`，本机/沙箱缺公网出口时 Next dev
   * 对每个字体分片重试三次才放弃，把 `/login`、`/chat` 这两个路由的**首次**编译拖到 10–30s+
   * （`playwright.fullstack-smoke.config.ts:41-47` 已经记录过同一件事，实测冷构建 3m24s，
   * 结论是「CI 有公网、栈干净，落在默认窗口内，本地慢机器要显式覆盖」）。本 config 此前没抄那一份
   * 覆盖，默认的 5s expect 超时因此比"首次编译"这件事本身还紧。最坏情形下（本轮复现过一次）
   * API 进程在这个窗口内短暂不可达，Next dev 的 rewrite 代理会把连接失败渲染成一个**没有
   * `traceId`、纯文本**的 `500 Internal Server Error` 直接转发给浏览器——这与
   * `response.status()===500` 从 Playwright 侧看完全无法区分，但它不是这个应用抛出来的。
   *
   * 修法：给足首次编译 + 短暂不可达的窗口，而不是动 202 这个断言本身或删掉它——
   * 3 次开着这两个超时的复现，3 次全绿（此前 4 次全部 1 fail / 2 pass）。
   */
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: "list",
  /**
   * #2044 —— `/chat` 首编译只付一次。v2 体验原生搬进 `/chat` 后，该路由的模块图
   * 同时含 CopilotKit v2 provider 树与旧屏两支，Next dev 按路由（不按渲染分支）
   * 编译；5 个 worker 各撞一次首编译，实测把 18 个用例打成 goto 超时／ERR_ABORTED
   * （连不碰 v2 的旧屏深链 spec 也一起红，因为共用同一个 page 模块）。
   * globalSetup 在 webServer 全部 ready 之后、worker 起来之前跑一次，编译结果是
   * Next dev 进程级的。完整推理与预算实测依据见该文件头注。
   */
  globalSetup: "./e2e/chat-route-warmup.global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    ...devices["Desktop Chrome"],
    /**
     * #728 P8 —— 麦克风权限 + 假音频源，逐字抄
     * `playwright.fullstack-smoke.config.ts` 同一段（`--use-fake-device-for-media-stream`
     * 给真实浏览器采音代码喂一段 Chrome 合成音频，`--use-fake-ui-for-media-stream`
     * 让权限提示自动允许，`permissions: ["microphone"]` 是同一件事的 Playwright 侧
     * 表达）。这个 config 此前没有这两行，取证脚本点麦克风会卡在浏览器权限弹层上。
     */
    permissions: ["microphone"],
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    /**
     * #728 P8 —— 确定性 ASR 上游，排在 API 之前：与模型提供方同理，只要在 API
     * 之前 ready 即可。与 `playwright.fullstack-smoke.config.ts` 同一支脚本
     * （`scripts/loopback-asr-provider.ts`），不是新写的第二份实现。
     */
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-asr-provider.ts",
      url: `http://127.0.0.1:${asrProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_ASR_PROVIDER_PORT: asrProviderPort,
        LOOPBACK_ASR_TRANSCRIPT_PREFIX: CHAT_READ_E2E.asrTranscriptPrefix,
        // #728 P8 —— 打开 loopback-asr-provider.ts 新增的 delta 事件（默认关闭，
        // fullstack-smoke.config.ts 没有下发这个变量，不受影响，见那个脚本自己的
        // 头注）。只有这个 config 需要证明「转录过程中文字实时更新」。
        LOOPBACK_ASR_EMIT_DELTA: "1",
      },
    },
    /**
     * #1560 P1 e2e —— 确定性视觉理解上游，排在 API 之前：同理只要在 API 之前 ready 即可。
     * 见 `scripts/loopback-vision-provider.ts` 自己的头注（不是新写的第二套上游哲学，
     * 是同一套「显式选中的确定性替身」延伸到视觉这一条端口）。
     */
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-vision-provider.ts",
      url: `http://127.0.0.1:${visionProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_VISION_PROVIDER_PORT: visionProviderPort,
      },
    },
    /**
     * #728 P6/P7 —— 确定性模型提供方，排在 API 之前：API 启动时就把 provider 配置
     * 读死了（`readModelProviderConfig` 组装期读一次），真正的连接发生在 run 执行时，
     * 顺序上只要它先 ready 即可。与 `playwright.fullstack-smoke.config.ts` 同一支脚本
     * （`scripts/loopback-model-provider.ts`），不是新写的第二份实现。
     */
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-model-provider.ts",
      url: `http://127.0.0.1:${modelProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_MODEL_PROVIDER_PORT: modelProviderPort,
        LOOPBACK_MODEL_REPLY_PREFIX: CHAT_READ_E2E.agentReplyPrefix,
        /**
         * #1310 —— 打开替身进程「回显它在 history 里收到的 L3 检索来源标记」这个
         * **默认关闭**的开关（见 `loopback-model-provider.ts` 自己的头注）。
         * `fullstack-smoke.config.ts` / `core-loop` 不下发这个变量，那两条链路行为逐字节不变。
         *
         * 不打开它的话，「检索确实发生了」在浏览器侧**没有任何可观察信号**：伪消息不落表，
         * `GET /agent-runs/:id` 的 step 只有 digest ⇒ 召回与不召回的可观测输出完全相同，
         * 只能写一条恒绿的假断言。
         */
        LOOPBACK_MODEL_RETRIEVAL_ECHO_PREFIX: CHAT_READ_E2E.retrievalEchoPrefix,
        /**
         * #1559 —— 打开替身进程「回显它在 **system prompt** 里确实收到的挂载 skill
         * 哨兵」这个**默认关闭**的开关（见 `loopback-model-provider.ts` 自己的头注）。
         * `fullstack-smoke.config.ts` / `core-loop` 不下发这两个变量，那两条链路行为
         * 逐字节不变。不打开它，「挂载的 skill 是否真的进了模型输入」在浏览器侧没有
         * 任何可观察信号（system prompt 不落表，run 投影里只有它的哈希）。
         */
        LOOPBACK_MODEL_SKILL_SENTINEL: CHAT_READ_E2E.mountedSkillSentinel,
        LOOPBACK_MODEL_SKILL_ECHO_PREFIX: CHAT_READ_E2E.mountedSkillEchoPrefix,
        /**
         * context-engine 浏览器 e2e —— 同一套「默认关闭的回显开关」，打开替身进程
         * 「在 history 里确实收到了 L2 摘要伪消息 / F190 工具轨迹回喂伪消息」这两件事
         * 的回显（见 `loopback-model-provider.ts` 自己的头注）。`fullstack-smoke` /
         * `core-loop` 不下发这些变量，那两条链路行为逐字节不变。
         */
        LOOPBACK_MODEL_L2_SUMMARY_ECHO_PREFIX: CHAT_READ_E2E.l2SummaryEchoPrefix,
        LOOPBACK_MODEL_TOOL_TRACE_ECHO_PREFIX: CHAT_READ_E2E.toolTraceEchoPrefix,
        LOOPBACK_MODEL_TOOL_TRACE_SENTINEL: CHAT_READ_E2E.toolTraceHistoricalResultCode,
        /**
         * 5 点迭代要求第②条 —— 打开替身进程「system prompt 里真的看到本组织已发布画布
         * 模板的指引，就产出可解析的 canvas 围栏」这个**默认关闭**的开关（见
         * `loopback-model-provider.ts` 里 `canvasGuidanceReachedModel` 的头注）。
         * `fullstack-smoke.config.ts` / `core-loop` 不下发下面这四个变量，那两条链路
         * 行为逐字节不变。
         */
        LOOPBACK_MODEL_CANVAS_TEMPLATE_KEY: CHAT_READ_E2E.canvasTemplateKey,
        LOOPBACK_MODEL_CANVAS_HEADER_FIELD_NAME: CHAT_READ_E2E.canvasHeaderFieldName,
        LOOPBACK_MODEL_CANVAS_SECTION_NAME: CHAT_READ_E2E.canvasSectionName,
        /**
         * issue #2295 —— 第三个判定信号（前两个是上面 system prompt 的两个信号），
         * 收窄 `canvasGuidanceReachedModel` 只认这一条专属画布线程发出的请求，见该
         * 函数与 `chat-read-fixture.ts` 的 `canvasGuidanceSentinel` 头注。没有它，
         * system prompt 里那两个信号在本夹具
         * 组织下对同组织其余用例的请求恒为真，会把它们的回复整体顶成画布围栏。
         */
        LOOPBACK_MODEL_CANVAS_GUIDANCE_SENTINEL: CHAT_READ_E2E.canvasGuidanceSentinel,
        /**
         * 路径矩阵 A3 / C4 —— 两个**默认关闭**的回显/剧本开关，同上面每一条的既有纪律：
         * 唯一事实源在 `chat-read-fixture.ts`，`fullstack-smoke` / `core-loop` 不下发它们，
         * 那两条链路行为逐字节不变。
         */
        LOOPBACK_MODEL_L2_FACT_SENTINEL: CHAT_READ_E2E.l2EarlyFactCodeWord,
        LOOPBACK_MODEL_L2_FACT_ECHO_PREFIX: CHAT_READ_E2E.l2FactEchoPrefix,
        LOOPBACK_MODEL_CANVAS_DUAL_SENTINEL: CHAT_READ_E2E.canvasDualSentinel,
      },
    },
    /**
     * #728 P6/P7 —— `apps/deep-agent-service` 的确定性替身，见
     * `scripts/loopback-deep-agent-provider.ts` 自己的头注：不是起真的 Python/
     * LangGraph 服务，是在真实 `DeepAgentModelProvider` 代码路径上换一个可预测的
     * HTTP 上游，走同一套「不是 mock fallback」纪律。
     */
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-deep-agent-provider.ts",
      url: `http://127.0.0.1:${deepAgentProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_DEEP_AGENT_PROVIDER_PORT: deepAgentProviderPort,
        LOOPBACK_DEEP_AGENT_FAILURE_TRIGGER: CHAT_READ_E2E.deepAgentFailureTrigger,
        // 路径矩阵 F1 —— 第二个**成因不同**的失败触发词，见 `deepAgentEmptyReplyTrigger` 头注。
        LOOPBACK_DEEP_AGENT_EMPTY_REPLY_TRIGGER: CHAT_READ_E2E.deepAgentEmptyReplyTrigger,
        LOOPBACK_DEEP_AGENT_MARKDOWN_TRIGGER: CHAT_READ_E2E.deepAgentMarkdownTrigger,
        LOOPBACK_DEEP_AGENT_MULTISTEP_TRIGGER: CHAT_READ_E2E.deepAgentMultiStepTrigger,
        LOOPBACK_DEEP_AGENT_MULTISTEP_STREAM_HOLD_MS: String(CHAT_READ_E2E.deepAgentMultiStepStreamHoldMs),
        // issue #3321 —— 「计划全部跑完、账本 progress 跑满」那一格，见 fixture 里同名头注。
        LOOPBACK_DEEP_AGENT_PLAN_ALL_DONE_TRIGGER: CHAT_READ_E2E.deepAgentPlanAllDoneTrigger,
        // 路径矩阵 F5 / C8 —— 见 `deepAgentSubtaskHoldPolls` 与替身侧 `SUBTASK_HOLD_POLLS` 头注。
        LOOPBACK_DEEP_AGENT_SUBTASK_HOLD_POLLS: String(CHAT_READ_E2E.deepAgentSubtaskHoldPolls),
        LOOPBACK_DEEP_AGENT_SLOW_TRIGGER: CHAT_READ_E2E.deepAgentSlowTrigger,
        LOOPBACK_DEEP_AGENT_SLOW_HOLD_MS: String(CHAT_READ_E2E.deepAgentSlowHoldMs),
        LOOPBACK_DEEP_AGENT_APPROVAL_TRIGGER: CHAT_READ_E2E.deepAgentApprovalTrigger,
        // issue #3132（B7）：计划确认门的剧本触发词与提案步骤数，同一套下发纪律
        //（值的唯一事实源在 `chat-read-fixture.ts`，这里只转发，不另写一份字面量）。
        LOOPBACK_DEEP_AGENT_PLAN_CONFIRM_TRIGGER: CHAT_READ_E2E.deepAgentPlanConfirmTrigger,
        LOOPBACK_DEEP_AGENT_PLAN_CONFIRM_STEPS: String(CHAT_READ_E2E.deepAgentPlanConfirmSteps),
        LOOPBACK_DEEP_AGENT_CLARIFICATION_TRIGGER: CHAT_READ_E2E.deepAgentClarificationTrigger,
        LOOPBACK_DEEP_AGENT_CLARIFICATION_ARTIFACT_NAME: CHAT_READ_E2E.deepAgentClarificationArtifactName,
        LOOPBACK_DEEP_AGENT_CONFIRM_INTENT_TRIGGER: CHAT_READ_E2E.deepAgentConfirmIntentTrigger,
        LOOPBACK_DEEP_AGENT_CHOOSE_OPTION_TRIGGER: CHAT_READ_E2E.deepAgentChooseOptionTrigger,
        // 路径矩阵 B1/B4/B5/B6 —— 二次中断剧本，同一套下发纪律（值在 fixture 里）。
        LOOPBACK_DEEP_AGENT_TWO_INTERRUPT_TRIGGER: CHAT_READ_E2E.deepAgentTwoInterruptTrigger,
        LOOPBACK_DEEP_AGENT_TWO_INTERRUPT_HOLD_POLLS: String(CHAT_READ_E2E.deepAgentTwoInterruptHoldPolls),
        LOOPBACK_DEEP_AGENT_TWO_APPROVAL_TRIGGER: CHAT_READ_E2E.deepAgentTwoApprovalTrigger,
        LOOPBACK_DEEP_AGENT_SCROLL_ACCEPTANCE_TRIGGER: CHAT_READ_E2E.deepAgentScrollAcceptanceTrigger,
        // DA-19g —— 多轮上下文取证开关，见 `CHAT_READ_E2E.deepAgentFollowupContextTrigger`
        // 自己的头注。
        LOOPBACK_DEEP_AGENT_FOLLOWUP_CONTEXT_TRIGGER: CHAT_READ_E2E.deepAgentFollowupContextTrigger,
        LOOPBACK_DEEP_AGENT_FOLLOWUP_CONTEXT_ECHO_PREFIX: CHAT_READ_E2E.deepAgentFollowupContextEchoPrefix,
        // issue #2020 —— v2 Skill 挂载因果取证：deep-agent 替身在收到的 `role:"system"`
        // 消息里真的看到这个哨兵（挂载 skill 的 SKILL.md 正文，`buildSystemPrompt`
        // 拼进 `input.system`）时才回显。哨兵/前缀与 loopback-model-provider 用同
        // 一对（`chat-agent-skill-context.spec.ts` 既有），两条轨道断言同一个事实。
        LOOPBACK_MODEL_RETRIEVAL_ECHO_PREFIX: CHAT_READ_E2E.retrievalEchoPrefix,
        LOOPBACK_MODEL_L2_SUMMARY_ECHO_PREFIX: CHAT_READ_E2E.l2SummaryEchoPrefix,
        LOOPBACK_MODEL_L2_FACT_SENTINEL: CHAT_READ_E2E.l2EarlyFactCodeWord,
        LOOPBACK_MODEL_L2_FACT_ECHO_PREFIX: CHAT_READ_E2E.l2FactEchoPrefix,
        LOOPBACK_MODEL_TOOL_TRACE_ECHO_PREFIX: CHAT_READ_E2E.toolTraceEchoPrefix,
        LOOPBACK_MODEL_TOOL_TRACE_SENTINEL: CHAT_READ_E2E.toolTraceHistoricalResultCode,
        LOOPBACK_DEEP_AGENT_SKILL_SENTINEL: CHAT_READ_E2E.mountedSkillSentinel,
        LOOPBACK_DEEP_AGENT_SKILL_ECHO_PREFIX: CHAT_READ_E2E.mountedSkillEchoPrefix,
        /**
         * 路径矩阵 D4 / F7 —— 目录态回显与断流剧本，同一套「默认关闭的开关」纪律
         * （见 `loopback-deep-agent-provider.ts` 里各自的头注）。
         */
        LOOPBACK_DEEP_AGENT_SKILL_CATALOG_STABLE_NAME: CHAT_READ_E2E.mountableSkillStableName,
        LOOPBACK_DEEP_AGENT_SKILL_CATALOG_ECHO_PREFIX: CHAT_READ_E2E.mountedSkillCatalogEchoPrefix,
        LOOPBACK_DEEP_AGENT_STREAM_ABORT_TRIGGER: CHAT_READ_E2E.deepAgentStreamAbortTrigger,
        /*
         * 路径矩阵 C1 / D1 —— 两条新剧本的开关，同一套「默认关闭」纪律：不下发时
         * 替身里对应判断恒 false，行为逐字节等同改动前（见替身里各自的头注）。
         * 画布三件（模板 key / 表头字段 / 分区名）与 `LOOPBACK_MODEL_CANVAS_*` 取自
         * **同一批常量**——同一事实不在两处各写一份（根 AGENTS.md）。
         */
        LOOPBACK_DEEP_AGENT_MULTI_CANVAS_TRIGGER: CHAT_READ_E2E.deepAgentMultiCanvasTrigger,
        LOOPBACK_DEEP_AGENT_MULTI_CANVAS_COUNT: String(CHAT_READ_E2E.deepAgentMultiCanvasCount),
        LOOPBACK_DEEP_AGENT_MULTI_CANVAS_SUMMARY: CHAT_READ_E2E.deepAgentMultiCanvasSummary,
        LOOPBACK_MODEL_CANVAS_GUIDANCE_SENTINEL: CHAT_READ_E2E.canvasGuidanceSentinel,
        LOOPBACK_MODEL_CANVAS_DUAL_SENTINEL: CHAT_READ_E2E.canvasDualSentinel,
        LOOPBACK_DEEP_AGENT_CANVAS_TEMPLATE_KEY: CHAT_READ_E2E.canvasTemplateKey,
        LOOPBACK_DEEP_AGENT_CANVAS_HEADER_FIELD_NAME: CHAT_READ_E2E.canvasHeaderFieldName,
        LOOPBACK_DEEP_AGENT_CANVAS_SECTION_NAME: CHAT_READ_E2E.canvasSectionName,
        LOOPBACK_DEEP_AGENT_TOOL_FAILURE_TRIGGER: CHAT_READ_E2E.deepAgentToolFailureTrigger,
        LOOPBACK_DEEP_AGENT_TOOL_FAILURE_MESSAGE: CHAT_READ_E2E.deepAgentToolFailureMessage,
        LOOPBACK_DEEP_AGENT_TOOL_FAILURE_REPLY: CHAT_READ_E2E.deepAgentToolFailureReply,
        // issue #4260 —— 引用闭环剧本（替身真的调 wx_knowledge_search → wx_cite），见替身
        // `CITE_TRIGGER` 头注；默认关闭纪律同上，值的唯一事实源在 `chat-read-fixture.ts`。
        LOOPBACK_DEEP_AGENT_CITE_TRIGGER: CHAT_READ_E2E.firstValueCiteTrigger,
        LOOPBACK_DEEP_AGENT_CITE_QUERY: CHAT_READ_E2E.firstValueCiteQuery,
      },
    },
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-skill-sandbox.ts",
      url: `http://127.0.0.1:${skillSandboxPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_SKILL_SANDBOX_PORT: skillSandboxPort,
      },
    },
    {
      command: [
        // Local coordinated runs may reuse healthy infrastructure. Never restart a
        // shared stack; a failed readiness probe must fail the test setup instead.
        process.env.WORKSPACEX_REUSE_INFRA === "1"
          ? "docker compose -f ../api/docker-compose.dev.yml -p \"$COMPOSE_PROJECT_NAME\" exec -T postgres pg_isready -h 127.0.0.1 -U postgres"
          : "docker compose -f ../api/docker-compose.dev.yml -p \"$COMPOSE_PROJECT_NAME\" up -d --wait postgres redis",
        "docker compose -f ../api/docker-compose.dev.yml -p \"$COMPOSE_PROJECT_NAME\" exec -T postgres createdb -U postgres \"$WORKSPACEX_DB\"",
        "pnpm --filter @repo/api migrate",
        "pnpm --filter @repo/api exec tsx scripts/seed-chat-read-e2e.ts",
        /*
         * 取证缺口（run 34409361606 / job 102659917921 的分诊结论第 ③ 条）——**这条车道
         * 此前不采集 api 进程自己的输出**。那一跑七条红里有三条（A/B 三条 HITL 连续性）
         * 的真实成因是一次服务端抛错，而 `MODEL_CALL_FAILED` 这个码在整份 job 日志里
         * 出现 **0 次**：它只活在 run 视图的 JSON 里，api 进程的 stdout/stderr 谁都没留。
         * 于是「红在哪一层」只能靠读代码猜——本仓那条「没有证据 = 没有完成」的反面。
         *
         * `2>&1 | tee` 而不是把 Playwright 的 `stdout: "pipe"` 打开：后者只把输出转印到
         * 终端（还是只在 job 日志里，且与 22 个 spec 的输出交织），落不了盘、进不了
         * evidence artifact。这里写进的正是 workflow 已经在上传的那个目录
         * （`.github/workflows/harness-verify.yml` 的 "Upload chat-path-coverage evidence"
         * 步骤逐字列了 `apps/web/e2e/__evidence__/chat-path-coverage/`），不新增上传路径。
         *
         * ⚠ 每轮先清空（`tee` 不带 `-a`）：上一轮的产物留在里面，会让一个失败 run 的证据包
         * 看起来像成功的那一份（fd9c6fb 同日的教训，`ae7d40d9` 已在真实模型证据包上修过
         * 同一个形状）。webServer 的 cwd 是本 config 所在目录 `apps/web`，与上面那几条
         * `-f ../api/docker-compose.dev.yml` 是同一个相对基准。
         */
        "mkdir -p e2e/__evidence__/chat-path-coverage",
        (productionComparison || process.env.WSX_CHAT_REFRESH_DIAGNOSTICS === "1")
          ? "node e2e/support/chat-refresh-diagnostic-server.mjs api pnpm --filter @repo/api start"
          : "pnpm --filter @repo/api start 2>&1 | tee e2e/__evidence__/chat-path-coverage/api-server.log",
      ].join(" && "),
      ...((productionComparison || process.env.WSX_CHAT_REFRESH_DIAGNOSTICS === "1") ? {gracefulShutdown:{signal:"SIGTERM" as const,timeout:5000}} : {}),
      url: `http://127.0.0.1:${apiPort}/healthz`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        PORT: apiPort,
        CHAT_E2E_FIXTURE: "1",
        CHAT_E2E_PASSWORD: CHAT_READ_E2E.password,
        CHAT_E2E_EMAIL: CHAT_READ_E2E.email,
        CHAT_E2E_RECORDING_CONTROLS_EMAIL: CHAT_READ_E2E.recordingControlsEmail,
        CHAT_E2E_RECORDING_CONTROLS_USER_ID: CHAT_READ_E2E.recordingControlsUserId,
        CHAT_E2E_VOICE_CREDIT_EMAIL: CHAT_READ_E2E.voiceCreditEmail,
        CHAT_E2E_VOICE_CREDIT_USER_ID: CHAT_READ_E2E.voiceCreditUserId,
        CHAT_E2E_VISION_CREDIT_EMAIL: CHAT_READ_E2E.visionCreditEmail,
        CHAT_E2E_VISION_CREDIT_USER_ID: CHAT_READ_E2E.visionCreditUserId,
        CHAT_E2E_ORG_ID: CHAT_READ_E2E.orgId,
        CHAT_E2E_USER_ID: CHAT_READ_E2E.userId,
        CHAT_E2E_PROJECT_ID: CHAT_READ_E2E.projectId,
        CHAT_E2E_THREAD_ID: CHAT_READ_E2E.threadId,
        CHAT_E2E_AGENT_ID: CHAT_READ_E2E.agentId,
        CHAT_E2E_CATALOG_ONLY_AGENT_ID: CHAT_READ_E2E.catalogOnlyAgentId,
        // #1310 —— 主流程 e2e 的两份前置条件（可挂载的已启用 skill + 已抽取正文的附件）。
        // 与上面那些一样：唯一事实源在 `chat-read-fixture.ts`，种子脚本与断言方共用同一份。
        CHAT_E2E_MOUNTABLE_SKILL_ID: CHAT_READ_E2E.mountableSkillId,
        CHAT_E2E_MOUNTABLE_SKILL_NAME: CHAT_READ_E2E.mountableSkillName,
        // #1559 —— 哨兵串的唯一事实源在 `chat-read-fixture.ts`：种子把它写进
        // `SKILL.md` 正文，上游替身在 system prompt 里找它，断言方断言它出现。
        CHAT_E2E_MOUNTABLE_SKILL_SENTINEL: CHAT_READ_E2E.mountedSkillSentinel,
        // 路径矩阵 D4 —— stable_name 从此只有一个事实源，种子与断言方共用（见夹具头注）。
        CHAT_E2E_MOUNTABLE_SKILL_STABLE_NAME: CHAT_READ_E2E.mountableSkillStableName,
        CHAT_E2E_RETRIEVAL_ATTACHMENT_FILENAME: CHAT_READ_E2E.retrievalAttachmentFilename,
        CHAT_E2E_RETRIEVAL_EXCERPT: CHAT_READ_E2E.retrievalExcerpt,
        // #1324 —— 三条专属线程（挂载持久化 / 因果对照 / 检索命中对照），见
        // `chat-read-fixture.ts` 同名字段与 `seed-chat-read-e2e.ts` 的头注。
        CHAT_E2E_RESTRUCTURE_PROJECT_ID: CHAT_READ_E2E.restructureProjectId,
        // issue #4260 —— 引用闭环的非示例项目 + 自有材料 + 种子 admin 邮箱（见 fixture 同名字段）。
        CHAT_E2E_FIRST_VALUE_PROJECT_ID: CHAT_READ_E2E.firstValueProjectId,
        CHAT_E2E_FIRST_VALUE_DOC_FILENAME: CHAT_READ_E2E.firstValueDocFilename,
        CHAT_E2E_FIRST_VALUE_DOC_BODY: CHAT_READ_E2E.firstValueDocBody,
        CHAT_E2E_SEED_ADMIN_EMAIL: CHAT_READ_E2E.seedAdminEmail,
        CHAT_E2E_SKILL_MOUNT_THREAD_ID: CHAT_READ_E2E.skillMountThreadId,
        CHAT_E2E_CAUSAL_CHECK_THREAD_ID: CHAT_READ_E2E.causalCheckThreadId,
        CHAT_E2E_CONTEXT_CHECK_THREAD_ID: CHAT_READ_E2E.contextCheckThreadId,
        // #1560 P1 e2e —— 图片视觉理解诚实降级路径的专属线程。
        CHAT_E2E_IMAGE_VISION_THREAD_ID: CHAT_READ_E2E.imageVisionThreadId,
        // #1584 e2e —— 附件预览/下载弹窗的专属线程，不与上面那条共写（曾经共写过，
        // `verify:chat-read` 整套跑时互相污染，见 `chat-read-fixture.ts` 同名字段头注）。
        CHAT_E2E_ATTACHMENT_PREVIEW_THREAD_ID: CHAT_READ_E2E.attachmentPreviewThreadId,
        // issue #1610 —— `chat-diagram-save-reopen-roundtrip.spec.ts` 的专属线程，不再
        // 与 `chat-read.spec.ts` 共写 `CHAT_E2E_THREAD_ID`，见 `chat-read-fixture.ts`
        // 同名字段头注。
        CHAT_E2E_DIAGRAM_ROUNDTRIP_THREAD_ID: CHAT_READ_E2E.diagramRoundtripThreadId,
        // context-engine 浏览器 e2e —— L2 滚动摘要 / F190 工具轨迹回喂的两条专属线程，
        // 见 `chat-read-fixture.ts` 同名字段与 `seed-chat-read-e2e.ts` 的头注。
        CHAT_E2E_L2_CHECK_THREAD_ID: CHAT_READ_E2E.l2CheckThreadId,
        CHAT_E2E_L2_EARLY_FACT_CODE_WORD: CHAT_READ_E2E.l2EarlyFactCodeWord,
        CHAT_E2E_TOOL_TRACE_CHECK_THREAD_ID: CHAT_READ_E2E.toolTraceCheckThreadId,
        CHAT_E2E_TOOL_TRACE_TOOL_NAME: CHAT_READ_E2E.toolTraceHistoricalToolName,
        CHAT_E2E_TOOL_TRACE_RESULT_CODE: CHAT_READ_E2E.toolTraceHistoricalResultCode,
        // F05 —— 键盘可达性专属线程对，唯一事实源在 `chat-read-fixture.ts`，种子脚本与
        // 断言方共用同一份（同上面每一条专属线程的接线方式）。
        CHAT_E2E_KEYBOARD_THREAD_A_ID: CHAT_READ_E2E.keyboardThreadAId,
        CHAT_E2E_KEYBOARD_THREAD_B_ID: CHAT_READ_E2E.keyboardThreadBId,
        // 5 点迭代要求第②条 —— 真实 chat「基于上下文生成可视化」的专属线程 + 真实已
        // 发布画布模板，唯一事实源在 `chat-read-fixture.ts`，种子脚本 / 替身进程 / 断言方
        // 三处共用同一份（同上面每一条专属线程的接线方式）。
        CHAT_E2E_CANVAS_GUIDANCE_THREAD_ID: CHAT_READ_E2E.canvasGuidanceThreadId,
        CHAT_E2E_CANVAS_TEMPLATE_KEY: CHAT_READ_E2E.canvasTemplateKey,
        CHAT_E2E_CANVAS_TEMPLATE_DISPLAY_NAME: CHAT_READ_E2E.canvasTemplateDisplayName,
        CHAT_E2E_CANVAS_HEADER_FIELD_NAME: CHAT_READ_E2E.canvasHeaderFieldName,
        CHAT_E2E_CANVAS_SECTION_NAME: CHAT_READ_E2E.canvasSectionName,
        // The catalog schema override is intentionally test-only; production always resolves
        // the public Agent catalog. Authentication in this journey still uses a signed login.
        KERNEL_ALLOW_TEST_PRINCIPAL: "1",
        KERNEL_AGENT_CATALOG_SCHEMA: "chat_wave2_fixture",
        // #548：不供这一条，API 进程起不来（`credentialCipherFromEnv()` 抛错 ⇒
        // `NestFactory.create` 整个失败），与 chat 无关的这条链会以
        // 「webServer was not able to start」整体红掉。缺 key 是启动失败而不是静默降级，
        // 见 `aes-credential-cipher.ts` 文件头；每个起 API 进程的地方都得供一个。
        MODEL_CREDENTIAL_KEY: "chat-read-credential-key-not-a-secret",
        // #728 P6/P7 —— 三处对齐里的第二处（第一处是种子脚本的
        // CHAT_E2E_AGENT_MODEL_PROVIDER/_ID，第三处是下面这两行）。不配它，run 会以
        // MODEL_PROVIDER_NOT_CONFIGURED 诚实失败——这正是 #435 记录过的设计，
        // 不是本次改动引入的新行为，这里只是让 chat-read 这条链路也接上它。
        CHAT_E2E_AGENT_MODEL_PROVIDER: CHAT_READ_E2E.agentModelProvider,
        CHAT_E2E_AGENT_MODEL_ID: CHAT_READ_E2E.agentModelId,
        KERNEL_MODEL_PROVIDER: CHAT_READ_E2E.agentModelProvider,
        KERNEL_MODEL_BASE_URL: `http://127.0.0.1:${modelProviderPort}`,
        // 仅供本地回环进程校验存在性；`ConfiguredModelProvider` 要求 apiKey 非空才认为「已配置」。
        KERNEL_MODEL_API_KEY: "chat-read-loopback-key-not-a-secret",
        /**
         * #1560 P1 e2e —— `BailianVisionExtractor` 复用上面那把聊天占位 key（非空），若不覆盖
         * `KERNEL_VISION_BASE_URL`，它会把这把假 key 真的发去 `https://dashscope.aliyuncs.com`。
         * 指到本地确定性替身（`loopback-vision-provider.ts`，见其头注），对任何请求都如实回
         * 401 `InvalidApiKey`——与真实无 key 时的降级判定同一条代码路径
         * （`classifyHttpFailure` 只认状态码），只是不依赖真实外网。
         */
        KERNEL_VISION_BASE_URL: `http://127.0.0.1:${visionProviderPort}`,
        // #728 P6 —— 打开 `ConfiguredModelProvider.completeStream`（默认关闭，见该文件
        // 自己的头注）。`execute-run.ts` 用它的**存在性**决定走流式分支，`loopback-model-
        // provider.ts` 现在会照实读请求体里的 `stream` 字段回 SSE（见那支脚本自己的
        // #728 P6 头注）——这条链路此前从未真实产生过流式证据，只有 fixture 里的
        // `completeStream`（P7 用的 `DeepAgentModelProvider.completeWithProgress`）分支
        // 走过。`fullstack-smoke` 的 API 进程不设这个变量，行为不变。
        KERNEL_MODEL_STREAM_ENABLED: "1",
        // #728 P6/P7 —— 第二个 agent 的种子参数 + `RoutingModelCallPort` 里
        // `DeepAgentModelProvider` 那一路的上游地址。不供 `KERNEL_DEEP_AGENT_BASE_URL`
        // 时 `DeepAgentModelProvider` 会以 `MODEL_PROVIDER_NOT_CONFIGURED` 诚实失败
        // （见该 provider 自己的 config 头注），这里让 chat-read 这条链路接上它。
        CHAT_E2E_DEEP_AGENT_ID: CHAT_READ_E2E.deepAgentId,
        CHAT_E2E_DEEP_AGENT_MODEL_PROVIDER: CHAT_READ_E2E.deepAgentModelProvider,
        CHAT_E2E_DEEP_AGENT_MODEL_ID: CHAT_READ_E2E.deepAgentModelId,
        CHAT_E2E_DEEP_AGENT_DISPLAY_NAME: CHAT_READ_E2E.deepAgentDisplayName,
        KERNEL_DEEP_AGENT_BASE_URL: `http://127.0.0.1:${deepAgentProviderPort}`,
        // 与产品默认值相同（`deep-agent-model-provider.ts` 的 2000），显式下发只为把
        // F5 判据 3 的窗口从"猜一个常数"改成"由轮数 × 周期算出来"。见
        // `deepAgentSubtaskPollIntervalMs` 头注。
        KERNEL_DEEP_AGENT_POLL_INTERVAL_MS: String(CHAT_READ_E2E.deepAgentSubtaskPollIntervalMs),
        // UI 评分第 1 项（流式反馈）的取证前提：开关开着，loopback 的 /stream
        // SSE 端点逐片发正文，前端 streamingText 才有增量可渲染。评分员 2026-08-23
        // 的判 0 依据就是「b1-stream 相邻帧正文字数相同」——这行 + loopback 的
        // stream 端点让那个判据在取证环境可以翻正。
        KERNEL_DEEP_AGENT_STREAM_ENABLED: "1",
        /*
         * issue #3100 D6 —— 异步子任务派发通路。这两个变量此前**在本车道从未配过**，于是
         * `DeepAgentModelProvider.subtaskConfig()` 恒返回 `{}`、`configurable` 里根本没有
         * `subtask_callback_*`，`spawn_async_task`（真实 Python 侧与本车道的确定性替身同理）
         * 只能走"没有配好异步派发通路"的诚实降级分支——子任务一行都不会入库，前端的后台
         * 任务面板自然永远没有数据。这是 TW-P0-7③ 恒红的第一道闸。
         *
         * base url 指向本 config 已经起好的 API 进程自己（回调端点就在它身上）；
         * key 与 `SubtaskRunController.enqueue` 校验的是**同一个环境变量**——它 fail closed
         * （不配 = 整个端点拒绝所有请求），所以两边必须一起配、配同一个值。
         */
        KERNEL_SUBTASK_CALLBACK_BASE_URL: `http://127.0.0.1:${apiPort}`,
        DEEP_AGENT_SERVICE_INTERNAL_KEY: "chat-read-subtask-callback-key-not-a-secret",
        KERNEL_SKILL_SANDBOX_BASE_URL: `http://127.0.0.1:${skillSandboxPort}`,
        // #728 P8 —— 确定性 ASR 上游。不配它，WS 面以 `ASR_NOT_CONFIGURED` 诚实失败
        // （转写页 `rec-live-error` 显示「尚未配置…转录」），不会冒出
        // 一段编造的转录。逐字抄 `playwright.fullstack-smoke.config.ts` 的
        // `asrProviderEnv`，同一套变量名（取自 `configured-realtime-asr-provider.ts`
        // / `env-transcription-policy.ts`，不是猜的）。
        KERNEL_ASR_PROVIDER: "chat-read-loopback-asr",
        KERNEL_ASR_BASE_URL: `ws://127.0.0.1:${asrProviderPort}`,
        KERNEL_ASR_API_KEY: "chat-read-loopback-asr-key-not-a-secret",
        KERNEL_ASR_MODEL: "loopback-transcribe",
        KERNEL_ASR_FINISH_GRACE_MS: "5000",
        RECORDING_LOW_CONFIDENCE_THRESHOLD: "0.5",
      },
    },
    {
      // DA-19 —— `COPILOTKIT_V2_AGENT_ID` 是 `app/api/copilotkit/[[...slug]]/route.ts`
      // 读的服务端专用变量（见该文件头「agentId：为什么是一个环境变量」）：不带
      // `NEXT_PUBLIC_` 前缀，只在 Next 服务端进程里跑，指向本 config 已经起好的
      // deep-agent loopback 替身（`CHAT_READ_E2E.deepAgentId`），复用
      // `copilotkit-agui-state-snapshot.spec.ts` 同一条真实 `DeepAgentModelProvider`
      // 代码路径，不是新起一条上游。
      command: productionComparison ? `node e2e/support/chat-refresh-diagnostic-server.mjs next next start -p ${webPort}` : `NEXT_PUBLIC_API_URL=http://127.0.0.1:${webPort} CHAT_READ_E2E_API_ORIGIN=http://127.0.0.1:${apiPort} COPILOTKIT_V2_AGENT_ID=${CHAT_READ_E2E.deepAgentId} NEXT_DIST_DIR=.next-chat-read-e2e ${(productionComparison || process.env.WSX_CHAT_REFRESH_DIAGNOSTICS === "1") ? "node e2e/support/chat-refresh-diagnostic-server.mjs next next" : "next"} dev -p ${webPort}`,
      ...((productionComparison || process.env.WSX_CHAT_REFRESH_DIAGNOSTICS === "1") ? {gracefulShutdown:{signal:"SIGTERM" as const,timeout:5000}} : {}),
      url: `http://127.0.0.1:${webPort}/login`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        NEXT_FONT_GOOGLE_MOCKED_RESPONSES: path.resolve(__dirname, "e2e/support/google-fonts-mock.cjs"),
        ...(productionComparison ? {
          NEXT_PUBLIC_API_URL:`http://127.0.0.1:${webPort}`,CHAT_READ_E2E_API_ORIGIN:`http://127.0.0.1:${apiPort}`,
          COPILOTKIT_V2_AGENT_ID:CHAT_READ_E2E.deepAgentId,NEXT_DIST_DIR:productionDist!,NODE_ENV:"production",WORKSPACEX_RELEASE_BUILD:"0",
        } : {}),
      },
    },
  ],
});
