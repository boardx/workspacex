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


export const EXTENDED_RUNTIME_ERROR_TEXT = {
  AGENT_SKILL_SCOPE_VIOLATION: "当前临时挂载的技能超出了所选数字专家的权限范围，请移除后再试",
  ATTACHMENT_EMPTY_OR_SCANNED:
    "该 PDF 暂无可提取的内嵌文字层（可能为扫描件或纯图片版），请上传含文字层的文档或清晰截图后再试",
  DOCUMENT_PARSE_EMPTY:
    "该附件未检测到可提取的文字内容（可能为空文档或扫描件 PDF），请换用含文字层的文档后再试",
  ATTACHMENT_TOO_LARGE:
    "附件或对话上下文超出模型单次处理上限，请精简文档页数或分批提问",
  FILE_TOO_LARGE:
    "所选附件体积超出单文件限制，请压缩文档或拆分后重新上传",
  ATTACHMENT_UNSUPPORTED_FORMAT:
    "当前模型暂不支持直接读取该原始附件格式，请转换为 PDF、Markdown、CSV 或纯文本后再试",
  FILE_TYPE_REJECTED:
    "暂不支持该附件类型，请换用 PDF、TXT、Markdown、CSV、JSON 或 Office 文档",
  LOCAL_CHAT_MODEL_UNAVAILABLE:
    "本地引擎无法加载所选模型。请在「模型管理」确认对话模型已安装。若已显示就绪，请重启本地 Ollama 服务后重试。",
  LOCAL_STREAM_INTERRUPTED:
    "本地模型响应中断，你可以发送“继续”或重试。",
  LOCAL_CHAT_OUTPUT_LIMIT:
    "本次回答达到本地模型的长度上限，你可以发送“继续”获取剩余内容。",
  LOCAL_RUNTIME_UNAVAILABLE:
    "本地 AI 运行时暂未就绪，请从左下角个人菜单打开「模型管理」，检查本地模型状态或切换至云端套餐",
  LOCAL_RUNTIME_ERROR:
    "本地 AI 模型执行时未返回结果，请检查本地模型状态或稍后重试",
  SILENT_FALLBACK_FORBIDDEN:
    "当前模型路由策略已阻止静默回退，请确认所选套餐的模型连接或登录状态",
  MCP_INVOKE_FAILED:
    "本地技能或工具执行未返回可用结果，请检查工具状态后重试",
} as const;

export const EXTENDED_RUNTIME_ERROR_TEXT_EN: Record<
  keyof typeof EXTENDED_RUNTIME_ERROR_TEXT,
  string
> = {
  AGENT_SKILL_SCOPE_VIOLATION:
    "A temporarily mounted skill exceeds the selected agent's permitted scope. Remove it and try again",
  ATTACHMENT_EMPTY_OR_SCANNED:
    "This PDF has no extractable embedded text layer (likely a scanned image PDF). Upload a text-layered document or clear screenshot instead",
  DOCUMENT_PARSE_EMPTY:
    "No extractable text was found in this attachment (it may be empty or a scanned PDF). Try a text-layered document",
  ATTACHMENT_TOO_LARGE:
    "The attachment or conversation context exceeds the model's single-turn limit. Try a shorter document or split your questions",
  FILE_TOO_LARGE:
    "The selected attachment exceeds the maximum file size limit. Compress or split the file and re-upload",
  ATTACHMENT_UNSUPPORTED_FORMAT:
    "The current model cannot read this raw file format directly. Convert it to PDF, Markdown, CSV, or plain text and retry",
  FILE_TYPE_REJECTED:
    "This file format is not supported. Please upload a PDF, TXT, Markdown, CSV, JSON, or Office document",
  LOCAL_CHAT_MODEL_UNAVAILABLE:
    "The local engine could not load the selected model. Check the chat model in Model management. If it is already listed as ready, restart the local Ollama service and try again.",
  LOCAL_STREAM_INTERRUPTED:
    "The local response was interrupted. Send “continue” or retry.",
  LOCAL_CHAT_OUTPUT_LIMIT:
    "The local model reached the response length limit. Send “continue” to get the rest.",
  LOCAL_RUNTIME_UNAVAILABLE:
    "Local AI runtime is not ready. Open Models in the account menu to check local models or switch to a cloud plan",
  LOCAL_RUNTIME_ERROR:
    "The local AI model did not return a usable response. Check your local model status and retry",
  SILENT_FALLBACK_FORBIDDEN:
    "Silent fallback is blocked by your current routing policy. Check your selected plan's connection or sign-in status",
  MCP_INVOKE_FAILED:
    "The local skill or tool did not return a usable result. Check tool status and try again",
};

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
  const extendedTable =
    locale === "en" ? EXTENDED_RUNTIME_ERROR_TEXT_EN : EXTENDED_RUNTIME_ERROR_TEXT;
  return (
    transportTable[code as keyof typeof TRANSPORT_ERROR_TEXT] ??
    extendedTable[code as keyof typeof EXTENDED_RUNTIME_ERROR_TEXT] ??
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

const SCANNED_OR_EMPTY_ATTACHMENT_PATTERN =
  /document_parse_empty|document_ocr_empty|pdf_no_text_layer|no extractable text|扫描件|无内嵌文字层/i;

const OVERSIZED_ATTACHMENT_OR_CONTEXT_PATTERN =
  /^HTTP 413\b|payload too large|request entity too large|context_length_exceeded|maximum context length|token limit exceeded|prompt is too long/i;

const UNSUPPORTED_ATTACHMENT_MEDIA_PATTERN =
  /document_parse_format_unsupported|document_ocr_format_unsupported|unsupported media type|application\/pdf.*(?:not supported|unsupported|invalid)|content part.*application\/pdf/i;

const LOCAL_RUNTIME_OFFLINE_PATTERN =
  /econnrefused|ollama endpoint unavailable|failed to reach local ollama|无法连接本地 AI 运行时|本地运行时(?:端点)?不可用/i;

const AUTH_EXPIRED_HTTP_PATTERN =
  /^HTTP 401\b|\bunauthenticated\b/i;

const RATE_LIMIT_HTTP_PATTERN =
  /^HTTP 429\b|rate limit exceeded|too many requests/i;

const UPSTREAM_GATEWAY_HTTP_PATTERN =
  /^HTTP 50[234]\b|bad gateway|service temporarily unavailable|gateway time-?out/i;

const COPILOT_ROUTE_NOT_FOUND_PATTERN =
  /^HTTP 404\b.*(?:copilotkit|agui)/i;

export function classifyTransportFailureMessage(
  rawMessage: string | null | undefined,
  locale: Locale = "zh-CN",
): string | undefined {
  if (typeof rawMessage !== "string" || rawMessage.trim() === "") return undefined;
  const extendedTable =
    locale === "en" ? EXTENDED_RUNTIME_ERROR_TEXT_EN : EXTENDED_RUNTIME_ERROR_TEXT;
  if (SCANNED_OR_EMPTY_ATTACHMENT_PATTERN.test(rawMessage)) {
    return extendedTable.ATTACHMENT_EMPTY_OR_SCANNED;
  }
  if (OVERSIZED_ATTACHMENT_OR_CONTEXT_PATTERN.test(rawMessage)) {
    return extendedTable.ATTACHMENT_TOO_LARGE;
  }
  if (UNSUPPORTED_ATTACHMENT_MEDIA_PATTERN.test(rawMessage)) {
    return extendedTable.ATTACHMENT_UNSUPPORTED_FORMAT;
  }
  if (LOCAL_RUNTIME_OFFLINE_PATTERN.test(rawMessage)) {
    return extendedTable.LOCAL_RUNTIME_UNAVAILABLE;
  }
  if (AUTH_EXPIRED_HTTP_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? "Your sign-in session has expired or is missing. Sign in again or switch to Plan A for local models"
      : "当前登录状态已过期或未登录，请重新登录账号，或切回套餐 A 使用本地模型";
  }
  if (RATE_LIMIT_HTTP_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? "Too many requests to the model service. Please wait a few seconds and try again"
      : "当前模型服务请求较密集，请稍候几秒后再试";
  }
  if (UPSTREAM_GATEWAY_HTTP_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? "The cloud model service is temporarily busy or unreachable. Please retry shortly"
      : "云端模型服务暂时繁忙或响应超时，请稍后点击重试";
  }
  if (COPILOT_ROUTE_NOT_FOUND_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? "Chat runtime endpoint could not be reached. Refresh the page or check your model plan"
      : "对话服务路由连接异常，请刷新页面或检查模型套餐设置后重试";
  }
  if (TRANSPORT_TIMEOUT_MESSAGE_PATTERN.test(rawMessage)) {
    return locale === "en"
      ? TRANSPORT_ERROR_TEXT_EN.AGENT_RUN_TIMEOUT
      : TRANSPORT_ERROR_TEXT.AGENT_RUN_TIMEOUT;
  }
  return undefined;
}
