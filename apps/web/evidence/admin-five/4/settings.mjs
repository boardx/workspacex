// Uses disposable, local-only operator sessions. No live email or telemetry writes.
import { chromium, expect } from "@playwright/test";
import { join } from "node:path";
const { ADMIN_URL: baseURL, ADMIN_SESSIONS: sessions, ADMIN_SHOTS: shots } = process.env;
const loopback = url => ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
if (!baseURL || !loopback(baseURL) || !sessions) throw Error("Local ADMIN_URL and ADMIN_SESSIONS are required");
const browser = await chromium.launch();
async function open(role) {
  const page = await browser.newPage({
    storageState: join(sessions, role + ".state.json"), baseURL, viewport: { width: 960, height: 640 },
  });
  page.setDefaultTimeout(45000);
  await page.route("**/*", route => loopback(route.request().url()) ? route.continue() : route.abort());
  return page;
}
async function visit(page, path) {
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 180000 });
}
async function screenshot(locator, name) {
  if (shots) await locator.screenshot({ path: join(shots, name + ".png") });
}

async function organization() {
  const p = await open("org");
  const find = id => p.getByTestId("home-config-" + id);
  const title = find("title");
  const restore = p.getByTestId("home-theme-restore");
  const path = "/org-admin/home-config";
  await visit(p, path);
  const original = await title.inputValue();
  await expect(restore).toBeDisabled();
  await p.getByRole("textbox", { name: "主色色值", exact: true }).fill("#123456");
  await restore.click();
  await expect(restore).toBeDisabled();
  await title.fill("  ");
  await find("tab-layout").click();
  await find("fix-errors").click();
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute("aria-invalid", "true");
  // A temporary title is written only in the expressly selected disposable local environment.
  if (process.env.ADMIN_DISPOSABLE === "1") {
    const draft = "管理验收 " + Date.now();
    const saved = p.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/home-config"));
    await title.fill(draft);
    await find("tab-preview").click();
    await find("preview-save").press("Control+s");
    expect((await saved).ok()).toBe(true);
    try {
      await expect(find("preview-status")).toBeVisible();
      await visit(p, path);
      await expect(title).toHaveValue(draft);
    } finally {
      await visit(p, path);
      if ((await title.inputValue()) === draft) {
        await title.fill(original);
        await find("save").click();
        await expect(p.getByTestId("saved")).toBeVisible();
        await visit(p, path);
        await expect(title).toHaveValue(original);
      }
    }
    console.log("Home configuration saved, reloaded, restored and reloaded");
  } else await title.fill(original);

  // The local organization has no enabled skills. Force a full picker and verify filtering.
  await p.route("**/skills?*", route => route.fulfill({ json: { items: [
    ...Array.from({ length: 45 }, (_, i) => ({
      skillId: "skill-" + i, name: "推荐工具 " + i, status: "已启用",
    })),
    { skillId: "off", name: "Unavailable", status: "已停用" },
  ] } }));
  const unexpectedWrites = [];
  await p.route("**/organizations/*/home-config", route => {
    if (route.request().method() === "GET") return route.fallback();
    unexpectedWrites.push(route.request().method());
    return route.abort();
  });
  await find("tab-content").click();
  const opener = find("add-recommendation");
  await opener.click();
  const search = find("candidate-search");
  await expect(search).toBeFocused();
  const chips = p.locator('[data-testid^="home-config-picker-skill-"]');
  await expect(chips).toHaveCount(45);
  expect(await chips.first().evaluate(el => {
    const viewport = el.parentElement.parentElement;
    return viewport.scrollHeight > viewport.clientHeight && el.offsetHeight >= 36;
  })).toBe(true);
  await search.fill("不存在");
  await expect(chips).toHaveCount(0);
  await search.press("Enter");
  await expect(search).toHaveValue("不存在");
  await find("picker").getByRole("button", { name: "清空搜索" }).click();
  await expect(search).toBeFocused();
  await search.fill("推荐工具 ４４");
  await search.press("Enter");
  await expect(chips.first()).toBeDisabled();
  await find("recommendation-note-skill-skill-44").fill("首选");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("推荐工具 11");
  await search.press("ArrowDown");
  await expect(chips.first()).toBeFocused();
  await chips.first().press("Enter");
  await find("skills").getByRole("button", { name: "上移 推荐工具 11" }).click();
  await expect(find("skills").getByRole("button", { name: "下移 推荐工具 11" })).toBeFocused();
  const rows = find("skills").getByRole("listitem");
  await expect(rows.first()).toContainText("推荐工具 11");
  await expect(rows.last().getByRole("textbox")).toHaveValue("首选");
  await screenshot(find("skills"), "recommendations");
  await search.press("Escape");
  await search.press("Escape");
  await expect(opener).toBeFocused();
  await expect(find("picker")).toHaveCount(0);
  await p.setViewportSize({ width: 390, height: 844 });
  expect(await p.getByTestId("shell-main").evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true);
  expect(unexpectedWrites).toEqual([]);
  await p.context().close();
  console.log("Organization picker, keyboard, order, draft and mobile layout OK");
}

async function platform() {
  const p = await open("platform");
  await visit(p, "/platform-admin/telemetry");
  const panel = p.getByTestId("admin-telemetry-consent");
  await expect(panel).toContainText("已选信号");
  await expect(panel).toContainText("没有配置上报地址");
  await visit(p, "/platform-admin/ops-status");
  await expect(p.locator("#alert-recipients")).toBeDisabled();
  // Only this settings endpoint is simulated. A failed write is retried exactly once.
  const writes = [];
  const data = { monitoringConfigured: true, mailConfigured: true, recipients: ["one@example.org", "two@example.org"], lastObservedAt: null, pendingRetries: 0 };
  await p.route("**/system/service-alerts", route => {
    if (route.request().method() === "PUT") {
      writes.push(route.request().postDataJSON().recipients);
      if (writes.length === 1) return route.fulfill({ status: 400, json: {} });
      data.recipients = writes.at(-1);
    }
    return route.fulfill({ json: data });
  });
  await visit(p, "/platform-admin/ops-status");
  const field = p.locator("#alert-recipients");
  const button = name => p.getByRole("button", { name, exact: true });
  const save = button("保存收件人");
  await field.fill("One@example.org，two@example.org");
  await expect(save).toBeDisabled();
  await field.fill("first@example.org\nbroken");
  await save.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(/broken/);
  await field.fill(Array.from({ length: 11 }, (_, i) => i + "@example.org").join("；"));
  await save.click();
  await expect(field).toHaveAccessibleDescription(/最多可添加 10/);
  await button("撤销更改").click();
  await expect(field).toHaveValue(data.recipients.join(", "));
  await field.fill("alpha@example.org\nBETA@example.org；alpha@example.org");
  await expect(p.getByText("已合并重复地址")).toBeVisible();
  await save.click();
  await expect(button("重试保存")).toBeVisible();
  await expect(field).toHaveValue(/BETA/);
  await button("重试保存").click();
  await expect(field).toHaveValue("alpha@example.org, beta@example.org");
  await field.clear();
  await save.click();
  await expect(p.getByRole("dialog")).toContainText("移除全部 2 位收件人");
  await screenshot(p.getByRole("dialog"), "confirm");
  await button("取消").click();
  expect(writes).toEqual([["alpha@example.org", "beta@example.org"], ["alpha@example.org", "beta@example.org"]]);
  await save.click();
  await button("确认关闭").click();
  await expect(p.getByText("未设置收件人")).toBeVisible();
  expect(writes).toHaveLength(3);
  expect(writes[2]).toEqual([]);
  await p.context().close();
  console.log("Reporter state, recipient validation, undo, retry and explicit disable OK");
}
try {
  await organization();
  await platform();
} finally {
  await browser.close();
}
