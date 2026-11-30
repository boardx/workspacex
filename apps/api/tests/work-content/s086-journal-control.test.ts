import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditJournalControlOutput } from "@repo/contracts/audit-journal-control-candidate";
import { expect, it } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { prepareAuditJournalControl } from "../../src/application/skill/prepare-audit-journal-control";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const root = resolve(import.meta.dirname, "../../../..");
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const projectId = "synthetic-journal-project";
const actor = { orgId: toOrgId("synthetic-audit-org"), userId: "synthetic-member" };
const hh = (hour: string) => `2026-01-05T${hour}:00:00.000Z`;
const postings = {
  kind: "synthetic-journal-postings",
  entries: ["clean", "late-self", "missing", "conflict", "undated", "simultaneous"].map(entryId => ({
    entryId, preparerId: "preparer-a", postedAt: hh("10"),
  })),
};
const approvals = { kind: "synthetic-journal-approvals", entries: [
  { entryId: "clean", approvalId: "ok", reviewerId: "reviewer-b", approvedAt: hh("09") },
  { entryId: "late-self", approvalId: "late", reviewerId: "preparer-a", approvedAt: hh("11") },
  { entryId: "conflict", approvalId: "first", reviewerId: "reviewer-b", approvedAt: hh("09") },
  { entryId: "conflict", approvalId: "second", reviewerId: "reviewer-c", approvedAt: hh("08") },
  { entryId: "undated", approvalId: "undated-approval", reviewerId: "reviewer-b", approvedAt: null },
  { entryId: "simultaneous", approvalId: "simultaneous-approval", reviewerId: "reviewer-b", approvedAt: hh("10") },
  { entryId: "historical", approvalId: "orphan", reviewerId: "reviewer-b", approvedAt: hh("09") },
] };
const bytesByVersion = new Map([
  ["postings-v1", Buffer.from(JSON.stringify(postings))],
  ["approvals-v1", Buffer.from(JSON.stringify(approvals))],
]);
const coordinate = (versionId: string) => ({ versionId, expectedSha256: hash(bytesByVersion.get(versionId)!) });
const request = { projectId, postings: coordinate("postings-v1"), approvals: coordinate("approvals-v1") };
const sources: Parameters<typeof prepareAuditJournalControl>[0] = {
  async readCurrentBytes(orgId, userId, project, ref) {
    const bytes = bytesByVersion.get(ref.versionId);
    if (!bytes || orgId !== actor.orgId || userId !== actor.userId || project !== projectId) throw new Error("unavailable");
    return { metadata: { versionId: ref.versionId, artifactId: ref.versionId + "-artifact", contentHash: hash(bytes), sizeBytes: bytes.length }, bytes };
  },
};

it("applies timing and separation controls to authorized raw journal registers", async () => {
  const input = await prepareAuditJournalControl(sources, actor, request);
  if (!input) throw new Error("could not prepare synthetic registers");
  const packId = "work-audit-evidence";
  const packVersion = "0.5.0";
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(resolve(root,
    `skills/starter-packs/${packId}/${packVersion}.json`), "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  if (!skill || skill.semanticVersion !== "0.6.0") throw new Error("missing exact new S086 package");
  const result = await executeScript({
    timeoutMs: 5_000,
    inputFiles: [
      ...skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      { name: "request.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") },
    ],
    script: [
      "const fs = require('node:fs');",
      "const dir = process.env.SKILL_SANDBOX_INPUT_DIR;",
      "const input = JSON.parse(fs.readFileSync(dir + '/request.json', 'utf8'));",
      "const result = require(dir + '/scripts/prepare.cjs').prepare(input);",
      "fs.writeFileSync(process.env.SKILL_SANDBOX_OUT_DIR + '/journal-review.json', JSON.stringify(result));",
    ].join("\n"),
  });
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.files.map(file => file.name)).toEqual(["journal-review.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = AuditJournalControlOutput.parse(JSON.parse(bytes.toString("utf8")));
  expect(output).toEqual({
    projectId, sources: input.sources, status: "pending-review", humanDecisionRequired: true,
    conclusions: [
      { entryId: "clean", status: "no-observed-exception", issues: [], approvalIds: ["ok"] },
      { entryId: "late-self", status: "exception", issues: ["self-approval", "approved-after-posting"], approvalIds: ["late"] },
      { entryId: "missing", status: "unknown", issues: ["missing-approval"], approvalIds: [] },
      { entryId: "conflict", status: "unknown", issues: ["conflicting-approvals"], approvalIds: ["first", "second"] },
      { entryId: "undated", status: "unknown", issues: ["missing-control-evidence"], approvalIds: ["undated-approval"] },
      { entryId: "simultaneous", status: "unknown", issues: ["ordering-indeterminate"], approvalIds: ["simultaneous-approval"] },
    ],
    approvalIdsWithoutPosting: ["orphan"],
  });
  if (process.env.WORK_STACK_S086_JOURNAL_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S086_JOURNAL_EVIDENCE, JSON.stringify({
      version: skill.semanticVersion, versionDigest: skillContentDigest(skill), sources: input.sources,
      outputSha256: hash(bytes), output, processExit: result.exitCode, scope: "actual candidate subprocess with in-memory authorized source port",
      formalQualification: null,
    }, null, 2) + "\n");
  }
});

it("refuses a foreign caller, stale version or mismatched bytes through the normal source port", async () => {
  expect(await prepareAuditJournalControl(sources, { ...actor, userId: "other-member" }, request)).toBeNull();
  expect(await prepareAuditJournalControl(sources, actor, {
    ...request, postings: { ...request.postings, versionId: "old-postings" },
  })).toBeNull();
  expect(await prepareAuditJournalControl({
    async readCurrentBytes(...args) {
      const artifact = await sources.readCurrentBytes(...args);
      if (args[3].versionId === request.postings.versionId) artifact.bytes = Buffer.alloc(artifact.bytes.length, 32);
      return artifact;
    },
  }, actor, request)).toBeNull();
});
