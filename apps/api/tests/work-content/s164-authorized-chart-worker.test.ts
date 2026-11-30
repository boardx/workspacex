import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { dashboardVisualizationTrialScript, prepareDashboardVisualizationTrial, readDashboardVisualizationDraft } from "../../src/application/skill/prepare-dashboard-visualization-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic-s164"), userId: "member" };
const projectId = "fixture-chart-project";
function dataset() {
  const raw = { datasetId: "aggregate-snapshot", timeWindow: { from: "2026-10-01", to: "2026-10-05" },
    timezone: "Asia/Shanghai", unit: "units", metric: "number", rows: [
      { x: "2026-10-03", y: "0", series: "fixture" },
      { x: "2026-10-02", y: null, series: "fixture" },
      { x: "2026-10-01", y: "18.00", series: "fixture" },
    ] };
  const keys = new Set<string>();
  JSON.stringify(raw, (key, value) => { if (key) keys.add(key); return value; });
  const sha256 = createHash("sha256").update(JSON.stringify(raw, [...keys].sort())).digest("hex");
  return { ...raw, sha256 };
}
const draftInput = { syntheticOnly: true, mode: "spec", intent: "trend", audience: "dashboard", question: "Fixture trend", locale: "en-US", dataset: dataset() };

function fixture(payload: unknown = draftInput) {
  const bytes = Buffer.from(JSON.stringify(payload));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const metadata = { artifactId: "aggregate-fixture", versionId: "fixture-version", contentHash: sha256, sizeBytes: bytes.length };
  const request = { compatibility: "S164-project-visualization-v1", versionId: metadata.versionId, sha256 };
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (...args) => {
    expect(args).toEqual([actor.orgId, actor.userId, projectId, { versionId: metadata.versionId, expectedSha256: sha256 }]);
    return { metadata, bytes };
  });
  const policy = { resolveProject: vi.fn().mockResolvedValue(projectId) };
  return { request, metadata, readCurrentBytes, policy, prepare: (raw: unknown = request) =>
    prepareDashboardVisualizationTrial(policy, { readCurrentBytes }, actor, raw) };
}

it("plots exact authorized source points in the restricted S164 archive worker and validates physical output", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/data-workflows/1.1.0.json", import.meta.url,
  ), "utf8")), { packId: "data-workflows", packVersion: "1.1.0" });
  const skill = pack.skills.find(item => item.stableName === "data-visualization");
  if (!skill) throw new Error("Missing chart Skill");
  expect(skill.semanticVersion).toBe("1.1.0");
  expect(skillContentDigest(skill)).toBe("642b82f625bf638b599c25cb4ec9766794e15fd10d078a62b54be077fc23b59f");

  const current = fixture();
  const input = await current.prepare();
  if (!input) throw new Error("Expected current chart fixture");
  const outcome = await executeScript({ script: dashboardVisualizationTrialScript(input), timeoutMs: 5000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })) });
  expect(outcome.exitCode, outcome.stderr).toBe(0);
  expect(readDashboardVisualizationDraft(input, outcome.files)).toMatchObject({
    source: { artifactId: current.metadata.artifactId, versionId: current.metadata.versionId, sha256: current.request.sha256 },
    draft: { status: "partial", charts: [{ dataTable: [{ y: "18.00" }, { y: null }, { y: "0" }],
      spec: { chartType: "line", missing: "gap" }, visualCheck: "not-performed" }] },
  });
  const file = outcome.files[0]!;
  const changed = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
  changed.draft.charts[0].dataTable[1].y = "0";
  expect(readDashboardVisualizationDraft(input, [{ ...file, contentBase64: Buffer.from(JSON.stringify(changed)).toString("base64") }])).toBeNull();
});

it("refuses caller scope, forged validation claims and stale source", async () => {
  const current = fixture();
  expect(await current.prepare({ ...current.request, projectId })).toBeNull();
  current.policy.resolveProject.mockResolvedValueOnce(null);
  expect(await current.prepare()).toBeNull();
  expect(current.readCurrentBytes).not.toHaveBeenCalled();
  current.readCurrentBytes.mockRejectedValueOnce(new Error("version is no longer current"));
  expect(await current.prepare()).toBeNull();
  expect(await fixture({ ...draftInput, validationGate: { gate: "pass" } }).prepare()).toBeNull();
});
