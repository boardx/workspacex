import type { AgentRunError, AgentRunFailureReason } from "./agent-run";
import type { Locale } from "./i18n/locale";

export const AGENT_RUN_ERROR_TEXT: Record<AgentRunError, string> = {
  CREDIT_REQUIRED: "Credit 余额或成员月度额度不足，请确认额度或联系组织管理员后继续",
  CREDIT_ACCOUNTING_UNAVAILABLE: "计费服务暂时不可用，请稍后重试或联系管理员",
  HITL_REJECTED: "已被人工拒绝执行",
  MODEL_PROVIDER_NOT_CONFIGURED: "所选模型服务尚未配置，请联系管理员",
  SKILL_VERSION_UNAVAILABLE: "所需的 skill 版本当前不可用",
  AGENT_VERSION_UNAVAILABLE: "所选 Agent 版本已不可用，请重新选择 Agent 后再试",
  MODEL_CALL_FAILED: "模型这次没能返回可用结果",
  CHAT_WRITEBACK_FAILED: "回复已生成，但写入对话失败",
  TOOL_LOOP_LIMIT_EXCEEDED: "工具调用次数超出上限，模型未能给出最终答案",
  // Phase 14 F01: pre-dispatch health check failed before sending the request.
  KERNEL_UNAVAILABLE: "服务暂时不可用，请稍后重试",
  // issue #2860: service process restarted while executing the run; resending is safe.
  RUN_INTERRUPTED: "上一条任务因服务重启被中断了，请重新发送",
};

export const AGENT_RUN_ERROR_TEXT_EN: Record<AgentRunError, string> = {
  CREDIT_REQUIRED:
    "Insufficient credit balance or monthly member allowance. Check your quota or contact an organization administrator to continue",
  CREDIT_ACCOUNTING_UNAVAILABLE:
    "Billing service is temporarily unavailable. Please try again later or contact an administrator",
  HITL_REJECTED: "Execution was rejected by human review",
  MODEL_PROVIDER_NOT_CONFIGURED:
    "The selected model provider is not configured. Please contact an administrator",
  SKILL_VERSION_UNAVAILABLE: "The required skill version is currently unavailable",
  AGENT_VERSION_UNAVAILABLE:
    "The selected Agent version is no longer available. Please choose another Agent and try again",
  MODEL_CALL_FAILED: "The model did not return a usable result on this turn",
  CHAT_WRITEBACK_FAILED: "A reply was generated, but writing it back to the conversation failed",
  TOOL_LOOP_LIMIT_EXCEEDED:
    "Tool call limit exceeded before the model could produce a final answer",
  KERNEL_UNAVAILABLE: "Service is temporarily unavailable. Please try again shortly",
  RUN_INTERRUPTED: "The previous task was interrupted by a service restart. Please resend it",
};

export const AGENT_RUN_FAILURE_REASON_TEXT: Record<AgentRunFailureReason, string> = {
  provider_returned_empty: "模型这一轮既没有给出文本，也没有给出下一步动作",
  provider_rejected: "任务执行服务未能完成本次请求。请稍后重试；若仍失败，请反馈此对话",
  provider_timeout: "执行任务的智能体服务在预算时间内没有跑完",
  provider_transport_failed: "与执行任务的智能体服务之间的连接失败了",
  runtime_unavailable: "这次执行依赖的服务未配置或不可用，调用没能发出去",
  tool_call_unresolved: "有一次工具调用始终没有返回结果（不是模型没出话）——多半是它执行的脚本卡住或失败了",
  executor_defect: "这是我们服务端的缺陷，不是模型的问题，请把这次的任务编号报给管理员",
  run_reaped: "执行它的服务进程中途没了，这条任务被系统收尾了",
  unknown: "未能识别出具体原因，请把这次的任务编号报给管理员",
};

export const AGENT_RUN_FAILURE_REASON_TEXT_EN: Record<AgentRunFailureReason, string> = {
  provider_returned_empty: "The model returned neither text nor a next action on this turn",
  provider_rejected:
    "The task execution service could not complete this request. Please try again shortly, or report this conversation if it persists",
  provider_timeout: "The agent runtime service did not finish within the time budget",
  provider_transport_failed: "Connection to the agent runtime service failed",
  runtime_unavailable:
    "A required execution service is unconfigured or unavailable, so the request could not be dispatched",
  tool_call_unresolved:
    "A tool call never returned a result — its underlying script likely stalled or failed",
  executor_defect:
    "A server defect occurred (not a model issue). Please share this task ID with an administrator",
  run_reaped:
    "The worker process executing this task exited unexpectedly and the task was finalized by the system",
  unknown:
    "Unable to determine the specific cause. Please share this task ID with an administrator",
};

export function getAgentRunErrorText(
  code: AgentRunError,
  locale: Locale = "zh-CN",
): string {
  return locale === "en" ? AGENT_RUN_ERROR_TEXT_EN[code] : AGENT_RUN_ERROR_TEXT[code];
}

export function getAgentRunFailureReasonText(
  reason: AgentRunFailureReason,
  locale: Locale = "zh-CN",
): string {
  return locale === "en"
    ? AGENT_RUN_FAILURE_REASON_TEXT_EN[reason]
    : AGENT_RUN_FAILURE_REASON_TEXT[reason];
}
