import { createHash } from "node:crypto";
import { z } from "zod";
import { NativeSkillMethodCheck } from "@repo/contracts/run-control";
import { KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { ObjectExistsError, type ObjectStore } from "../artifact/ports";

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const maxBytes = 32 * 1024;
export const NativeKpiDesignReceiptRequest = z.object({
  executionId: z.string().uuid(),
  proof: z.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/).max(4096),
  method: NativeSkillMethodCheck,
}).strict();
export type NativeKpiDesignReceiptRequest = z.infer<typeof NativeKpiDesignReceiptRequest>;
export type NativeKpiDesignReceipt = { executionId: string; versionId: string; sha256: string };

const SessionResult = z.object({
  executionId: z.string().uuid(), exitCode: z.literal(0), output: z.string().min(1),
  timedOut: z.literal(false), cancelled: z.literal(false), truncated: z.literal(false),
  method: NativeSkillMethodCheck.extend({ executionId: z.string().uuid() }),
}).strict();

const Scope = z.object({ orgId: z.string(), requesterId: z.string(), threadId: z.string(), runId: z.string(),
  attemptId: z.string(), sessionId: z.string().uuid() }).strict();
type Scope = z.infer<typeof Scope>;
const Envelope = z.object({
  kind: z.literal("native-kpi-design-receipt-v1"), scope: Scope, executionId: z.string().uuid(),
  method: NativeSkillMethodCheck, outputSha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().min(1).max(maxBytes), contentBase64: z.string(),
}).strict();

function receiptKey(scope: Scope, executionId: string) {
  const digest = sha256(JSON.stringify([
    scope.orgId, scope.requesterId, scope.threadId, scope.runId, scope.attemptId, scope.sessionId, executionId,
  ]));
  return `native-kpi-design-receipts/${digest}.json`;
}

function fromCachedResult(request: NativeKpiDesignReceiptRequest, raw: unknown) {
  const result = SessionResult.parse(raw);
  if (result.executionId !== request.executionId || result.method.executionId !== request.executionId ||
    request.method.stableName !== "kpi-design" || request.method.methodId !== "design-kpi" ||
    Object.entries(request.method).some(([name, value]) => result.method[name as keyof typeof request.method] !== value)) {
    throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  }
  const bytes = Buffer.from(result.output, "utf8");
  if (bytes.length > maxBytes) throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  KpiDesignCandidateOutput.parse(JSON.parse(result.output));
  return bytes;
}

/** Only direct, independently authorized sandbox cache results enter this private immutable store. */
export async function persistNativeKpiDesign(
  store: Pick<ObjectStore, "putOnce" | "get">,
  scope: Scope,
  request: NativeKpiDesignReceiptRequest,
  trustedSandboxResult: unknown,
): Promise<NativeKpiDesignReceipt> {
  const bytes = fromCachedResult(request, trustedSandboxResult);
  const contentSha256 = sha256(bytes);
  const executionId = request.executionId;
  const key = receiptKey(scope, executionId);
  const envelope = Buffer.from(JSON.stringify({
    kind: "native-kpi-design-receipt-v1", scope, executionId, method: request.method,
    outputSha256: contentSha256, sizeBytes: bytes.length, contentBase64: bytes.toString("base64"),
  }));
  try {
    await store.putOnce(key, envelope, "application/json");
  } catch (error) {
    if (!(error instanceof ObjectExistsError)) throw error;
  }
  const persisted = await store.get(key);
  if (!persisted || !Buffer.from(persisted).equals(envelope)) throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  return { executionId, versionId: request.method.versionId, sha256: contentSha256 };
}

/** The caller supplies current trusted scope; this is never a storage-key or public attachment lookup. */
export async function readPersistedNativeKpiDesign(
  store: Pick<ObjectStore, "get">, scope: Scope, reference: NativeKpiDesignReceipt,
) {
  const bytes = await store.get(receiptKey(scope, reference.executionId));
  if (!bytes || bytes.byteLength > 64 * 1024) throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  const record = Envelope.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (Object.entries(scope).some(([key, value]) => record.scope[key as keyof Scope] !== value)
    || record.executionId !== reference.executionId || record.method.stableName !== "kpi-design"
    || record.method.methodId !== "design-kpi" || record.method.versionId !== reference.versionId
    || record.outputSha256 !== reference.sha256) throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  const output = Buffer.from(record.contentBase64, "base64");
  if (output.toString("base64") !== record.contentBase64 || output.length !== record.sizeBytes ||
    sha256(output) !== record.outputSha256) throw new Error("KPI_NATIVE_RESULT_UNAVAILABLE");
  return KpiDesignCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(output)));
}
