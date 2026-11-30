import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { KnowledgeCaptureCandidateInput, KnowledgeCaptureCandidateOutput } from "@repo/contracts/knowledge-capture-candidate";
import { knowledgeCaptureTrialScript, matchesKnowledgeCaptureDraft } from "../../src/application/skill/prepare-knowledge-capture-trial";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const content = "  Fact: Cartons are staged.  \nOpen question: Which aisle?\nCommitment: Review the diagram.";
const time = "2026-02-01T00:00:00Z";
const input = KnowledgeCaptureCandidateInput.parse({
  syntheticOnly: true, captureContext: "sweep", domainProfile: "general", locale: "en-US",
  generatedAt: time, maxRecords: 3,
  source: { sourceId: "document", sourceVersionId: "revision", sourceKind: "document", observedAt: time,
    sourceLayer: "project", content, sha256: createHash("sha256").update(content).digest("hex") },
});
const encode = (value: unknown) => [{ name: "knowledge-capture-draft.json", contentBase64: Buffer.from(JSON.stringify(value)).toString("base64") }];

async function exactOutput() {
  const method = new URL("../../../../skills/work-knowledge-capture-candidate/knowledge-capture/scripts/capture.cjs", import.meta.url);
  const result = await executeScript({
    timeoutMs: 5000,
    script: knowledgeCaptureTrialScript(input).split("\n").slice(1, -1).join("\n"),
    inputFiles: [{ name: "scripts/capture.cjs", contentBase64: readFileSync(method).toString("base64") }],
  });
  expect(result.exitCode, result.stderr).toBe(0);
  const parsed = KnowledgeCaptureCandidateOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
  if (!parsed.ok) throw Error("expected capture draft");
  return parsed;
}

it("accepts exact source-based draft and keeps it in the provisional path", async () => {
  const output = await exactOutput();
  expect(matchesKnowledgeCaptureDraft(input, encode(output))).toBe(true);
  expect(output.records.map(record => record.captureKind)).toEqual(["fact", "open-question", "commitment-pointer"]);
  expect(output.blockers).toHaveLength(1);
});

it("rejects rewritten statements, expanded claims, duplicate records and invented draft gaps", async () => {
  const actual = await exactOutput();
  const [first, ...remaining] = actual.records;
  for (const output of [
    { ...actual, records: [{ ...first, statement: "Items are approved." }, ...remaining] },
    { ...actual, records: [{ ...first, captureKind: "decision" }, ...remaining] },
    { ...actual, records: [{ ...first, recordId: "0".repeat(64) }, ...remaining] },
    { ...actual, records: [first, first, ...remaining.slice(1)] },
    { ...actual, gaps: [{ ...actual.gaps[0], question: "What new fact should be saved?" }] },
    { ...actual, blockers: [] },
    { ...actual, dropped: [{ unitRef: "invented", reason: "no-verbatim-support" }] },
  ]) expect(matchesKnowledgeCaptureDraft(input, encode(output))).toBe(false);
});
