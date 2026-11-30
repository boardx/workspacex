import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ClosingChecklistCandidateInput, ClosingChecklistCandidateOutput } from "../src/closing-checklist-candidate";

const script = new URL("../../../skills/work-closing-checklist-candidate/closing-checklist/scripts/review.cjs", import.meta.url);
const packFile = new URL("../../../skills/starter-packs/work-closing-checklist/0.1.0.json", import.meta.url);
type Input = z.input<typeof ClosingChecklistCandidateInput>;
const { reviewClosingDocuments } = createRequire(import.meta.url)(script.pathname) as {
  reviewClosingDocuments: (input: Input) => unknown;
};

const evidence = { sourceId: "fixture-copy", versionId: "r1", sha256: "a".repeat(64), anchor: "fixture-page-1" };
const baseItem: Input["requirements"][number] = {
  itemId: "copy", phase: "records", ownerRef: "role-records", required: true,
  recordKind: "document-copy", expected: evidence,
};
const baseReceipt: Input["receipts"][number] = {
  receiptId: "r-copy", itemId: "copy", projectId: "fixture-project", handoffRef: "fixture-handoff",
  kind: "document-copy", status: "readable-in-fixture", evidence,
};

function fixture(): Input {
  return {
    syntheticOnly: true,
    scope: { projectId: "fixture-project", handoffRef: "fixture-handoff", intent: "review-synthetic-closing-documents" },
    checklistSource: { ...evidence, sourceId: "fixture-checklist" },
    requirements: [baseItem, { ...baseItem, phase: "handoff", itemId: "index", recordKind: "record-index" }],
    receipts: [baseReceipt, { ...baseReceipt, itemId: "index", receiptId: "r-index", kind: "record-index" }],
  };
}

function run(input: Input) {
  return ClosingChecklistCandidateOutput.parse(reviewClosingDocuments(ClosingChecklistCandidateInput.parse(input)));
}

describe("S122 closing document candidate", () => {
  it("packs the reviewed implementation verbatim", () => {
    const pack = JSON.parse(readFileSync(packFile, "utf8"));
    const skill = pack.skills[0];
    expect(skill.semanticVersion).toBe("0.1.0");
    const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
    expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
  });

  it("checks exact records in both phases and preserves review-only status", () => {
    const result = run(fixture());
    expect(result.phases.map(phase => phase.status)).toEqual(["ready-for-document-review", "ready-for-document-review"]);
    expect(result.phases[0]?.items[0]?.matchingReceipts).toEqual([baseReceipt]);
    expect(result.riskFlags).toContain("no-transaction-clearance");
    expect(result.humanReviewRequired).toBe(true);
    expect(ClosingChecklistCandidateOutput.safeParse({ ...result, transactionApproved: true }).success).toBe(false);
  });

  it("holds later phases and retains stale and misclassified receipt IDs", () => {
    const input = fixture();
    input.receipts[0] = { ...baseReceipt, evidence: { ...evidence, versionId: "r2" } };
    input.receipts.push({ ...baseReceipt, receiptId: "r-wrong-kind", kind: "review-note" });
    const result = run(input);
    expect(result.phases.map(phase => phase.status)).toEqual(["required-evidence-held", "prior-phase-held"]);
    expect(result.phases[0]?.items[0]).toMatchObject({
      status: "exact-record-missing", matchingReceipts: [], staleOrMismatchedReceiptIds: ["r-copy", "r-wrong-kind"],
    });
  });

  it("keeps optional gaps visible without holding later phases", () => {
    const input = fixture();
    input.requirements.push({ ...baseItem, itemId: "optional-note", required: false });
    const result = run(input);
    expect(result.phases[0]?.items[1]?.status).toBe("exact-record-missing");
    expect(result.phases[1]?.status).toBe("ready-for-document-review");
  });

  it("distinguishes pending review, conflicting receipts and an unknown owner", () => {
    const input = fixture();
    input.receipts[0] = { ...baseReceipt, status: "pending-review" };
    expect(run(input).phases[0]?.items[0]?.status).toBe("pending-review");
    input.receipts.push({ ...baseReceipt, receiptId: "r-alternate" });
    expect(run(input).phases[0]?.items[0]?.status).toBe("conflicting-exact-records");
    input.receipts[0] = baseReceipt;
    input.requirements[0] = { ...baseItem, ownerRef: null };
    expect(run(input).phases[0]?.items[0]?.status).toBe("owner-unknown");
  });

  it("rejects other workspaces, unknown item IDs, duplicates and non-synthetic input", () => {
    const input = fixture();
    expect(() => run({ ...input, receipts: [{ ...baseReceipt, projectId: "other" }] })).toThrow("S122_SCOPE_OR_CHECKLIST_MISMATCH");
    expect(() => run({ ...input, receipts: [{ ...baseReceipt, itemId: "unknown" }] })).toThrow("S122_SCOPE_OR_CHECKLIST_MISMATCH");
    expect(() => run({ ...input, receipts: [baseReceipt, baseReceipt] })).toThrow("S122_INVALID_CHECKLIST");
    expect(() => run({ ...input, requirements: [baseItem, baseItem] })).toThrow("S122_INVALID_CHECKLIST");
    expect(ClosingChecklistCandidateInput.safeParse({ ...input, syntheticOnly: false }).success).toBe(false);
  });
});
