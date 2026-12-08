import { expect, test } from "@playwright/test";
import { DESIGN_PROJECTS } from "../scripts/lib/design-loop-fixtures.mjs";

const url = "/preview/feedback-design-loop?scene=workbench&state=default";
const projects = [
  { ...DESIGN_PROJECTS[0], id: "recent", name: "Zeta", updatedAt: "2026-12-04T14:00:00Z", tags: ["研发"], prototype: [] },
  { ...DESIGN_PROJECTS[2], id: "older", name: "Alpha", updatedAt: "2026-11-28T10:00:00Z", tags: ["客户"], pushed: true },
];

test("shows a real project cover, recent ordering and local view controls", async ({ page }, testInfo) => {
  await page.route((url) => new URL(url).pathname.endsWith("/pm-designs"), async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q")?.toLowerCase() ?? "";
    await route.fulfill({ json: { items: projects.filter((item) => item.name.toLowerCase().includes(query)) } });
  });
  await page.goto(url);

  const cards = page.locator('[data-testid^="project-card-"]');
  await expect(cards.first()).toHaveAttribute("data-testid", "project-card-recent");
  await expect(page.getByTestId("workbench-cover-recent")).toContainText("尚无原型预览");
  await expect(page.getByTestId("workbench-cover-older").getByTestId("design-variant-canvas")).toBeVisible();
  const screenshot = testInfo.outputPath("design-workbench-home.png");
  await page.screenshot({ path: screenshot, animations: "disabled" });
  await testInfo.attach("Design workbench with project preview", { path: screenshot, contentType: "image/png" });
  await page.getByTestId("workbench-sort").click();
  await page.getByRole("menuitemradio", { name: "按名称排序" }).click();
  await expect(cards.first()).toHaveAttribute("data-testid", "project-card-older");
  await page.getByTestId("workbench-view-list").click();
  await expect(page.getByTestId("workbench-grid")).toHaveAttribute("data-layout", "list");
  await expect(page.getByTestId("workbench-cover-older")).toHaveCount(0);
  await page.getByTestId("workbench-status-filter").click();
  await page.getByRole("menuitemradio", { name: "已推送", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByTestId("workbench-count")).toContainText("1 项");
  await page.getByTestId("workbench-category-filter").click();
  await page.getByRole("menuitemradio", { name: "草图", exact: true }).click();
  await expect(page.getByTestId("empty-filtered")).toBeVisible();
  await page.getByTestId("workbench-clear-filters").click();
  await expect(cards).toHaveCount(2);
  await page.getByTestId("workbench-search").fill("zz-not-found");
  await page.getByTestId("workbench-search").press("Enter");
  await expect(page.getByTestId("empty-filtered")).toBeVisible();
  await page.getByTestId("empty-clear-filter").click();
  await expect(cards).toHaveCount(2);
});

test("preserves projects after a failed search and ignores an older request", async ({ page }) => {
  let fail = true;
  let releaseSlow = () => {};
  const slowSearch = new Promise<void>((resolve) => { releaseSlow = resolve; });
  await page.route((url) => new URL(url).pathname.endsWith("/pm-designs"), async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    if (q === "slow") {
      await slowSearch;
      await route.fulfill({ json: { items: [projects[0]] } }).catch(() => {});
    } else if (q === "Alpha" && fail) {
      await route.fulfill({ status: 503, json: { reasonCode: "DEPENDENCY_UNAVAILABLE" } });
    } else {
      await route.fulfill({ json: { items: q === "Alpha" ? [projects[1]] : projects } });
    }
  });
  await page.goto(url);
  const input = page.getByTestId("workbench-search");
  const cards = page.locator('[data-testid^="project-card-"]');
  await expect(cards).toHaveCount(2);
  const slowRequest = page.waitForRequest((request) => new URL(request.url()).searchParams.get("q") === "slow");
  await input.fill("slow");
  await input.press("Enter");
  await slowRequest;
  await input.fill("Alpha");
  await input.press("Enter");
  await expect(page.getByTestId("workbench-refresh-error")).toBeVisible();
  await expect(cards).toHaveCount(2);
  fail = false;
  await page.getByTestId("workbench-retry-refresh").click();
  await expect(cards.first()).toHaveAttribute("data-testid", "project-card-older");
  await expect(cards).toHaveCount(1);
  releaseSlow();
  await expect(page.getByTestId("workbench-refresh-error")).toHaveCount(0);
  await expect(cards.first()).toHaveAttribute("data-testid", "project-card-older");
});

test("bounds initial cards, remembers the view and keeps deletion keyboard-safe", async ({ page }) => {
  const forty = Array.from({ length: 40 }, (_, i) => ({ ...projects[0], id: `item-${i}`, name: `Design ${i}` }));
  await page.route((url) => new URL(url).pathname.endsWith("/pm-designs"), (route) => route.fulfill({ json: { items: forty } }));
  await page.goto(url);
  const cards = page.locator('[data-testid^="project-card-"]');
  await expect(cards).toHaveCount(18);
  await expect(page.getByTestId("workbench-count")).toContainText("40 项");
  await page.getByTestId("workbench-load-more").click();
  await expect(cards).toHaveCount(36);

  const menu = page.getByTestId("project-more-item-0");
  await menu.click();
  await page.getByTestId("project-delete-item-0").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.getByTestId("workbench-delete-cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await page.getByTestId("workbench-view-list").click();
  await page.reload();
  await expect(page.getByTestId("workbench-grid")).toHaveAttribute("data-layout", "list");
  await expect(cards).toHaveCount(18);
});

test("reorders an edited design using the server's updated order", async ({ page }) => {
  let edited = false;
  const renamed = { ...projects[1], name: "Latest design", updatedAt: "2026-12-05T14:00:00Z" };
  await page.route((url) => new URL(url).pathname.endsWith("/pm-designs"), (route) =>
    route.fulfill({ json: { items: edited ? [renamed, projects[0]] : projects } }));
  await page.route((url) => new URL(url).pathname.endsWith("/pm-designs/older"), (route) => {
    edited = true;
    return route.fulfill({ json: { project: renamed } });
  });
  await page.goto(url);
  const cards = page.locator('[data-testid^="project-card-"]');
  await expect(cards.first()).toHaveAttribute("data-testid", "project-card-recent");
  await page.getByTestId("project-more-older").click();
  await page.getByTestId("project-edit-older").click();
  await page.getByTestId("project-dialog-name").fill(renamed.name);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(cards.first()).toContainText(renamed.name);
});
