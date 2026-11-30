import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { NativeSessionResolveInput, NativeSessionBindingRef } from "@repo/contracts/native-session-binding";
import { NATIVE_SKILL_METHOD_ADMISSION_CHECK, NativeSkillMethodCheck } from "@repo/contracts/run-control";
import { toOrgId } from "../../domain/org-id";
import type { NativeSessionOwner } from "./native-session-owner";
import type { ToolExecutionAuthority } from "./tool-execution-authority";

const ttlMs = 30_000;
const proofLimit = 4096;
const SessionId = z.string().uuid();
const ExecutionId = z.string().uuid();
export const NativeMethodInvocation = NativeSessionResolveInput.extend({
  toolCallId: z.string().min(1).max(160), executionId: ExecutionId, method: NativeSkillMethodCheck,
}).strict();
const Payload = NativeMethodInvocation.extend({
  version: z.literal(1), bindingId: NativeSessionBindingRef.shape.bindingId, sessionId: SessionId,
  issuedAt: z.number().int(), expiresAt: z.number().int(),
}).strict();
export const NativeMethodVerification = z.object({
  proof: z.string().min(1).max(proofLimit), sessionId: SessionId,
  executionId: ExecutionId, method: NativeSkillMethodCheck,
}).strict();

type Invocation = z.infer<typeof NativeMethodInvocation>;
type Verification = z.infer<typeof NativeMethodVerification>;
type Claims = z.infer<typeof Payload>;
type Ports = {
  owner: Pick<NativeSessionOwner, "resolve">;
  authority: Pick<ToolExecutionAuthority, "check">;
  key: string;
  now?: () => number;
};

const mac = (key: string, encoded: string) =>
  createHmac("sha256", key).update("workspacex/native-skill-method-proof/v1\0").update(encoded).digest();

function decode(key: string, proof: string): Claims | null {
  if (!key || proof.length > proofLimit || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(proof)) return null;
  const [encoded, signature] = proof.split(".") as [string, string];
  const actual = Buffer.from(signature, "base64url");
  if (actual.toString("base64url") !== signature || actual.length !== 32 || !timingSafeEqual(mac(key, encoded), actual)) return null;
  try {
    return Payload.parse(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")));
  } catch {
    return null;
  }
}

function sameMethod(left: z.infer<typeof NativeSkillMethodCheck>, right: z.infer<typeof NativeSkillMethodCheck>) {
  return left.stableName === right.stableName && left.versionId === right.versionId &&
    left.methodId === right.methodId && left.packageSha256 === right.packageSha256 &&
    left.scriptSha256 === right.scriptSha256 && left.inputSha256 === right.inputSha256;
}

async function checkCurrent(ports: Ports, bindingId: string, invocation: Invocation, expectedSession?: string) {
  try {
    const context = { orgId: toOrgId(invocation.orgId), parentRunId: invocation.runId,
      attemptId: invocation.attemptId, leaseEpoch: invocation.leaseEpoch };
    const session = await ports.owner.resolve(bindingId, context);
    if (expectedSession !== undefined && expectedSession !== session.sessionId) return null;
    const decision = await ports.authority.check({ ...context, toolName: NATIVE_SKILL_METHOD_ADMISSION_CHECK,
      toolCallId: invocation.toolCallId, toolArgs: invocation.method });
    if (!decision.allowed || !decision.nativeMethod || decision.nativeMethod.toolCallId !== invocation.toolCallId
      || !sameMethod(decision.nativeMethod, invocation.method)) return null;
    return session;
  } catch {
    return null;
  }
}

export async function issueNativeSkillMethodProof(ports: Ports, bindingId: string, invocation: Invocation) {
  if (!ports.key) return null;
  const session = await checkCurrent(ports, bindingId, invocation);
  if (!session) return null;
  const issuedAt = (ports.now ?? Date.now)();
  const expiresAt = Math.min(issuedAt + ttlMs, session.expiresAt);
  if (expiresAt <= issuedAt) return null;
  const claims: Claims = { ...invocation, version: 1, bindingId, sessionId: session.sessionId, issuedAt, expiresAt };
  const encoded = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const proof = encoded + "." + mac(ports.key, encoded).toString("base64url");
  if (proof.length > proofLimit) return null;
  return { sessionId: session.sessionId, executionId: invocation.executionId, proof };
}

export async function verifyNativeSkillMethodProof(ports: Ports, request: Verification): Promise<boolean> {
  const claims = decode(ports.key, request.proof);
  const now = ports.now ?? Date.now;
  if (!claims || claims.issuedAt > now() || claims.expiresAt > claims.issuedAt + ttlMs || claims.expiresAt <= now()
    || claims.sessionId !== request.sessionId || claims.executionId !== request.executionId
    || !sameMethod(claims.method, request.method)) return false;
  return Boolean(await checkCurrent(ports, claims.bindingId, claims, claims.sessionId)) && claims.expiresAt > now();
}
