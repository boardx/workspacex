import { operations, type FollowthroughInput, type ReleasePacketInput, type ReleaseSignoffInput } from "@repo/contracts/consulting-release";
import { apiRequest } from "./api-client";

function projectPath(template: string, projectId: string, batchId?: string) {
  return template.replace(":projectId", encodeURIComponent(projectId)).replace(":batchId", encodeURIComponent(batchId ?? ""));
}

export async function readConsultingRelease(projectId: string, batchId?: string, signal?: AbortSignal) {
  return operations.overview.out.parse(await apiRequest(projectPath(operations.overview.path, projectId), { query: { batchId }, signal }));
}

export async function openConsultingRelease(projectId: string, batchId: string, input: ReleasePacketInput) {
  const operation = operations.open;
  return operation.out.parse(await apiRequest(projectPath(operation.path, projectId, batchId), { method: operation.method, body: input }));
}

export async function signConsultingRelease(projectId: string, batchId: string, packetId: string, input: ReleaseSignoffInput) {
  const operation = operations.sign;
  const path = projectPath(operation.path, projectId, batchId).replace(":packetId", encodeURIComponent(packetId));
  return operation.out.parse(await apiRequest(path, { method: operation.method, body: input }));
}

export async function recordConsultingFollowthrough(projectId: string, batchId: string, packetId: string, input: FollowthroughInput) {
  const operation = operations.followthrough;
  const path = projectPath(operation.path, projectId, batchId).replace(":packetId", encodeURIComponent(packetId));
  return operation.out.parse(await apiRequest(path, { method: operation.method, body: input }));
}
