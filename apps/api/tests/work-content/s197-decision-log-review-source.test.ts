import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { DecisionLogReviewCandidateOutput } from "@repo/contracts/decision-log-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactDecisionLogReviewCandidate, prepareDecisionLogReviewTrial } from "../../src/application/skill/prepare-decision-log-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s197-testing"), userId: "member" };
const projectId = "synthetic-decision-project";
const referenceTime = "2026-09-30T09:12:00Z";
const entries = [
  { entryId: "overdue", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-15" } },
  { entryId: "today", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-30" } },
  { entryId: "future", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-10-01" } },
  { entryId: "superseded", status: "superseded", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-01" } },
  { entryId: "reversed", status: "reversed", decidedAt: "2026-08-29", reviewTrigger: { kind: "date", value: "2026-09-01" } },
  { entryId: "event", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "event", value: "q4-review" } },
  { entryId: "missing", status: "active", decidedAt: "2026-08-30" },
];

function fixture(items: unknown = entries) {
  const bytes = Buffer.from(JSON.stringify({ compatibility: "S197-synthetic-review-log-v1", entries: items }));
  const metadata = { artifactId: "index", versionId: "index-v2", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]) };
  const request = { compatibility: "S197-project-decision-review-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const prepare = (input: unknown = request) => prepareDecisionLogReviewTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input), () => new Date(referenceTime),
  );
  return { request, metadata, bytes, resolveProject, readCurrentBytes, prepare };
}

it("runs exact S197 against a frozen reference date and proposes no state changes", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-decision-log-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-decision-log-review", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S197 pack");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    name: skill.name, stableName: skill.stableName, content: "", versionId: "s197-skill",
    package: { skillId: "S197", versionId: "s197-skill", files: [...skill.files] },
  };
  expect(isExactDecisionLogReviewCandidate(pinned)).toBe(true);
  expect(isExactDecisionLogReviewCandidate({ ...pinned, versionId: "other" })).toBe(false);

  const cases = [
    { id: "active-dates-and-unverified-events", items: entries },
    { id: "duplicate-records", items: [...entries, entries[0]], error: true },
    { id: "future-decision", items: [{ ...entries[0], decidedAt: "2026-10-01" }], error: true },
  ];
  const records = [];
  for (const item of cases) {
    const scoped = fixture(item.items);
    const input = await scoped.prepare();
    if (!input) throw new Error("authorized fixture was rejected");
    expect(input.asOf).toBe("2026-09-30");
    expect(scoped.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: scoped.metadata.versionId, expectedSha256: scoped.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(review(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "result.json");
    if (!raw) throw new Error("missing S197 result");
    const output = DecisionLogReviewCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    if (item.error) {
      expect(output).toEqual({ ok: false, error: "DECISION_LOG_INPUT_INVALID" });
    } else {
      expect(output).toMatchObject({
        ok: true, mode: "review-due", effectState: "proposed-not-applied", asOf: input.asOf, source: input.source,
        reviewDue: [
          { entryId: "overdue", dueBecause: "date-passed", since: "2026-09-15" },
          { entryId: "today", dueBecause: "date-passed", since: "2026-09-30" },
        ],
        notEvaluated: [
          { entryId: "event", reason: "event-not-verified" }, { entryId: "missing", reason: "trigger-missing" },
        ],
      });
      expect(output).not.toHaveProperty("newEntries");
      expect(output).not.toHaveProperty("statusChangeProposals");
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S197_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S197_DEV_EVIDENCE, JSON.stringify({
      stableId: "S197", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only current synthetic exact source and local package; no product log, decisions or effects",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("rejects caller reference dates and decision data, stale reads and tampered bytes", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, asOf: "2027-01-01", entries })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    metadata: scoped.metadata, bytes: Buffer.alloc(scoped.bytes.byteLength, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();
  expect(await fixture([{ ...entries[0], subject: "private textual fixture outside index scope" }]).prepare()).toBeNull();
});
