import { expect, test, type Page } from "@playwright/test";
import { adminNavForScope } from "../lib/admin-nav-metadata";

async function session(page: Page, platformOperator: boolean) {
  const orgId = "directory-org";
  await page.addInitScript((orgId) => {
    document.cookie = "workspacex-locale=zh-CN; Path=/";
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
  const rail = page.getByTestId("shell-rail");
  const entry = (scope: "org" | "platform") => rail.getByTestId(scope === "org" ? "rail-admin" : "rail-platform-admin");
  const panel = page.getByTestId("shell-left-panel");
  const nav = panel.getByTestId("admin-nav");
  const main = page.getByTestId("shell-main");
  const directory = main.getByTestId("management-directory");
  await page.setViewportSize(desktop);
  await page.goto("/platform-admin", { waitUntil: "domcontentloaded", timeout: 120_000 });

  for (const scope of ["platform", "org"] as const) {
    const root = `/${scope}-admin`;
    const other = scope === "platform" ? "org" : "platform";
    const groups = adminNavForScope(scope);
    const modules = groups.flatMap(group => group.items);
    const links = directory.locator("a[data-module-key]");
    const switcher = entry(other);
    await check(page).toHaveURL(url => url.pathname === root);
    await check(entry(scope)).toHaveAttribute("aria-current", "page");
    await expect(entry(scope)).toHaveAttribute("href", root);
    await check(switcher).toHaveAttribute("href", `/${other}-admin`);
    await expect(switcher).not.toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId(/^admin-scope-/)).toHaveCount(0);
    await check(nav).toBeVisible();
    await expect(nav.getByTestId("admin-nav-title")).toBeInViewport({ ratio: 0.9 });
    for (const group of groups) {
      await expect(nav.getByText(group.group, { exact: true })).toBeVisible();
    }
    await check(links).toHaveCount(modules.length);
    const hrefs = await nav.locator("a[href]").evaluateAll(nodes => nodes.map(node => node.getAttribute("href")).sort());
    expect(hrefs).toEqual(modules.map(item => item.href).sort());
    for (const item of modules) {
      await expect(directory.locator(`a[data-module-key="${item.key}"]`)).toHaveAttribute("href", item.href);
    }
    const workspace = (await rail.boundingBox())!;
    const sidebar = (await panel.boundingBox())!;
    const content = (await main.boundingBox())!;
    expect(workspace.x).toBeLessThanOrEqual(1);
    expect(Math.abs(workspace.width - 76)).toBeLessThanOrEqual(6);
    expect(Math.abs(sidebar.width - 272)).toBeLessThanOrEqual(12);
    expect(workspace.x + workspace.width).toBeLessThanOrEqual(sidebar.x + 1);
    expect(sidebar.x + sidebar.width).toBeLessThanOrEqual(content.x + 1);
    expect(content.x + content.width).toBeLessThanOrEqual(desktop.width + 1);
    await page.screenshot({ path: info.outputPath(`${scope}-desktop.png`) });

    await page.getByTestId("shell-left-collapse").click();
    await expect(panel).toBeHidden();
    await expect(entry(scope)).toBeVisible();
    await expect(switcher).toBeVisible();
    await expect.poll(async () => (await main.boundingBox())!.width).toBeGreaterThan(content.width + 200);
    await page.getByTestId("shell-left-expand").click();
    await expect(nav).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(rail).toBeHidden();
    await expect(nav).toBeHidden();
    expect(await directory.evaluate(node => node.scrollWidth <= node.clientWidth + 1 &&
      document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${scope}-mobile.png`) });
    const menu = page.getByTestId("admin-mobile-menu");
    await menu.click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByTestId("admin-nav")).toBeVisible();
    await expect(drawer.getByTestId(`admin-scope-${other}`)).toHaveAttribute("href", `/${other}-admin`);
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();

    await page.setViewportSize(desktop);
    await directory.locator(`a[data-module-key][href="${root}/agent"]`).click();
    await check(page).toHaveURL(url => url.pathname === `${root}/agent`);
    await check(nav.locator('a[aria-current="page"]')).toHaveAttribute("href", `${root}/agent`);
    await check(entry(scope)).toHaveAttribute("href", root);
    await check(switcher).toHaveAttribute("href", `/${other}-admin/agent`);
    await page.getByTestId("management-all-modules").click();
    await check(directory).toBeVisible();
    await check(page).toHaveURL(url => url.pathname === root);
    if (scope === "org") {
      // A module without a peer in the other scope falls back to its directory.
      await nav.locator('a[href="/org-admin/profile"]').click();
      await check(page).toHaveURL(url => url.pathname === "/org-admin/profile");
      await check(nav.locator('a[aria-current="page"]')).toHaveAttribute("href", "/org-admin/profile");
    }
    await check(switcher).toHaveAttribute("href", `/${other}-admin`);
    await switcher.click();
  }
  await check(page).toHaveURL(url => url.pathname === "/platform-admin");
});

test("short screens reveal the active organization link and hide unauthorized platform navigation", async ({ page }) => {
  test.setTimeout(150_000);
  await session(page, false);
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/org-admin", { waitUntil: "domcontentloaded", timeout: 120_000 });
  const rail = page.getByTestId("shell-rail");
  const current = rail.getByTestId("rail-admin");
  await expect(current).toHaveAttribute("aria-current", "page", { timeout: 30_000 });
  await expect(current).toBeInViewport({ ratio: 0.95 });
  await expect(rail.getByTestId("rail-platform-admin")).toHaveCount(0);
  await page.goto("/platform-admin", { waitUntil: "domcontentloaded", timeout: 120_000 });
  await expect(page.getByTestId("management-directory-denied")).toBeVisible({ timeout: 30_000 });
  await expect(current).toHaveAttribute("href", "/org-admin");
  await expect(rail.getByTestId("rail-platform-admin")).toHaveCount(0);
  await expect(page.getByTestId("management-directory")).toHaveCount(0);
  await expect(page.getByTestId("admin-nav")).toHaveCount(0);
});
