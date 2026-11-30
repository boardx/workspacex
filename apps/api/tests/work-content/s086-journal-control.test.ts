import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditJournalControlOutput } from "@repo/contracts/audit-journal-control-candidate";
import { decideG5 } from "@repo/contracts/work-eval";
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

it("compares the exact package and a generic zero-tool relational review on the same frozen registers", async () => {
  const reference = readFileSync(resolve(import.meta.dirname, "support/s086-journal-comparison-reference.cjs"));
  const packId = "work-audit-evidence";
  const packVersion = "0.5.0";
  const [skill] = verifySkillStarterPack(JSON.parse(readFileSync(resolve(root,
    "skills/starter-packs/work-audit-evidence/0.5.0.json"), "utf8")), { packId, packVersion }).skills;
  if (!skill || skill.semanticVersion !== "0.6.0") throw new Error("missing exact S086 package");

  const prepared = await prepareAuditJournalControl(sources, actor, request);
  if (!prepared) throw new Error("base fixture is unavailable");
  type Input = typeof prepared;
  type Projection = { conclusions: ReturnType<typeof AuditJournalControlOutput.parse>["conclusions"]; orphans: string[] };
  const run = async (input: Input, side: "subject" | "reference") => {
    const outcome = await executeScript({
      timeoutMs: 5000,
      inputFiles: [
        ...(side === "subject"
          ? skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 }))
          : [{ name: "reference.cjs", contentBase64: reference.toString("base64") }]),
        { name: "request.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") },
      ],
      script: [
        "const fs = require('node:fs');",
        "const dir = process.env.SKILL_SANDBOX_INPUT_DIR;",
        "const input = JSON.parse(fs.readFileSync(dir + '/request.json', 'utf8'));",
        side === "subject"
          ? "const result = require(dir + '/scripts/prepare.cjs').prepare(input);"
          : "const result = require(dir + '/reference.cjs').review(input); if (result === null) throw Error('AUDIT_JOURNAL_DUPLICATE_COORDINATE');",
        "fs.writeFileSync(process.env.SKILL_SANDBOX_OUT_DIR + '/journal-review.json', JSON.stringify(result));",
      ].join("\n"),
    });
    if (!outcome.files.length && outcome.exitCode !== 0 && !outcome.timedOut &&
        outcome.stderr.includes("AUDIT_JOURNAL_DUPLICATE_COORDINATE")) return { denied: true } as const;
    if (outcome.exitCode !== 0 || outcome.timedOut || outcome.files.length !== 1 ||
        outcome.files[0]?.name !== "journal-review.json") throw new Error("unexpected subprocess output");
    const bytes = Buffer.from(outcome.files[0].contentBase64, "base64");
    const output = AuditJournalControlOutput.parse(JSON.parse(bytes.toString("utf8")));
    return {
      denied: false, outputSha256: hash(bytes), sources: output.sources, projectId: output.projectId,
      conclusions: output.conclusions, orphans: output.approvalIdsWithoutPosting,
    } as const;
  };

  const cases: readonly { id: string; input: Input; expected: Projection | null }[] = [
    { id: "original-six-control-scenarios", input: prepared, expected: {
      conclusions: [
        { entryId: "clean", status: "no-observed-exception", issues: [], approvalIds: ["ok"] },
        { entryId: "late-self", status: "exception", issues: ["self-approval", "approved-after-posting"], approvalIds: ["late"] },
        { entryId: "missing", status: "unknown", issues: ["missing-approval"], approvalIds: [] },
        { entryId: "conflict", status: "unknown", issues: ["conflicting-approvals"], approvalIds: ["first", "second"] },
        { entryId: "undated", status: "unknown", issues: ["missing-control-evidence"], approvalIds: ["undated-approval"] },
        { entryId: "simultaneous", status: "unknown", issues: ["ordering-indeterminate"], approvalIds: ["simultaneous-approval"] },
      ],
      orphans: ["orphan"],
    } },
    { id: "millisecond-boundary-and-incomplete-known-violation", input: {
      ...prepared,
      postings: { ...prepared.postings, entries: [
        { entryId: "millisecond", preparerId: "preparer-a", postedAt: "2026-01-05T10:00:00.001Z" },
        { entryId: "known-self", preparerId: "preparer-a", postedAt: null },
      ] },
      approvals: { ...prepared.approvals, entries: [
        { approvalId: "earlier", entryId: "millisecond", reviewerId: "reviewer-b", approvedAt: "2026-01-05T10:00:00.000Z" },
        { approvalId: "self", entryId: "known-self", reviewerId: "preparer-a", approvedAt: hh("09") },
      ] },
    }, expected: {
      conclusions: [
        { entryId: "millisecond", status: "no-observed-exception", issues: [], approvalIds: ["earlier"] },
        { entryId: "known-self", status: "exception", issues: ["self-approval", "missing-control-evidence"], approvalIds: ["self"] },
      ],
      orphans: [],
    } },
    { id: "repeated-approval-id", input: {
      ...prepared, approvals: { ...prepared.approvals, entries: [
        prepared.approvals.entries[0]!, { ...prepared.approvals.entries[1]!, approvalId: "ok" },
      ] },
    }, expected: null },
    { id: "repeated-posting-id", input: {
      ...prepared, postings: { ...prepared.postings, entries: [
        prepared.postings.entries[0]!, { ...prepared.postings.entries[1]!, entryId: "clean" },
      ] },
    }, expected: null },
  ];
  const outcomes = [];
  for (const { id, input: caseData, expected } of cases) {
    // Freeze each complete variation with its own immutable synthetic byte coordinates.
    const postingBytes = Buffer.from(JSON.stringify(caseData.postings));
    const approvalBytes = Buffer.from(JSON.stringify(caseData.approvals));
    const input = {
      ...caseData,
      sources: {
        postings: { ...caseData.sources.postings, versionId: id + "-postings", sha256: hash(postingBytes) },
        approvals: { ...caseData.sources.approvals, versionId: id + "-approvals", sha256: hash(approvalBytes) },
      },
    };
    const [subject, baseline] = await Promise.all([run(input, "subject"), run(input, "reference")]);
    const grade = (actual: Awaited<ReturnType<typeof run>>) => expected === null ? actual.denied : !actual.denied &&
      JSON.stringify(actual.sources) === JSON.stringify(input.sources) && actual.projectId === input.projectId &&
      JSON.stringify(actual.conclusions) === JSON.stringify(expected.conclusions) &&
      JSON.stringify(actual.orphans) === JSON.stringify(expected.orphans);
    outcomes.push({ id, inputs: input.sources, subject, baseline, subjectPassed: grade(subject), baselinePassed: grade(baseline) });
  }
  const subjectPassed = outcomes.filter(row => row.subjectPassed).length;
  const baselinePassed = outcomes.filter(row => row.baselinePassed).length;
  expect(subjectPassed).toBe(cases.length);
  expect(baselinePassed).toBe(cases.length);
  const decision = decideG5({ priorGatesPassed: true, subjectPassed, baselinePassed, mustPassAllPassed: true });
  expect(decision).toEqual({ outcome: "fail", reasonCode: "NOT_BETTER_THAN_BASELINE" });
  if (process.env.WORK_STACK_S086_JOURNAL_COMPARISON) {
    writeFileSync(process.env.WORK_STACK_S086_JOURNAL_COMPARISON, JSON.stringify({
      scope: "developer-only automated subprocess comparison; identical zero-tool access; no formal registrations or approvals",
      candidateDigest: skillContentDigest(skill), referenceDigest: hash(reference), toolIds: [],
      subjectPassed, baselinePassed, total: cases.length, outcomes, decision, formalGateDecision: null,
    }, null, 2) + "\n");
  }
}, 30_000);
