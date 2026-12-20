import { expect, test } from "@playwright/test";

test.use({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });

test("editable interview names and the topic stay separate across suggestions and tag editing", async ({
  page,
}, info) => {
  test.setTimeout(100_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const topic = "采购申请为什么会退回？哪些材料需要反复补交？";
  const original = "采购审批 · 第一轮";
  const names = ["采购审批退回原因", "采购材料补交与复审", "采购审批中的等待与返工"];
  const requests: unknown[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("wsx.sessionToken", "e2e-token");
    localStorage.setItem(
      "wsx.session",
      JSON.stringify({
        version: 1,
        userId: "user-e2e",
        orgs: ["org-e2e"],
        currentOrgId: "org-e2e",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    );
  });
  await page.route("**/identity/me**", (route) =>
    route.fulfill({
      json: {
        org: { id: "org-e2e", name: "E2E", kind: "organization", team: null, modelPolicy: "any" },
        orgRole: "lead",
        teamId: null,
        projectRole: null,
        groupId: null,
        displayName: "E2E User",
        avatarUrl: null,
      },
    }),
  );
  await page.route("**/interviews/digital", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 503, json: { reasonCode: "DEPENDENCY_UNAVAILABLE" } })
      : route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/interviews/digital/name-suggestions", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { names } });
  });
  const by = (id: string) => page.getByTestId(id);
  await page.goto("/itv?create=1");
  await expect(by("goal")).toBeFocused({ timeout: 30_000 });
  await by("goal").fill(topic);
  await expect(by("itv-create-name")).toHaveValue("采购申请为什么会退回");
  await by("itv-create-name").fill(original);
  await by("open-tags").click();
  await by("itv-create-tag-input").fill("采购决策");
  await by("done-tags").click();
  await expect(by("open-tags")).toContainText("采购决策");
  expect(requests).toHaveLength(0);
  await by("ai-name").click();
  await expect(by("name-option-0")).toBeFocused();
  expect(requests).toEqual([{ topic, projectId: null, locale: "zh-CN" }]);
  await expect(by("itv-create-name")).toHaveValue(original);
  await page.screenshot({ path: info.outputPath("candidates.png") });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(by("itv-create-name")).toHaveValue(names[1]!);
  await by("undo-name").click();
  await expect(by("itv-create-name")).toHaveValue(original);
  await by("goal").fill(topic + "谁能决定退回？");
  await expect(by("itv-create-name")).toHaveValue(original);
  const dialog = by("itv-create-dialog");
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [768, 1024],
    [390, 844],
    [320, 640],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole("heading", { name: "新建访谈" }).click();
    await dialog.evaluate((el) => (el.scrollTop = 0));
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width >= 1280)
      for (const mode of ["sim", "real"]) {
        await expect(by("to-" + mode + "-people")).toBeInViewport({ ratio: 1 });
      }
    await dialog.screenshot({ path: info.outputPath("create-" + width + ".png") });
    await by("ai-name").click();
    await expect(by("name-option-0")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(by("ai-name")).toBeFocused();
    await expect(by("itv-create-name")).toHaveValue(original);
  }
  await by("to-real-people").click();
  await expect(dialog.getByRole("alert")).toContainText("服务暂时不可用");
  await expect(by("itv-create-name")).toHaveValue(original);
  await expect(by("to-real-people")).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("wsx.guestWorkspace.interviews.v1"))).toBeNull();
});

test("a guest can name an interview locally without disclosing the topic to the model", async ({ page }) => {
  let calls = 0;
  await page.route("**/interviews/digital/name-suggestions", (route) => {
    calls++;
    return route.abort();
  });
  await page.goto("/itv?guest=1&create=1");
  await page.getByTestId("goal").fill("采购流程复盘");
  await page.getByTestId("ai-name").click();
  await expect(page.getByText(/登录后可用 AI/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("itv-create-name")).toHaveValue("采购流程复盘");
  expect(calls).toBe(0);
});
