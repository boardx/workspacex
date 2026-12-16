import type { Locale } from "./i18n/locale";

// Owned display literals only. Existing helpers reexport the compatibility names.
export const TRANSPORT_ERROR_TEXT = {
  AGENT_RUN_TIMEOUT: "这次执行超时了，还没有等到结果",
  THREAD_NOT_VISIBLE: "这个对话你当前没有查看权限",
  NO_WRITE_ROLE: "你在这个对话里没有发言权限",
  THREAD_ARCHIVED_READONLY: "这个对话已归档，仅可查看，不能继续发言",
  AGENT_NOT_FOUND: "找不到可用的 Agent，请联系管理员",
  IDEMPOTENCY_CONFLICT: "这次请求与另一次正在进行的请求冲突，请重试",
  TITLE_INVALID: "对话标题不合法",
  RESULT_UNREADABLE: "回复已生成，但暂时读取不到内容",
  AUTHZ_UNAVAILABLE: "权限校验服务暂时不可用，请稍后重试",
  NO_PENDING_APPROVAL: "没有待处理的审批请求",
  AGENT_RUN_NOT_AWAITING_TOOL_PERMISSION: "这次执行当前不处于等待审批状态",
  INTERNAL_ERROR: "系统内部出了点问题",
  COPILOTKIT_RUNTIME_RUN_FAILED: "这次请求没有成功，请重试",
  // chat-parity-attachments (issue #2022)
  ATTACHMENT_NOT_PENDING: "有附件已经失效或不属于这个对话，请移除后重新上传",
} as const;

export const TRANSPORT_ERROR_TEXT_EN: Record<keyof typeof TRANSPORT_ERROR_TEXT, string> = {
  AGENT_RUN_TIMEOUT: "This execution timed out before a result arrived",
  THREAD_NOT_VISIBLE: "You do not currently have permission to view this conversation",
  NO_WRITE_ROLE: "You do not have permission to post in this conversation",
  THREAD_ARCHIVED_READONLY: "This conversation is archived and read-only",
  AGENT_NOT_FOUND: "No available Agent was found. Please contact an administrator",
  IDEMPOTENCY_CONFLICT: "This request conflicted with another in-flight request. Please try again",
  TITLE_INVALID: "Invalid conversation title",
  RESULT_UNREADABLE: "A reply was generated, but its content cannot be read right now",
  AUTHZ_UNAVAILABLE: "Permission check service is temporarily unavailable. Please try again shortly",
  NO_PENDING_APPROVAL: "There is no pending approval request",
  AGENT_RUN_NOT_AWAITING_TOOL_PERMISSION: "This run is not currently awaiting approval",
  INTERNAL_ERROR: "An internal system error occurred",
  COPILOTKIT_RUNTIME_RUN_FAILED: "This request did not succeed. Please try again",
  ATTACHMENT_NOT_PENDING: "One or more attachments expired or belong to another conversation. Please remove and re-upload them",
};

export const RUN_RECOVERED_NOTICE =
  "这一轮已经完成，中途有步骤出错但已经恢复，上面的结果可以正常使用。";
export const RUN_RECOVERED_NOTICE_EN =
  "This turn completed after recovering from an intermediate step error. The result above is ready to use.";

export const RUN_RESTORE_PHASE_LABEL = "正在恢复上次未完成的任务…";
export const RUN_RESTORE_PHASE_LABEL_EN = "Restoring previous unfinished task…";

export const REPLYING_PHASE_LABEL = "正在回复…";
export const REPLYING_PHASE_LABEL_EN = "Replying…";

export const RUN_ERROR_UNKNOWN = "执行失败，原因未知";
export const RUN_ERROR_UNKNOWN_EN = "Execution failed for an unknown reason";

export const RUN_ERROR_GENERIC = "这次执行没有成功，请重试或联系管理员";
export const RUN_ERROR_GENERIC_EN =
  "This execution did not succeed. Please try again or contact an administrator";

export function getTransportErrorText(
  code: keyof typeof TRANSPORT_ERROR_TEXT,
  locale: Locale = "zh-CN",
): string {
  return locale === "en" ? TRANSPORT_ERROR_TEXT_EN[code] : TRANSPORT_ERROR_TEXT[code];
}

export function getRunRecoveredNotice(locale: Locale = "zh-CN"): string {
  return locale === "en" ? RUN_RECOVERED_NOTICE_EN : RUN_RECOVERED_NOTICE;
}

export function getRunRestorePhaseLabel(locale: Locale = "zh-CN"): string {
  return locale === "en" ? RUN_RESTORE_PHASE_LABEL_EN : RUN_RESTORE_PHASE_LABEL;
}

export function getReplyingPhaseLabel(locale: Locale = "zh-CN"): string {
  return locale === "en" ? REPLYING_PHASE_LABEL_EN : REPLYING_PHASE_LABEL;
}

export function getRunErrorUnknown(locale: Locale = "zh-CN"): string {
  return locale === "en" ? RUN_ERROR_UNKNOWN_EN : RUN_ERROR_UNKNOWN;
}

export function getRunErrorGeneric(locale: Locale = "zh-CN"): string {
  return locale === "en" ? RUN_ERROR_GENERIC_EN : RUN_ERROR_GENERIC;
}
