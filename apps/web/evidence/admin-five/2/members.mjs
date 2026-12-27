import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const baseURL = process.env.ADMIN_URL;
const sessions = process.env.ADMIN_SESSIONS;
if (!sessions || !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
  throw Error("Provide local ADMIN_URL and ADMIN_SESSIONS with org.state.json and platform.state.json");
}
const failures = [];
function check(id, actual) {
  if (!actual) failures.push(id);
  console.log(id, actual ? "PASS" : "FAIL");
}
const browser = await chromium.launch();
async function start(role) {
  const page = await browser.newPage({
    storageState: join(sessions, role + ".state.json"), baseURL, viewport: { width: 960, height: 640 },
  });
  page.setDefaultTimeout(125000);
  await page.goto("/" + role + "-admin/members", { waitUntil: "domcontentloaded" });
  await page.getByTestId(role === "org" ? "org-admin-member-list" : "admin-platform-members-list").waitFor();
  return page;
}
try {
  const p = await start("org");
  const main = p.getByTestId("shell-main");
  const rows = p.getByTestId("org-admin-member-list").locator(":scope > li");
  const search = main.getByRole("searchbox");
  await main.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(main.getByText("2 / 3")).toBeVisible();
  check(1, await rows.first().evaluate(node => node.getBoundingClientRect().top >= 40));
  await search.fill("Administrator Active");
  check(2, (await rows.locator('[data-testid$="-name"]').count()) === 1);
  await search.clear();

  // Preserve the actual reads and inject just an empty screen name plus a delayed inconsistent receipt.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await p.route(/\/organizations\/[^/]+\/members$/, async route => {
    const response = await route.fetch();
    const json = await response.json();
    const named = json.members.find(row => row.displayName === "测试成员 01");
    named.displayName = "  ";
    named.email = "empty-name@example.test";
    await route.fulfill({ response, json });
  });
  await p.route(/\/organizations\/[^/]+\/members\/[^/]+\/role$/, async route => {
    if (route.request().method() === "OPTIONS") return route.continue();
    await held;
    await route.fulfill({ json: { userId: "other", previousOrgRole: "consultant", orgRole: "admin" } });
  });
  const refresh = main.getByRole("button", { name: "刷新成员" });
  await refresh.click();
  await rows.getByText("empty-name@example.test", { exact: true }).first().waitFor();
  await search.fill("empty-name@example.test");
  check(3, (await rows.locator('[data-testid$="-name"]').innerText()).includes("empty-name@example.test"));
  const trigger = rows.locator('[data-testid$="-org-role"]');
  await trigger.click();
  await p.locator('[data-testid$="-org-role-option-admin"]').click();
  check(4, await refresh.isDisabled() && await rows.getByText(/正在保存/).isVisible());
  release();
  await expect(trigger).toHaveAttribute("aria-disabled", "false");
  check(5, await rows.getByRole("alert").isVisible() && (await trigger.innerText()).includes("成员"));

  // Always intercept invitations, including POST. No mail transport or link generation.
  await p.route(/\/organizations\/[^/]+\/invites$/, async route => {
    if (route.request().method() === "OPTIONS") return route.continue();
    if (route.request().method() !== "GET") return route.fulfill({ status: 503, json: { error: "unavailable" } });
    const invites = ["pending", "send-failed", "revoked"].map((status, i) => ({
      inviteId: "test" + i, status, invitedBy: "QA", invitedByUserId: "qa",
      email: "invite" + i + "@example.test", expiresAt: "2031-01-01T00:00:00Z",
    }));
    return route.fulfill({ json: { invites } });
  });
  await main.locator('a[href="/org-admin/invites?compose=1"]').click();
  await p.getByTestId("org-admin-invite-test0").waitFor();
  const email = p.getByTestId("org-admin-invite-email");
  const submit = p.getByTestId("org-admin-invite-submit");
  await email.fill("test@bad");
  await email.press("Tab");
  check(6, await submit.isDisabled() && await p.getByTestId("err-invite-email").isVisible());
  await email.clear();
  await email.evaluate(node => {
    const data = new DataTransfer();
    data.setData("text/plain", "one@example.test\ntwo@example.test");
    node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  check(7, await main.getByText("每次请输入一个邮箱地址。").isVisible());
  await email.fill("next@example.test");
  await expect(submit).toBeEnabled();
  await search.fill("invite1");
  check(8, /1/.test(await p.getByTestId("invite-matches").evaluateAll(nodes => nodes[0]?.textContent ?? "")));
  await search.clear();
  const attention = p.getByTestId("invite-attention");
  if (await attention.isVisible()) await attention.click();
  check(9, await p.getByTestId("org-admin-invite-test1").isVisible() && !await p.getByTestId("org-admin-invite-test0").isVisible());
  await submit.click();
  const error = p.getByTestId("org-admin-invite-banner");
  await error.waitFor();
  const dismiss = error.getByRole("button", { name: "关闭" });
  check(10, await dismiss.isVisible() && await email.inputValue() === "next@example.test");
  if (await dismiss.isVisible()) {
    await dismiss.click();
    await expect(error).toHaveCount(0);
  }
  await p.close();

  const platform = await start("platform");
  const list = platform.getByTestId("admin-platform-members-list");
  const platformSearch = platform.getByTestId("shell-main").getByRole("searchbox");
  const accounts = list.locator(":scope > li");
  const height = await accounts.first().evaluate(node => node.getBoundingClientRect().height);
  console.log("First platform row at 960px", height);
  check(11, height < 185);
  check(12, await list.getByText("邮箱已验证", { exact: true }).count() > 0);
  await platformSearch.fill("已验证");
  check(13, await list.isVisible() && !await list.getByText("邮箱未验证").count());
  await platformSearch.fill("platform-admin@workspacex.test");
  check(14, await list.getByText("我", { exact: true }).isVisible());
  await platformSearch.clear();
  const next = platform.getByTestId("platform-member-next-bottom");
  if (await next.isVisible()) await next.click();
  check(15, await accounts.count() < 25 && await accounts.first().evaluate(node => node.getBoundingClientRect().top >= 40));
  if (process.env.ADMIN_SCREENSHOT) {
    await platformSearch.fill("测试成员 0");
    await platform.screenshot({ path: process.env.ADMIN_SCREENSHOT });
  }
} finally {
  await browser.close();
}
expect(failures, "Regression checks").toEqual([]);
