import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { NATIVE_SKILL_METHOD_ADMISSION_CHECK } from "@repo/contracts/run-control";
import { ToolExecutionAuthority, type ToolAuthorityReader } from "../../src/application/agent-run/tool-execution-authority";
import { nativeSkillMethodGrantAddress } from "../../src/application/agent-run/native-skill-method-admission";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { createInMemoryToolPermissionGrantStore } from "../../src/application/agent-run/tool-permission-grants";
import { toOrgId } from "../../src/domain/org-id";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const orgId = toOrgId("synthetic");
const file = (path: string, data: string) => ({
  path, contentBase64: Buffer.from(data).toString("base64"), mediaType: "text/plain", digest: hash(data),
});
const script = file("scripts/report.py", "print(18)");
const files = [file("SKILL.md", "# Fixture"), script, file("references/native-methods.json", JSON.stringify({
  version: 1, methods: [{ methodId: "make-report", scriptPath: script.path, scriptSha256: script.digest }],
}))];
const pin: PinnedSkillContent = {
  versionId: "report-v1", name: "Fixture report", stableName: "report", content: "# Fixture",
  package: { skillId: "report-id", versionId: "report-v1", files },
};
const method = {
  stableName: pin.stableName, versionId: pin.versionId, methodId: "make-report",
  packageSha256: hash(canonicalSkillPackageManifest(files)), scriptSha256: script.digest, inputSha256: hash("{}"),
};
const request = {
  orgId, parentRunId: "run", attemptId: "run:1", leaseEpoch: 1,
  toolName: NATIVE_SKILL_METHOD_ADMISSION_CHECK, toolCallId: "call-1", toolArgs: method,
};

function fixture(options = {}) {
  const reader: ToolAuthorityReader = {
    withSnapshot: async (_input, check) => check({
      active: true, cancelRequested: false, leaseValid: true, attemptId: "run:1",
      runtimeProfile: "native-v1", skillVersionIds: [pin.versionId], ...options,
    }),
  };
  const readPinnedSkills = vi.fn().mockResolvedValue([pin]);
  const grants = createInMemoryToolPermissionGrantStore();
  const authority = new ToolExecutionAuthority(reader, { readPinnedSkills }, grants);
  return { authority, grants, readPinnedSkills };
}

describe("trusted native Skill method admission", () => {
  it("checks the exact run/package/method entitlement, without using generic grants", async () => {
    const { authority, grants, readPinnedSkills } = fixture();
    await grants.grantForRun(orgId, request.parentRunId, "execute");
    await grants.grantForRun(orgId, request.parentRunId, NATIVE_SKILL_METHOD_ADMISSION_CHECK);
    await expect(authority.check(request)).resolves.toEqual({ allowed: false, reason: "approval_required" });
    const address = nativeSkillMethodGrantAddress(request.parentRunId, method);
    await grants.grantForRun(orgId, request.parentRunId, address);
    await expect(authority.check(request)).resolves.toEqual({ allowed: true, nativeMethod: { ...method, toolCallId: "call-1" } });
    expect(readPinnedSkills).toHaveBeenCalledWith(orgId, [pin.versionId]);
    for (const toolArgs of [
      { ...method, versionId: "report-v2" }, { ...method, methodId: "another-method" },
      { ...method, packageSha256: hash("different package") }, { ...method, scriptSha256: hash("different script") },
    ]) {
      await expect(authority.check({ ...request, toolArgs })).resolves.toEqual({ allowed: false, reason: "skill_not_mounted" });
    }
    const revoked = fixture();
    await revoked.grants.grantForRun(orgId, request.parentRunId, address);
    await revoked.grants.revokeAllForRun(orgId, request.parentRunId);
    await expect(revoked.authority.check(request)).resolves.toEqual({ allowed: false, reason: "approval_required" });
  });

  it("refuses stale attempts, lost lease, conflicting review and subtask tool grants before resolving pins", async () => {
    for (const options of [
      { runtimeProfile: "legacy", reason: "run_unavailable" },
      { attemptId: "run:2", reason: "attempt_stale" },
      { leaseValid: false, reason: "lease_lost" },
      { pendingApprovalCall: true, reason: "run_unavailable" },
      { allowedTools: ["artifact_publish"], reason: "run_unavailable" },
    ]) {
      const { reason, ...snapshot } = options;
      const { authority, readPinnedSkills } = fixture(snapshot);
      await expect(authority.check(request)).resolves.toEqual({ allowed: false, reason });
      expect(readPinnedSkills).not.toHaveBeenCalled();
    }
  });
});
