import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

type Actor = "AUTHOR" | "COLLEAGUE" | "REVIEWER" | "TENANT";
type Kind = "agent" | "skill";
function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error("Missing live catalog fixture " + key);
  return value;
}

async function login(
  browser: Browser,
  contexts: BrowserContext[],
  baseURL: string,
  actor: Actor,
) {
  const email = required("WSX_CATALOG_" + actor + "_EMAIL");
  const password = required("WSX_CATALOG_" + actor + "_PASSWORD");
  const context = await browser.newContext({ baseURL, locale: "zh-CN" });
  contexts.push(context);
  await context.addCookies([
    { name: "workspacex-locale", value: "zh-CN", url: baseURL },
  ]);
  const page = await context.newPage();
  await page.goto("/login?next=/org-admin/agent");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(localStorage.getItem("wsx.sessionToken"))),
    )
    .toBe(true);
  const identity = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("wsx.session") ?? "{}") as {
        currentOrgId: string;
        userId: string;
      },
  );
  return { page, ...identity };
}

async function openCatalog(
  page: Page,
  kind: Kind,
  screen: "manage" | "public",
) {
  await page.goto("/org-admin/" + kind + "?screen=" + screen);
  const prefix = (screen === "manage" ? "org-author-" : "public-") + kind;
  await expect(page.getByTestId(prefix + "-search")).toBeVisible();
  await expect(
    page.getByTestId(prefix + "-list").or(page.getByTestId(prefix + "-empty")),
  ).toBeVisible();
  return prefix;
}

// The UI filters only the loaded pages. Exhaust pagination before asserting absence.
async function findEntry(
  page: Page,
  prefix: string,
  name: string,
  present: boolean,
) {
  await page.getByTestId(prefix + "-search").fill(name);
  const card = page
    .getByTestId(prefix + "-list")
    .getByText(name, { exact: true });
  const more = page.getByRole("button", { name: "加载更多", exact: true });
  while (!(await card.count()) && (await more.isVisible())) {
    const request = page.waitForResponse(
      (r) => r.url().includes("cursor=") && r.request().method() === "GET",
    );
    await more.click();
    expect((await request).ok()).toBe(true);
    await expect(more).not.toBeDisabled();
  }
  if (present) {
    await expect(card).toBeVisible();
    await card.click();
  } else await expect(card).toHaveCount(0);
}

async function available(
  page: Page,
  kind: Kind,
  name: string,
  visible: boolean,
) {
  const endpoint = kind === "agent" ? "/agents/directory" : "/skills";
  const ready = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith(endpoint) &&
      r.request().method() === "GET",
  );
  await page.goto("/org-admin/" + kind + "?screen=library");
  expect((await ready).ok()).toBe(true);
  const search = page.getByTestId(
    kind === "agent" ? "agent-directory-search" : "skill-catalog-search",
  );
  await search.fill(name);
  const matches = page.getByText(name, { exact: true });
  if (visible) await expect(matches.first()).toBeVisible();
  else {
    const loading =
      kind === "agent" ? "agent-directory-loading" : "skill-catalog-loading";
    await expect(page.getByTestId(loading)).toBeHidden();
    await expect(matches).toHaveCount(0);
  }
}

async function createDraft(
  page: Page,
  kind: Kind,
  name: string,
  content: string,
) {
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const editor = page.getByTestId("ai-catalog-editor");
  await editor.getByLabel("名称", { exact: true }).fill(name);
  await editor.getByLabel("简短描述").fill("QA publication " + name);
  if (kind === "skill") await editor.getByLabel("稳定名称").fill(name);
  await editor
    .getByLabel(kind === "agent" ? "角色指令" : "SKILL.md 内容")
    .fill(content);
  await editor.getByRole("button", { name: "保存草稿" }).click();
  await expect(editor).toBeHidden();
}

for (const kind of ["agent", "skill"] as const) {
  test(
    kind +
      " private authoring, frozen global review, tenant enable and disable",
    async ({ browser, baseURL }, info) => {
      const contexts: BrowserContext[] = [];
      try {
        const [author, colleague, reviewer, tenant] = await Promise.all([
          login(browser, contexts, baseURL!, "AUTHOR"),
          login(browser, contexts, baseURL!, "COLLEAGUE"),
          login(browser, contexts, baseURL!, "REVIEWER"),
          login(browser, contexts, baseURL!, "TENANT"),
        ]);
        expect(
          new Set([
            author.userId,
            colleague.userId,
            reviewer.userId,
            tenant.userId,
          ]).size,
        ).toBe(4);
        expect(author.currentOrgId).toBeTruthy();
        expect(colleague.currentOrgId).toBe(author.currentOrgId);
        expect(tenant.currentOrgId).not.toBe(author.currentOrgId);
        const name = "qa-" + kind + "-" + randomUUID().slice(0, 12);
        const frozen = "Frozen instructions " + name;
        const prefix = await openCatalog(author.page, kind, "manage");
        await createDraft(author.page, kind, name, frozen);
        await findEntry(author.page, prefix, name, true);
        await openCatalog(colleague.page, kind, "manage");
        await findEntry(colleague.page, prefix, name, false);
        const internalName = name + "-internal";
        await createDraft(
          colleague.page,
          kind,
          internalName,
          "Organization instructions " + internalName,
        );
        await findEntry(colleague.page, prefix, internalName, true);
        await openCatalog(author.page, kind, "manage");
        await findEntry(author.page, prefix, internalName, false);
        await colleague.page.getByLabel("管理范围").selectOption("internal");
        await colleague.page
          .getByRole("button", { name: "发布", exact: true })
          .click();
        await colleague.page.getByTestId("ai-catalog-publish-confirmation").getByRole("button", { name: "确认提交" }).click();
        await expect(
          colleague.page.getByText("操作已完成", { exact: true }),
        ).toBeVisible();
        await available(author.page, kind, internalName, true);
        await openCatalog(author.page, kind, "manage");
        await findEntry(author.page, prefix, name, true);
        const publicPrefix = await openCatalog(tenant.page, kind, "public");
        await findEntry(tenant.page, publicPrefix, internalName, false);
        await findEntry(tenant.page, publicPrefix, name, false);
        await author.page.getByLabel("管理范围").selectOption("all");
        await author.page
          .getByRole("button", { name: "提交全平台审核", exact: true })
          .click();
        await author.page.getByTestId("ai-catalog-publish-confirmation").getByRole("button", { name: "确认提交" }).click();
        await expect(
          author.page.getByText("此版本已提交平台审核。"),
        ).toBeVisible();
        await openCatalog(tenant.page, kind, "public");
        await findEntry(tenant.page, publicPrefix, name, false);
        // A later edit must not change the submitted version.
        await findEntry(author.page, prefix, name, true);
        await author.page
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        const editor = author.page.getByTestId("ai-catalog-editor");
        await editor
          .getByLabel(kind === "agent" ? "角色指令" : "SKILL.md 内容")
          .fill("Unsubmitted change " + name);
        await editor.getByRole("button", { name: "保存草稿" }).click();
        await expect(editor).toBeHidden();
        await reviewer.page.goto("/platform-admin/" + kind + "?screen=reviews");
        const review = reviewer.page.locator("article").filter({
          has: reviewer.page.getByRole("heading", { name, exact: true }),
        });
        await expect(review.getByText(frozen, { exact: true })).toBeVisible();
        await info.attach("review-before-approval", {
          body: await review.screenshot(),
          contentType: "image/png",
        });
        await review.getByRole("button", { name: "审核通过" }).click();
        await expect(review).toHaveCount(0);
        await reviewer.page
          .getByRole("button", { name: "已通过", exact: true })
          .click();
        await expect(review.getByText(frozen, { exact: true })).toBeVisible();
        await openCatalog(tenant.page, kind, "public");
        await findEntry(tenant.page, publicPrefix, name, true);
        await tenant.page.getByRole("button", { name: "为本组织启用" }).click();
        await expect(
          tenant.page.getByText("本组织已启用", { exact: true }),
        ).toBeVisible();
        await available(tenant.page, kind, name, true);
        await openCatalog(tenant.page, kind, "public");
        await findEntry(tenant.page, publicPrefix, name, true);
        await tenant.page
          .getByRole("button", { name: "停用", exact: true })
          .click();
        await expect(
          tenant.page.getByRole("button", { name: "为本组织启用" }),
        ).toBeVisible();
        await openCatalog(tenant.page, kind, "public");
        await findEntry(tenant.page, publicPrefix, name, true);
        await expect(
          tenant.page.getByRole("button", { name: "为本组织启用" }),
        ).toBeVisible();
        await available(tenant.page, kind, name, false);
        // The author's later edit is a separate submission that can be returned.
        await openCatalog(author.page, kind, "manage");
        await findEntry(author.page, prefix, name, true);
        await author.page.getByLabel("管理范围").selectOption("all");
        await author.page
          .getByRole("button", { name: "提交全平台审核", exact: true })
          .click();
        await author.page.getByTestId("ai-catalog-publish-confirmation").getByRole("button", { name: "确认提交" }).click();
        await expect(
          author.page.getByText("此版本已提交平台审核。"),
        ).toBeVisible();
        await reviewer.page.reload();
        await expect(
          review.getByText("Unsubmitted change " + name, { exact: true }),
        ).toBeVisible();
        const reason = "Clarify the intended audience of " + name;
        await expect(
          review.getByRole("button", { name: "退回", exact: true }),
        ).toBeDisabled();
        await review.getByLabel("审核理由（必填）").fill(reason);
        await review.getByRole("button", { name: "退回", exact: true }).click();
        await expect(review).toHaveCount(0);
        await reviewer.page
          .getByRole("button", { name: "已退回", exact: true })
          .click();
        await expect(
          review.getByText("Unsubmitted change " + name, { exact: true }),
        ).toBeVisible();
        await expect(review.getByText(reason, { exact: true })).toBeVisible();
        await openCatalog(author.page, kind, "manage");
        await findEntry(author.page, prefix, name, true);
        await expect(
          author.page.getByText(reason, { exact: true }),
        ).toBeVisible();
      } finally {
        await Promise.all(contexts.map((c) => c.close()));
      }
    },
  );
}

for (const kind of ["agent", "skill"] as const) {
  test(
    kind + " platform targeted distribution and tenant upgrade",
    async ({ browser, baseURL }) => {
      const contexts: BrowserContext[] = [];
      try {
        const [operator, selected, excluded] = await Promise.all([
          login(browser, contexts, baseURL!, "REVIEWER"),
          login(browser, contexts, baseURL!, "TENANT"),
          login(browser, contexts, baseURL!, "AUTHOR"),
        ]);
        expect(selected.currentOrgId).not.toBe(excluded.currentOrgId);
        const name = "qa-platform-" + kind + "-" + randomUUID().slice(0, 12);
        const prefix = "platform-" + kind;
        const page = operator.page;
        await page.goto("/platform-admin/" + kind);
        await createDraft(page, kind, name, "First version " + name);
        await findEntry(page, prefix, name, true);
        const publish = page.getByRole("button", { name: "发布", exact: true });
        const confirmation = page.getByTestId("ai-catalog-publish-confirmation");
        const audience = confirmation.getByRole("combobox", { name: "发布范围" });
        const submit = confirmation.getByRole("button", { name: "确认提交" });
        if (kind === "agent") {
          await expect(page.getByLabel("管理范围")).toHaveCount(0);
          await publish.click();
          await audience.selectOption("organizations");
          await expect(submit).toBeDisabled();
        } else {
          await page.getByLabel("管理范围").selectOption("organizations");
        }
        const org = page
          .getByRole("checkbox")
          .and(page.locator('input[value="' + selected.currentOrgId + '"]'));
        const more = page.getByRole("button", { name: "加载更多组织" });
        await expect(page.getByRole("checkbox").first()).toBeVisible();
        while (!(await org.count()) && (await more.isVisible())) {
          const loaded = page.waitForResponse(
            (r) =>
              r.url().includes("/platform/organizations?") &&
              r.url().includes("cursor="),
          );
          await more.click();
          expect((await loaded).ok()).toBe(true);
          await loaded.then((r) => r.finished());
        }
        await org.check();
        if (kind === "skill") await publish.click();
        await submit.click();
        await expect(
          page.getByText("操作已完成", { exact: true }),
        ).toBeVisible();
        const publicPrefix = await openCatalog(selected.page, kind, "public");
        await findEntry(selected.page, publicPrefix, name, true);
        await selected.page
          .getByRole("button", { name: "为本组织启用" })
          .click();
        await expect(
          selected.page.getByText("本组织已启用", { exact: true }),
        ).toBeVisible();
        await openCatalog(excluded.page, kind, "public");
        await findEntry(excluded.page, publicPrefix, name, false);
        await findEntry(page, prefix, name, true);
        await page.getByRole("button", { name: "编辑", exact: true }).click();
        const editor = page.getByTestId("ai-catalog-editor");
        await editor
          .getByLabel(kind === "agent" ? "角色指令" : "SKILL.md 内容")
          .fill("Second version " + name);
        await editor.getByRole("button", { name: "保存草稿" }).click();
        await expect(editor).toBeHidden();
        await findEntry(page, prefix, name, true);
        if (kind === "skill") await page.getByLabel("管理范围").selectOption("all");
        await publish.click();
        if (kind === "agent") await expect(audience).toHaveValue("all");
        await submit.click();
        await expect(
          page.getByText("操作已完成", { exact: true }),
        ).toBeVisible();
        await openCatalog(excluded.page, kind, "public");
        await findEntry(excluded.page, publicPrefix, name, true);
        await expect(
          excluded.page.getByRole("button", { name: "为本组织启用" }),
        ).toBeVisible();
        await openCatalog(selected.page, kind, "public");
        await findEntry(selected.page, publicPrefix, name, true);
        await selected.page
          .getByRole("button", { name: "升级到此版本" })
          .click();
        await expect(
          selected.page.getByText("本组织已启用", { exact: true }),
        ).toBeVisible();
        await selected.page
          .getByRole("button", { name: "停用", exact: true })
          .click();
        await expect(
          selected.page.getByRole("button", { name: "为本组织启用" }),
        ).toBeVisible();
        await findEntry(page, prefix, name, true);
        await page.getByRole("button", { name: "停用", exact: true }).click();
        await page.getByRole("button", { name: "确认停用" }).click();
        await expect(
          page.getByTestId("ai-catalog-disable-confirmation"),
        ).toBeHidden();
      } finally {
        await Promise.all(contexts.map((c) => c.close()));
      }
    },
  );
}
