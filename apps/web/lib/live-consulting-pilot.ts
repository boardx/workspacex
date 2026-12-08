import { operations, type PilotCommand, type PilotDecisionInput } from "@repo/contracts/consulting-pilot";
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

export async function readPilotAssessment(projectId: string, batchId?: string, signal?: AbortSignal) {
  const path = operations.assessment.path.replace(":projectId", encodeURIComponent(projectId));
  return operations.assessment.out.parse(await apiRequest(path, { query: { batchId }, signal }));
}

export async function recordPilotDecision(projectId: string, batchId: string, command: PilotDecisionInput) {
  const operation = operations.decide;
  const path = operation.path.replace(":projectId", encodeURIComponent(projectId)).replace(":batchId", encodeURIComponent(batchId));
  return operation.out.parse(await apiRequest(path, { method: operation.method, body: command }));
}

export function downloadPilotData(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function withPilotBatch(href: string, batchId: string) {
  const url = new URL(href, "https://project.invalid");
  url.searchParams.set("pilotBatch", batchId);
  return href.startsWith("?") ? url.search : `${url.pathname}${url.search}${url.hash}`;
}
