import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FinanceLedgerInput, FinanceLedgerOutput, FinanceLedgerSourceFile } from "../src/data-validation-finance";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-data-validation-finance/data-validation/scripts/reconcile.cjs";
const { reconcile } = require(script) as { reconcile: (input: unknown) => unknown };
const source = (name: string) => ({ artifactId: name, versionId: `${name}-version`, sha256: "a".repeat(64) });
const context = {
  profile: "finance-ledger",
  scope: "pbc-ledger-reconciliation",
  currency: "USD",
  period: "2026-09",
  sources: { projectId: "p", pbc: source("pbc"), ledger: source("ledger") },
};
const row = (part1: string, part2: string, amountMinorUnits: string | null) => ({ key: [part1, part2], amountMinorUnits });
const run = (pbc: unknown, ledger: unknown) =>
  FinanceLedgerOutput.parse(reconcile(FinanceLedgerInput.parse({ ...context, pbc, ledger })));

it("contains the tested code in the exact new starter-pack version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-data-validation/0.3.0.json", import.meta.url), "utf8"));
  expect(pack.skills[0].semanticVersion).toBe("3.0.0");
  const file = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/reconcile.cjs");
  expect(Buffer.from(file.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("does not collapse composite keys containing separators or confuse absent and zero rows", () => {
  const result = run([row("a|b", "c", "0")], [row("a", "b|c", "0")]);
  expect(result).toMatchObject({ reconciliationStatus: "fail", gate: "block", samples: [
    { key: ["a", "b|c"], reason: "missing-pbc", pbcMinorUnits: null, ledgerMinorUnits: "0" },
    { key: ["a|b", "c"], reason: "missing-ledger", pbcMinorUnits: "0", ledgerMinorUnits: null },
  ] });
});

it("counts every exception even when sample output is capped", () => {
  const result = run(Array.from({ length: 51 }, (_, i) => row(String(i), "scope", "2")), [row("other", "scope", "-5")]);
  expect(result.counts).toContainEqual({ reason: "missing-ledger", count: 51 });
  expect(result.samples).toHaveLength(50);
  expect(result.bridge).toMatchObject({ pbcTotal: "102", pbcOnly: "102", ledgerOnly: "-5", bridgedLedger: "-5", ledgerTotal: "-5" });
});

it("rejects fractional, unsafe numeric and noncanonical money before arithmetic", () => {
  const file = { syntheticOnly: true, dataset: "pbc", currency: "USD", period: "2026-09" };
  for (const value of ["1.05", 9007199254740992, "-0", "01", "+2"]) {
    expect(FinanceLedgerSourceFile.safeParse({ ...file, rows: [{ ...row("01", "scope", null), amountMinorUnits: value }] }).success).toBe(false);
  }
});
