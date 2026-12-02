import { AidtOutputEditCommand, AidtOutputEdits, AidtOutputEditTarget, AIDT_OUTPUT_EDIT_PATH } from "@repo/contracts/aidt-workshop/output-edits";
import { apiRequest } from "@/lib/api-client";

export type { AidtOutputEditTarget, AidtOutputEditCommand, AidtOutputEdits };
function path(target: AidtOutputEditTarget) {
  const valid = AidtOutputEditTarget.parse(target);
  return AIDT_OUTPUT_EDIT_PATH.replace(/:(\w+)/g, (_, key: keyof AidtOutputEditTarget) => encodeURIComponent(valid[key]));
}

export async function readAidtOutputEdits(target: AidtOutputEditTarget, sessionToken: string, signal?: AbortSignal) {
  return AidtOutputEdits.parse(await apiRequest<unknown>(path(target), { method: "GET", sessionToken, signal }));
}

export async function saveAidtOutputEdits(target: AidtOutputEditTarget, command: AidtOutputEditCommand, sessionToken: string, signal?: AbortSignal) {
  const body = AidtOutputEditCommand.parse(command);
  return AidtOutputEdits.parse(await apiRequest<unknown>(path(target), { method: "PUT", body, sessionToken, signal }));
}
