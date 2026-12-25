import { expect, test } from "@playwright/test";
import { operations } from "@repo/contracts/ai-catalog-admin";
import { aiCatalogAdminZhCN as labels } from "../lib/i18n/namespaces/ai-catalog-admin";

// Use one dual-role account so the active route alone determines the data and actions.
test("platform and organization Agent and Skill management share the same catalog interactions", async ({ page, baseURL }, info) => {
  test.setTimeout(300_000);
  expect(new URL(baseURL!).hostname).toBe("localhost");
  const orgId = "org-demo";
  const organizationList = operations.orgList.path.replace(":orgId", orgId);
  await page.addInitScript((orgId) => {
    document.cookie = "workspacex-locale=zh-CN; Path=/";
    localStorage.setItem("wsx.sessionToken", "fixture-session");
    localStorage.setItem("wsx.session", JSON.stringify({
      version: 1, userId: "catalog-admin", orgs: [orgId], currentOrgId: orgId, expiresAt: "2099-01-01T00:00:00Z",
    }));
  }, orgId);

  const unexpected: string[] = [];
  await page.route(url => url.pathname.startsWith("/api/") || url.origin === "http://localhost:3200", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api(?=\/)/, "");
    if (path === "/platform/access") return route.fulfill({ json: {
      platformOperator: true, platformSuperuser: true, platformAdmin: false,
    } });
    if (path === "/identity/me") return route.fulfill({ json: {
      org: { id: orgId, name: "示例组织", kind: "organization", team: null, modelPolicy: "any", avatarUrl: null },
      orgRole: "admin", teamId: null, projectRole: null, groupId: null, displayName: "管理员", avatarUrl: null,
    } });
    if (path.includes("ai-catalog")) {
      const screen = new URL(request.frame().url()).pathname;
      const platform = screen.startsWith("/platform-admin/");
      if (request.method() === "GET" && platform && path === operations.reviews.path)
        return route.fulfill({ json: { entries: [] } });
      const kind = url.searchParams.get("kind");
      if (request.method() === "GET" && path === (platform ? operations.listPlatform.path : organizationList)
          && screen.endsWith(`/${kind}`)) {
        const entry = {
          orgId: platform ? null : orgId, scope: platform ? "public" : "organization", kind, entityType: kind,
          avatarUrl: null, authoredByMe: true, enabled: true,
        };
        return route.fulfill({ json: {
          entries: [
            { ...entry, id: "brief", name: `${platform ? "平台" : "组织"}简报`, description: "整理项目进展与风险", published: true, versionId: "v1" },
            { ...entry, id: "notes", name: "会议纪要", description: "提取讨论结论与待办", published: false, versionId: null },
          ],
          nextCursor: null,
        } });
      }
      unexpected.push(`${screen} requested ${request.method()} ${path}${url.search}`);
    }
    return route.fulfill({ status: 404, json: { error: "fixture_unavailable" } });
  });

  const check = expect.configure({ timeout: 30_000 });
  let desktopListWidth: number | undefined;
  for (const kind of ["agent", "skill"]) {
    for (const platform of [true, false]) {
      const scope = platform ? "platform-admin" : "org-admin";
      const prefix = `${platform ? "platform" : "org-author"}-${kind}`;
      const title = labels[kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle"];
      const tabs = page.getByRole("group", { name: title, exact: true });
      const catalog = page.getByTestId(`${prefix}-catalog`);
      const list = catalog.getByTestId(`${prefix}-list`);
      const detail = catalog.getByTestId(`${prefix}-detail`);
      const search = catalog.getByRole("searchbox");
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(`/${scope}/${kind}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await check(detail.getByRole("heading")).toHaveText(platform ? "平台简报" : "组织简报");
      const destination = platform ? "org" : "platform";
      const counterpart = `/${destination}-admin/${kind}`;
      const rail = page.getByTestId("shell-rail");
      const current = rail.getByTestId(platform ? "rail-platform-admin" : "rail-admin");
      const switcher = rail.getByTestId(platform ? "rail-admin" : "rail-platform-admin");
      await check(current).toHaveAttribute("aria-current", "page");
      await expect(current).toHaveAttribute("href", `/${scope}`);
      await check(switcher).toHaveAttribute("href", counterpart);
      await expect(page.getByTestId(/^admin-scope-/)).toHaveCount(0);
      const nav = page.getByTestId("shell-left-panel").getByTestId("admin-nav");
      await expect(nav.locator('a[aria-current="page"]')).toHaveAttribute("href", `/${scope}/${kind}`);
      await expect(list.getByRole("button")).toHaveCount(2);
      await detail.getByRole("button", { name: labels["aiCatalog.next"] }).click();
      await expect(detail.getByRole("heading")).toHaveText("会议纪要");
      await expect(detail).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(detail).toBeHidden();
      await expect(list.getByRole("button").last()).toBeFocused();
      await page.keyboard.press("Enter");
      await detail.getByRole("button", { name: labels["aiCatalog.previous"] }).click();
      await expect(detail.getByRole("heading")).toHaveText(platform ? "平台简报" : "组织简报");
      await expect(detail).toBeFocused();
      await page.keyboard.press("/");
      await expect(search).toBeFocused();
      await catalog.getByTestId(`${prefix}-status`).selectOption({ label: labels["aiCatalog.draft"] });
      await expect(list.getByRole("button")).toHaveCount(1);
      await catalog.getByRole("button", { name: labels["aiCatalog.clearFilters"] }).click();
      await expect(list.getByRole("button")).toHaveCount(2);
      await expect(tabs.getByRole("button", { name: labels["aiCatalog.reviews"], exact: true })).toHaveCount(platform ? 1 : 0);
      await expect(detail.getByRole("button", { name: labels["aiCatalog.disable"], exact: true })).toHaveCount(platform ? 1 : 0);
      const target = detail.getByRole("combobox", { name: labels["aiCatalog.target"] });
      if (platform && kind === "agent") {
        await expect(detail.getByRole("combobox")).toHaveCount(0);
        await detail.getByRole("button", { name: labels["aiCatalog.publish"], exact: true }).click();
        const dialog = page.getByTestId("ai-catalog-publish-confirmation");
        const audience = dialog.getByRole("combobox", { name: labels["aiCatalog.publicationAudience"] });
        await expect(audience).toHaveValue("all");
        await expect(audience.locator('option[value="organizations"]')).toHaveCount(1);
        await dialog.getByRole("button", { name: labels["aiCatalog.cancel"] }).click();
        await expect(dialog).toBeHidden();
      } else {
        await expect(target).toHaveValue(platform ? "all" : "internal");
        await expect(target.locator('option[value="organizations"]')).toHaveCount(platform ? 1 : 0);
      }

      const rows = (await list.boundingBox())!;
      expect(rows.x + rows.width).toBeLessThanOrEqual((await detail.boundingBox())!.x);
      expect((await search.boundingBox())!.y).toBeLessThan(rows.y);
      desktopListWidth ??= rows.width;
      expect(Math.abs(rows.width - desktopListWidth)).toBeLessThan(2);
      await page.screenshot({ path: info.outputPath(`${prefix}.png`) });

      for (const action of ["aiCatalog.import", "aiCatalog.new"] as const) {
        const trigger = catalog.getByRole("button", { name: labels[action], exact: true });
        await trigger.click();
        const editor = page.getByTestId("ai-catalog-editor");
        await expect(editor.getByLabel(labels["aiCatalog.name"], { exact: true })).toBeVisible();
        await expect(editor.locator('input[type="file"]')).toHaveCount(action === "aiCatalog.import" ? 1 : 0);
        await editor.getByRole("button", { name: labels["aiCatalog.cancel"] }).click();
        await expect(editor).toBeHidden();
        await expect(trigger).toBeFocused();
      }

      await page.setViewportSize({ width: 1024, height: 768 });
      await expect(detail).toBeHidden();
      await expect(nav).toBeVisible();
      await expect(list).toBeVisible();
      expect((await list.boundingBox())!.width).toBeGreaterThan(500);
      await list.getByRole("button").first().click();
      await expect(detail).toBeFocused();
      await expect(list).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(list.getByRole("button").first()).toBeFocused();

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(detail).toBeHidden();
      const menu = page.getByTestId("admin-mobile-menu");
      await menu.click();
      const drawer = page.getByRole("dialog");
      await expect(drawer.getByTestId("admin-nav")).toBeVisible();
      await expect(drawer.getByTestId(`admin-scope-${destination}`)).toHaveAttribute("href", counterpart);
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
      await search.fill("待办 会议");
      await expect(list.getByRole("button")).toHaveCount(1);
      await search.press("ArrowDown");
      await expect(list.getByRole("button")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(detail.getByRole("heading")).toHaveText("会议纪要");
      expect(await catalog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath(`${prefix}-mobile.png`) });
      await expect(detail).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(detail).toBeHidden();
      await expect(list.getByRole("button")).toBeFocused();
      await catalog.getByRole("button", { name: labels["aiCatalog.clearFilters"] }).click();
      await expect(search).toHaveValue("");
      await expect(list.getByRole("button")).toHaveCount(2);
      await tabs.getByRole("button", { name: labels["aiCatalog.myDrafts"], exact: true }).click();
      await check(page).toHaveURL(/[?&]screen=drafts(?:&|$)/);
      await expect(list.getByRole("button")).toHaveCount(1);
      await expect(list).toContainText("会议纪要");
    }
  }
  expect(unexpected).toEqual([]);
});
