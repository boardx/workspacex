import { operations, type PilotCommand } from "@repo/contracts/consulting-pilot";
import { apiRequest } from "./api-client";

export async function readPilotLedger(projectId: string, batchId?: string, signal?: AbortSignal) {
  const path = operations.ledger.path.replace(":projectId", encodeURIComponent(projectId));
  return operations.ledger.out.parse(await apiRequest(path, { query: { batchId }, signal }));
}

export async function recordPilotEvent(projectId: string, batchId: string, command: PilotCommand) {
  const operation = operations.recordEvent;
  const path = operation.path.replace(":projectId", encodeURIComponent(projectId)).replace(":batchId", encodeURIComponent(batchId));
  return operation.out.parse(await apiRequest(path, { method: operation.method, body: command }));
}
