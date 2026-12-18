import { expect, test, type Page } from "@playwright/test";
import { adminNavForScope } from "../lib/admin-nav-metadata";

async function session(page: Page, platformOperator: boolean) {
  const orgId = "directory-org";
  await page.addInitScript((orgId) => {
    localStorage.setItem("wsx.sessionToken", "fixture-session");
    localStorage.setItem("wsx.session", JSON.stringify({
      version: 1, userId: "directory-admin", orgs: [orgId], currentOrgId: orgId, expiresAt: "2099-01-01T00:00:00Z",
    }));
  }, orgId);
  await page.route(url => url.pathname.startsWith("/api/") || url.origin === "http://localhost:3200", async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api(?=\/)/, "");
    if (path === "/identity/me") return route.fulfill({ json: {
      org: { id: orgId, name: "示例组织", kind: "organization", team: null, modelPolicy: "any", avatarUrl: null },
      orgRole: "admin", teamId: null, projectRole: null, groupId: null, displayName: "管理员", avatarUrl: null,
    } });
    if (path === "/platform/access") return route.fulfill({ json: {
      platformOperator, platformSuperuser: platformOperator, platformAdmin: false,
    } });
    if (path === "/feedback/drafts/count") return route.fulfill({ json: { count: 0 } });
    if (path.includes("ai-catalog")) return route.fulfill({ json: { entries: [], nextCursor: null } });
    return route.fulfill({ status: 404, json: { error: "fixture_unavailable" } });
  });
}

test.beforeEach(({ baseURL }) => {
  expect(new URL(baseURL!).hostname).toBe("localhost");
});

test("the module directory mirrors the persistent menu across management scopes", async ({ page }, info) => {
  test.setTimeout(300_000);
  await session(page, true);
  const check = expect.configure({ timeout: 30_000 });
  const desktop = { width: 1440, height: 960 };
  const directory = page.getByTestId("management-directory");
  const nav = page.getByTestId("admin-nav");
  await page.setViewportSize(desktop);
  await page.goto("/platform-admin", { waitUntil: "domcontentloaded", timeout: 120_000 });

  for (const scope of ["platform", "org"] as const) {
    const root = `/${scope}-admin`;
    const other = scope === "platform" ? "org" : "platform";
    const modules = adminNavForScope(scope).flatMap(group => group.items);
    const links = directory.locator("a[data-module-key]");
    await check(page).toHaveURL(url => url.pathname === root);
    await check(nav).toBeVisible();
    await check(links).toHaveCount(modules.length);
    const hrefs = await nav.locator("a[href]").evaluateAll(nodes => nodes.map(node => node.getAttribute("href")).sort());
    expect(hrefs).toEqual(modules.map(item => item.href).sort());
    for (const item of modules) {
      await expect(directory.locator(`a[data-module-key="${item.key}"]`)).toHaveAttribute("href", item.href);
    }
    const rail = (await nav.boundingBox())!;
    expect(rail.x + rail.width).toBeLessThanOrEqual((await directory.boundingBox())!.x);
    await page.screenshot({ path: info.outputPath(`${scope}-desktop.png`) });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(nav).toBeHidden();
    expect(await directory.evaluate(node => node.scrollWidth <= node.clientWidth + 1 &&
      document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${scope}-mobile.png`) });
    const menu = page.getByTestId("admin-mobile-menu");
    await menu.click();
    await expect(page.getByRole("dialog").getByTestId("admin-nav")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();

    await page.setViewportSize(desktop);
    await directory.locator(`a[data-module-key][href="${root}/agent"]`).click();
    await check(page).toHaveURL(url => url.pathname === `${root}/agent`);
    const switcher = page.getByTestId(`admin-scope-${other}`);
    await check(switcher).toHaveAttribute("href", `/${other}-admin/agent`);
    await page.getByTestId("management-all-modules").click();
    await check(directory).toBeVisible();
    await check(page).toHaveURL(url => url.pathname === root);
    await check(switcher).toHaveAttribute("href", `/${other}-admin`);
    await switcher.click();
  }
  await check(page).toHaveURL(url => url.pathname === "/platform-admin");
});

test("an organization-only administrator cannot browse the platform directory", async ({ page }) => {
  test.setTimeout(150_000);
  await session(page, false);
  await page.goto("/platform-admin", { waitUntil: "domcontentloaded", timeout: 120_000 });
  await expect(page.getByTestId("management-directory-denied")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("management-directory")).toHaveCount(0);
  await expect(page.getByTestId("admin-nav")).toHaveCount(0);
});
