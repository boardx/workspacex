import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { SESSION_TOKEN_STORAGE_KEY } from "../lib/api-client";
import { SESSION_STORAGE_KEY } from "../components/session/session-provider";

test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  },
});

test("design dialog, Sand3D prompt variants and local multi-format export", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const designWrites: string[] = [];
  const modelErrors: string[] = [];
  let listAvailable = true;
  await page.addInitScript(({ tokenKey, sessionKey }) => {
    localStorage.setItem(tokenKey, "fixture");
    localStorage.setItem(sessionKey, JSON.stringify({
      version: 1, userId: "user-e2e", orgs: ["org-e2e"], currentOrgId: "org-e2e", expiresAt: "2099-01-01T00:00:00.000Z",
    }));
  }, { tokenKey: SESSION_TOKEN_STORAGE_KEY, sessionKey: SESSION_STORAGE_KEY });
  await page.route("**/identity/me**", (route) => route.fulfill({
    json: {
      org: { id: "org-e2e", name: "E2E", kind: "organization", team: null, modelPolicy: "any" },
      orgRole: "lead", teamId: null, projectRole: null, groupId: null, displayName: "E2E User", avatarUrl: null,
    },
  }));
  await page.route("**/pm-designs**", async (route) => {
    if (route.request().method() !== "GET") {
      designWrites.push(route.request().url());
      await route.fulfill({ status: 501, json: {} });
      return;
    }
    await route.fulfill(listAvailable
      ? { json: { items: [] } }
      : { status: 503, json: { message: "Design service offline" } });
  });
  page.on("pageerror", (error) => modelErrors.push(error.message));

  await page.goto("/studio/design-workbench");
  await page.getByTestId("workbench-new").click();
  const category = page.getByTestId("project-dialog-template");
  await expect(page.getByTestId("intake-ask")).toBeVisible();
  await category.click();
  await page.getByRole("menuitemradio", { name: /3D/ }).click();
  await expect(page.getByTestId("intake-ask")).toHaveCount(0);
  await category.click();
  const options = page.getByRole("menuitemradio");
  await expect(options).toHaveCount(4);
  await options.first().click();
  await expect(page.getByTestId("intake-ask")).toBeVisible();
  await category.click();
  await page.getByRole("menuitemradio", { name: /3D/ }).click();
  const name = "Sensor bracket & housing";
  await page.getByTestId("project-dialog-name").fill(name);
  await page.getByTestId("project-dialog-open-3d").click();
  await expect(page).toHaveURL(/\/studio\/design-workbench\/local-3d#/);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByTestId("add-sand3d").click();
  await expect(page.getByTestId("show-base")).toBeChecked();
  await page.getByTestId("forma-tools").click();
  await page.getByTestId("shell-hole").fill("14");
  await page.getByTestId("generate-forma").click();
  await expect(page.getByTestId("build-status")).toContainText("网格闭合");
  await expect(page.getByTestId("show-shell")).toBeChecked();
  await page.getByTestId("view-explode").click();
  await page.getByTestId("placement-x").fill("8");

  const downloaded = page.waitForEvent("download");
  await page.getByTestId("export-menu").click();
  await page.getByTestId("export-glb").click();
  const glb = await readFile(await (await downloaded).path());
  expect(glb.subarray(0, 4).toString()).toBe("glTF");
  expect(glb.readUInt32LE(4)).toBe(2);
  expect(glb.readUInt32LE(8)).toBe(glb.length);
  const contents = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()) as {
    meshes: unknown[];
    nodes: Array<{ name?: string; matrix?: number[]; extras?: { dimensionsMm?: { diameter: number } } }>;
  };
  expect(contents.meshes).toHaveLength(2);
  expect(contents.nodes.some((node) => node.name === "Sand3D 双孔底板")).toBe(true);
  const shell = contents.nodes.find((node) => node.name === "Forma 带孔壳体");
  expect(shell?.extras?.dimensionsMm?.diameter).toBe(14);
  expect(shell?.matrix?.[12]).toBeCloseTo(0.008, 6);
  expect(shell?.matrix?.[13]).toBeCloseTo(0.006, 6);

  await page.getByTestId("sand3d-prompt").fill("不存在火星海豚");
  await expect(page.getByTestId("sand3d-no-match")).toBeVisible();
  await expect(page.getByTestId("generate-variants")).toBeDisabled();
  await page.getByTestId("sand3d-prompt").fill("车子，长 120 mm 的运输原型");
  await expect(page.getByTestId("sand3d-result-pickup")).toBeVisible();
  await expect(page.getByTestId("sand3d-result-hovercar")).toBeVisible();
  await expect(page.getByTestId("sand3d-result-A6")).toHaveCount(0);
  await page.getByTestId("generate-variants").click();
  await expect(page.getByTestId("prototype-version-1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("prototype-version-2")).toBeVisible();
  await expect(page.getByTestId("prototype-version-3")).toBeVisible();
  await expect(page.getByTestId("show-pickup")).toBeChecked();
  await expect(page.getByTestId("show-base")).toBeChecked();
  await expect(page.getByTestId("show-shell")).toBeChecked();
  await page.getByTestId("prototype-version-3").click();
  await expect(page.getByTestId("show-hovercar")).toBeChecked();
  await expect(page.getByTestId("show-pickup")).toHaveCount(0);
  await page.getByTestId("prototype-version-2").click();
  await expect(page.getByTestId("prototype-version-2")).toHaveAttribute("aria-pressed", "true");
  const viewport = page.getByTestId("assembly-viewport");
  const lightBackground = await viewport.evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.locator("html").evaluate((element) => element.classList.add("dark"));
  await expect.poll(() => viewport.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(lightBackground);
  await page.locator("html").evaluate((element) => element.classList.remove("dark"));
  await expect(viewport.locator("canvas")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("3d-workbench.png") });
  for (const format of ["glb", "obj", "stl"] as const) {
    const pending = page.waitForEvent("download");
    await page.getByTestId("export-menu").click();
    await page.getByTestId(`export-${format}`).click();
    const asset = await pending;
    expect(asset.suggestedFilename()).toBe(`${name}-V2.${format}`);
    const bytes = await readFile(await asset.path());
    if (format === "glb") {
      expect(bytes.subarray(0, 4).toString()).toBe("glTF");
      const content = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) as {
        nodes: Array<{ name?: string; matrix?: number[]; extras?: { source?: string } }>;
      };
      const pickup = content.nodes.find((node) => node.name === "皮卡车");
      expect(pickup?.extras?.source).toBe("Sand3D");
      expect(pickup?.matrix?.[2]).not.toBe(0);
    } else if (format === "obj") {
      expect(bytes.toString("utf8")).toContain("sbastuff");
      expect(bytes.toString("utf8")).toMatch(/^v /m);
    } else {
      expect(bytes.readUInt32LE(80)).toBeGreaterThan(224);
      expect(bytes.length).toBe(84 + bytes.readUInt32LE(80) * 50);
    }
  }

  listAvailable = false;
  await page.getByTestId("design-home").click();
  await expect(page.getByTestId("dep-failed")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("workbench-new").click();
  await page.getByTestId("project-dialog-open-3d").click();
  await expect(page).toHaveURL(/\/studio\/design-workbench\/local-3d#/);
  await expect(page.getByTestId("add-sand3d")).toBeEnabled();
  expect(designWrites).toEqual([]);
  expect(modelErrors).toEqual([]);
});
