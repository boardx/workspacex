import { describe, expect, it, vi } from "vitest";
import { issueNativeSkillMethodProof, verifyNativeSkillMethodProof } from "../../src/application/agent-run/native-skill-method-proof";

const bindingId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const executionId = "33333333-3333-4333-8333-333333333333";
const method = {
  stableName: "synthetic-report", methodId: "sum-groups", versionId: "report-v1",
  packageSha256: "0".repeat(64), scriptSha256: "1".repeat(64), inputSha256: "2".repeat(64),
};
const request = { orgId: "org", runId: "run", attemptId: "run:1", leaseEpoch: 1, toolCallId: "call", executionId, method };
const expiresAt = 100_000;

function fixture() {
  const now = vi.fn().mockReturnValue(1_000);
  const resolve = vi.fn().mockResolvedValue({ sessionId, expiresAt, token: "must-not-leak" });
  const check = vi.fn().mockResolvedValue({ allowed: true, nativeMethod: { ...method, toolCallId: request.toolCallId } });
  return { resolve, check, now, owner: { resolve }, authority: { check }, key: "controlled-key" };
}

describe("sandbox native method proof", () => {
  it("uses the owned session and revalidates the exact run, attempt, lease and grant on every use", async () => {
    const ports = fixture();
    const receipt = await issueNativeSkillMethodProof(ports, bindingId, request);
    expect(receipt).toMatchObject({ sessionId, executionId });
    expect(JSON.stringify(receipt)).not.toContain("must-not-leak");
    const verification = { ...receipt!, method };
    await expect(verifyNativeSkillMethodProof(ports, verification)).resolves.toBe(true);
    expect(ports.resolve).toHaveBeenCalledTimes(2);
    expect(ports.resolve).toHaveBeenLastCalledWith(bindingId, {
      orgId: "org", parentRunId: "run", attemptId: "run:1", leaseEpoch: 1,
    });
    expect(ports.check).toHaveBeenLastCalledWith(expect.objectContaining({ toolCallId: "call", toolArgs: method }));
    ports.check.mockResolvedValue({ allowed: false });
    await expect(verifyNativeSkillMethodProof(ports, verification)).resolves.toBe(false);
  });

  it("refuses missing grant, scope changes, bad signatures and expired capabilities", async () => {
    const ports = fixture();
    ports.check.mockResolvedValueOnce({ allowed: true }); // older generic host decision
    await expect(issueNativeSkillMethodProof(ports, bindingId, request)).resolves.toBeNull();
    const receipt = (await issueNativeSkillMethodProof(ports, bindingId, request))!;
    const verification = { ...receipt, method };
    ports.resolve.mockClear();
    for (const wrong of [
      { ...verification, sessionId: executionId }, { ...verification, executionId: sessionId },
      { ...verification, method: { ...method, inputSha256: "3".repeat(64) } },
      { ...verification, proof: "x" + receipt.proof.slice(1) },
    ]) await expect(verifyNativeSkillMethodProof(ports, wrong)).resolves.toBe(false);
    ports.now.mockReturnValue(31_000);
    await expect(verifyNativeSkillMethodProof(ports, verification)).resolves.toBe(false);
    expect(ports.resolve).not.toHaveBeenCalled();
  });
});
