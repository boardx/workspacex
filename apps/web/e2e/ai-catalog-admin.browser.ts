import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { PLATFORM_CATALOG_ORG_ID } from "@repo/contracts/ai-catalog-admin";
// Visual/interaction coverage against deterministic HTTP fixtures. Actual authority/RLS
// is separately exercised by API HTTP+PG suites; these captures do not claim backend proof.
const output = resolve(
  process.cwd(),
  process.env.WSX_AI_CATALOG_SCREENSHOT_DIR ?? "../../evidence/agent-skill-admin-6418/browser",
);
const localAgent = {
  agentId: "agent-visual",
  versionId: "av1",
  name: "产品经理",
  initials: "产",
  roleLabel: "梳理问题并制定清晰的产品方案",
  avatar: {
    kind: "illustration",
    key: "dh-03-product-manager",
    alt: "产品经理",
  },
  roleCategory: "product",
  tags: ["产品"],
  catalogSource: "org",
  workflows: [],
  readiness: "ready",
};
const entry = (kind: string) => ({
  orgId: PLATFORM_CATALOG_ORG_ID,
  id: `public-${kind}`,
  kind,
  name: kind === "agent" ? "研究与知识分析师" : "S020",
  ...(kind === "skill" ? { workSkillId: "S020" } : {}),
  description:
    kind === "agent"
      ? "整理证据，提炼洞察，帮助团队形成清晰结论。"
      : "Skill",
  avatarUrl: null,
  avatarKey: kind === "agent" ? "dh-02-research-knowledge-analyst" : null,
  versionId: `${kind}-v1`,
  scope: "public",
  published: true,
  enabled: false,
});
const titleOf = (kind: "agent" | "skill") => kind === "skill" ? "高管简报成文" : entry(kind).name;

async function setupCatalog(page: Page, platformFixture?: (url: URL) => unknown) {
  mkdirSync(output, { recursive: true });
  await page.addInitScript(() => {
    localStorage.setItem(
      "wsx.session",
      JSON.stringify({
        version: 1,
        userId: "visual-operator",
        orgs: ["org-visual"],
        currentOrgId: "org-visual",
        expiresAt: "2099-01-01T00:00:00Z",
      }),
    );
    localStorage.setItem("wsx.sessionToken", "visual-fixture");
    document.cookie = "workspacex-locale=zh-CN; Path=/";
  });
  let paginationRequests = 0;
  let releasePage: (() => void) | undefined;
  const errors: string[] = [];
  page.on("pageerror", (error) => { errors.push(error.message); console.error("catalog browser runtime", error.stack); });
  await page.route(url => url.pathname.startsWith("/api/") || url.origin === "http://localhost:3200", async (route) => {
    const url = new URL(route.request().url());
    url.pathname = url.pathname.replace(/^\/api\//, "/");
    let body: unknown = [];
    if (url.pathname === "/identity/me")
      body = {
        displayName: "Visual operator",
        avatarUrl: null,
        org: {
          id: "org-visual",
          name: "示例组织",
          kind: "organization",
          status: "active",
          modelPolicy: "any",
        },
        orgRole: "admin",
        teamId: null,
        projectRole: null,
        groupId: null,
      };
    else if (url.pathname === "/platform/access")
      body = {
        platformOperator: true,
        platformAdmin: true,
        platformSuperuser: false,
      };
    else if (platformFixture && route.request().method() === "GET" &&
      ["/platform/ai-catalog", "/platform/ai-catalog/reviews"].includes(url.pathname))
      body = platformFixture(url);
    else if (url.pathname === "/platform/ai-catalog/reviews")
      body = url.searchParams.get("kind") === "skill"
        ? { entries: [], nextCursor: null, counts: { pending: 0, approved: 0, rejected: 0 } }
        : { entries: [] };
    else if (url.pathname === "/platform/organizations")
      body = {
        organizations: [
          {
            orgId: "org-visual",
            name: "示例组织",
            kind: "organization",
            memberCount: 2,
            plan: { plan: null, enforcement: "legacy", version: 0 },
          },
        ],
        nextCursor: null,
      };
    else if (
      url.pathname === "/platform/ai-catalog" ||
      url.pathname.endsWith("/public-ai-catalog")
    )
      body = {
        entries: [entry(url.searchParams.get("kind") ?? "agent"), {...entry(url.searchParams.get("kind") ?? "agent"), id:"public-second",name:"团队协作助手",avatarKey:null,description:"帮助团队整理任务，形成清晰、简短的行动方案。"}, {...entry(url.searchParams.get("kind") ?? "agent"),id:"public-third",name:"知识总结",avatarKey:null,description:"提取关键信息并整理为易于阅读的摘要，保留来源和重要结论。"}],
        nextCursor: null,
      };
    else if (url.pathname === "/agents/directory")
      body = { items: [localAgent] };
    else if (url.pathname === "/agents/official-role-pack/offer")
      body = {
        packId: "pack-visual",
        packVersion: "1.0",
        canEnable: true,
        pending: [],
        requiredSkillPacks: [],
        upgrades: [],
      };
    else if (url.pathname === "/skills")
      body = {
        items: [
          {
            skillId: "skill-visual",
            name: "团队资料整理",
            duty: "整理团队资料并生成简明摘要",
            source: "自建",
            status: "已启用",
            visibility: "org-wide",
            currentVersionId: "sv1",
            satisfaction: null,
            tags: [],
          },
        ],
        total: 1,
      };
    else if (url.pathname.endsWith("/count")) body = { count: 0 };
    else if (url.pathname.endsWith("/unread-count")) body = { unreadCount: 0 };
    if (route.request().method() === "GET" && url.pathname === "/platform/ai-catalog" && url.searchParams.get("kind") === "agent" && !url.searchParams.get("orgId")) {
      if (url.searchParams.get("cursor")) {
        paginationRequests++;
        await new Promise<void>((resolve) => { releasePage = resolve; });
        body = { entries: [entry("agent")], nextCursor: "same-page" };
      } else {
        body = { entries: [{ ...entry("agent"), description: "agent" }], nextCursor: "same-page" };
      }
    }
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "application/json",
        "access-control-allow-origin": "http://localhost:3199",
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
        "access-control-allow-headers": "authorization,content-type",
      },
      body: JSON.stringify(body),
    });
  });
  return { errors, paginationRequests: () => paginationRequests, releasePage: () => releasePage?.() };
}

test("organization and platform catalogs use concise cards and reachable details across viewports", async ({
  page,
}) => {
  const { errors, paginationRequests, releasePage } = await setupCatalog(page);
  for (const kind of ["agent", "skill"] as const) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/org-admin/${kind}?screen=library`);
    await expect(page.getByTestId(`admin-nav-org-${kind}`)).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("rail-agent-directory")).toHaveCount(0);
    await expect(page.getByTestId("rail-work-skill-catalog")).toHaveCount(0);
    await expect(
      page
        .getByText(kind === "agent" ? localAgent.name : "团队资料整理", {
          exact: true,
        })
        .first(),
    ).toBeVisible();
    if (kind === "skill") {
      await expect(page.getByText("整理团队资料并生成简明摘要", { exact: true })).toBeVisible();
    }
    await page.screenshot({
      path: resolve(output, `organization-${kind}.png`),
      fullPage: true,
    });
    await page.getByRole("button", { name: "可启用目录", exact: true }).click();
    await expect(
      page.getByText(titleOf(kind), { exact: true }).first(),
    ).toBeVisible();
    await page.getByText(titleOf(kind), { exact: true }).first().click();
    await expect(
      page.getByRole("button", { name: "为本组织启用" }),
    ).toBeVisible();
    await page.screenshot({
      path: resolve(output, `organization-${kind}-public-detail.png`),
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    await page.goto(`/platform-admin/${kind}`);
    await expect(
      page.getByText(titleOf(kind), { exact: true }).first(),
    ).toBeVisible();
    if (kind === "skill") {
      await expect(page.getByText(/压成一份面向具体读者的简报正文/).first()).toBeVisible();
      await expect(page.getByText("Skill", { exact: true })).toHaveCount(0);
    }
    if (kind === "agent") {
      const more = page.getByRole("button", { name: "加载更多", exact: true });
      await expect(more).toBeVisible();
      await expect(page.getByText("agent", { exact: true })).toHaveCount(0);
      await more.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
      await expect.poll(paginationRequests).toBe(1);
      await expect(more).toBeDisabled();
      releasePage();
      await expect(more).toHaveCount(0);
      await expect(page.getByTestId(`platform-${kind}-list`).getByText(titleOf(kind), { exact: true })).toHaveCount(1);
      // Refresh the catalog while another page is in flight.
      const refresh = page.getByTestId("platform-agent-refresh");
      await refresh.click();
      await more.click();
      await expect.poll(paginationRequests).toBe(2);
      await refresh.click();
      await expect(more).toBeEnabled();
      const staleResponse = page.waitForResponse((response) => new URL(response.url()).searchParams.has("cursor"));
      releasePage();
      await staleResponse;
      await expect(more).toBeVisible();
      await expect(page.getByTestId(`platform-${kind}-list`).getByText(titleOf(kind), { exact: true })).toHaveCount(1);
    }
    await page.screenshot({
      path: resolve(output, `platform-${kind}.png`),
      fullPage: true,
    });
    const list = page.getByTestId(`platform-${kind}-list`);
    await expect(list.getByText("名称", { exact: true })).toBeVisible();
    await expect(list.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
    const detail = page.getByTestId(`platform-${kind}-detail`);
    await expect(detail.getByRole("heading", { name: titleOf(kind) })).toBeVisible();
    await page.getByRole("button", { name: "发布审核", exact: true }).click();
    await expect(page.getByRole("button", { name: "待审核", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "全部条目", exact: true }).last().click();
    await page.getByRole("button", { name: "导入", exact: true }).click();
    const editor = page.getByTestId("ai-catalog-editor");
    await editor.locator('input[type="file"]').setInputFiles({
      name: kind === "agent" ? "agent.json" : "SKILL.md",
      mimeType: "text/plain",
      buffer: Buffer.from(kind === "agent"
        ? JSON.stringify({ name: "test-import", instructions: "Summarize notes" })
        : "---\nname: test-import\ndescription: Summarize notes\n---\n# Instructions\nSummarize notes"),
    });
    await expect(editor.getByLabel("名称", { exact: true })).toHaveValue("test-import");
    await editor.getByRole("button", { name: "取消" }).click();
    const discard = page.getByTestId("ai-catalog-discard-confirmation");
    await expect(discard.getByRole("button", { name: "继续编辑" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(discard).toBeHidden();
    await expect(editor.getByLabel("名称", { exact: true })).toHaveValue("test-import");
    await editor.getByRole("button", { name: "取消" }).click();
    await discard.getByRole("button", { name: "放弃修改", exact: true }).click();
    await expect(editor).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByText(titleOf(kind), { exact: true }).first(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: resolve(output, `platform-${kind}-mobile.png`),
      fullPage: true,
    });
  }
  expect(errors).toEqual([]);
});

test("platform Skill tabs fetch independent 20-item pages and append on scroll", async ({ page }) => {
  const requests: URL[] = [];
  const { errors } = await setupCatalog(page, url => {
    requests.push(url);
    const params = url.searchParams;
    const next = params.has("cursor");
    const indexes = next ? [21] : Array.from({ length: 20 }, (_, i) => i + 1);
    const nextCursor = next ? null : "page-2";
    if (url.pathname.endsWith("/reviews")) {
      const counts = { pending: 1, approved: 19, rejected: 1 };
      if (params.has("countsOnly")) return { entries: [], nextCursor: null, counts };
      const entries = indexes.map(i => ({
        id: `submission-${i}`, kind: "skill", orgId: `org-${i}`, submittedBy: `author-${i}`,
        entityId: `skill-${i}`, versionId: `v-${i}`,
        submittedAt: "2026-12-18T12:00:00Z",
        status: i === 1 ? "pending" : i === 21 ? "rejected" : "approved",
        reviewedAt: i === 1 ? null : "2026-12-19T12:00:00Z",
        reviewedBy: i === 1 ? null : "reviewer",
        rejectionReason: i === 21 ? "请补充说明" : null,
        definition: { kind: "skill", input: {
          name: `送审技能 ${i}`, stableName: `submitted-${i}`, description: "审核", content: "说明",
        } },
      }));
      return { entries, nextCursor, counts };
    }
    const drafts = params.get("view") === "drafts";
    const entries = indexes.map(i => ({
      ...entry("skill"), orgId: null, id: `${drafts ? "draft" : "item"}-${i}`,
      name: `${drafts ? "本人草稿" : "平台技能"} ${i}`, workSkillId: undefined,
      authoredByMe: drafts, published: !drafts, hasDraft: drafts,
    }));
    return { entries, nextCursor };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/platform-admin/skill?screen=manage");
  const rows = page.getByTestId("platform-skill-list").locator("button[data-entry]");
  const reviews = page.getByRole("button", { name: "发布审核", exact: true });
  for (const prefix of ["平台技能", "本人草稿"]) {
    if (prefix === "本人草稿") await page.getByRole("button", { name: "我的草稿", exact: true }).click();
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toContainText(`${prefix} 1`);
    await expect(reviews).toContainText("1");
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(21);
    await expect(rows.last()).toContainText(`${prefix} 21`);
  }
  await reviews.click();
  const submissions = page.getByRole("article");
  await expect(submissions).toHaveCount(20);
  await expect(submissions.first()).toContainText("author-1");
  await expect(submissions.last()).toContainText("org-20");
  await submissions.last().scrollIntoViewIfNeeded();
  await expect(submissions).toHaveCount(21);
  await expect(submissions.last()).toContainText("请补充说明");
  await expect(page.getByRole("button", { name: "审核通过", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "加载更多", exact: true })).toHaveCount(0);
  const pages = requests.filter(url => !url.searchParams.has("countsOnly"));
  for (const url of requests) {
    expect(url.searchParams.get("kind")).toBe("skill");
    expect(url.searchParams.has("orgId")).toBe(false);
  }
  for (const { searchParams } of pages) {
    expect(searchParams.get("limit")).toBe("20");
    expect(searchParams.has("status")).toBe(false);
  }
  expect(pages.filter(url => url.searchParams.has("cursor")).map(url => [
    url.pathname, url.searchParams.get("view"), url.searchParams.get("cursor"),
  ])).toEqual([
    ["/platform/ai-catalog", null, "page-2"],
    ["/platform/ai-catalog", "drafts", "page-2"],
    ["/platform/ai-catalog/reviews", null, "page-2"],
  ]);
  expect(errors).toEqual([]);
});
