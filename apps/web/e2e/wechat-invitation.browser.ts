import { expect, test } from "@playwright/test";

/**
 * pnpm --filter web exec playwright test -c playwright.wechat-invitation.config.ts
 * WeChat and API responses are fixtures. The browser performs both full-page redirects.
 */
for (const account of [
  { kind: "first-time", orgs: ["personal"], screen: "desktop", width: 1440, height: 900 },
  { kind: "returning", orgs: ["old-team", "personal"], screen: "mobile", width: 390, height: 844 },
]) {
  test(`WeChat approval joins the invited organization directly for a ${account.kind} account`, async ({ page, baseURL }, testInfo) => {
    const app = new URL(baseURL!);
    expect(["localhost", "127.0.0.1"]).toContain(app.hostname);
    const token = "fixture-invitation-" + account.kind;
    const activation = "/auth/activate?lt=" + token;
    const login = {
      sessionToken: "wechat-bearer", userId: "user-" + account.kind,
      orgs: account.orgs, expiresAt: "2099-01-01T00:00:00Z",
    };
    const joined = { ...login, sessionToken: "joined-bearer", orgs: ["invited"] };
    const calls: string[] = [];
    await page.route(url => url.origin !== app.origin || url.pathname.startsWith("/api/"), async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === "https://open.weixin.qq.com") {
        calls.push("scan");
        expect(url.pathname).toBe("/connect/qrconnect");
        expect(url.href).not.toContain(token);
        expect(request.headers().referer ?? "").not.toContain(token);
        expect(url.searchParams.get("appid")).toBe("wx-local-fixture");
        expect(url.searchParams.get("redirect_uri")).toBe(app.origin + "/login");
        const state = url.searchParams.get("state");
        expect(state).toBeTruthy();
        const callback = new URL("/login", app);
        callback.search = new URLSearchParams({ state: state!, code: "fixture-code" }).toString();
        return route.fulfill({ contentType: "text/html", body: `<a href="${callback}">Approve</a>` });
      }
      const path = url.pathname.replace(/^\/api\//, "/");
      if (path === "/auth/wechat/login") {
        calls.push("login");
        expect(request.method()).toBe("POST");
        expect(request.postDataJSON()).toEqual({ code: "fixture-code" });
        return route.fulfill({ json: login });
      }
      if (path === "/identity/me") {
        const id = url.searchParams.get("orgId");
        return route.fulfill({ json: {
          org: { id, name: id, kind: "organization" }, displayName: "微信用户",
          orgRole: "consultant", projectRole: null, teamId: null, groupId: null, avatarUrl: null,
        } });
      }
      if (path.startsWith("/org-invites/")) {
        calls.push("accept");
        expect(path).toBe("/org-invites/accept-via-link");
        expect(request.method()).toBe("POST");
        expect(request.headers().authorization).toBe("Bearer " + login.sessionToken);
        expect(request.postDataJSON()).toEqual({ token });
        return route.fulfill({ json: {
          userId: login.userId, orgId: "invited", orgRole: "consultant", teamId: "",
          sessionId: "joined-session", session: joined,
        } });
      }
      if (path === "/projects" && request.resourceType() === "fetch") {
        expect(url.searchParams.get("orgId")).toBe("invited");
        expect(request.headers().authorization).toBe("Bearer " + joined.sessionToken);
        return route.fulfill({ json: [] });
      }
      return route.abort();
    });

    await page.setViewportSize({ width: account.width, height: account.height });
    await page.goto(activation);
    const scan = page.getByTestId("link-activate-wechat");
    const submit = page.getByTestId("link-activate-submit");
    await expect(scan).toHaveText("通过微信扫码加入组织");
    await expect(scan).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await scan.boundingBox())!.y).toBeGreaterThan((await submit.boundingBox())!.y);
    await page.screenshot({ path: testInfo.outputPath(account.screen + ".png"), fullPage: true });
    if (account.kind === "returning") await page.getByTestId("link-activate-mode-existing").click();
    await scan.click();
    const approve = page.getByRole("link", { name: "Approve" });
    await expect(approve).toBeVisible();
    expect(calls).toEqual(["scan"]);
    page.on("framenavigated", frame => {
      if (frame === page.mainFrame() && new URL(frame.url()).pathname === "/auth/activate") {
        calls.push("returned-to-activation");
      }
    });
    await approve.click();
    await page.waitForURL("/projects", { timeout: 60_000 });
    for (const refresh of [false, true]) {
      if (refresh) await page.reload();
      await expect(page.getByTestId("projects-list-empty")).toBeVisible();
      await expect(page).toHaveURL("/projects");
      expect(calls).toEqual(["scan", "login", "accept"]);
      const session = await page.evaluate(() => JSON.parse(localStorage.getItem("wsx.session")!));
      expect(session).toMatchObject({ userId: login.userId, currentOrgId: "invited", orgs: ["invited", ...account.orgs] });
    }
  });
}
