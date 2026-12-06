import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { SESSION_TOKEN_STORAGE_KEY } from "../lib/api-client";
import { SESSION_STORAGE_KEY } from "../components/session/session-provider";

test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  },
});

async function mockThreeDAuth(page: Page) {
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
}

test("design dialog, Sand3D prompt variants and local multi-format export", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const designWrites: string[] = [];
  const modelErrors: string[] = [];
  let listAvailable = true;
  await mockThreeDAuth(page);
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

for (const serverAvailable of [true, false]) {
  test(`dialogue imports a dataset mesh and exports two Forma alternatives via ${serverAvailable ? "the API" : "the browser after upstream failure"}`, async ({ page }) => {
    test.setTimeout(150_000);
    await mockThreeDAuth(page);
    await page.route("**/pm-designs", (route) => route.fulfill({ json: { items: [] } }));
    const requests: Array<{ turns: Array<{ text: string }>; scene: Array<{ id: string }> }> = [];
    await page.route("**/pm-designs/3d-conversation", async (route) => {
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) {
        await route.fulfill({ json: { kind: "question", message: "现有双孔底板上的壳体需要多宽？" } });
        return;
      }
      expect(requests[1]?.turns).toHaveLength(3);
      expect(requests[1]?.turns.at(-1)?.text).toContain("40");
      expect(requests[1]?.scene).toEqual(expect.arrayContaining([expect.objectContaining({ id: "sand3d-bracket" })]));
      await route.fulfill({ json: { kind: "plan", message: "设计两种壁厚的壳体。", plan: {
        prompt: "为双孔底板设计一个宽 40 mm 的传感器壳体。", search: "mounting bracket", referenceLength: null,
        variants: [2, 3].map((wall) => ({ title: `壁厚 ${wall}`, why: "比较两种壁厚", placement: "atop",
          replacePartId: null, recipe: { shape: "housing", width: 40, depth: 28, height: 20, hole: 8, wall } })),
      } } });
    });
    const usda = `#usda 1.0
  (
      metersPerUnit = 1
      upAxis = "Z"
  )
  def Xform "assembly"
  {
      def Mesh "plate"
      {
          int[] faceVertexCounts = [3, 3, 3, 3]
          int[] faceVertexIndices = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]
          point3f[] points = [(0,0,0), (0.05,0,0), (0,0.05,0), (0,0,0.05)]
      }
  }`;
    const assetId = "objaverse:test";
    const dataset = "sand3d-objaverse";
    const retrieved = { dataset, row: 33, assetId, title: "Dataset bracket",
      attribution: "Fixture mesh", sourceLicense: "CC-BY-4.0", datasetUrl: "https://huggingface.co/datasets/Sandflow/sand3d-objaverse" };
    const unavailable = { status: 503, json: { reasonCode: "DEPENDENCY_UNAVAILABLE" } };
    await page.route("**/pm-designs/3d-search", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ query: "mounting bracket" });
      await route.fulfill(serverAvailable ? { json: { results: [retrieved] } } : unavailable);
    });
    await page.route("**/pm-designs/3d-asset", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ dataset, row: 33, assetId });
      await route.fulfill(serverAvailable ? { json: { usda } } : unavailable);
    });

    const publicRequests: string[] = [];
    if (!serverAvailable) {
      const headers = { "access-control-allow-origin": "*" };
      const publicRow = { row_idx: 33, row: {
        asset_id: assetId, attribution: '"Dataset bracket" by Fixture',
        license_status: "ok", license: "CC-BY-4.0", source_license: "CC-BY-4.0",
        usda_path: "usda/0/objaverse-test.usda", usda_bytes: Buffer.byteLength(usda),
        usda_sha256: createHash("sha256").update(usda).digest("hex"),
      } };
      await page.route("https://datasets-server.huggingface.co/**", async (route) => {
        const url = new URL(route.request().url());
        expect(route.request().headers()).not.toHaveProperty("authorization");
        if (url.searchParams.get("dataset") !== "Sandflow/sand3d-objaverse") {
          await route.fulfill({ headers, json: { rows: [] } });
          return;
        }
        publicRequests.push(url.pathname);
        expect(url.pathname === "/search" ? url.searchParams.get("query") : url.searchParams.get("offset"))
          .toBe(url.pathname === "/search" ? "mounting bracket" : "33");
        await route.fulfill({ headers, json: { rows: [publicRow] } });
      });
      await page.route("https://huggingface.co/datasets/Sandflow/sand3d-objaverse/resolve/main/usda/0/objaverse-test.usda", async (route) => {
        publicRequests.push("download");
        await route.fulfill({ headers, body: usda });
      });
    }
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/pm-designs")) writes.push(request.url());
    });

    await page.goto("/studio/design-workbench");
    await page.getByTestId("workbench-new").click();
    await page.getByTestId("project-dialog-template").click();
    await page.getByRole("menuitemradio", { name: /3D/ }).click();
    await page.getByTestId("project-dialog-open-3d").click();
    await page.getByTestId("add-sand3d").click();
    await page.getByTestId("three-d-chat-input").fill("请给底板做壳体");
    await page.getByTestId("three-d-chat-send").click();
    await expect(page.getByTestId("three-d-turn-assistant")).toContainText("现有双孔底板");
    await page.getByTestId("three-d-chat-input").fill("宽 40 mm，需要顶孔");
    await page.getByTestId("three-d-chat-send").click();
    await expect(page.getByTestId("three-d-plan")).toContainText("宽 40 mm");
    await expect(page.getByTestId("three-d-dataset-result")).toContainText("Dataset bracket");
    await page.getByTestId("three-d-build-plan").click();
    await expect(page.getByTestId("build-status")).toContainText("2 套不同几何", { timeout: 30_000 });
    const files: Buffer[] = [];
    for (const version of [1, 2]) {
      await page.getByTestId(`prototype-version-${version}`).click();
      const pending = page.waitForEvent("download");
      await page.getByTestId("export-menu").click();
      await page.getByTestId("export-glb").click();
      const data = await readFile(await (await pending).path());
      const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
      expect(gltf.meshes).toHaveLength(3);
      expect(gltf.nodes.some((node: { name?: string }) => node.name === "Dataset bracket")).toBe(true);
      expect(gltf.nodes.find((node: { name?: string }) => node.name === `Forma · 壁厚 ${version + 1}`).extras.dimensionsMm.wall).toBe(version + 1);
      files.push(data.subarray(28 + data.readUInt32LE(12)));
    }
    expect(files[0]?.equals(files[1]!)).toBe(false);
    expect(publicRequests).toEqual(serverAvailable ? [] : ["/search", "/rows", "download"]);
    expect(writes).toEqual([]);
  });
}

test("the 100 metre spacecraft prompt generates scalable Forma geometry without Sand3D", async ({ page }) => {
  test.setTimeout(120_000);
  await mockThreeDAuth(page);
  await page.route("**/pm-designs", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/pm-designs/3d-conversation", async (route) => {
    const { turns } = route.request().postDataJSON();
    if (turns.length === 1) {
      await route.fulfill({ json: { kind: "question", message: "尺寸和用途是什么？" } });
      return;
    }
    expect(turns.at(-1).text).toBe("100 米的长宽高，从地球发到火星");
    await route.fulfill({ json: { kind: "plan", message: "火星运输飞船概念", plan: {
      prompt: "长宽高均为 100 米", search: "spacecraft", referenceLength: null, scaleDenominator: 100,
      variants: ["explorer", "transport"].map((profile) => ({
        title: profile, why: "对比船体轮廓", placement: "beside", replacePartId: null,
        recipe: { shape: "spacecraft", width: 1000, depth: 1000, height: 1000, hole: 0, wall: 0.5, profile },
      })),
    } } });
  });
  await page.route("**/pm-designs/3d-search", (route) => route.fulfill({ json: { results: [] } }));
  const assetImports: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/3d-asset")) assetImports.push(request.url()); });

  await page.goto("/studio/design-workbench");
  await page.getByTestId("workbench-new").click();
  await page.getByTestId("project-dialog-template").click();
  await page.getByRole("menuitemradio", { name: "3D 原型" }).click();
  await page.getByTestId("project-dialog-name").fill("火星飞船");
  await page.getByTestId("project-dialog-open-3d").click();
  const input = page.getByTestId("three-d-chat-input");
  await input.fill("宇宙飞船");
  await page.getByTestId("three-d-chat-send").click();
  await expect(page.getByTestId("three-d-turn-assistant")).toContainText("尺寸和用途");
  await input.fill("100 米的长宽高，从地球发到火星");
  await page.getByTestId("three-d-chat-send").click();
  await expect(page.getByTestId("three-d-model-scale")).toContainText("1:100");
  await expect(page.getByTestId("three-d-reference-notice")).toContainText("未找到参考素材");
  await page.getByTestId("three-d-build-plan").click();
  await expect(page.getByTestId("build-status")).toContainText("2 套不同几何", { timeout: 30_000 });
  const glbs: Buffer[] = [];
  for (const [index, profile] of ["explorer", "transport"].entries()) {
    await page.getByTestId(`prototype-version-${index + 1}`).click();
    const pending = page.waitForEvent("download");
    await page.getByTestId("export-menu").click();
    await page.getByTestId("export-glb").click();
    const glb = await readFile(await (await pending).path());
    const jsonLength = glb.readUInt32LE(12);
    const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
    expect(gltf.meshes.length).toBeGreaterThan(0);
    expect(gltf.nodes.find((node: { name?: string }) => node.name === `Forma · ${profile}`).extras.dimensionsMm)
      .toMatchObject({ shape: "spacecraft", width: 1000, height: 1000, depth: 1000, profile, scaleDenominator: 100 });
    glbs.push(glb.subarray(28 + jsonLength));
  }
  expect(glbs[0]?.equals(glbs[1]!)).toBe(false);
  expect(assetImports).toEqual([]);
});
