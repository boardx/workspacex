import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { LegalChronologyCandidateInput, LegalChronologyCandidateOutput } from "@repo/contracts/legal-chronology-candidate";
import { matchesLegalChronologyDraft } from "../../src/application/skill/prepare-legal-chronology-trial";

const require = createRequire(import.meta.url);
const { organize } = require("../../../../skills/work-legal-chronology-candidate/legal-chronology/scripts/organize.cjs") as { organize: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const a = { eventId: "a", label: "First supplied event" };
const b = { eventId: "b", label: "Undated event" };
const input = LegalChronologyCandidateInput.parse({
  syntheticOnly: true, intent: "organize-supplied-chronology-evidence",
  scope: { projectId: "synthetic", jurisdiction: "US", matterId: "m" },
  eventIndex: { source: source("events"), matterId: "m", jurisdiction: "US", events: [a, b] },
  evidence: { source: source("index"), statements: [
    { eventId: "a", anchor: "L1", statedOn: "2026-11-30", source: source("statement-a") },
    { eventId: "b", anchor: "L2", statedOn: null, source: source("statement-b") },
  ] },
});
const output = LegalChronologyCandidateOutput.parse(organize(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "legal-chronology-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts exact output and refuses an invented date even when its schema passes", () => {
  expect(matchesLegalChronologyDraft(input, [artifact(output)])).toBe(true);
  const fake = structuredClone(output);
  fake.unresolved = [];
  fake.chronology[0]!.entries.push({ ...b, evidence: [input.evidence.statements[1]!] });
  fake.validation.allEventsDated = true;
  fake.recommendedActions = ["review-assembled-chronology"];
  expect(LegalChronologyCandidateOutput.safeParse(fake).success).toBe(true);
  expect(matchesLegalChronologyDraft(input, [artifact(fake)])).toBe(false);
});

it("rejects a replaced source or evidence anchor", () => {
  const changed = structuredClone(output);
  changed.chronology[0]!.entries[0]!.evidence[0]!.anchor = "untrusted";
  expect(matchesLegalChronologyDraft(input, [artifact(changed)])).toBe(false);
  expect(matchesLegalChronologyDraft(input, [artifact({ ...output, sourceRefs: { ...output.sourceRefs, evidence: source("other") } })]))
    .toBe(false);
});

it("requires the exact named single draft with matching byte length", () => {
  const good = artifact(output);
  expect(matchesLegalChronologyDraft(input, [{ ...good, name: "confirmed-facts.json" }])).toBe(false);
  expect(matchesLegalChronologyDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesLegalChronologyDraft(input, [good, good])).toBe(false);
});

it("keeps chronology hidden under an overlay mismatch", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesLegalChronologyDraft(mismatch, [artifact(organize(mismatch))])).toBe(true);
  expect(matchesLegalChronologyDraft(mismatch, [artifact(output)])).toBe(false);
});
