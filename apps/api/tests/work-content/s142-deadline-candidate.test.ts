import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { WorkItemDeadlineCandidateInput, WorkItemDeadlineCandidateOutput } from "@repo/contracts/work-item-proposals-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const calendar = {
  ref: "synthetic-calendar-v1",
  entries: [
    { date: "2026-09-26", working: true },
    { date: "2026-09-27", working: false },
    { date: "2026-09-28", working: true },
    { date: "2026-09-29", working: true },
  ],
};

it("runs exact S142 1.1.0 with deadline questions and preserved review-only proposals", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-item-proposals/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-item-proposals", packVersion: "0.2.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S142 package");
  expect(skill.semanticVersion).toBe("1.1.0");
  const cases = [
    { id: "explicit-date", stated: "9 月 30 日前", dueAt: "2026-09-30T23:59:59+08:00", kind: "absolute" },
    { id: "next-wednesday-cn", stated: "下周三", dueAt: "2026-09-30T23:59:59+08:00", kind: "relative-resolved" },
    { id: "english-ambiguous", stated: "by next Wednesday", en: true, dueAt: null, kind: "unresolvable", code: "S142_DEADLINE_UNRESOLVED" },
    { id: "calendar-not-supplied", stated: "3个工作日内", dueAt: null, kind: "unresolvable", code: "S142_CALENDAR_MISSING" },
    { id: "calendar-gap", stated: "3个工作日内", calendar: { ref: calendar.ref, entries: calendar.entries.slice(1) },
      dueAt: null, kind: "unresolvable", code: "S142_CALENDAR_INCOMPLETE" },
    { id: "calendar-exception", stated: "3个工作日内", calendar, usedCalendar: calendar.ref,
      dueAt: "2026-09-29T23:59:59+08:00", kind: "relative-resolved" },
    { id: "absent", stated: null, dueAt: null, kind: "none" },
    { id: "origin-duplicate", stated: "3个工作日内", duplicate: true },
  ];
  const records = [];
  for (const item of cases) {
    const input = WorkItemDeadlineCandidateInput.parse({
      syntheticOnly: true, projectId: "project", reviewContextId: "meeting", declaredMemberIds: ["member"],
      anchorAt: "2026-09-25T12:30:00Z", timeZone: item.en ? "America/New_York" : "Asia/Shanghai",
      locale: item.en ? "en-US" : "zh-CN", workCalendar: item.calendar,
      candidates: [{
        candidateId: "A", title: "核对测试报告", ownerHint: { principalId: "member", side: "us" },
        sourceRefs: [{ id: "confirmed-test-fixture", kind: "s017-task" }], dueAsStated: item.stated,
      }],
      existingItems: item.duplicate ? [{
        taskId: "existing", projectId: "project", title: "现有工作项", ownerUserId: "member", status: "todo",
        originRefs: ["confirmed-test-fixture"],
      }] : [],
    });
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const run = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { propose } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/propose.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(propose(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.files.map(file => file.name)).toEqual(["result.json"]);
    const output = WorkItemDeadlineCandidateOutput.parse(JSON.parse(Buffer.from(run.files[0]!.contentBase64, "base64").toString("utf8")));
    expect(output.effectState).toBe("proposed-not-applied");
    expect(output.humanReviewRequired).toBe(true);
    if (item.duplicate) {
      expect(output.proposals).toMatchObject([{ kind: "noop-duplicate", taskId: "existing" }]);
      expect(output.proposals[0]).not.toHaveProperty("dueAt");
    } else {
      expect(output.proposals).toMatchObject([{
        kind: "draft-create", dueAt: item.dueAt,
        dueDerivation: { kind: item.kind, stated: item.stated },
      }]);
      if (item.usedCalendar) expect(output.proposals[0]).toHaveProperty("dueDerivation.calendar", item.usedCalendar);
    }
    expect(output.deadlineQuestions).toEqual(item.code ? [{ candidateId: "A", code: item.code, stated: item.stated }] : []);
    records.push({ id: item.id, exitCode: run.exitCode, output });
  }
  if (process.env.WORK_STACK_S142_DUE_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S142_DUE_EVIDENCE, JSON.stringify({
      stableId: "S142", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only proposal deadlines on synthetic inputs; no real calendar, approval, or board writes",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
}, 30_000);
