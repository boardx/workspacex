import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditExceptionIndexInput, AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import {
  auditEvidenceProfile, auditEvidenceTrialScript, matchesAuditEvidenceTrialOutput, prepareAuditEvidenceTrial,
} from "../../src/application/skill/prepare-audit-evidence-trial";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { toOrgId } from "../../src/domain/org-id";

const root = resolve(import.meta.dirname, "../../../..");
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const readPack = (packVersion: string) => {
  const packId = "work-audit-evidence";
  const pack = verifySkillStarterPack(readJson(`skills/starter-packs/${packId}/${packVersion}.json`), { packId, packVersion });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S086 package");
  return {
    stableName: skill.stableName, name: skill.name, content: "",
    versionId: `deployed-version-${skill.semanticVersion}`,
    package: { versionId: `deployed-version-${skill.semanticVersion}`, skillId: "synthetic-audit", files: skill.files },
  };
};
const stored = readJson("docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json");
const input = AuditExceptionIndexInput.strip().parse(stored.output);

const artifact = (value: unknown) => {
  const bytes = Buffer.from(JSON.stringify(value));
  return { name: "exception-index.json", contentBase64: bytes.toString("base64"), sizeBytes: bytes.length };
};

it("uses the exact worker profile and validates the real prepared script's exception set and receipts", async () => {
  const modern = readPack("0.4.0");
  const prior = readPack("0.3.0");
  expect(auditEvidenceProfile(modern)).toBe("v4");
  expect(auditEvidenceProfile(prior)).toBe("v3");
  expect(matchesAuditEvidenceTrialOutput("v3", input, [
    { ...artifact(stored.output), name: "audit-evidence-draft.json" },
  ])).toBe(true);
  expect(auditEvidenceProfile({ ...modern, versionId: prior.versionId })).toBeNull();

  const script = auditEvidenceTrialScript(input, "v4").split("\n").slice(1, -1).join("\n");
  const result = await executeScript({
    timeoutMs: 5_000, script,
    inputFiles: modern.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  expect(result.exitCode, result.stderr).toBe(0);
  expect(matchesAuditEvidenceTrialOutput("v4", input, result.files)).toBe(true);
  expect(matchesAuditEvidenceTrialOutput("v3", input, result.files)).toBe(false);
  const output = AuditExceptionIndexOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString("utf8")));
  for (const items of [
    output.items.slice(1),
    [...output.items, output.items[0]!],
    output.items.map((item, index) => index === 0 ? { ...item, receipt: input.documentReview } : item),
  ]) expect(matchesAuditEvidenceTrialOutput("v4", input, [artifact({ ...output, items })])).toBe(false);
});

it("rejects old-mode and duplicate v4 receipts before attempting any reads", async () => {
  const read = vi.fn();
  const deps = { store: { findForActor: read }, runs: { readPinnedSkills: read }, objects: { get: read }, sources: { readCurrentBytes: read } };
  const actor = { orgId: toOrgId("synthetic"), userId: "owner" };
  const { projectId, reconciliation, modelAudit, documentReview, financeLedger } = input;
  for (const request of [
    { compatibility: "W038-audit-evidence-v3", projectId, reconciliation, modelAudit, documentReview, financeLedger },
    { compatibility: "W038-audit-evidence-v4", projectId, reconciliation, modelAudit: reconciliation, documentReview, financeLedger },
  ]) expect(await prepareAuditEvidenceTrial(deps, actor, JSON.stringify(request), "v4")).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
