import {
  TRANSPORT_ERROR_TEXT,
  TRANSPORT_ERROR_TEXT_EN,
  RUN_ERROR_UNKNOWN,
  RUN_ERROR_GENERIC,
  getRunErrorGeneric,
  getRunErrorUnknown,
} from "./chat-runtime-labels";
import type { Locale } from "./i18n/locale";
/**
 * DA-19g 评分循环第 4 轮（issue #2012，chat-ux-acceptance-criteria.md 第 7 项
 * "错误处理透明度"）—— `/chat/copilotkit-v2` 面板真实失败终态的人读文案映射。
 *
 * ## 真实缺陷是什么（2026-08-25 排查确认，不是猜测）
 *
 * `copilotkit-v2-panel.tsx` 此前只在 `await copilotkit.runAgent(...)` 自己**抛出异常**
 * 时才 `setError(e.message)`——但 `copilotkit-agui.controller.ts` 把后端失败折成的
 * AG-UI `RUN_ERROR` **事件**（`outcome.error` 这类稳定枚举码，例如
 * `"MODEL_CALL_FAILED"`）走的是另一条路：`@copilotkit/core` 的
 * `CopilotKitCore.runAgent()` 内部把这类"由已收到的 SSE 事件描述的失败"完全吸收掉
 * （只经内部 `onError` 总线广播，`await copilotkit.runAgent(...)` 这次调用本身**正常
 * resolve、不 throw**）——`copilotkit-v2-error-banner.spec.ts` 用真实浏览器触发
 * `deepAgentFailureTrigger` 实测到：等了 45s，`copilotkit-v2-error` 横幅**从未出现**，
 * `send()` 的 `try/catch` 从未捕获到任何东西。这不是"文案不够人话"这种表层问题，是
 * "这整条路径压根没有把错误亮给用户看"——本文件同时修这两层：接上正确的错误源
 * （`copilotkit.subscribe({ onError })`），并把亮出来的码译成人话。
 *
 * ## 文案表
 *
 * 覆盖三类稳定枚举码：
 *   ① `wave2Runtime.AgentRunError`（run 执行层的终态错误码，`execute-run.ts` 产生）——
 *      与 `apps/web/lib/agent-run.ts` 的 `describeAgentRunError` 同一份文案，不重开
 *      一份措辞（唯一事实源原则），这里只是转调用。
 *   ② `copilotkit-agui.controller.ts` 自己在 AG-UI 桥接层额外产生的传输层码
 *      （`AGENT_RUN_TIMEOUT`/`THREAD_NOT_VISIBLE`/... ）——`AgentRunError` 枚举不包含
 *      它们，需要单独一份文案。
 *   ③ `AidtContextErrorCode`：已批准的教学材料 selector/快照闭码；也解析原生 HTTP 错误封装。
 * 三类之外的未知码给一句诚实但不带原始枚举字面量的兜底文案——不是因为"藏起来"，
 * 是因为裸枚举值本来就不是人话，露出来只会让用户以为自己该认得这串大写下划线。
 */
import { describeAgentRunFailure, type AgentRunError, type AgentRunFailureReason } from "./agent-run";
import { wave2Runtime } from "@repo/contracts";
import { AidtContextErrorCode } from "@repo/contracts/aidt-run-context";

const AGENT_RUN_ERROR_CODES = new Set<string>(wave2Runtime.AgentRunError.options);
/** Only the approved AIDT closed codes are projected; raw server text is never displayed. */
export const AIDT_CONTEXT_ERROR_TEXT = {
  AIDT_CONTEXT_INVALID: "本次教学材料选择无效，请重新读取并选择已保存版本后发送",
  AIDT_CONTEXT_TOO_LARGE: "本次教学材料请求过大，请减少所选历史修订后重新发送",
  AIDT_CONTEXT_NOT_AVAILABLE: "当前无法使用所选教学材料，请核对小组、步骤和已保存版本后重新读取",
  AIDT_CONTEXT_CONFLICT: "这条消息与已提交的内容或教学材料选择不一致，请按原请求重试，或重新发送新消息",
  AIDT_CONTEXT_UNAVAILABLE: "教学材料服务暂时不可用，请稍后重试",
  AIDT_CONTEXT_SNAPSHOT_MISSING: "这次运行的教学材料记录缺失，无法沿用，请重新读取材料后发送新消息",
  AIDT_CONTEXT_SNAPSHOT_MISMATCH: "这次运行的教学材料与原记录不一致，无法继续沿用，请重新读取材料后发送新消息",
} satisfies Record<AidtContextErrorCode, string>;

export const AIDT_CONTEXT_ERROR_TEXT_EN: Record<AidtContextErrorCode, string> = {
  AIDT_CONTEXT_INVALID: "Invalid course material selection. Reload and select a saved version before sending",
  AIDT_CONTEXT_TOO_LARGE: "Selected course materials are too large. Reduce selected historical revisions and resend",
  AIDT_CONTEXT_NOT_AVAILABLE: "Selected course materials are currently unavailable. Check your group, step, and saved version, then reload",
  AIDT_CONTEXT_CONFLICT: "This message conflicts with submitted content or material selections. Retry with the original request or send a new message",
  AIDT_CONTEXT_UNAVAILABLE: "Course material service is temporarily unavailable. Please try again later",
  AIDT_CONTEXT_SNAPSHOT_MISSING: "Course material snapshot for this run is missing. Reload materials and send a new message",
  AIDT_CONTEXT_SNAPSHOT_MISMATCH: "Course materials for this run no longer match the original snapshot. Reload materials and send a new message",
};

function describeAidtContextError(raw: string, locale: Locale = "zh-CN"): string | undefined {
  const table = locale === "en" ? AIDT_CONTEXT_ERROR_TEXT_EN : AIDT_CONTEXT_ERROR_TEXT;
  const direct = AidtContextErrorCode.safeParse(raw);
  if (direct.success) return table[direct.data];
  // @ag-ui/client 0.0.57 converts a non-2xx JSON response to Error.message:
  // `HTTP ${status}: ${JSON.stringify(payload)}`. Decode only that bounded wrapper,
  // then read the closed reasonCode, ignoring trace/debug/source fields entirely.
  if (raw.length > 16_384) return undefined;
  const wrapper = /^HTTP [45]\d{2}: (\{[\s\S]*\})$/u.exec(raw);
  if (!wrapper) return undefined;
  try {
    const body: unknown = JSON.parse(wrapper[1]!);
    if (body === null || typeof body !== "object" || Array.isArray(body)) return undefined;
    const code = AidtContextErrorCode.safeParse((body as { reasonCode?: unknown }).reasonCode);
    return code.success ? table[code.data] : undefined;
  } catch {
    return undefined;
  }
}


/**
 * `copilotkit-agui.controller.ts` 里除了转发 `AgentRunError` 之外，自己额外写死的
 * `RUN_ERROR` code 字面量（见该文件 "write({ type: EventType.RUN_ERROR, ... })" 各处）。
 * 这个 Record 的 key 集合是手写的，不像 `AgentRunError` 那样有 zod 枚举做单一事实源——
 * 新增一个传输层 code 时记得同步加一条,否则会落进下面的兜底分支。
 */


/**
 * 这个码是不是 run 的**终态**错误码（`AgentRunError` 枚举里的一个）——只有它们在
 * `agent_runs` 上有对应的 `failure_reason`。传输层码与原始网络异常文案都不是。
 *
 * issue #3261：活路径据此决定「要不要为这次失败补一次权威读」，避免给每一种错误
 * 都加一次网络请求。判据取自同一个 zod 枚举，不另开一份码表。
 */
export function isAgentRunTerminalErrorCode(code: string | null | undefined): boolean {
  return typeof code === "string" && AGENT_RUN_ERROR_CODES.has(code);
}

/**
 * 把一个可能来自 wire 的稳定枚举码译成人读文案。`code` 传 `undefined`/空字符串/
 * 未登记的陌生值时，给一句诚实但不带原始字面量的兜底——不在界面上原样印一个只有
 * 排障时才有意义的常量名。
 */
export function describeCopilotkitV2RunError(
  code: string | null | undefined,
  reason?: AgentRunFailureReason | null,
  locale: Locale = "zh-CN",
): string {
  if (code === null || code === undefined || code.trim() === "") {
    return locale === "en" ? getRunErrorUnknown("en") : RUN_ERROR_UNKNOWN;
  }
  const aidtContext = describeAidtContextError(code, locale);
  if (aidtContext !== undefined) return aidtContext;
  if (AGENT_RUN_ERROR_CODES.has(code)) {
    return describeAgentRunFailure(code as AgentRunError, reason ?? null, locale);
  }
  const transportTable = locale === "en" ? TRANSPORT_ERROR_TEXT_EN : TRANSPORT_ERROR_TEXT;
  return (
    transportTable[code as keyof typeof TRANSPORT_ERROR_TEXT] ??
    classifyTransportFailureMessage(code, locale) ??
    (locale === "en" ? getRunErrorGeneric("en") : RUN_ERROR_GENERIC)
  );
}

/**
 * issue #2686 实测复现（等待 399s 后显示通用兜底文案，而不是"这次执行超时了"）——
 * 根因排查（见 `copilotkit-v2-panel-body.tsx` 的 `onError` 订阅与 `send()` 的
 * `catch` 分支）：`copilotkit-agui.controller.ts` 的 `RUN_ERROR` 事件在**控制器自己
 * 判定超时**时会带上稳定码 `AGENT_RUN_TIMEOUT`（走上面的 `TRANSPORT_ERROR_TEXT`，
 * 显示专属文案）；但承载这条 AG-UI SSE 的连接本身在 run 真正产出终态**之前**就可能
 * 被中途切断（undici/网关的传输层超时，实测约 300~400s，早于 relay 自己 900s 的轮询
 * 预算），这种情况下 `@copilotkit/core` 拿到的是一个**原始的、无稳定码的传输异常**
 * （`error.message` 是英文技术串，例如 `terminated` / `fetch failed` /
 * `The operation was aborted` / `UND_ERR_HEADERS_TIMEOUT` / `ECONNRESET` 等），
 * 前端只能把这段 message 当 `code` 去查表——任何原始异常文案都不可能预先登记进
 * `TRANSPORT_ERROR_TEXT`，于是必然落进通用兜底，用户看不出"是超时"这个可行动信息。
 *
 * 这里不是把每一种可能的底层异常串都枚举进一张新表（那张表永远追不上库/运行时的
 * 版本变化），而是做一次**关键词分类**：只要原始异常文案里出现"超时/中断连接"这一类
 * 语义特征词，就统一按超时处理，复用 `AGENT_RUN_TIMEOUT` 的既有文案（单一事实源，
 * 不新开一句措辞）。命中不了任何特征词时返回 `undefined`，调用方继续落到通用兜底
 * ——不新增"看起来分类了、其实分类错了"的误导。
 *
 * ## issue #2786 补的三个真实浏览器 fetch() 失败文案（2026-09-05）
 *
 * 上面这版正则精确覆盖了 Node/undici 侧的错误文案（`ECONNRESET`/`fetch failed`/
 * `UND_ERR_HEADERS_TIMEOUT`），但 `copilotkit.runAgent()` 的 `catch`/`onError`
 * 路径（`copilotkit-v2-panel-body.tsx`）实际收到的 `error.message` 也可能是**浏览器
 * 原生**抛出的 `TypeError` 文案——三大浏览器各不相同，且都没被上面的词表命中：
 *   - Chrome/Edge: `Failed to fetch`（词序与已收录的 `fetch failed` 相反）
 *   - Firefox:     `NetworkError when attempting to fetch resource.`（`NetworkError`
 *                  是一个驼峰单词，中间没有空格，匹配不到 `network error` 要求的空格）
 *   - Safari:      `Load failed`（词表里完全没有这个词）
 * 三者都是RUN_ERROR_GENERIC通用兜底文案，而不是"还在等待结果"
 * 的专属文案——同一类传输层失败，因为浏览器不同就走了两条不同的用户体验。
 */
const TRANSPORT_TIMEOUT_MESSAGE_PATTERN =
  /timeout|timed out|headers timeout|body timeout|aborted|terminated|econnreset|epipe|socket hang up|network ?error|fetch failed|failed to fetch|load failed/i;

export function classifyTransportFailureMessage(
  rawMessage: string | null | undefined,
  locale: Locale = "zh-CN",
): string | undefined {
  if (typeof rawMessage !== "string" || rawMessage.trim() === "") return undefined;
  if (TRANSPORT_TIMEOUT_MESSAGE_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? TRANSPORT_ERROR_TEXT_EN.AGENT_RUN_TIMEOUT
      : TRANSPORT_ERROR_TEXT.AGENT_RUN_TIMEOUT;
  }
  return undefined;
}
