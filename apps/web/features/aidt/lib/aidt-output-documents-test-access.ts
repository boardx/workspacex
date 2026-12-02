import { SurveyRuntimeSchema } from "@repo/contracts/survey-runtime";
import { apiRequest, ApiError } from "@/lib/api-client";
import { listProjectResources } from "@/lib/live-project-resources";
import { readAidtResearchMaterial } from "./aidt-research-materials";
import type { AidtTestGroup } from "./aidt-test-groups";

export async function readAidtTestEvidenceAccess(projectId: string, group: Pick<AidtTestGroup, "source" | "surveyResponseId" | "material" | "audioConsentAt">,
  token?: string, signal?: AbortSignal, partial = false) {
  const { source, surveyResponseId, material } = group;
  const readable = async <T,>(read: Promise<T>, denied: T) => {
    try { return await read; } catch (error) {
      if (partial || (error instanceof ApiError && [403, 404, 410].includes(error.status))) return denied;
      throw error;
    }
  };
  const noSource = { source: false, response: false };
  if (!token) return { ...noSource, material: false };
  const sourceRead = async () => {
    if (!source) return noSource;
    const result = await listProjectResources(projectId);
    if (!result.items.some(item => item.id === source.id && item.kind === source.kind)) return noSource;
    if (source.kind !== "survey" || !surveyResponseId) return { source: true, response: false };
    const survey = SurveyRuntimeSchema.parse(await apiRequest<unknown>("/surveys/" + encodeURIComponent(source.id), { signal, sessionToken: token }));
    return { source: true, response: survey.id === source.id && survey.responses.some(item => item.id === surveyResponseId && item.analysis !== "excluded") };
  };
  const [access, hasMaterial] = await Promise.all([
    readable(sourceRead(), noSource),
    material?.projectId === projectId && (!material.mime.startsWith("audio/") || group.audioConsentAt)
      ? readable(readAidtResearchMaterial({ projectId, sessionToken: token, signal }, material).then(() => true), false) : false,
  ]);
  if (signal?.aborted) throw signal.reason;
  return { ...access, material: hasMaterial };
}
