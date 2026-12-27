import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const baseURL = process.env.ADMIN_URL;
const sessions = process.env.ADMIN_SESSIONS;
if (!sessions || !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
  throw Error("Use a local ADMIN_URL and ADMIN_SESSIONS with isolated org/platform accounts");
}
const browser = await chromium.launch();
const failed = [];
const check = (n, ok) => {
  console.log(n, ok ? "PASS" : "FAIL");
  if (!ok) failed.push(n);
};
const focused = locator => locator.evaluate(node => node === document.activeElement);
async function admin(role, path) {
  const page = await browser.newPage({
    storageState: join(sessions, role + ".state.json"), baseURL, viewport: { width: 960, height: 640 },
  });
  page.setDefaultTimeout(120000);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  return page;
}

try {
  const org = await admin("org", "/org-admin/tools");
  const open = org.getByTestId("org-tools-edit-binding");
  await open.waitFor();
  await open.click();
  const category = org.getByTestId("org-tools-grant-category");
  const tool = org.getByTestId("org-tools-grant-tool-ref");
  await category.fill("INVALID");
  await tool.focus();
  check(1, await category.getAttribute("aria-invalid") === "true");
  await category.fill("knowledge.search");
  await tool.fill("   ");
  await category.focus();
  check(2, await tool.getAttribute("aria-invalid") === "true");
  await tool.fill("mcp:" + "x".repeat(242));
  check(3, await org.getByText(/246\s*\/\s*255/).count() > 0);
  await org.getByTestId("org-tools-grant-state-denied").click();
  check(4, await org.getByTestId("binding-impact").isVisible());
  const cancel = org.getByTestId("binding-cancel");
  if (await cancel.isVisible()) await cancel.click();
  check(5, !await tool.isVisible() && await focused(open));
  if (await tool.isVisible()) await open.click();
  await open.click();
  await category.fill("knowledge.search");
  await tool.fill("mcp:demo");
  await org.getByTestId("org-tools-connections-tab").click();
  await org.getByTestId("org-tools-standing-tab").click();
  await org.goBack({ waitUntil: "domcontentloaded" });
  check(6, new URL(org.url()).searchParams.get("tab") === "connections");
  if (new URL(org.url()).searchParams.has("tab")) {
    await org.goBack({ waitUntil: "domcontentloaded" });
    await expect(org.getByTestId("org-tools-bindings-tab")).toHaveAttribute("aria-selected", "true");
  }
  check(7, await tool.isVisible() && await tool.inputValue() === "mcp:demo");
  await org.context().close();

  const page = await admin("platform", "/platform-admin/organizations");
  const input = page.locator("#organization-search");
  const rows = page.getByRole("row").getByRole("button");
  await rows.nth(1).waitFor();
  await input.press("ArrowDown");
  check(8, await focused(rows.first()));
  await rows.first().press("End");
  check(9, await focused(rows.last()));
  await rows.last().press("Escape");
  check(10, await focused(input));
  await rows.nth(1).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("link", { name: "成员", exact: true }).waitFor();
  const memberUrl = new URL(await dialog.getByRole("link", { name: "成员", exact: true }).getAttribute("href"), baseURL);
  const id = memberUrl.searchParams.get("organization");
  check(11, !!id && new URL(page.url()).searchParams.get("organization") === id);
  const copy = dialog.getByTestId("organization-copy-id");
  if (await copy.isVisible()) {
    await page.context().grantPermissions(["clipboard-write", "clipboard-read"]);
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(id);
  }
  check(12, await copy.isVisible());
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(rows.nth(1)).toBeFocused();
  await input.fill("Platform QA");
  const refresh = page.getByRole("search").getByRole("button", { name: "刷新", exact: true });
  check(13, await refresh.isDisabled());
  await input.press("Enter");
  await expect(rows).toHaveCount(1);
  await input.press("Escape");
  check(14, await input.inputValue() === "");
  await input.fill("no-results-9182");
  await input.press("Enter");
  await page.getByText("没有匹配的正式组织。", { exact: true }).waitFor();
  const recover = page.getByTestId("organizations-show-all");
  check(15, await recover.isVisible());
  if (await recover.isVisible()) {
    await recover.click();
    await rows.nth(1).waitFor();
    await expect(input).toBeFocused();
    if (process.env.ADMIN_SCREENSHOT) await page.screenshot({ path: process.env.ADMIN_SCREENSHOT });
  }
} finally {
  await browser.close();
}
expect(failed).toEqual([]);
