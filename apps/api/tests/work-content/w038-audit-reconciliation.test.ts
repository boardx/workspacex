import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { BoundReconciliationInput, BoundReconciliationOutput } from "@repo/contracts/audit-checks-candidate";
import { matchesAuditReconciliation } from "../../src/application/skill/verify-audit-reconciliation";

const require = createRequire(import.meta.url);
const { check } = require("../../../../skills/work-audit-checks-source-candidate/reconciliation/scripts/check.cjs") as { check: (input: unknown) => unknown };
const source = (id: string) => ({ artifactId: id, versionId: `${id}-version`, sha256: "a".repeat(64) });
const row = (key: string, minorUnits: number | null, side: string) => ({ key, minorUnits, evidenceRef: `${side}-${key}` });
const input = BoundReconciliationInput.parse({
  syntheticOnly: true, currency: "USD", sources: { projectId: "project", ledger: source("ledger"), statement: source("statement") },
  ledger: [row("unknown", null, "ledger"), row("only-ledger", 0, "ledger"), row("diff", -4, "ledger"), row("zero", 0, "ledger")],
  statement: [row("zero", 0, "statement"), row("only-statement", 0, "statement"), row("diff", -6, "statement"), row("unknown", 0, "statement")],
});
const output = BoundReconciliationOutput.parse(check(input));

it("matches the exact installed method across signed, missing, null and explicit-zero evidence", () => {
  expect(output.rows).toMatchObject([
    { key: "diff", status: "mismatch", deltaMinorUnits: 2 },
    { key: "only-ledger", status: "missing-statement", deltaMinorUnits: null },
    { key: "only-statement", status: "missing-ledger", deltaMinorUnits: null },
    { key: "unknown", status: "unknown", deltaMinorUnits: null },
    { key: "zero", status: "matched", deltaMinorUnits: 0 },
  ]);
  expect(matchesAuditReconciliation(input, output)).toBe(true);
});

it("rejects a plausible substituted delta, missing row, wrong evidence and currency", () => {
  const [first, ...rest] = output.rows;
  if (!first) throw new Error("missing fixture row");
  const changes = [
    { ...output, rows: [{ ...first, status: "matched", deltaMinorUnits: 0 }, ...rest] },
    { ...output, rows: [{ ...first, ledgerEvidence: "other-anchor" }, ...rest] },
    { ...output, rows: rest },
    { ...output, currency: "CNY" },
  ];
  for (const draft of changes) {
    expect(matchesAuditReconciliation(input, BoundReconciliationOutput.parse(draft))).toBe(false);
  }
});

it("rejects duplicate source keys rather than selecting a candidate arbitrarily", () => {
  expect(matchesAuditReconciliation({ ...input, ledger: [...input.ledger, input.ledger[0]!] }, output)).toBe(false);
});
