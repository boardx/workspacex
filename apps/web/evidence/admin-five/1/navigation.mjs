import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const baseURL = process.env.ADMIN_URL;
const sessions = process.env.ADMIN_SESSIONS;
if (!sessions || !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
  throw Error("Provide local ADMIN_URL and ADMIN_SESSIONS with org.state.json and platform.state.json");
}
const browser = await chromium.launch();
try {
  for (const role of ["org", "platform"]) {
    const page = await browser.newPage({
      storageState: join(sessions, role + ".state.json"), baseURL, viewport: { width: 1360, height: 880 },
    });
    const org = role === "org";
    const root = "/" + role + "-admin";
    await page.goto(root, { timeout: 120000, waitUntil: "domcontentloaded" });
    const directory = page.getByTestId("management-directory");
    await directory.waitFor({ timeout: 60000 });
    const field = directory.getByRole("searchbox");
    const cards = directory.locator("[data-module-key]");
    const total = await cards.count();
    expect(total).toBeGreaterThan(9);
    for (const [query, count] of [
      [org ? "组织后台" : "平台后台", total], ["智能体", 1], ["技能目录", 1], [org ? "组织成员" : "平台成员", 1],
      ["-", 0], [root, total], [role + "-admin/skill?screen=drafts", 1], ["   ", total],
    ]) {
      await field.fill(query);
      await expect(cards, query).toHaveCount(count);
    }
    await expect(directory.getByRole("button", { name: "重置筛选" })).toHaveCount(0);
    await field.clear();
    if (org) {
      await cards.nth(8).press("ArrowDown");
      await expect(cards.last()).toBeFocused();
    } else {
      await field.fill("/platform-admin/model");
      await expect(cards).toHaveCount(1);
      await expect(cards.first()).toHaveAttribute("data-module-key", "model");
      await field.clear();
    }
    const groups = directory.getByRole("group").getByRole("button");
    await groups.first().press("ArrowRight");
    await expect(groups.nth(1)).toBeFocused();
    const links = page.getByTestId("admin-nav").getByRole("link");
    await links.first().press("End");
    await expect(links.last()).toBeFocused();
    await page.setViewportSize({ width: 960, height: 640 });
    if (org) await expect(page.locator("header [title].truncate").first()).toBeVisible();
    await page.getByTestId("management-find").click();
    const search = page.getByRole("combobox");
    const options = page.getByRole("option");
    await search.press("End");
    await expect(options.last()).toHaveAttribute("aria-selected", "true");
    await search.press("Control+k");
    await expect(search).toBeHidden();
    await page.keyboard.press("Control+k");
    await expect(search).toBeFocused();
    await search.fill("Skill");
    if (org) await expect(page.getByTestId("find-scope-platform")).toHaveCount(0);
    else if (await page.getByTestId("find-scope-org").count()) {
      await page.getByTestId("find-scope-org").click();
      await expect(options).toHaveCount(1);
      await expect(options.first()).toHaveAttribute("href", "/org-admin/skill");
      await page.getByTestId("find-scope-platform").click();
    }
    await expect(options.first()).toHaveAttribute("href", root + "/skill");
    await page.setViewportSize({ width: 568, height: 280 });
    await search.fill("missing-000");
    const reset = page.getByRole("dialog").getByRole("button", { name: "重置筛选" });
    await reset.click();
    await expect(search).toHaveValue("");
    await page.setViewportSize({ width: 1360, height: 880 });
    await search.fill("Skill");
    const [tab] = await Promise.all([page.waitForEvent("popup"), search.press("Control+Enter")]);
    await tab.waitForURL(url => url.pathname === root + "/skill", { waitUntil: "commit", timeout: 120000 });
    await tab.close();
    await expect(search).toBeVisible();
    console.log(role, total, "navigation OK");
    await page.context().close();
  }
} finally {
  await browser.close();
}
