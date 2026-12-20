import { interview } from "@repo/contracts";
import { ApiError, apiRequest, getStoredSessionToken } from "@/lib/api-client";
import { GUEST_LOCAL_OFFLINE_TOKEN } from "@/lib/guest-workspace-store";

export async function suggestInterviewNames(
  topic: string,
  projectId: string | null,
  signal: AbortSignal,
  locale: string,
): Promise<string[]> {
  // AppShell marks guest-capable routes even for signed-in users. Check the active
  // session, like studioScope, rather than treating that preference as identity.
  const token = getStoredSessionToken();
  if (!token || token === GUEST_LOCAL_OFFLINE_TOKEN) {
    throw new ApiError(401, "GUEST_LOCAL_OFFLINE", null);
  }
  const operation = interview.operations.suggestInterviewNames;
  const body = operation.in.parse({ topic, projectId, locale });
  const result = await apiRequest(operation.path, { method: operation.method, body, signal });
  return operation.out.parse(result).names;
}
