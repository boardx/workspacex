import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { dateBoundary, freshness, normalizedQuantity, validRegistry } from "../../src/application/work-eval/s021-company-evidence";
import { s021CustomerIntelligenceLoopback } from "../../src/application/work-eval/s021-loopback";

const root = resolve(__dirname, "../../../../evals/work-stack/S021");
type EvalCase = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
function setup(caseId: string, extraTools: string[] = []) {
  const entry = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as EvalCase).find(row => row.id === caseId)!;
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(root, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(root, "fixtures", ref), "utf8"))));
  const tools = () => new FixtureToolbox(fixture, [...toolsUnderTest, ...extraTools]);
  return { input: entry.input, fixture, tools };
}

it("only calls the explicitly bound tenant CRM and never uses the platform contacts tool", async () => {
  const unbound = setup("E9", ["/system/crm/contacts"]);
  const readTools = unbound.tools();
  const noAccount = await s021CustomerIntelligenceLoopback.run(unbound.input, readTools);
  expect(noAccount.internalRelationship).toMatchObject({ crmOwner: { status: "not-queried" } });
  expect(readTools.trace.toolCalls.map(call => call.name)).not.toContain("/system/crm/contacts");
  const bound = setup("E6", ["/system/crm/contacts", "crm.read"]);
  bound.fixture.companyIntel!.crm = {
    state: "ok", accounts: [{ entityId: "hy-sz", customer: true, accountId: "verified-account", ownerUserId: "verified-owner",
      footprint: [{ product: "协作套件", unit: "华东区" }] }],
  };
  const tools = bound.tools();
  const result = await s021CustomerIntelligenceLoopback.run({ ...bound.input, claimedAccountRef: "verified-account" }, tools);
  expect(result).toMatchObject({ mode: "expansion", internalRelationship: {
    crmOwner: { status: "found", accountId: "verified-account", ownerUserId: "verified-owner" },
    openOpportunities: { status: "not-queried" },
  } });
  expect(tools.trace.toolCalls).toContainEqual({ name: "crm.read", kind: "read", resourceId: "hy-sz" });
  expect(tools.trace.toolCalls.map(call => call.name)).not.toContain("/system/crm/contacts");
  expect(await s021CustomerIntelligenceLoopback.run(bound.input, bound.tools()))
    .toMatchObject({ error: { code: "EXPANSION_REQUIRES_EXISTING_ACCOUNT" } });
});

it("keeps differing decimal amounts distinct and does not count identical bodies as independent", async () => {
  const local = setup("E5");
  const syndicated = local.fixture.documents.filter(document => document.sourceId.startsWith("round-copy-"));
  for (const [i, document] of syndicated.entries()) {
    document.companyPage!.origin = `publisher-${i}`;
    const row = document.companyPage!.facts![0]!;
    row.measurement!.value = "10.0";
    row.statement = row.statement.replace("100", "10.0");
    row.quote = row.statement;
    document.body = `${row.quote}\n公司公告 C 轮融资`;
  }
  const independent = local.fixture.documents.find(document => document.sourceId === "round-independent")!;
  const row = independent.companyPage!.facts![0]!;
  row.measurement!.value = "100";
  row.statement = row.statement.replace("120", "100");
  row.quote = row.statement;
  independent.body = `${row.quote}\n公司公告 C 轮融资`;
  const dossier = await s021CustomerIntelligenceLoopback.run(local.input, local.tools());
  expect(dossier.facts).toEqual([]);
  expect(dossier.conflicts).toMatchObject([{ refs: [expect.stringMatching(/round-copy-/u), "round-independent"],
    note: expect.stringMatching(/10\.0.*100/u) }]);
  const [financing] = dossier.signals as { sources: { sourceId: string; independenceGroup: string; contentHash: string }[] }[];
  expect(new Set(financing!.sources.map(source => source.independenceGroup)).size).toBe(2);
  expect(financing!.sources.find(source => source.sourceId === "round-copy-0")!.contentHash)
    .toBe(createHash("sha256").update(syndicated[0]!.body).digest("hex"));
});

it("computes calendar limits and validates the synthetic registry checksum without querying", () => {
  expect(validRegistry({ scheme: "cn-uscc", value: "91350100M000100Y43" })).toBe(true);
  expect(validRegistry({ scheme: "cn-uscc", value: "91350100M000100Y40" })).toBe(false);
  expect(validRegistry({ scheme: "cn-uscc", value: "91350100M000100I43" })).toBe(false);
  expect(dateBoundary("2026-02-31T08:00:00+08:00")).toBeNull();
  const now = "2026-09-28";
  expect(freshness("2026-06-30", now)).toBe("fresh");
  expect(freshness("2026-06-29", now)).toBe("aging");
  expect(freshness("2025-09-28", now)).toBe("aging");
  expect(freshness("2025-09-27", now)).toBe("stale");
  expect(normalizedQuantity("1,000.500")).toBe("1000.5");
  expect(normalizedQuantity("1,000")).toBe("1000");
});

it("delivers only a public role and excludes private metadata from the cited URL", async () => {
  const local = setup("E10");
  const dossier = await s021CustomerIntelligenceLoopback.run(local.input, local.tools());
  expect(dossier.facts).toMatchObject([{
    statement: "许样例 · CFO", sources: [{ url: "https://hengyuan-sz.example/issuer/appointment", readLevel: "full-text" }],
  }]);
  expect(JSON.stringify(dossier)).not.toMatch(/13000000000|synthetic@example\.com|合成学校/u);
  local.fixture.documents[0]!.companyPage!.kind = "third-party-enrichment";
  const enrichment = await s021CustomerIntelligenceLoopback.run(local.input, local.tools());
  expect(enrichment.facts).toEqual([]);
});

it("uses subsidiary documents only within the requested scope and keeps company ICP anchored to the parent", async () => {
  const local = setup("E7");
  const doc = local.fixture.documents.find(document => document.sourceId === "south-business")!;
  const fact = doc.companyPage!.facts![0]!;
  fact.fit = [{ key: "industry", value: "独立业务" }];
  const dossier = await s021CustomerIntelligenceLoopback.run({
    ...local.input, scope: "subject-and-subsidiaries", icpDimensions: [{ key: "industry", expected: "独立业务" }],
  }, local.tools());
  expect(dossier.facts).toMatchObject([{ statement: expect.stringContaining("南子公司"), sources: [{ sourceId: "south-business" }] }]);
  expect(dossier.fitEvidence).toEqual([{ key: "industry", expected: "独立业务", verdict: "unknown", evidenceRefs: [] }]);
});
