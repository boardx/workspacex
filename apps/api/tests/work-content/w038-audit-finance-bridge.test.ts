import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { FinanceLedgerInput, FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import { matchesAuditFinanceBridge } from "../../src/application/skill/verify-audit-finance-bridge";

const require = createRequire(import.meta.url);
const { reconcile } = require("../../../../skills/work-data-validation-finance/data-validation/scripts/reconcile.cjs") as { reconcile: (input: unknown) => unknown };
const source = (name: string) => ({ artifactId: name, versionId: `${name}-v1`, sha256: "a".repeat(64) });
const row = (key: string, amountMinorUnits: string | null) => ({ key: [key, "group"], amountMinorUnits });
const prepare = (pbc: ReturnType<typeof row>[], ledger: ReturnType<typeof row>[]) => FinanceLedgerInput.parse({
  profile: "finance-ledger", scope: "pbc-ledger-reconciliation", currency: "USD", period: "2026-01",
  sources: { projectId: "synthetic", pbc: source("pbc"), ledger: source("ledger") }, pbc, ledger,
});
const result = (input: ReturnType<typeof prepare>) => FinanceLedgerOutput.parse(reconcile(input));

it("recalculates all bridge components, including signed amounts above Number integer precision", () => {
  const input = prepare([row("both", "9007199254740993"), row("only-pbc", "-22")],
    [row("both", "9007199254740992"), row("only-ledger", "30")]);
  const draft = result(input);
  expect(draft).toMatchObject({
    reconciliationStatus: "fail", gate: "block",
    bridge: { pbcTotal: "9007199254740971", pbcOnly: "-22", ledgerOnly: "30", pairedDifference: "1",
      bridgedLedger: "9007199254741022", ledgerTotal: "9007199254741022" },
  });
  expect(matchesAuditFinanceBridge(input, draft)).toBe(true);
  const forged = FinanceLedgerOutput.parse({ ...draft, bridge: { ...draft.bridge, pbcOnly: "-21", bridgedLedger: "9007199254741021" } });
  expect(matchesAuditFinanceBridge(input, forged)).toBe(false);
  expect(matchesAuditFinanceBridge(input, { ...draft, reconciliationStatus: "pass" })).toBe(false);
});

it("distinguishes missing zero-count rows from paired explicit zero amounts", () => {
  const input = prepare([row("pbc-zero", "0")], [row("ledger-zero", "0")]);
  const draft = result(input);
  expect(draft.reconciliationStatus).toBe("fail");
  expect(matchesAuditFinanceBridge(input, draft)).toBe(true);
  const paired = prepare([row("zero", "0")], [row("zero", "0")]);
  expect(result(paired).reconciliationStatus).toBe("pass");
  expect(matchesAuditFinanceBridge(paired, draft)).toBe(false);
});

it("requires no computable bridge when an exact source contains duplicates or missing amounts", () => {
  const rows = [row("key", "12")];
  for (const invalid of [[...rows, ...rows], [row("key", null)]]) {
    const input = prepare(invalid, rows);
    const draft = result(input);
    expect(draft).toMatchObject({ bridge: null, reconciliationStatus: "unverifiable", gate: "block" });
    expect(matchesAuditFinanceBridge(input, draft)).toBe(true);
    expect(matchesAuditFinanceBridge(input, result(prepare(rows, rows)))).toBe(false);
  }
});
