import { expect, test } from "@playwright/test";

// Real Next routes, controlled HTTP responses. Do not send mail or change roles.
test("operator and organization admin can narrow and reset their own rosters on narrow screens", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  expect(new URL(baseURL!).hostname).toBe("localhost");
  const orgId = "directory-org";
  const userId = "directory-admin";
  const createdAt = "2026-09-02T10:00:00Z";
  const accounts = Array.from({ length: 27 }, (_, index) => ({
    userId: index ? `person-${index}` : userId,
    displayName: index ? `Person ${index}` : "Administrator",
    email: `account${index}@example.test`,
    emailVerified: true, createdAt, platformAdmin: false, platformSuperuser: !index,
    memberships: [{ orgId, orgName: "Directory", orgRole: index ? "consultant" : "admin", teamId: null, joinedAt: createdAt }],
  }));
  await page.addInitScript(({ orgId, userId }) => {
    localStorage.setItem("wsx.sessionToken", "fixture-session");
    localStorage.setItem("wsx.session", JSON.stringify({
      version: 1, userId, orgs: [orgId], currentOrgId: orgId, expiresAt: "2099-01-01T00:00:00Z",
    }));
  }, { orgId, userId });
  const writes: string[] = [];
  await page.route(url => url.pathname.startsWith("/api/") || url.origin === "http://localhost:3200", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api(?=\/)/, "");
    if (path === "/platform/access") return route.fulfill({ json: {
      platformOperator: true, platformSuperuser: true, platformAdmin: false,
    } });
    if (path === "/identity/me") return route.fulfill({ json: {
      org: { id: orgId, name: "Directory", kind: "organization", team: null, modelPolicy: "any", avatarUrl: null },
      orgRole: "admin", teamId: null, projectRole: null, groupId: null, displayName: "Administrator", avatarUrl: null,
    } });
    if (request.method() !== "GET" && /^\/(platform|organizations)\//.test(path)) writes.push(path);
    if (path === "/platform/members") return route.fulfill({ json: { members: accounts } });
    if (path === `/organizations/${orgId}/members`) return route.fulfill({ json: {
      members: accounts.map(({ userId, displayName, email, memberships }) => ({
        userId, displayName, email, orgRole: memberships[0]!.orgRole, teamId: null, joinedAt: createdAt, status: "active",
      })),
    } });
    return route.fulfill({ status: 404, json: { error: "fixture_unavailable" } });
  });
  const check = expect.configure({ timeout: 30_000 });
  for (const platform of [true, false]) {
    const scope = platform ? "platform-admin" : "org-admin";
    const prefix = platform ? "admin-platform-member" : "org-admin-member";
    await page.goto(`/${scope}/members`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await check(page.getByTestId(`${prefix}-${userId}`)).toBeVisible();
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const field = page.getByRole("searchbox", { name: /搜索姓名/ });
      await field.fill(platform ? "ACCOUNT26 Directory" : "ACCOUNT26 Person");
      await check(page.getByTestId(`${prefix}-person-26`)).toBeVisible();
      await check(page.getByTestId(`${prefix}-${userId}`)).toHaveCount(0);
      const clear = page.getByRole("button", { name: "清空关键词", exact: true });
      await check(clear).toBeVisible();
      const [inputBox, clearBox] = await Promise.all([field.boundingBox(), clear.boundingBox()]);
      expect(Math.abs(inputBox!.y - clearBox!.y)).toBeLessThan(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`${scope}-${width}.png`) });
      await page.getByRole("button", { name: platform ? "重置筛选" : "清除筛选" }).click();
      await check(field).toHaveValue("");
      await check(page.getByTestId(`${prefix}-${userId}`)).toBeVisible();
    }
    await page.getByRole("button", { name: "最后一页" }).click();
    await check(page.getByTestId(`${prefix}-person-26`)).toBeVisible();
    await page.getByRole("button", { name: "第一页" }).click();
    await check(page.getByTestId(`${prefix}-${userId}`)).toBeVisible();
  }
  expect(writes).toEqual([]);
});
