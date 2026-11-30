import { readFileSync, writeFileSync } from "node:fs";
import type { z } from "zod";
import { expect, it } from "vitest";
import {
  SecurityReviewControlIds, SecurityReviewEvidenceInput, SecurityReviewEvidenceOutput,
} from "@repo/contracts/security-review-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

const subject = { scopeId: "synthetic-project", revisionSha256: "a".repeat(64) };
const date = "2024-02-29";
const inputBase = {
  syntheticOnly: true, intent: "review-attestation-readiness", subject, asOf: date,
};
type Attestation = z.input<typeof SecurityReviewEvidenceInput>["attestations"][number];
function attestation(control: typeof SecurityReviewControlIds[number], patch: Partial<Attestation> = {}): Attestation {
  return {
    ...subject, control, evidenceRef: `${control}.evidence`, evidenceSha256: "b".repeat(64),
    observedOn: "2024-02-01", validThrough: date, disposition: "recorded", ...patch,
  };
}

it("builds and executes the exact offline S180 candidate against supplied attestation metadata", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-security-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-security-review", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("No S180 candidate");
  expect(skill.semanticVersion).toBe("0.1.0");
  const markdown = skill.files.find(file => file.path === "SKILL.md")!;
  const parsed = parseWorkSkillManifest("SKILL.md", Buffer.from(markdown.contentBase64, "base64").toString("utf8"));
  if (parsed.kind !== "valid") throw new Error("No S180 machine contract");
  expect(parsed.manifest.stableId).toBe("S180");
  const compile = newWorkSkillSchemaValidator();
  const checkInput = compile.compile(parsed.manifest.inputSchema);
  const checkOutput = compile.compile(parsed.manifest.outputSchema);
  const accepted = [
    { id: "exact-ready", rows: SecurityReviewControlIds.map(control => attestation(control)),
      states: ["evidence-ready", "evidence-ready", "evidence-ready"] },
    { id: "missing-stale-outdated", rows: [
      attestation("change-authorization", { revisionSha256: "c".repeat(64) }),
      attestation("audit-evidence", { validThrough: "2024-02-28" }),
    ], states: ["missing-evidence", "revision-mismatch", "outside-validity"] },
    { id: "out-of-scope-gap-unknown", rows: [
      attestation("access-governance", { scopeId: "outside-project" }),
      attestation("change-authorization", { disposition: "gap" }),
      attestation("audit-evidence", { disposition: "not-assessed" }),
    ], states: ["scope-mismatch", "reported-gap", "not-assessed"] },
    { id: "current-disagreement", rows: [
      attestation("access-governance"),
      attestation("access-governance", { evidenceRef: "conflicting-evidence", disposition: "gap" }),
    ], states: ["multiple-current-attestations", "missing-evidence", "missing-evidence"] },
  ];

  const run = (input: unknown) => {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    return executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'checklist.json'), JSON.stringify(review(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
  };

  const evidence = [];
  for (const { id, rows, states } of accepted) {
    const input = { ...inputBase, attestations: rows };
    expect(SecurityReviewEvidenceInput.safeParse(input).success, id).toBe(true);
    expect(checkInput(input), id).toBe(true);
    const result = await run(input);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.files.map(file => file.name)).toEqual(["checklist.json"]);
    const output = JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString("utf8"));
    expect(checkOutput(output), id).toBe(true);
    const checklist = SecurityReviewEvidenceOutput.parse(output);
    expect(checklist.checks.map(check => check.state), id).toEqual(states);
    expect(checklist.reviewState).toBe(id === "exact-ready" ? "evidence-ready-for-human-review" : "needs-resolution");
    expect(checklist.humanDecisionRequired).toBe(true);
    if (id === "out-of-scope-gap-unknown") expect(checklist.checks[0]?.evidence).toEqual([]);
    evidence.push({ id, exitCode: result.exitCode, checklist });
  }

  const rejected = [
    { id: "not-synthetic", input: { ...inputBase, syntheticOnly: false, attestations: [] }, error: "S180_INPUT_INVALID" },
    { id: "impossible-date", input: { ...inputBase, asOf: "2025-02-29", attestations: [] }, error: "S180_INPUT_INVALID" },
    { id: "reverse-validity", input: { ...inputBase, attestations: [attestation("access-governance", { validThrough: "2024-01-31" })] }, error: "S180_INPUT_INVALID" },
    { id: "duplicate-reference", input: { ...inputBase, attestations: [attestation("access-governance"), attestation("change-authorization", { evidenceRef: "access-governance.evidence" })] }, error: "S180_DUPLICATE_EVIDENCE_REFERENCE" },
    { id: "unrequested-input", input: { ...inputBase, attestations: [], fileLocation: "unapproved" }, error: "S180_INPUT_INVALID" },
  ];
  for (const { id, input, error } of rejected) {
    const result = await run(input);
    expect(result.exitCode, id).toBe(1);
    expect(result.stderr).toContain(error);
    expect(result.files).toEqual([]);
    evidence.push({ id, exitCode: result.exitCode, error });
  }

  if (process.env.WORK_STACK_S180_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S180_DEV_EVIDENCE, JSON.stringify({
      stableId: "S180", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "offline checklist of supplied synthetic attestation metadata",
      independentReview: false, formalGateDecision: null, evidence,
    }, null, 2) + "\n");
  }
}, 30_000);
