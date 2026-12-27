import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const baseURL = process.env.ADMIN_URL;
const sessions = process.env.ADMIN_SESSIONS;
if (!sessions || !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
  throw Error("Provide local ADMIN_URL and ADMIN_SESSIONS with org.state.json and platform.state.json");
}
const result = [];
function check(id, ok, evidence) {
  result.push([id, Boolean(ok)]);
  console.log(id, ok ? "PASS" : "FAIL", evidence);
}
const paused = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const focused = loc => loc.evaluate(el => el === document.activeElement);
async function walk(browser, role, kind, boundary) {
  const context = await browser.newContext({
    baseURL, viewport: { width: 1360, height: 880 }, locale: "zh-CN",
    storageState: join(sessions, role + ".state.json"),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const prefix = (role === "org" ? "org-author" : "platform") + "-" + kind;
  const root = page.getByTestId(prefix + "-catalog");
  const rows = root.locator("[data-entry]");
  const field = root.getByRole("searchbox");
  const detail = root.getByTestId(prefix + "-detail");
  const count = root.getByTestId(prefix + "-count");
  const tabs = root.getByRole("group").first().getByRole("button");
  const screen = page.getByTestId("shell-main");
  const mode = boundary ? "edge" : "live";
  const image = async name => {
    if (process.env.CATALOG_OUTPUT) await page.screenshot({ path: join(process.env.CATALOG_OUTPUT, name + ".png") });
  };
  let cursors = 0;
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  if (boundary) {
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw Error("denied"); } } }));
    await page.route(url => url.pathname.endsWith("/ai-catalog") && url.searchParams.get("kind") === kind, async route => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      if (cursor) {
        cursors++;
        if (cursors === 1) {
          await slow;
          return route.fulfill({ status: 503, json: { error: "unavailable" } });
        }
      }
      const entries = Array.from({ length: cursor ? 1 : 20 }, (_, n) => {
        const i = cursor ? 21 : n + 1;
        return {
          orgId: null, scope: "public", kind, entityType: kind, name: "运营分析 " + i,
          description: i <= 2 ? "汇总问题及处理进度。\n".repeat(72) : "汇总问题及处理进度。",
          enabled: true, published: true, authoredByMe: false, avatarUrl: null,
          id: "agent-" + i + "-" + "a".repeat(150), versionId: "v" + i,
        };
      });
      return route.fulfill({ json: { entries, nextCursor: cursor ? null : "next" } });
    });
  }
  try {
    await page.goto("/" + role + "-admin/" + kind + "?screen=manage", { waitUntil: "domcontentloaded", timeout: 120000 });
    await count.waitFor({ timeout: 120000 });
    console.log(mode, prefix, await count.innerText());
    if (!boundary) {
      await rows.first().waitFor();
      if (kind === "agent") {
        await field.fill("no-result-8761");
        await expect(root.getByTestId(prefix + "-no-match")).toBeVisible();
        await root.getByRole("button", { name: "清空筛选" }).click();
        await expect(field).toBeFocused();
        await rows.first().press("Enter");
        await expect(detail).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(rows.first()).toBeFocused();
        return;
      }
      await field.fill("AIDT");
      await paused(page);
      const counter = await count.innerText();
      check("01-" + role, counter.includes("已加载") && await rows.count() > 0, counter);
      await field.press("Escape");
      // Another page can append while ArrowUp is being dispatched.
      const loaded = await rows.count();
      await field.press("ArrowUp");
      const last = await rows.evaluateAll(items => items.indexOf(document.activeElement));
      check("02-" + role, loaded > 1 && last >= loaded - 1, last);
      await rows.first().focus();
      await page.keyboard.press("ArrowUp");
      check("03-" + role, await focused(field), "first to search");
      await rows.first().focus();
      await page.keyboard.press("PageDown");
      const index = await rows.evaluateAll(items => items.indexOf(document.activeElement));
      await page.keyboard.press("PageUp");
      check("04-" + role, index > 1 && await focused(rows.first()), index);
      await rows.first().press("Enter");
      await paused(page);
      check("05-" + role, await focused(detail), "Enter opens detail");
      await page.keyboard.press("Escape");
      await paused(page);
      await expect(rows.first()).toBeFocused();
      await tabs.first().focus();
      await page.keyboard.press("ArrowRight");
      check("06-" + role, await focused(tabs.nth(1)) && await tabs.first().getAttribute("aria-pressed") === "true", "move without fetching");
      if (role === "org") {
        const hint = await rows.first().innerText();
        check("07", hint.includes("平台"), hint.slice(0,65));
      } else {
        await page.setViewportSize({ width: 960,height:640 });
        await paused(page);
        const hint = await rows.first().innerText();
        check("08", hint.includes("已启用"), hint.slice(0,65));
        await image("narrow");
      }
      return;
    }
    await detail.waitFor();
    const copy = detail.getByRole("button", { name: "复制ID" });
    const box = await copy.boundingBox();
    check("09", box.width >= 32 && box.height >= 32, [box.width, box.height]);
    await copy.click();
    await expect(detail.getByRole("status")).toBeVisible();
    const code = detail.locator("code").first();
    const selectable = await code.evaluate(el => document.getSelection().toString() === el.textContent);
    check("10", selectable, "copy blocked, ID selected");
    await detail.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await paused(page);
    const pinned = await detail.evaluate(el => el.querySelector("button[aria-label='关闭详情']").getBoundingClientRect().top >= el.getBoundingClientRect().top - 1);
    check("11", pinned, "sticky controls");
    await rows.nth(1).click();
    await rows.first().click();
    await detail.evaluate(el => { el.scrollTop = 240; });
    await rows.nth(1).click();
    await paused(page);
    const top = await detail.evaluate(el => el.scrollTop);
    check("12", top === 0, top);
    await page.setViewportSize({width:390,height:844});
    await paused(page);
    await rows.nth(2).click();
    await detail.waitFor();
    await paused(page);
    check("13", !cursors && !await page.getByRole("button",{name:"加载更多"}).isVisible(), cursors);
    await detail.getByRole("button", {name:"关闭详情"}).click();
    await rows.last().scrollIntoViewIfNeeded();
    await expect.poll(() => cursors).toBeGreaterThan(0);
    await paused(page);
    const loading = await screen.getByText("加载中…", { exact: true }).isVisible();
    check("14", loading, "loading next page");
    release();
    const alert = screen.getByRole("alert").last();
    await alert.waitFor();
    const retry = screen.getByRole("button",{name:/加载更多|重试/}).last();
    const near = Math.abs((await alert.boundingBox()).y - (await retry.boundingBox()).y) < 160;
    await retry.click();
    await expect(rows).toHaveCount(21);
    check("15", near && cursors === 2, [near,cursors]);
    await image("retry");
  } finally {
    release();
    await context.close();
  }
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const role of ["platform", "org"]) {
      for (const kind of ["skill", "agent"]) await walk(browser, role, kind, false);
    }
    await walk(browser, "platform", "agent", true);
    expect(result.filter(([, ok]) => !ok)).toEqual([]);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
