import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { DashboardDesignInput, DashboardDesignOutput } from "@repo/contracts/dashboard-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-dashboard-design";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/plan.cjs");
ok(method);

type Input = ReturnType<typeof DashboardDesignInput.parse>;
const metric = (versionId: string) => ({
  coordinate: { metricId: "weekly-cases", version: versionId === "v1" ? "1.0.0" : "2.0.0" }, versionId, sha256: "a".repeat(64), unit: "cases", grain: "week" as const,
});
const widget = (widgetId: string, version: string): Input["widgets"][number] => ({
  widgetId, title: "Weekly case count", view: "trend", displayGrain: "week", expectedUnit: "cases",
  metric: metric(version), maxAgeMinutes: 120,
});
const input = (widgets: Input["widgets"]): Input => ({
  syntheticOnly: true, scope: "project", intent: "Review weekly volume and freshness", widgets,
});

const invoke = (raw: unknown) => {
  const input = DashboardDesignInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'dashboard-plan.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["dashboard-plan.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = DashboardDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S163_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S163_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("keeps both widgets and exact metric provenance when they share one reviewed design version", async () => {
  const widgets = [widget("overview", "v1"), { ...widget("summary", "v1"), view: "snapshot" as const }];
  const output = await run("ready", input(widgets));
  equal(output.reviewStatus, "ready-for-review");
  equal(output.requiresHumanReview, true);
  deepStrictEqual(output.widgets, widgets.map(item => ({ ...item, requiredAccess: "project-read", blockers: [] })));
});

test("keeps missing source, unit, grain and freshness distinct", async () => {
  const output = await run("blockers", input([
    { ...widget("absent", "v1"), metric: null, maxAgeMinutes: null },
    { ...widget("mismatch", "v1"), displayGrain: "day", expectedUnit: "dollars" },
  ]));
  equal(output.reviewStatus, "needs-resolution");
  deepStrictEqual(output.widgets.map(item => item.blockers), [
    ["missing-metric-definition", "missing-freshness-policy"], ["grain-mismatch", "unit-mismatch"],
  ]);
  equal(output.widgets[0]?.metric, null);
});

test("flag conflicting versions or inconsistent digests for the same definition", async () => {
  for (const second of [
    widget("second", "v2"),
    { ...widget("second", "v1"), metric: { ...metric("v1"), sha256: "b".repeat(64) } },
  ]) {
    const output = await run("mixed-version", input([widget("first", "v1"), second]));
    equal(output.reviewStatus, "needs-resolution");
    deepStrictEqual(output.widgets.map(item => item.blockers), [["mixed-metric-versions"], ["mixed-metric-versions"]]);
  }
});

test("rejects duplicate widget IDs before creating an artifact", async () => {
  const result = await invoke(input([widget("duplicate", "v1"), widget("duplicate", "v1")]));
  equal(result.exitCode, 1);
  match(result.stderr, /S163_DUPLICATE_WIDGET/);
  deepStrictEqual(result.files, []);
});

test("rejects nondraft scope, invalid freshness and caller-claimed access", () => {
  const valid = input([widget("only", "v1")]);
  for (const candidate of [
    { ...valid, syntheticOnly: false }, { ...valid, scope: "org" },
    { ...valid, widgets: [{ ...valid.widgets[0], maxAgeMinutes: 0 }] },
    { ...valid, widgets: [{ ...valid.widgets[0], grantedAccess: true }] },
    { ...valid, widgets: [{ ...valid.widgets[0], metric: { ...metric("v1"), sha256: "invalid" } }] },
  ]) equal(DashboardDesignInput.safeParse(candidate).success, false);
});
