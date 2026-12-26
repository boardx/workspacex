"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { z } from "zod";
import { agentRole } from "@repo/contracts";
import { handoffRefusalNotice } from "@/lib/agent-handoff";
import { AgentIdentityRow, AssistantIdentityDrawnContext } from "./copilotkit-v2-agent-identity";
import { useCopilotKitV2MessageActions } from "./copilotkit-v2-message-actions";
import { MessageRunContext } from "@/lib/chat-workbench/trace-context";
import { useRenderTool, useDefaultRenderTool } from "@copilotkit/react-core/v2";
import { Loader2, CheckCircle2, AlertCircle, ListTodo, FileSearch, FileText, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { TOOL_LABEL, toolLabel, toolObject, isEmptyToolResult } from "@/lib/chat-workbench/tool-label";
import { evictedToolResultNotice, parseEvictedToolResult } from "@/lib/tool-result-eviction";
import { useToolCardStatus, isSettled, type ToolCardStatus } from "@/lib/chat-workbench/tool-outcome";

/**
 * DA-19c 工具可见性（框架版 Gap 1/4，issue backlog `DA-19c`）—— `/chat/copilotkit-v2`
 * 路由上用 CopilotKit v2 官方 `useRenderTool` 注册 per-tool 卡片，替代 `agent-tool-chain.tsx`
 * 手写的 `ToolChainStepBody` 分发逻辑（PR #1943 在旧手写面板上做过一次，本次是同样效果的
 * 框架版：进行中/完成态由 `@copilotkit/react-core/v2` 自己的状态机驱动，不是我们手动维护
 * `in_progress` 记账分支）。API 形状取自包自带文档
 * `node_modules/@copilotkit/react-core/skills/react-core/references/rendering-tool-calls.md`，
 * 不是凭记忆写的——`useRenderTool` 的注册函数、`status` 是 camelCase
 * `"inProgress" | "executing" | "complete"`（不是 `"in-progress"`）、`RenderToolProps`
 * 判别式联合按状态收窄 `parameters`/`result`，都逐字对照过那份文档与
 * `dist/copilotkit-D0aAnD3i.d.mts:2340-2423` 的类型声明。
 *
 * ## 三态映射——为什么不是逐字复刻 `AgentRunStepStatus`
 *
 * `packages/contracts/src/wave2-runtime.ts` 的 `AgentRunStepStatus` 是
 * `"succeeded" | "failed" | "in_progress"`——`agent-tool-chain.tsx` 直接读这个持久化字段。
 * 但这条新轨道的传输层是 AG-UI 协议（`copilotkit-agui.controller.ts` 的
 * `writeToolCallStep`），而 `@ag-ui/core` 的 `ToolCallResultEventSchema`
 * （`node_modules/@ag-ui/core/dist/index.d.ts:4434-4442`）**没有** `error`/`isError` 字段——
 * 一次工具调用的结果永远只是一个 `content: string`，`useRenderTool` 的
 * `RenderToolCompleteProps.result` 类型也逐字是 `string`，不是
 * `{ok: boolean, text: string}` 这类结构。协议本身就不携带"这次调用是成功还是失败"的
 * 布尔信号，只有内容文本——`copilotkit-agui.controller.ts` 自己的注释也如实写着：失败时
 * `resultContent` 是 `step.toolResultSummary ?? 「技能"X"执行失败。」`，与成功时用的是**同一个
 * `content` 字段**，客户端没有任何独立通道能把两者机械区分开。
 *
 * 因此这里**不伪造**一个t("chatTools.failed")红色徽标去冒充能区分 succeeded/failed——那需要对 `result`
 * 文本做启发式字符串嗅探，命中率不可控，属于"编一个视觉上像是真实信号的假状态"，与本仓
 * 反假数据纪律冲突。诚实的映射是：
 *   - 契约的 `in_progress` → CopilotKit 的 `"inProgress"`（参数还在流式组装）与
 *     `"executing"`（参数已完整、结果还没回来）——两者合并成一种「进行中」视觉（转圈 +
 *     已知参数），因为对用户而言两者都是"还没有结果"。
 *   - 契约的 `succeeded`/`failed` → CopilotKit 的 `"complete"`——`result` 文本原样展示，
 *     这正是 `copilotkit-agui.controller.ts` 那条"失败必须以文本可见，不能悄悄空着"
 *     （chat-ux-acceptance-criteria.md 第 7 项「错误处理透明度」）的验收点：不需要一个
 *     额外的红色徽标，失败原因本身就在可见文本里。
 *
 * 另一个如实登记的限制（与本仓 `deep-agent-model-provider.ts` 的
 * `extractToolCallEvents` 一致）：当前唯一的生产 `DeepAgentModelProvider` 只上报
 * `phase: "in_progress" | "complete"` 两种工具调用阶段，从不对单次工具调用标记
 * `status: "failed"`（run 整体失败走的是另一条路径——`MODEL_CALL_FAILED`，不落在任何一个
 * `tool_call` step 上，`agent-tool-chain.tsx` 的 `runFailed` prop 就是为这种情况单独开的口）。
 * 也就是说，"单次工具调用失败"这个分支在当前唯一真实上游下几乎不会被触发——如实记录，
 * 不假装验证过一个目前打不到的分支。
 */

const writeTodosParametersSchema = z.object({
  todos: z.array(z.object({ content: z.string(), status: z.string() })),
});

const searchDocumentsParametersSchema = z.object({ query: z.string() });

const canvasUpdateParameters = z.object({
  mode: z.string().optional(),
  templateName: z.string().optional(),
}).passthrough();
const canvasReceipt = z.object({
  ok: z.boolean().optional(),
  newRevision: z.number().int().positive().optional(),
  templateName: z.string().optional(),
});

const TODO_STATUS_TEXT: Record<string, MessageKey> = {
  pending: "chatTools.pending",
  in_progress: "chatTools.inProgress",
  completed: "chatTools.completed",
};


/**
 * 进行中/已完成的小圆点图标——两条自定义卡片共用，避免各写一份。
 *
 * issue #2476：完成态原来是 `text-primary`（现在是近黑色，见 2026-08-27 对
 * `--primary` 的裁决），跟"这一步已经成功"这个语义不搭边——`plan-panel-readonly.tsx`/
 * `plan-panel-edit.tsx` 的步骤状态图标一直用 `text-success` 表达t("chatTools.completed")，这里
 * 跟着统一，不是新造一个含义。
 */
function ToolStatusIcon({ status }: { status: ToolCardStatus }) {
  const { t } = useI18n();
  // issue #3204 ①：失败态此前根本不存在——框架三态里没有它，于是失败的调用照样发
  // 绿色对勾，与外层折叠行的「执行工具操作失败」+ 红色感叹号自相矛盾。这里的失败
  // 事实只有一个来源：执行日志（`JournalToolOutcomeContext`），不再从"有没有结果"推断。
  if (status === "failed") {
    return <AlertCircle aria-label={t("chatTools.failed")} className="h-3.5 w-3.5 shrink-0 text-destructive" />;
  }
  if (status === "complete") {
    return <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-success" />;
  }
  return <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />;
}

// The local receipt arrives before the assistant generates the actual canvas.
// Display selection separately from a confirmed server-side revision.
function CanvasUpdateCard({ status, parameters, result }: {
  status: "inProgress" | "executing" | "complete";
  parameters: Partial<z.infer<typeof canvasUpdateParameters>>;
  result: string | undefined;
}) {
  const { t } = useI18n();
  const outcome = useToolCardStatus(status);
  const receipt = React.useMemo(() => {
    if (!result) return undefined;
    try {
      return canvasReceipt.safeParse(JSON.parse(result)).data;
    } catch {
      return undefined;
    }
  }, [result]);
  const selected = outcome === "complete" && parameters.mode === "local-canvas-template" && receipt?.ok === true;
  const revision = outcome === "complete" ? receipt?.newRevision : undefined;
  const templateName = receipt?.templateName ?? parameters.templateName;
  const failure = outcome === "failed" && result && !isEmptyToolResult(result) && !/^\s*[{[]/.test(result)
    ? result
    : null;
  return (
    <Card data-testid="copilotkit-v2-tool-canvas-update" data-tool-status={outcome}>
      <CardContent className="flex flex-wrap items-center gap-1.5 p-2.5 text-11">
        <ToolStatusIcon status={outcome} />
        <span className="font-medium">{t(selected ? "chatTools.canvasSelected" : "chatTools.name.wx_canvas_update")}</span>
        {templateName ? <span className="break-words text-muted-foreground">{templateName}</span> : null}
        {revision ? <span>{t("chatTools.canvasRevision", { revision })}</span> : null}
        {!isSettled(outcome) ? <Badge tone="neutral">{t("chatTools.inProgress")}</Badge> : null}
        {outcome === "failed" ? <span className="text-destructive">{failure ?? t("chatTools.stepFailed")}</span> : null}
      </CardContent>
    </Card>
  );
}

/**
 * `write_todos` 定制卡片——真实计划条目列表，不是一坨 JSON。与旧手写面板
 * `agent-tool-chain.tsx` 的 `WriteTodosCard` 展示思路一致（三态图标 + 划线已完成项），
 * 但 props 形状不同：这里吃框架已经解析好的 `parameters.todos`（对象数组），不是需要自己
 * `JSON.parse` 的 `toolArgsSummary` 字符串——复用的是渲染思路，不是复用组件本身。
 */
function WriteTodosCard({
  status: frameworkStatus,
  parameters,
}: {
  status: "inProgress" | "executing" | "complete";
  parameters: Partial<z.infer<typeof writeTodosParametersSchema>>;
}) {
  const { locale, t } = useI18n();
  const status = useToolCardStatus(frameworkStatus);
  const todos = Array.isArray(parameters.todos) ? parameters.todos : null;
  return (
    <Card data-testid="copilotkit-v2-tool-write-todos" data-tool-status={status}>
      <CardContent className="flex flex-col gap-1.5 p-2.5 text-11">
        <div className="flex items-center gap-1.5 font-medium text-card-foreground">
          <ToolStatusIcon status={status} />
          <span title="write_todos">{toolLabel("write_todos", locale)}</span>
          {!isSettled(status) ? (
            <Badge tone="neutral" data-testid="copilotkit-v2-tool-write-todos-in-progress-badge">
              {t("chatTools.inProgress")}
            </Badge>
          ) : null}
        </div>
        {todos === null ? (
          <p className="text-10 text-muted-foreground" data-testid="copilotkit-v2-tool-write-todos-pending">
            {isSettled(status) ? t("chatTools.noPlan") : t("chatTools.assembling")}
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5" data-testid="copilotkit-v2-tool-write-todos-list">
            {todos.map((todo, i) => {
              const content = typeof todo?.content === "string" ? todo.content : null;
              const todoStatus = typeof todo?.status === "string" ? todo.status : null;
              if (content === null) return null;
              return (
                <li key={i} className="flex items-center gap-1.5 text-10">
                  <ListTodo
                    aria-hidden
                    className={cn(
                      "h-3 w-3 shrink-0",
                      todoStatus === "completed" ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      todoStatus === "completed" && "text-muted-foreground line-through",
                    )}
                  >
                    {content}
                  </span>
                  {todoStatus !== null ? (
                    <span className="shrink-0 text-muted-foreground">
                      {TODO_STATUS_TEXT[todoStatus] === undefined ? todoStatus : t(TODO_STATUS_TEXT[todoStatus])}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** 抽出"看起来像文件名"的 token（`xxx.ext`）——与 `agent-tool-chain.tsx` 的
 * `SearchDocumentsCard` 同一条正则，抽不出就老实回退显示原文本，不编一个空列表。 */
function extractFilenames(text: string): string[] {
  return [...text.matchAll(/[^\s，,。:：]+\.[A-Za-z0-9]{1,6}/g)].map((m) => m[0]);
}

/**
 * `search_documents` 定制卡片——结果渲成文档条目列表。与旧手写面板同名组件展示思路一致，
 * props 形状不同：这里吃框架的 `parameters.query`（已解析对象）+ `result`（已经是最终
 * 字符串，不需要区分 `toolResultSummary`/`toolArgsSummary` 两个字段）。
 */
function SearchDocumentsCard({
  status: frameworkStatus,
  parameters,
  result,
}: {
  status: "inProgress" | "executing" | "complete";
  parameters: Partial<z.infer<typeof searchDocumentsParametersSchema>>;
  result: string | undefined;
}) {
  const { locale, t } = useI18n();
  const status = useToolCardStatus(frameworkStatus);
  const query = typeof parameters.query === "string" ? parameters.query : null;
  const files = isSettled(status) && typeof result === "string" ? extractFilenames(result) : [];
  return (
    <Card data-testid="copilotkit-v2-tool-search-documents" data-tool-status={status}>
      <CardContent className="flex flex-col gap-1.5 p-2.5 text-11">
        <div className="flex items-center gap-1.5 font-medium text-card-foreground">
          <ToolStatusIcon status={status} />
          <span title="search_documents">{toolLabel("search_documents", locale)}</span>
          {!isSettled(status) ? (
            <Badge tone="neutral" data-testid="copilotkit-v2-tool-search-documents-in-progress-badge">
              {t("chatTools.inProgress")}
            </Badge>
          ) : null}
        </div>
        {query !== null ? (
          <p className="flex items-center gap-1.5 text-10 text-muted-foreground">
            <FileSearch aria-hidden className="h-3 w-3 shrink-0" />
            {t("chatTools.query", { query })}
          </p>
        ) : null}
        {!isSettled(status) ? (
          <p className="text-10 text-muted-foreground" data-testid="copilotkit-v2-tool-search-documents-pending">
            {t("chatTools.searching")}
          </p>
        ) : files.length > 0 ? (
          <ul className="flex flex-col gap-0.5" data-testid="copilotkit-v2-tool-search-documents-list">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-1.5 text-10 text-card-foreground">
                <FileText aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{f}</span>
              </li>
            ))}
          </ul>
        ) : (
          <ToolResultText result={result ?? ""} testId="copilotkit-v2-tool-search-documents-raw-result" />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * 挂载点——渲染 `null`，只负责调用 `useRenderTool`/`useDefaultRenderTool` 把渲染器注册进
 * `CopilotKit` provider 的全局登记表（`copilotkit.addHookRenderToolCall`）。
 * `CopilotKitV2Panel` 用的 `CopilotChatMessageView`/`CopilotChatAssistantMessage` 会自动
 * 消费这张登记表，不需要再手动把 `toolCalls` 传给谁——这就是 `useRenderTool` 被文档称为
 * "Primary registration hook" 的含义。挂载顺序不敏感：三个 hook 各自 `useEffect` 注册，
 * 与 `CopilotKitV2Panel` 是否已经挂载无关，所以放在同一个组件里、panel 内部渲染即可。
 */
export function CopilotKitV2ToolRenderers(): null {
  useRenderTool(
    {
      name: "wx_canvas_update",
      parameters: canvasUpdateParameters,
      render: ({ status, parameters, result }) => (
        <CanvasUpdateCard status={status} parameters={parameters} result={result} />
      ),
    },
    [],
  );
  useRenderTool(
    {
      name: "write_todos",
      parameters: writeTodosParametersSchema,
      render: ({ status, parameters }) => <WriteTodosCard status={status} parameters={parameters} />,
    },
    [],
  );
  useRenderTool(
    {
      name: "search_documents",
      parameters: searchDocumentsParametersSchema,
      render: ({ status, parameters, result }) => (
        <SearchDocumentsCard status={status} parameters={parameters} result={result} />
      ),
    },
    [],
  );
  // UIUX r1 屏 4：转交被拒是一条友好的行内提示；已登记的转交由消息流里的转交卡片承载，这里不画。
  useRenderTool(
    {
      name: agentRole.REQUEST_HANDOFF_TOOL_NAME,
      parameters: z.object({}).passthrough(),
      render: ({ status, result, toolCallId }) => <HandoffRefusalNotice toolCallId={toolCallId} result={status === "complete" ? result : undefined} />,
    },
    [],
  );
  // 其余工具（`read_document`/`lookup_time`/未来新增的工具）没有专属卡片，走通用
  // 兜底卡——与旧手写面板 `ToolChainStepBody` 的 `default: GenericToolBody` 同一条
  // 纪律：没有专属渲染不是缺陷，是设计。
  //
  // issue #2039（UIUX 三轮迭代第 1 轮 gap #4）：此前这里是 `useDefaultRenderTool()`
  // 裸调用 =「用框架内置默认卡片」——但那张卡片的样式全部来自
  // `@copilotkit/react-core/v2` 自带的 Tailwind v4 CSS，而本仓在 `next.config.mjs`
  // 里把那份 CSS 替换成了空文件（Tailwind v3 管线装不下它，见
  // `app/chat/copilotkit-v2/layout.tsx` 头注）——结果是内置卡片以完全无样式的
  // 裸 DOM 渲染：真栈截图（`.copilotkit-v2-uiux/conversation-markdown.png` 修复前版）
  // 里 `lookup_time` 那个巨大的裸 chevron SVG + 错位文本就是它。修法不是把厂商 CSS
  // 接回来（管线装不下，且风格孤岛），而是给 wildcard 传本仓自己的 render——与上面
  // 两张专属卡同一套 Card/token 视觉。
  useDefaultRenderTool(
    {
      render: ({ name, status, parameters, result }) => (
        <GenericToolCard name={name} status={status} parameters={parameters} result={result} />
      ),
    },
    [],
  );
  return null;
}

/**
 * wildcard 兜底卡——工具名 + 三态图标 + 参数摘要（一行截断）+ 完成后的结果文本。
 * 内容与框架内置默认卡等价（name/status/params/result 四件事实），只是视觉换成
 * 本仓 Card/token，与 `WriteTodosCard`/`SearchDocumentsCard` 同一套语言。
 */
function GenericToolCard({
  name,
  status: frameworkStatus,
  parameters,
  result,
}: {
  name: string;
  status: "inProgress" | "executing" | "complete";
  parameters: unknown;
  result: string | undefined;
}) {
  const { locale, t } = useI18n();
  const status = useToolCardStatus(frameworkStatus);
  /**
   * 2026-09-16 人类实测（非技术用户）—— 这张卡此前把参数**整段 JSON** 印在第二行：
   * `{"file_path":"/workspace/preview-xlsx-review/page-06.png"}`。对用户来说这一行里
   * 只有 `page-06.png` 是信息，其余是噪音。改走 `toolObject`（`lib/chat-workbench/
   * tool-label` 那唯一一份，与执行过程折叠行共用），认不出参数时**才**回落到原来的
   * JSON 一行截断——不认得就照实印，仍是这张卡当年那条回退纪律。
   */
  const paramsSummary = React.useMemo(() => {
    if (parameters === undefined || parameters === null) return null;
    const object = toolObject(name, parameters);
    if (object !== null) return object;
    try {
      const text = typeof parameters === "string" ? parameters : JSON.stringify(parameters);
      return text === "{}" || text === "" ? null : text;
    } catch {
      return null;
    }
  }, [name, parameters]);
  return (
    <Card data-testid="copilotkit-v2-tool-generic" data-tool-name={name} data-tool-status={status}>
      <CardContent className="flex flex-col gap-1.5 p-2.5 text-11">
        <div className="flex items-center gap-1.5 font-medium text-card-foreground">
          <ToolStatusIcon status={status} />
          <span className={cn(TOOL_LABEL[name] === undefined && "font-mono")} title={name}>{toolLabel(name, locale)}</span>
          {!isSettled(status) ? <Badge tone="neutral">{t("chatTools.inProgress")}</Badge> : null}
        </div>
        {paramsSummary !== null ? (
          <p className="truncate font-mono text-10 text-muted-foreground">{paramsSummary}</p>
        ) : null}
        {/* `result` 是 `"null"` 这种「等于什么都没有」的字符串时不印它：屏幕上的 `null`
            对非技术用户不是「空」，是「出错了」，而这一步的图标恰恰是成功。判据走
            `isEmptyToolResult`（与执行过程展开层共用的那一份）。 */}
        {isSettled(status) && typeof result === "string" && !isEmptyToolResult(result) ? (
          <ToolResultText result={result} testId="copilotkit-v2-tool-generic-result" />
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * 完成态结果正文的唯一出口（`GenericToolCard` 与 `SearchDocumentsCard` 的兜底分支共用）。
 *
 * 2026-09-06 devapp 实测：deep-agent 内核把超阈值的工具结果（`task` 子代理稍长的汇报就会）
 * 驱逐成沙箱文件，正文换成一段**给模型看**的英文搬运占位（形状与识别见
 * `lib/tool-result-eviction.ts` 头注），此前这里原样展示给用户——人类反馈"这个结果看起来也挺
 * 奇怪的"。识别到就改成一句中文（路径保留，用户能对上 agent 后续 `read_file` 的对象）+ 折叠的
 * 原文：不隐藏事实，只是不把内部搬运痕迹当结果摆在第一屏。不是占位就与之前完全一样。
 */
function ToolResultText({ result, testId }: { result: string; testId: string }) {
  const { locale, t } = useI18n();
  const [rawOpen, setRawOpen] = React.useState(false);
  const evicted = React.useMemo(() => parseEvictedToolResult(result), [result]);
  if (evicted === null) {
    return <p className="whitespace-pre-wrap break-words text-10 text-card-foreground" data-testid={testId}>{result}</p>;
  }
  return (
    <div className="flex flex-col gap-1" data-testid={testId} data-tool-result-evicted="true">
      <p className="flex items-start gap-1.5 text-10 text-card-foreground" data-testid="copilotkit-v2-tool-result-evicted-notice">
        <FileText aria-hidden className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" />
        <span className="min-w-0 break-all">{evictedToolResultNotice(evicted.path, locale)}</span>
      </p>
      <button
        type="button"
        onClick={() => setRawOpen((v) => !v)}
        aria-expanded={rawOpen}
        data-testid="copilotkit-v2-tool-result-evicted-toggle"
        className="flex w-fit items-center gap-1 text-10 text-muted-foreground transition-colors duration-base hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight aria-hidden className={cn("h-3 w-3 shrink-0 transition-transform duration-fast", rawOpen && "rotate-90")} />
        {rawOpen ? t("chatTools.collapseRaw") : t("chatTools.showRaw")}
      </button>
      {rawOpen ? (
        <p
          className="whitespace-pre-wrap break-words font-mono text-10 text-muted-foreground"
          data-testid="copilotkit-v2-tool-result-evicted-raw"
        >
          {evicted.raw}
        </p>
      ) : null}
    </div>
  );
}

/** 转交没有发起时的行内提示：说明原因（服务端给出的中文句子），并告诉用户对话会继续。 */
export function HandoffRefusalNotice({ result, toolCallId }: { result: string | undefined; toolCallId: string | undefined }) {
  const { t } = useI18n();
  const notice = handoffRefusalNotice(result);
  const isOwner = useSingleNoticeOwner(notice === null ? undefined : toolCallId);
  // UIUX r6 屏 5：提示条是助手这一回合的内容，和其他回合一样带头像 + 名字。回合自己已经画了身份行
  // （有正文）就不重复；回合正文被收走、只剩提示时由这里补一行。
  const identityDrawn = React.useContext(AssistantIdentityDrawnContext);
  const actions = useCopilotKitV2MessageActions();
  const runId = React.useContext(MessageRunContext);
  if (notice === null || !isOwner) return null;
  const banner = (
    <p
      role="status"
      data-testid="handoff-refused-notice"
      className="flex items-start gap-2 rounded-md bg-warning-tint px-3 py-2 text-12 text-warning-tint-foreground"
    >
      <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">
        <span className="font-medium">{t("chatTools.notHandedOff")}</span>
        <span className="mx-1" aria-hidden>·</span>
        {notice}
      </span>
    </p>
  );
  if (identityDrawn) return banner;
  return (
    <div data-testid="handoff-refused-turn" className="flex flex-col gap-1">
      <AgentIdentityRow agentId={actions?.agentId} runId={runId} />
      {banner}
    </div>
  );
}

/**
 * UIUX r4：同一次 `request_handoff` 调用在实时流里可能被渲染不止一处（流式气泡 + 回填气泡），
 * 「没有转交」提示条因此出现两次。按工具调用 id 只让第一个挂载的实例画出来；它卸载后由剩下的接手。
 */
const noticeOwners = new Map<string, symbol>();
const noticeListeners = new Set<() => void>();
function emitNoticeOwners(): void { for (const listener of noticeListeners) listener(); }
function subscribeNoticeOwners(listener: () => void): () => void {
  noticeListeners.add(listener);
  return () => { noticeListeners.delete(listener); };
}
export function useSingleNoticeOwner(key: string | undefined): boolean {
  const token = React.useRef<symbol>(Symbol("handoff-notice")).current;
  const owner = React.useSyncExternalStore(
    subscribeNoticeOwners,
    () => (key === undefined ? undefined : noticeOwners.get(key)),
    () => undefined,
  );
  React.useEffect(() => {
    if (key === undefined || noticeOwners.has(key)) return;
    noticeOwners.set(key, token);
    emitNoticeOwners();
  }, [key, owner, token]);
  React.useEffect(() => () => {
    if (key !== undefined && noticeOwners.get(key) === token) {
      noticeOwners.delete(key);
      emitNoticeOwners();
    }
  }, [key, token]);
  return key === undefined || owner === token;
}
