import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FinanceLedgerOutput, type FinanceLedgerInput } from "@repo/contracts/data-validation-finance";
import type { z } from "zod";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { AGENT_RUN_STORE, type AgentRunStore } from "../../src/application/agent-run/ports";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import { isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "../../src/application/skill/prepare-data-validation-finance-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";

const orgId = toOrgId("r105-ledger-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, userId: "member" };
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of [actor.userId, "outsider"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("runs imported immutable code on authorized frozen sources without modifying source bytes", async () => {
  const base = await app.getUrl();
  const principal = `admin:${orgId}`;
  const imported = await importWorkPack(base, principal, "work-data-validation", "0.3.0");
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const [skill] = await runs.readPinnedSkills(orgId, imported.versionIds);
  expect(skill && isExactFinanceLedgerCandidate(skill)).toBe(true);
  expect(skill?.package?.files).toBeDefined();
  const source = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = {
    store: app.get<ObjectStore>(OBJECT_STORE),
    repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY),
    ids: { next: () => randomUUID() },
  };
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title: "Synthetic finance reconciliation",
    parts: { original: Buffer.from(JSON.stringify(data)) },
  });
  const row = (key: string, amountMinorUnits: string | null) => ({ key: [key, "unit-01"], amountMinorUnits });
  const scope = { syntheticOnly: true, currency: "USD", period: "2026-09" };
  const pbc = { ...scope, dataset: "pbc", rows: [row("a", "12"), row("b", "7")] };
  const ledger = { ...scope, dataset: "ledger", rows: [row("a", "10"), row("c", "5")] };
  const pbcFile = await upload(pbc);
  const ledgerFile = await upload(ledger);
  const ref = (file: Awaited<ReturnType<typeof upload>>) => ({ versionId: file.versionId, sha256: file.contentHash });
  const request = { compatibility: "S158-finance-reconciliation-v1", projectId, pbc: ref(pbcFile), ledger: ref(ledgerFile) };
  const prepare = (input: unknown, user = actor) => prepareFinanceLedgerTrial(source, user, JSON.stringify(input));
  const prepared = await prepare(request);
  expect(prepared).not.toBeNull();
  const execute = async (input: z.infer<typeof FinanceLedgerInput>) => {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const result = await executeScript({
      timeoutMs: 5000,
      script: [
        "const path = require('node:path');",
        "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "console.log(JSON.stringify(reconcile(input)));",
      ].join("\n"),
      inputFiles: skill!.package!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    return FinanceLedgerOutput.parse(JSON.parse(result.stdout));
  };
  const output = await execute(prepared!);
  expect(output).toMatchObject({
    reconciliationStatus: "fail", gate: "block", snapshots: { pbc: 2, ledger: 2 },
    bridge: { pbcTotal: "19", pbcOnly: "7", ledgerOnly: "5", pairedDifference: "2", bridgedLedger: "15", ledgerTotal: "15" },
    counts: [
      { reason: "missing-pbc", count: 1 }, { reason: "missing-ledger", count: 1 }, { reason: "amount-mismatch", count: 1 },
      { reason: "missing-amount", count: 0 }, { reason: "duplicate-key", count: 0 },
    ],
  });
  expect(await prepare(request)).toEqual(prepared);
  const denied = {
    outsider: await prepare(request, { ...actor, userId: "outsider" }),
    digest: await prepare({ ...request, ledger: { ...request.ledger, sha256: "0".repeat(64) } }),
    swap: await prepare({ ...request, pbc: request.ledger, ledger: request.pbc }),
  };
  expect(denied).toEqual({ outsider: null, digest: null, swap: null });

  const ambiguousFile = await upload({ ...pbc, rows: [row("a", "12"), row("a", "12"), row("b", null)] }, pbcFile.artifactId);
  expect(await prepare(request)).toBeNull();
  const ambiguousInput = await prepare({ ...request, pbc: ref(ambiguousFile) });
  expect(ambiguousInput).not.toBeNull();
  const ambiguous = await execute(ambiguousInput!);
  expect(ambiguous).toMatchObject({
    reconciliationStatus: "unverifiable", bridge: null,
    samples: [expect.objectContaining({ reason: "duplicate-key" }), expect.objectContaining({ reason: "missing-amount" }), expect.objectContaining({ reason: "missing-pbc" })],
  });

  const exactPbc = await upload({ ...pbc, rows: [row("a", "999999999999999999")] });
  const exactLedger = await upload({ ...ledger, rows: [row("a", "999999999999999999")] });
  const exactInput = await prepare({ ...request, pbc: ref(exactPbc), ledger: ref(exactLedger) });
  expect(exactInput).not.toBeNull();
  const exact = await execute(exactInput!);
  expect(exact).toMatchObject({
    reconciliationStatus: "pass", gate: "block",
    bridge: { pbcTotal: "999999999999999999", ledgerTotal: "999999999999999999" },
  });
  if (process.env.WORK_STACK_R105_FINANCE_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R105_FINANCE_EVIDENCE, JSON.stringify({ output, denied, ambiguous, exact }, null, 2) + "\n");
  }
}, 90_000);
