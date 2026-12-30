import { expect, test } from "@playwright/test";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

test("消息和会议可从全部应用固定、取消并在刷新后保留选择", async ({ page }, info) => {
  const id = (key: string) => page.getByTestId(key);
  const apps = ["workspace-messaging", "workspace-meetings"];
  await page.goto("/login");
  await id("login-email").fill(FULLSTACK_E2E.email);
  await id("login-password").fill(FULLSTACK_E2E.password);
  await id("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(id("rail-scroll").locator('[data-segment="top"] a')).toHaveText(["首页", "对话"]);
  await id("rail-workspace-meetings").click();
  await expect(id("meeting-home")).toBeVisible();
  await id("rail-apps").click();
  for (const key of apps) {
    await expect(id("rail-pin-" + key)).toBeChecked();
    await expect(id("rail-catalog-" + key)).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath("meeting-apps.png") });
  for (const key of apps) await id("rail-pin-" + key).click();
  await page.keyboard.press("Escape");
  await expect(id("rail-workspace-meetings")).toBeVisible();
  await id("rail-home").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.reload();
  await expect(id("rail-home")).toBeVisible();
  for (const key of apps) await expect(id("rail-" + key)).toHaveCount(0);
  await id("rail-apps").click();
  await id("rail-mode-all").click();
  for (const key of apps) await expect(id("rail-" + key)).toBeVisible();
  await id("rail-apps").click();
  for (const key of apps) await id("rail-pin-" + key).click();
  await id("rail-mode-favorites").click();
  await page.reload();
  await id("rail-workspace-messaging").click();
  await expect(page).toHaveURL(/\/workspace\/messages/);
  await id("rail-workspace-meetings").click();
  await expect(id("meeting-home")).toBeVisible();
});

test("anonymous root fails closed in production HTML, RSC, and no-JS navigation", async ({ page, request, browser }) => {
  const htmlResponse = await request.get("/", { maxRedirects: 0 });
  const htmlBody = await htmlResponse.text();
  expect(htmlResponse.status()).toBe(307);
  expect(htmlResponse.headers().location).toBe("/login");
  expect(htmlBody).not.toContain("前端内核已就绪");
  expect(htmlBody).not.toContain("home-kitchen-sink-link");

  // Middleware must redirect the RSC request before a static route can emit a
  // body-only NEXT_REDIRECT record with no usable Location header.
  const rscResponse = await request.get("/", { headers: { RSC: "1" }, maxRedirects: 0 });
  const rscBody = await rscResponse.text();
  expect(rscResponse.status()).toBe(307);
  expect(rscResponse.headers().location).toBe("/login");
  expect(rscBody).not.toContain("前端内核已就绪");
  expect(rscBody).not.toContain("home-kitchen-sink-link");

  const noJsContext = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await noJsContext.newPage();
  const noJsResponse = await noJsPage.goto("/");
  expect(noJsResponse?.status()).toBe(200);
  await expect(noJsPage).toHaveURL(/\/login$/);
  await expect(noJsPage.getByTestId("login-form")).toBeVisible();
  await expect(noJsPage.getByText("前端内核已就绪")).toHaveCount(0);
  await noJsContext.close();

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-form")).toBeVisible();
  await expect(page.getByTestId("app-shell")).toHaveCount(0);
  await expect(page.getByText("前端内核已就绪")).toHaveCount(0);
});

test("real login reaches the PG-seeded sentinel through project and Files product entries", async ({ page }) => {
  const seen = new Set<string>();
  const failures: string[] = [];
  const requiredResponses: Record<string, (method: string, path: string) => boolean> = {
    login: (method, path) => method === "POST" && path === "/auth/login",
    identity: (method, path) => method === "GET" && path === "/identity/me",
    projects: (method, path) => method === "GET" && path === "/projects",
    overview: (method, path) => method === "GET" && path === `/projects/${FULLSTACK_E2E.projectId}/overview`,
    artifacts: (method, path) => method === "GET" && path === `/projects/${FULLSTACK_E2E.projectId}/artifacts`,
    "artifact-tree": (method, path) => method === "GET" && path === `/projects/${FULLSTACK_E2E.projectId}/artifact-tree`,
  };

  page.on("response", (response) => {
    const url = new URL(response.url());
    const path = url.pathname.replace(/^\/__fullstack_api/, "");
    const method = response.request().method();
    for (const [key, matches] of Object.entries(requiredResponses)) {
      if (!matches(method, path)) continue;
      if (response.status() < 200 || response.status() >= 300) {
        failures.push(`${key} returned ${response.status()} (${method} ${path})`);
      } else {
        seen.add(key);
      }
    }
  });
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText;
    const url = new URL(request.url());
    // Root -> login and the hydrated-session login -> projects handoff can
    // intentionally cancel the superseded login document or an RSC prefetch.
    if (
      error === "net::ERR_ABORTED" &&
      (url.pathname === "/login" || url.searchParams.has("_rsc"))
    ) return;
    failures.push(`requestfailed ${request.method()} ${request.url()}: ${error}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(`console error: ${message.text()}`);
  });
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));

  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.email);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);

  await page.goto("/");
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("app-shell")).toBeVisible();
  // 2026-08-11 信息架构调整：组织切换器从顶栏并入左上角组织菜单（org-menu.tsx，
  // 人类直接要求）。触发器（org-switcher）现在呈现组织头像/首字，完整组织名要点开
  // 菜单读当前项（aria-checked=true 的 menuitemradio）—— 验证的还是
  // 「当前选中的组织是谁」，交互路径变了读法跟着变。种子脚本把组织名写成
  // `org ${orgId}`（见 apps/api/tests/support/db.ts 的 seedOrg）。
  await page.getByTestId("org-switcher").click();
  // 2026-09-23（#3866 R2）：读法再次变化，验的还是同一件事——「当前选中的组织是谁」。
  // 这位种子账号只属于**一个**组织，而菜单在只有一个组织时不再渲染单选组：那是一个
  // 已经选中、点了什么都不会发生的单选项（`onValueChange` 里 `id !== 当前` 直接挡掉），
  // 顶上还压着「切换组织」四个字。现在这种情况下菜单先说「当前所在」。
  // **断言没有变弱**：`toHaveText` 仍是整串精确匹配，多出任何内容都会红；
  // 并且多了一条比原来更强的：单组织时不许出现那个切不动的单选组。
  await expect(page.getByTestId("org-menu-current")).toHaveText(`org ${FULLSTACK_E2E.orgId}`);
  await expect(page.getByTestId(`org-switcher-option-${FULLSTACK_E2E.orgId}`)).toHaveCount(0);
  await expect(page.getByTestId("org-menu")).not.toContainText("切换组织");
  // 2026-09-20 权限 review（人类要求：「组织管理员才可以看到组织管理后台」）：
  // 这一位种子账号是 **consultant**（见 `fullstack-smoke-fixture.ts` 的长注，刻意不升权），
  // 所以左上角菜单里**不该**有「组织管理」项——这是那条可见性判据在真栈上的反证。
  // 组织管理员那一面（入口存在、指向 /org-admin）在 `org-admin-keyboard-navigation.spec.ts`
  // 里用 admin 账号验，两面各有落点，不靠同一个账号两说。
  await expect(page.getByTestId("org-admin-entry")).toHaveCount(0);
  // 治理两个一级入口同理：consultant 既不是组织 admin 也不是平台运维，两个都不画。
  await expect(page.getByTestId("rail-admin")).toHaveCount(0);
  await expect(page.getByTestId("rail-platform-admin")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("org-menu")).toHaveCount(0);
  await page.getByTestId("rail-apps").click();
  await expect(page.getByTestId("rail-app-picker")).toBeVisible();
  await expect(page.getByTestId("rail-catalog-admin")).toHaveCount(0);
  await expect(page.getByTestId("rail-catalog-platform-admin")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // 退出已从顶栏挪进左下角个人菜单（2026-08-09 信息架构调整）——先展开菜单再断言。
  await page.getByTestId("rail-profile-menu").click();
  await expect(page.getByTestId("personal-menu-logout")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/projects");
  await expect(page.getByTestId(`projects-card-${FULLSTACK_E2E.projectId}-enter`)).toBeVisible();
  await page.getByTestId(`projects-card-${FULLSTACK_E2E.projectId}-enter`).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${FULLSTACK_E2E.projectId}`));
  await expect(page.getByTestId("project-workbench")).toBeVisible();
  await expect(page.getByTestId("project-title")).toHaveText(FULLSTACK_E2E.projectName);
  await expect(page.getByTestId("project-overview-live-overview-body")).toBeVisible();

  // #978: 项目工作台「工作面」清单里的「推演画布」入口——PR #977 把 /canvas 从后台导航
  // 移除后，这是它唯一剩下的、带项目上下文（projectId）的真实入口。断言真点了会真的
  // 落到 /projects/:id/canvas 且画布壳体渲染出来，不是 getByText 空转。
  await page.getByTestId("project-home-surface-canvas").click();
  await expect(page).toHaveURL(new RegExp(`/projects/${FULLSTACK_E2E.projectId}/canvas`));
  await expect(page.getByTestId("canvas-main")).toBeVisible();
  await expect(page.getByTestId("canvas-left-panel")).toBeVisible();

  await page.goto(`/projects/${FULLSTACK_E2E.projectId}`);
  await expect(page.getByTestId("project-overview-live-overview-body")).toBeVisible();

  await page.getByTestId("project-home-surface-files").click();
  await expect(page).toHaveURL(new RegExp(`/projects/${FULLSTACK_E2E.projectId}/files`));
  await expect(page.getByTestId("live-files-browser")).toBeVisible();
  await expect(page.getByTestId("live-files-list")).toContainText(FULLSTACK_E2E.sentinelFile);
  await expect(page.getByTestId("live-files-row").filter({hasText:FULLSTACK_E2E.sentinelFile})).toHaveCount(1);

  expect([...seen].sort()).toEqual(Object.keys(requiredResponses).sort());
  expect(failures).toEqual([]);
  console.log(
    `[fullstack-smoke] responses=${[...seen].sort().join(",")} ` +
    `sentinel=${FULLSTACK_E2E.sentinelFile} failures=0`,
  );
});
