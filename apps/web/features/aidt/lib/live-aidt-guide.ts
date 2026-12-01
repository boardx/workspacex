import { AidtGuideCommand, AidtGuideState, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { apiRequest } from "@/lib/api-client";

export type AidtGuideScope = { projectId: string; stageId: AidtGuideStage; entityId?: string; sessionToken: string };

export async function requestAidtGuide(scope: AidtGuideScope, signal: AbortSignal, command?: AidtGuideCommand) {
  const path = `/projects/${encodeURIComponent(scope.projectId)}/aidt/stages/${scope.stageId}/guide`;
  const query = scope.entityId ? "?" + new URLSearchParams({ entityId: scope.entityId }) : "";
  const result = AidtGuideState.parse(await apiRequest<unknown>(path + query, {
    method: command ? "POST" : "GET", sessionToken: scope.sessionToken, signal,
    ...(command ? { body: AidtGuideCommand.parse(command) } : {}),
  }));
  if (result.stageId !== scope.stageId) throw new Error("AIDT_GUIDE_STAGE_MISMATCH");
  return result;
}
