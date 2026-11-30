import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BoardMeetingPreparationInput, BoardMeetingPreparationOutput } from "@repo/contracts/board-meeting-preparation-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sample = {
  compatibility: "S196-synthetic-readiness-v1", syntheticOnly: true, mode: "readiness-check",
  meeting: { meetingId: "synthetic-board", date: "2026-12-03" }, asOf: "2026-11-29",
  governanceProfile: { sourceRef: "synthetic-profile", preReadCalendarDays: 5 },
  materials: [
    { materialId: "draft-item", ownerRole: "scribe", status: "in-review", docRef: "notes-v1" },
    { materialId: "final-without-evidence", ownerRole: "secretary", status: "final", docRef: null },
    { materialId: "ready", ownerRole: "controller", status: "final", docRef: "numbers-v1" },
  ],
};

it("derives draft material deadlines from the provided profile without asserting delivery or compliance", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-board-meeting-preparation/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-board-meeting-preparation", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S196 candidate");
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(BoardMeetingPreparationInput.safeParse(sample).success).toBe(true);
  const cases = [
    { id: "draft-overdue", input: sample, expected: {
      sensitivity: "board-confidential", preReadDeadline: "2026-11-28", deadlineSourceRef: "synthetic-profile",
      readAhead: [
        { materialId: "draft-item", readiness: "overdue" },
        { materialId: "final-without-evidence", readiness: "material-evidence-missing" },
        { materialId: "ready", readiness: "ready-for-review" },
      ],
      governanceChecks: [{ check: "predeliver-period", state: "unknown" }],
    } },
    { id: "no-profile", input: { ...sample, governanceProfile: null }, expected: { preReadDeadline: null, deadlineSourceRef: null,
      readAhead: [{ readiness: "deadline-unknown" }, { readiness: "material-evidence-missing" }, { readiness: "ready-for-review" }] } },
    { id: "due-today", input: { ...sample, asOf: "2026-11-28" }, expected: { readAhead:
      [{ readiness: "due-today" }, { readiness: "material-evidence-missing" }, { readiness: "ready-for-review" }] } },
    { id: "pending", input: { ...sample, asOf: "2026-11-27" }, expected: { readAhead:
      [{ readiness: "pending" }, { readiness: "material-evidence-missing" }, { readiness: "ready-for-review" }] } },
    { id: "past-meeting", input: { ...sample, asOf: "2026-12-03" }, expected: { ok: false, error: "BOARD_MEETING_PAST" } },
    { id: "double-material", input: { ...sample, materials: [sample.materials[0], ...sample.materials] },
      expected: { ok: false, error: "BOARD_INPUT_INVALID" } },
    { id: "invalid-profile", input: { ...sample, governanceProfile: { ...sample.governanceProfile, preReadCalendarDays: -1 } },
      expected: { ok: false, error: "BOARD_INPUT_INVALID" } },
  ];

  const records = [];
  for (const { id, input, expected } of cases) {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { readiness } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/readiness.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'readiness.json'), JSON.stringify(readiness(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "readiness.json");
    if (!raw) throw new Error("missing board materials worksheet");
    const output = BoardMeetingPreparationOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(output, id).toMatchObject(expected);
    if (output.ok) expect(output.draftStatus).toBe("draft");
    records.push({ id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S196_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S196_DEV_EVIDENCE, JSON.stringify({
      stableId: "S196", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local synthetic board pre-read worksheet", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});
