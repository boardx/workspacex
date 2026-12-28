"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { CheckCircle2, Circle, CircleDashed, CircleDot } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { AgentRunView } from "@/lib/agent-run";

/**
 * agent-plan-panel（DA-06，#1749，rubric D1「规划可见性」的前端半边）—— 活体生产组件。
 *
 * ## 数据从哪来（没有新接口、没有新状态通道）
 *
 * deepagents 0.7 的 `TodoListMiddleware`（DA-02 挂上）让引擎在多步任务里调用
 * `write_todos` 工具维护结构化计划。那个调用与其他工具一样经 `completeWithProgress`
 * 的 onProgress → `record()` 落进 `agent_run_steps` 账本（#742：没有留痕就没有调用），
 * 于是它就在 `runObservation.view.steps` 里——本组件只是从 steps 中找**最后一次**
 * `write_todos` 调用，`JSON.parse` 它的 `toolArgsSummary`（后端对 write_todos 特判
 * 4000 字符上限，保证是完整合法 JSON——见 deep-agent-model-provider.ts 的注释），
 * 渲染成规划条。「最后一次」即当前计划的最新快照：引擎每次更新计划都是一次新的
 * write_todos 全量调用（deepagents 的语义），不需要在前端做增量合并。
 *
 * ## 解析失败 = 不渲染，绝不编占位
 *
 * 老 run（截断时代写入的）、非 JSON、形状不符——一律返回 null 静默不渲染。
 * 用占位文案顶替会把「解析不了」伪装成「没有计划」，那是两回事；且本组件是
 * 纯展示叠加层，它的缺席不影响任何既有功能（与 streamingText 的纪律同一条）。
 *
 * ## `stateSnapshotTodos`（DA-17，UX-9 Line D3）—— 第二条真实数据路径，不冲突
 *
 * D2（#1842）让后端在 `write_todos` 成功后于 AG-UI SSE 上额外发一次
 * `STATE_SNAPSHOT { snapshot: { todos } }`（`copilotkit-agui.controller.ts`）——这是
 * **服务端已确认的状态快照**，比本组件从 `toolArgsSummary` 反解字符串更权威（少一次
 * 客户端 JSON.parse）。消费方（`apps/web/lib/agui-plan-todos.ts` 的
 * `useAguiPlanTodos` hook）把它按 `@repo/contracts/agui-state-events` 的单一解析纪律
 * 校验好之后，通过这个 prop 传进来。**非 null 时优先于 `derivePlanTodos(steps)`**——
 * 但 `steps` 派生路径不删：STATE_SNAPSHOT 事件到达前（或消费方根本没接 AG-UI 事件流，
 * 比如仍在用 `/agent-runs` 轮询的生产聊天页）仍要有得看，两条路径是「更权威的一旦到达
 * 就顶上，没到达就用现成的」，不是二选一。
 */

type Step = AgentRunView["steps"][number];

export interface PlanTodo {
  readonly content: string;
  readonly status: "pending" | "in_progress" | "completed";
}

const VALID_STATUS = new Set(["pending", "in_progress", "completed"]);

/** steps → 当前计划快照。解析失败返回 null（调用方不渲染）。导出供测试反证。 */
export function derivePlanTodos(steps: readonly Step[]): PlanTodo[] | null {
  const last = [...steps].reverse().find(
    (s) => s.kind === "tool_call" && s.toolName === "write_todos" && s.toolArgsSummary !== null,
  );
  if (!last || last.toolArgsSummary === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(last.toolArgsSummary);
  } catch {
    return null;
  }
  const todos = (parsed as { todos?: unknown }).todos;
  if (!Array.isArray(todos) || todos.length === 0) return null;
  const out: PlanTodo[] = [];
  for (const item of todos) {
    const content = (item as { content?: unknown }).content;
    const status = (item as { status?: unknown }).status;
    if (typeof content !== "string" || content.trim() === "") return null;
    if (typeof status !== "string" || !VALID_STATUS.has(status)) return null;
    out.push({ content, status: status as PlanTodo["status"] });
  }
  return out;
}

function StatusIcon({ status, inline }: { status: PlanTodo["status"]; inline?: boolean }) {
  if (inline) {
    const Icon = status === "completed" ? CheckCircle2 : status === "in_progress" ? CircleDot : CircleDashed;
    return <Icon aria-hidden className={cn(
      "mt-0.5 h-5 w-5 shrink-0",
      status === "completed" ? "text-success" : status === "in_progress" ? "text-accent-foreground" : "text-muted-foreground",
    )} />;
  }
  if (status === "completed") return <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-success" />;
  if (status === "in_progress") return <CircleDot aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />;
  return <Circle aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
}

export function AgentPlanPanel({
  steps,
  stateSnapshotTodos = null,
  panelTestId = "agent-plan-panel",
  stepTestId = null,
  renderStepDetail,
  inline = false,
}: {
  steps: readonly Step[];
  /** DA-17／Line D3 -- STATE_SNAPSHOT 已解析好的 todos，非 null 时优先于 `steps` 派生。
   *  null（默认）= 尚未收到快照（或该消费方压根没接 AG-UI 事件流），退回旧路径。 */
  stateSnapshotTodos?: PlanTodo[] | null;
  /** issue #2068（TW-P0-3②）—— 验收卡为「任务工作台」这一层另立了一套锚点
   *  （`chat-task-workbench-plan-panel` / `-plan-step`）。**渲染只有这一份**：
   *  右栏 Inspector 的「进度」页签复用本组件、只换锚点，不复制第二份计划视图
   *  （本仓「同一事实不得声明在两处」纪律）。默认值 = 消息流里既有的锚点，
   *  既有调用方一个字都不用改。 */
  panelTestId?: string;
  /** 非 null 时，每个步骤额外挂这个 testid（既有的 `agent-plan-item-{i}` 不变）。 */
  stepTestId?: string | null;
  /** Render the actions recorded for a single step. */
  renderStepDetail?: (todo: PlanTodo, index: number) => React.ReactNode;
  /** The full-width chat transcript has room for a meter and multi-line steps. */
  inline?: boolean;
}) {
  const { t } = useI18n();
  const todos = stateSnapshotTodos ?? derivePlanTodos(steps);
  if (!todos?.length) return null;
  const done = todos.filter((t) => t.status === "completed").length;
  const progress = t("chatPlanControl.completedProgress", { completed: done, total: todos.length });
  return (
    <div
      className={inline ? "px-4 py-4 sm:px-5" : "rounded-md border border-border-subtle bg-card px-2.5 py-1.5"}
      data-testid={panelTestId}
      data-plan-total={todos.length}
      data-plan-done={done}
    >
      {inline ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-16 font-semibold text-card-foreground">{t("chatEntry.planTitle")}</strong>
            <span className="text-13 tabular-nums text-muted-foreground">{progress}</span>
          </div>
          <Progress value={done} max={todos.length} label={progress} className="my-3 h-1 [&>div]:bg-accent-foreground" />
        </>
      ) : (
        <div className="mb-1 text-11 font-medium text-muted-foreground">
          {t("chatRuns.plan", { done, total: todos.length })}
        </div>
      )}
      <ol className={inline ? "space-y-2.5" : "space-y-0.5"}>
        {todos.map((todo, i) => (
          <li
            key={`${i}-${todo.content}`}
            className={inline ? "flex items-start gap-3 text-14 leading-relaxed text-card-foreground sm:text-16" : "flex items-center gap-2 text-11"}
            data-testid={stepTestId ?? `agent-plan-item-${i}`}
            data-plan-index={i}
            data-plan-status={todo.status}
          >
            <StatusIcon status={todo.status} inline={inline} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {inline ? <span className="sr-only">{t(`chatPlanControl.step.${todo.status}`)}</span> : null}
              <span className={cn(
                inline ? "break-words" : "truncate",
                todo.status === "completed" && "text-muted-foreground",
                todo.status === "completed" && !inline && !renderStepDetail && "line-through",
                todo.status === "in_progress" && inline && "font-semibold",
              )}>{todo.content}</span>
              {renderStepDetail?.(todo, i)}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
