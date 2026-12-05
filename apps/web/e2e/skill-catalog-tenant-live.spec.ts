import { expect, test } from "@playwright/test";
import { wave2Runtime, workSkillMeta } from "@repo/contracts";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { SESSION_TOKEN_STORAGE_KEY } from "../lib/api-client";
import { loginAsDevRole } from "./dev-mode-login";

test.skip(process.env.STUDIO_LOCAL_DEV_MODE !== "1", "Requires the isolated dev-mode tenant.");

test("the Work Skill catalog displays all 83 imported versions from the test tenant", async ({ page }, testInfo) => {
  const api = process.env.STUDIO_API_BASE_URL;
  if (!api) throw new Error("STUDIO_API_BASE_URL is required");
  const packRoot = pathToFileURL(resolve(__dirname, "../../../skills/starter-packs") + sep);
  const packIds = (await readdir(packRoot)).filter(name => name.startsWith("work-") && name !== "work-discovery-execution");
  expect(packIds).toHaveLength(8);
  const versions = new Map<string, string>();
  const checkedImports: Array<{ packId: string; packVersion: string; digest: string }> = [];
  await loginAsDevRole(page, "admin");
  const token = await page.evaluate(key => localStorage.getItem(key), SESSION_TOKEN_STORAGE_KEY);
  expect(token).toBeTruthy();
  const headers = { Authorization: `Bearer ${token}` };
  const importOperation = wave2Runtime.operations.importSkillStarterPack;
  for (const packId of packIds.sort()) {
    const directory = new URL(packId + "/", packRoot);
    const latest = (await readdir(directory))
      .filter(name => /^\d+\.\d+\.\d+\.json$/.test(name))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).at(-1);
    if (!latest) throw new Error("Missing candidate pack " + packId);
    const pack = JSON.parse(await readFile(new URL(latest, directory), "utf8")) as {
      packVersion: string;
      packDigest: string;
      skills: Array<{ semanticVersion: string; manifest: { work: { stableId: string } } }>;
    };
    const response = await page.request.post(api + importOperation.path, {
      headers, data: { packId, packVersion: pack.packVersion, idempotencyKey: "work-browser:" + packId },
    });
    expect(response.status(), packId).toBe(201);
    const result = importOperation.out.parse(await response.json());
    expect(result.packDigest).toBe(pack.packDigest);
    checkedImports.push({ packId, packVersion: pack.packVersion, digest: pack.packDigest });
    for (const skill of pack.skills) versions.set(skill.manifest.work.stableId, skill.semanticVersion);
  }
  expect(versions.size).toBe(83);

  const catalog = workSkillMeta.operations.listWorkSkillCatalog;
  const currentVersions = new Map<string, string>();
  let cursor: string | null = null;
  do {
    const response = await page.request.get(api + catalog.path, { headers, params: cursor ? { cursor } : {} });
    expect(response.ok()).toBe(true);
    const next = catalog.out.parse(await response.json());
    for (const item of next.items) {
      expect(currentVersions.has(item.stableId), item.stableId).toBe(false);
      currentVersions.set(item.stableId, item.currentVersionLabel);
    }
    cursor = next.nextCursor;
  } while (cursor);
  expect([...currentVersions].sort()).toEqual([...versions].sort());

  await page.goto("/skill?screen=work-catalog");
  await expect(page.getByTestId("work-catalog-screen")).toBeVisible();
  const cards = page.getByTestId(/^work-catalog-row-S\d{3}$/);
  await expect(cards.first()).toBeVisible();
  while (await cards.count() < versions.size) {
    const before = await cards.count();
    await page.getByTestId("work-catalog-load-more").click();
    await expect.poll(() => cards.count()).toBeGreaterThan(before);
  }
  const listed = await cards.evaluateAll(rows => rows.map(row => row.getAttribute("data-testid")?.slice(-4)).sort());
  expect(listed).toEqual([...versions.keys()].sort());
  await page.getByTestId("work-catalog-row-S179").click();
  await expect(page.getByTestId("work-skill-versions")).toContainText(versions.get("S179")!);
  await writeFile(testInfo.outputPath("work-skills-browser.json"), JSON.stringify({
    packs: checkedImports,
    listed,
    versions: [...currentVersions].sort(),
  }, null, 2) + "\n");
});
