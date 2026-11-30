import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MeetingNotesInput, RevisedMeetingNotesOutput } from "@repo/contracts/meeting-notes-candidate";
import { limits } from "@repo/contracts/sandbox-session";
import { SkillActivityFact } from "@repo/contracts/skill-activity";
import { z } from "zod";

const id = z.string().min(1).max(256);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const Receipt = z.object({
  scope: z.object({ orgId: id, userId: id, projectId: id, threadId: id, runId: id, attemptId: id }).strict(),
  source: MeetingNotesInput.shape.source,
  output: z.object({ objectKey: id, sha256, sizeBytes: z.number().int().min(1).max(limits.maxOutputBytes) }).strict(),
  execution: SkillActivityFact,
}).strict();
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const unavailable = () => new Error("NATIVE_SKILL_PRODUCER_UNAVAILABLE");

function decode(bytes: Uint8Array) {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function readNativeMeetingNotesExecution(
  readBytes: (key: string) => Promise<Uint8Array | null>,
  scope: Omit<z.infer<typeof Receipt>["scope"], "attemptId">,
  locator: { executionId: string; attemptId?: string; runKey?: string },
) {
  const executionId = z.string().uuid().parse(locator.executionId);
  const runKey = locator.attemptId === undefined
    ? sha256.parse(locator.runKey)
    : hash(JSON.stringify([scope.orgId, scope.runId, locator.attemptId]));
  const prefix = `native-skill-executions/${runKey}/${executionId}`;
  const receiptBytes = await readBytes(`${prefix}/receipt.json`);
  if (!receiptBytes || receiptBytes.byteLength > 8192) throw unavailable();
  const receipt = Receipt.parse(decode(receiptBytes));
  const { execution, output, source } = receipt;
  const { attemptId, ...recordedScope } = receipt.scope;
  if (!isDeepStrictEqual(scope, recordedScope) || source.projectId !== scope.projectId ||
      runKey !== hash(JSON.stringify([scope.orgId, scope.runId, attemptId])) ||
      execution.stage !== "execution_succeeded" || execution.skillStableName !== "meeting-summary" ||
      execution.toolCallId !== executionId || output.objectKey !== `${prefix}/${output.sha256}.json` ||
      execution.factId !== hash(JSON.stringify([runKey, executionId, execution.packageDigest, output.sha256]))) throw unavailable();

  const bytes = await readBytes(output.objectKey);
  if (!bytes || bytes.byteLength !== output.sizeBytes || hash(bytes) !== output.sha256 ||
      !isDeepStrictEqual(RevisedMeetingNotesOutput.parse(decode(bytes)).source, source)) throw unavailable();

  return { execution, output, bytes };
}
