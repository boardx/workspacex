import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { WorkEvalSuite } from "@repo/contracts/work-eval";
import {
  AuditEvidenceWithDocumentRequest, AuditEvidenceWithFinanceRequest,
} from "@repo/contracts/audit-evidence-candidate";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { auditEvidenceProfile } from "../../src/application/skill/prepare-audit-evidence-trial";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { s086RuntimeSubject } from "../../src/application/work-eval/s086-runtime-subject";
import { workSkillSourceContentDigest } from "../../src/domain/skill/work-skill-content-digest";

const pack = (version: string): PinnedSkillContent & { semanticVersion: string } => {
  const url = new URL(`../../../../skills/starter-packs/work-audit-evidence/${version}.json`, import.meta.url);
  const { skills: [skill] } = JSON.parse(readFileSync(url, "utf8"));
  const { files, semanticVersion } = skill;
  const versionId = `test-${semanticVersion}`;
  return {
    stableName: "audit-support",
    name: "Audit Support",
    versionId,
    content: "",
    semanticVersion,
    package: TrustedSkillPackage.parse({ skillId: "test-audit-support", versionId, files }),
  };
};

describe("S086 four-receipt candidate boundary", () => {
  it("dispatches each exact content version and rejects outdated or modified package bindings", () => {
    expect(["0.1.0", "0.2.0", "0.3.0"].map(version => auditEvidenceProfile(pack(version)))).toEqual(["v1", "v2", "v3"]);
    const newest = pack("0.3.0");
    expect(newest.semanticVersion).toBe("0.4.0");
    expect(auditEvidenceProfile({ ...newest, versionId: "other" })).toBeNull();
    expect(auditEvidenceProfile({ ...newest, stableName: "other" })).toBeNull();
    expect(auditEvidenceProfile({ ...newest, package: {
      ...newest.package!, files: newest.package!.files.map(file => file.path === "scripts/prepare.cjs"
        ? { ...file, contentBase64: Buffer.from("module.exports = {};").toString("base64") }
        : file),
    } })).toBeNull();
  });

  it("requires the fourth receipt and refuses to downgrade it to the v2 request", () => {
    const receipt = { trialRunId: "trial", versionId: "version", sha256: "0".repeat(64) };
    const shared = { projectId: "project", reconciliation: receipt, modelAudit: receipt, documentReview: receipt };
    const v3 = { ...shared, financeLedger: receipt, compatibility: "W038-audit-evidence-v3" };
    expect(AuditEvidenceWithFinanceRequest.safeParse(v3).success).toBe(true);
    expect(AuditEvidenceWithFinanceRequest.safeParse({ ...v3, financeLedger: undefined }).success).toBe(false);
    expect(AuditEvidenceWithDocumentRequest.safeParse({ ...v3, compatibility: "W038-audit-evidence-v2" }).success).toBe(false);
  });

  it("rejects the new package's exact digest in the registered legacy evaluator before grading", async () => {
    const suite = WorkEvalSuite.parse(JSON.parse(readFileSync(new URL("../../../../evals/work-stack/S086/suite.json", import.meta.url), "utf8")));
    expect(suite.targetVersionRange).toBe("=0.1.0");
    const skill = pack("0.3.0");
    const newestDigest = workSkillSourceContentDigest(skill.package!.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    })));
    const runtime = s086RuntimeSubject({
      run: async () => ({ output: {}, versionDigest: `sha256:${newestDigest}`, versionId: skill.versionId, runtimeRunId: "synthetic-receipt" }),
    });
    await expect(runtime.run({
      intent: "control-field-checks", syntheticOnly: true,
      scope: { projectId: "project", engagementRef: "synthetic:engagement" },
      samples: [{ sampleId: "sample", sourceProjectId: "project", sourceRef: "synthetic:source", requiredFields: ["amount"], fields: { amount: 0 } }],
    } as never, new FixtureToolbox(mergeFixtures([]), []))).rejects.toThrow("S086_RUNTIME_VERSION_MISMATCH");
  });
});
