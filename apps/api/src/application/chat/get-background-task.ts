/**
 * `getBackgroundTask` (F112 · uc-8-2 · post-approval backflow query).
 *
 * ⚠ Minimal placeholder implementation -- see migration `20260801130000_f112_approval_gate.sql` header:
 * the 11-task (real task queue) bundle has not landed yet; `chat_background_tasks` is only a status
 * row within F112 recording "a task is running after approval", not a read projection of a real
 * orchestration system.
 */
import type { OrgId } from "../../domain/org-id";
import type { ChatRepository } from "./ports";

export class BackgroundTaskNotFoundError extends Error {
  constructor() {
    super("task_not_found");
  }
}

export interface GetBackgroundTaskDeps {
  readonly chat: ChatRepository;
}

export interface GetBackgroundTaskResult {
  readonly status: "queued" | "running" | "needs-input" | "done" | "failed" | "cancelled";
  readonly resultMessageId: string | null;
}

export async function getBackgroundTask(
  deps: GetBackgroundTaskDeps,
  input: { readonly orgId: OrgId; readonly taskId: string },
): Promise<GetBackgroundTaskResult> {
  const row = await deps.chat.findBackgroundTask(input.orgId, input.taskId);
  if (row === null) throw new BackgroundTaskNotFoundError();
  return { status: row.status, resultMessageId: row.resultMessageId };
}
