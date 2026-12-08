import { describe, expect, it, vi } from "vitest";
import { CONSULTING_VERIFICATION_KEY, ConsultingVerificationReceipt } from "@repo/contracts/workflow-runtime";
import { buildConsultingVerification } from "../../src/application/workflow/consulting-verification";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";

import { goalFromTriggerInput } from "../../src/application/workflow/trigger-goal";

const scope = { projectId: "prj-consulting", deliveryCode: "A14-T14", bindingId: "pin-1" };
const bytes = Buffer.from("复算使用 20 条合成工单");
const sha256 = computeContentHash(bytes);
const source = {
  artifactId: "artifact-1", artifactVersionId: "version-1", version: 1, sizeBytes: bytes.length,
  contentHash: sha256, objectKey: "original", approvedBy: "reviewer", decidedAt: "2026-12-06T00:00:00.000Z",
};
const store = {
  putOnce: vi.fn(),
  head: vi.fn(async () => ({ sizeBytes: bytes.length, mime: "text/plain" })),
  get: vi.fn(async () => bytes),
};

describe("consulting verification receipt", () => {
  it("uses the deliverable code instead of project IDs as the run subtitle", () => {
    expect(goalFromTriggerInput(scope, CONSULTING_VERIFICATION_KEY)).toBe("A14-T14");
  });

  it.each([sha256, versionContentHash([sha256])])("verifies the exact original against stored hash %s", async contentHash => {
    const result = await buildConsultingVerification(async () => ({ ...source, contentHash }), store)
      .verify("org", "owner", scope);
    expect(ConsultingVerificationReceipt.parse(result)).toEqual({
      ...scope, artifactId: source.artifactId, artifactVersionId: source.artifactVersionId, version: source.version,
      reviewDecidedBy: source.approvedBy, reviewDecidedAt: source.decidedAt,
      sha256, sizeBytes: bytes.length, result: "verified",
    });
  });

  it("never verifies corrupted bytes of the same length", async () => {
    const corrupt = { ...store, get: vi.fn(async () => Buffer.alloc(bytes.length, "X")) };
    await expect(buildConsultingVerification(async () => source, corrupt).verify("org", "owner", scope))
      .rejects.toThrow("CONSULTING_VERIFICATION_INTEGRITY");
  });

  it("checks the current accepted binding again immediately before returning success", async () => {
    const check = vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(null);
    await expect(buildConsultingVerification(check, store).verify("org", "owner", scope))
      .rejects.toThrow("CONSULTING_VERIFICATION_REVIEW_CHANGED");
    expect(check).toHaveBeenCalledTimes(2);
  });
});
