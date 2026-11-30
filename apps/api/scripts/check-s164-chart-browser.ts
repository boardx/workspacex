/**
 * Real Chromium rendering against an exact local S164 worker result, with an
 * intercepted readback fixture. This does not run the app/PG authorization stack.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { executeScript } from "../../skill-sandbox/src/execute-script";
import { dashboardVisualizationTrialScript, prepareDashboardVisualizationTrial, readDashboardVisualizationDraft } from "../src/application/skill/prepare-dashboard-visualization-trial";
import { computeContentHash, versionContentHash } from "../src/domain/artifact/content-hash";
import { toOrgId } from "../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";

async function main() {
  const evidence = process.argv[2];
  if (!evidence) throw new Error("Usage: check-s164-chart-browser.ts <evidence-directory> [chromium]");
  const executablePath = process.argv[3] ?? "/usr/bin/chromium";
  const webRoot = fileURLToPath(new URL("../../web/", import.meta.url));
  const archive = verifySkillStarterPack(JSON.parse(await readFile(new URL(
    "../../../skills/starter-packs/data-workflows/1.1.0.json", import.meta.url,
  ), "utf8")), { packId: "data-workflows", packVersion: "1.1.0" });
  const skill = archive.skills.find(item => item.stableName === "data-visualization");
  assert.ok(skill);
  assert.equal(skill.semanticVersion, "1.1.0");
  const contentDigest = skillContentDigest(skill);
  assert.equal(contentDigest, "642b82f625bf638b599c25cb4ec9766794e15fd10d078a62b54be077fc23b59f");

  const dataset = { datasetId: "fixture-aggregate", timeWindow: { from: "2026-10-01", to: "2026-10-03" },
    timezone: "Asia/Shanghai", unit: "units", metric: "number", rows: [
      { x: "2026-10-01", y: "18.00", series: "Synthetic" },
      { x: "2026-10-02", y: null, series: "Synthetic" },
      { x: "2026-10-03", y: "0", series: "Synthetic" },
    ] };
  const keys = new Set<string>();
  JSON.stringify(dataset, (key, value) => { if (key) keys.add(key); return value; });
  const sha256 = createHash("sha256").update(JSON.stringify(dataset, [...keys].sort())).digest("hex");
  const bytes = Buffer.from(JSON.stringify({
    syntheticOnly: true, question: "Synthetic chart trial", intent: "trend", audience: "dashboard", mode: "spec",
    locale: "en-US", dataset: { ...dataset, sha256 },
  }));
  const metadata = { artifactId: "synthetic-chart-source", versionId: "chart-v1",
    contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length };
  const input = { compatibility: "S164-project-visualization-v1", versionId: metadata.versionId, sha256: metadata.contentHash };
  const actor = { orgId: toOrgId("s164-browser-fixture"), userId: "fixture-member" };
  const prepared = await prepareDashboardVisualizationTrial({ resolveProject: async () => "synthetic-project" }, {
    readCurrentBytes: async (orgId, userId, projectId, locator) => {
      assert.deepEqual([orgId, userId, projectId, locator], [
        actor.orgId, actor.userId, "synthetic-project", { versionId: metadata.versionId, expectedSha256: metadata.contentHash },
      ]);
      return { bytes, metadata };
    },
  }, actor, input);
  assert.ok(prepared);
  const worker = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: dashboardVisualizationTrialScript(prepared), timeoutMs: 5000,
  });
  assert.equal(worker.exitCode, 0, worker.stderr);
  const artifact = readDashboardVisualizationDraft(prepared, worker.files);
  assert.ok(artifact && artifact.draft.status === "partial");

  const require = createRequire(resolve(webRoot, "package.json"));
  const fromVitest = createRequire(require.resolve("vitest/package.json"));
  const fromVite = createRequire(fromVitest.resolve("vite/package.json"));
  const { build } = fromVite("esbuild");
  const bundle = await build({
    absWorkingDir: webRoot,
    stdin: {
      contents: `import { createRoot } from "react-dom/client";
import { DashboardTrialPreview } from "./components/asset-governance/dashboard-trial-preview";
const root = createRoot(document.getElementById("root"));
fetch("/skill-trial-runs/fixture").then(async response => {
  if (!response.ok) { root.render(<p role="status">Readback unavailable</p>); return; }
  const { trialRun } = await response.json();
  root.render(<><DashboardTrialPreview input={trialRun.input} output={trialRun.output} />
    <pre data-testid="fallback">{trialRun.output}</pre></>);
});`,
      sourcefile: "s164-browser-fixture.tsx", resolveDir: webRoot, loader: "tsx",
    },
    bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
  });

  await mkdir(evidence, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    let canRead = true;
    let reads = 0;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.hostname !== "s164.fixture.invalid") return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: [
        '<!doctype html><meta charset="utf-8"><style>body{font:14px sans-serif;margin:24px;max-width:900px}',
        '.h-60{height:240px}.w-full{width:100%}td,th{padding:4px 16px}pre{white-space:pre-wrap}</style>',
        '<div id="root"></div><script src="/preview.js"></script>',
      ].join("") });
      if (url.pathname === "/preview.js") return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
      if (url.pathname === "/skill-trial-runs/fixture") {
        reads++;
        return canRead ? route.fulfill({ json: { trialRun: { input: JSON.stringify(input), output: JSON.stringify(artifact) } } }) :
          route.fulfill({ status: 404 });
      }
      return route.abort();
    });
    try {
      await page.goto("http://s164.fixture.invalid");
      await page.getByRole("img").locator("svg").waitFor();
      await page.getByText("查看图表数据", { exact: true }).click();
      assert.equal(await page.getByRole("cell", { name: "18.00", exact: true }).isVisible(), true);
      assert.equal(await page.getByRole("cell", { name: "缺失", exact: true }).isVisible(), true);
      assert.equal(await page.getByRole("cell", { name: "0", exact: true }).isVisible(), true);
      assert.match(await page.getByTestId("fallback").textContent() ?? "", /synthetic-chart-source/);
      await page.screenshot({ path: resolve(evidence, "s164-chart.png") });

      await page.reload();
      await page.getByRole("img").locator("svg").waitFor();
      const browserVersion = browser.version();
      canRead = false;
      await page.reload();
      await page.getByRole("status").getByText("Readback unavailable").waitFor();
      assert.equal(await page.getByTestId("dashboard-trial-preview").count(), 0);
      assert.deepEqual(errors, []);
      assert.equal(reads, 3);
      await writeFile(resolve(evidence, "s164-chart-browser.json"), JSON.stringify({
        source: "intercepted readback fixture, local restricted worker",
        browserVersion, workerExit: worker.exitCode, semanticVersion: skill.semanticVersion, contentDigest,
        chartVisible: true, reloadVisible: true, deniedReadHidesChart: true, readCount: reads,
        values: ["18.00", null, "0"], browserErrors: errors,
      }, null, 2) + "\n");
    } finally {
      await context.tracing.stop({ path: resolve(evidence, "s164-chart-trace.zip") });
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
