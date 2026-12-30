import { test, expect, type Page } from "@playwright/test";

/**
 * #2512 —— IconRail 短视口策略（PR #2513，rev-feature 复核要求的真实浏览器证据）。
 *
 * 目标页 `/kitchen-sink`：`AppShell` 包裹、mock identity、不读 DB、不需要登录态
 * （同 `axe-keyboard-focus.spec.ts` 的理由）。左侧 rail 就是生产同一份 `IconRail`。
 *
 * 四档高度 380 / 500 / 640 / 900 逐一断言：
 *   1. 页面本身与 nav 都不滚动，只有中段 `rail-scroll` 滚动；
 *   2. 头像（个人菜单触发器）与顶部组织菜单始终在视口内；
 *   3. 每一个一级入口都可达（滚到它就在视口内）；
 *   4. 键盘 Tab / Shift+Tab 走遍入口：焦点元素自动滚入视口、有可见焦点环（浅色 + 深色）；
 *      Enter 真的导航；
 *   5. 所有高度同时显示应用图标和名称，hover / focus 显示 tooltip；
 *   6. 底部个人菜单在最矮视口也能打开且弹层在视口内。
 * 最后一条是反证：把中段的 overflow 撤掉，头像就掉出视口——证明上面的断言不是空转。
 */
const WIDTH = 1200;
const HEIGHTS = [380, 500, 640, 900] as const;

async function gotoRail(page: Page, height: number) {
  await page.setViewportSize({ width: WIDTH, height });
  await page.goto("/kitchen-sink");
  await expect(page.getByTestId("shell-rail")).toBeVisible();
}

function inViewport(box: { x: number; y: number; width: number; height: number } | null, height: number) {
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(height + 0.5);
}

async function hasFocusRing(page: Page, testid: string) {
  return page.getByTestId(testid).evaluate((el) => {
    const s = getComputedStyle(el);
    return s.boxShadow !== "none" || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0);
  });
}

test.describe("IconRail 短视口三段布局", () => {
  test("短视口中键盘可固定应用，标题和侧栏选项保持可见，Esc 返回入口", async ({ page }) => {
    await gotoRail(page, 380);
    const trigger = page.getByTestId("rail-apps");
    await trigger.press("Enter");
    const menu = page.getByRole("menu", { name: "全部应用" });
    const mode = menu.getByTestId("rail-mode-all");
    const close = menu.getByRole("menuitem", { name: "关闭应用菜单" });
    await expect(close).toBeFocused();
    await expect(mode).toBeInViewport();
    await page.keyboard.press("End");
    await expect(mode).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByTestId("rail-mode-favorites")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    const pin = menu.getByRole("menuitemcheckbox").last();
    await expect(pin).toBeFocused();
    await expect(pin).toBeInViewport();
    const checked = await pin.getAttribute("aria-checked");
    await page.keyboard.press("Space");
    await expect(pin).toHaveAttribute("aria-checked", checked === "true" ? "false" : "true");
    await expect(close).toBeInViewport();
    await expect(mode).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  for (const height of HEIGHTS) {
    test(`高度 ${height}px：只有中段滚动，头像/组织菜单固定可见，每个入口可达`, async ({ page }) => {
      await gotoRail(page, height);

      // 1. 页面与 nav 自身不滚动
      const overflow = await page.evaluate(() => ({
        doc: document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight,
        nav: (() => {
          const n = document.querySelector('[data-testid="shell-rail"]')!;
          return n.scrollHeight - n.clientHeight;
        })(),
      }));
      expect(overflow.doc).toBeLessThanOrEqual(1);
      expect(overflow.nav).toBeLessThanOrEqual(1);

      // 2. 顶部组织菜单 + 底部头像在视口内
      inViewport(await page.getByTestId("org-switcher").boundingBox(), height);
      inViewport(await page.getByTestId("rail-profile-menu").boundingBox(), height);

      // 3. 通过「全部」切换到全部常驻后，每个入口均可达。
      await page.getByTestId("rail-apps").click();
      inViewport(await page.getByTestId("rail-app-picker").boundingBox(), height);
      await page.getByTestId("rail-mode-all").click();
      const scroll = page.getByTestId("rail-scroll");
      const links = page.locator('[data-testid="rail-scroll"] a[data-testid^="rail-"]');
      const count = await links.count();
      // 校验固定入口，AIDT 和后台入口随环境及权限变化。
      const expected = ["home", "chat", "consulting", "whiteboard", "research", "interview", "recording", "survey", "design-workbench", "brain"];
      const ids = await links.evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
      expect(ids).toEqual(expect.arrayContaining(expected.map((key) => `rail-${key}`)));
      for (let i = 0; i < count; i++) {
        await links.nth(i).scrollIntoViewIfNeeded();
        await expect(links.nth(i)).toBeInViewport();
      }
      const scrolled = await page.evaluate(() => ({
        win: window.scrollY,
        nav: document.querySelector('[data-testid="shell-rail"]')!.scrollTop,
      }));
      expect(scrolled.win).toBe(0);
      expect(scrolled.nav).toBe(0);
      // 头像滚完仍在视口内
      inViewport(await page.getByTestId("rail-profile-menu").boundingBox(), height);
      // 高度不够时中段真的在滚（反过来，高度够时不该有滚动量）
      const zone = await scroll.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
      if (height <= 400) expect(zone.sh).toBeGreaterThan(zone.ch);
      if (height >= 900) expect(zone.sh).toBeLessThanOrEqual(zone.ch + 1);
    });

    test(`高度 ${height}px：键盘 Tab / Shift+Tab 走遍入口，焦点可见且自动滚入视口，Enter 导航`, async ({ page }) => {
      await gotoRail(page, height);
      const links = page.locator('[data-testid="rail-scroll"] a[data-testid^="rail-"]');
      const ids = await links.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!));
      const first = ids[0];
      const last = ids[ids.length - 1];
      if (!first || !last) throw new Error("rail 没有一级入口");

      // 从第一个入口起 Tab 到最后一个
      await page.getByTestId(first).focus();
      for (const [i, id] of ids.entries()) {
        if (i > 0) await page.keyboard.press("Tab");
        await expect(page.getByTestId(id)).toBeFocused();
        await expect(page.getByTestId(id)).toBeInViewport();
        expect(await hasFocusRing(page, id), `${id} 缺焦点环（浅色）`).toBe(true);
      }
      // Shift+Tab 回到第一个
      for (const id of ids.slice(0, -1).reverse()) {
        await page.keyboard.press("Shift+Tab");
        await expect(page.getByTestId(id)).toBeFocused();
        await expect(page.getByTestId(id)).toBeInViewport();
      }
      // 头像仍固定可见
      inViewport(await page.getByTestId("rail-profile-menu").boundingBox(), height);

      // 深色主题下焦点环同样可见
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await page.getByTestId(last).focus();
      expect(await hasFocusRing(page, last), "缺焦点环（深色）").toBe(true);
      await page.evaluate(() => document.documentElement.classList.remove("dark"));

      // Enter 真的导航
      const target = page.getByTestId("rail-home");
      const href = await target.getAttribute("href");
      if (!href) throw new Error("rail-home 没有 href");
      await target.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((u) => u.pathname === href, { timeout: 30_000 });
    });

    test(`高度 ${height}px：显示名称、hover 和键盘 focus 均显示提示`, async ({ page }, testInfo) => {
      await gotoRail(page, height);
      const chat = page.getByTestId("rail-chat");
      await expect(chat).toHaveText("对话");
      await expect(chat).toHaveAttribute("aria-label", "对话");
      await chat.hover();
      await expect(page.getByTestId("rail-tooltip-chat")).toBeVisible();
      await expect(page.getByTestId("rail-tooltip-chat")).toHaveText("对话");
      await page.mouse.move(WIDTH - 10, 10);
      await chat.focus();
      await expect(page.getByTestId("rail-tooltip-chat")).toBeVisible();
      await expect(page.getByTestId("rail-more")).toHaveCount(0);
      await expect(page.getByTestId("rail-agent-directory")).toHaveCount(0);
      await expect(page.getByTestId("rail-work-skill-catalog")).toHaveCount(0);
      if (height === 900) await page.screenshot({ path: testInfo.outputPath("labeled-navigation.png") });
      await expect(page.getByTestId("rail-feedback-drafts")).toHaveCount(0);
      await expect(page.getByTestId("rail-survey")).toHaveCount(0);
      await page.getByTestId("rail-apps").click();
      await page.getByTestId("rail-pin-survey").click();
      await page.getByTestId("rail-pin-design-workbench").click();
      await page.keyboard.press("Escape");
      for (const key of ["whiteboard", "recording", "survey", "design-workbench"]) {
        const link = page.getByTestId(`rail-${key}`);
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeInViewport();
        await expect(link).toHaveText((await link.getAttribute("aria-label"))!);
      }
    });
  }

  test("最矮视口 380px：底部个人菜单能打开，弹层整个在视口内", async ({ page }) => {
    await gotoRail(page, 380);
    await page.getByTestId("rail-profile-menu").click();
    const menu = page.getByTestId("rail-personal-menu");
    await expect(menu).toBeVisible();
    inViewport(await menu.boundingBox(), 380);
    await expect(page.getByTestId("personal-menu-profile")).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "反馈草稿" })).toHaveAttribute("href", "/studio/feedback-drafts");
  });

  test("反证：还原修复前布局（中段不滚动）后头像掉出 380px 视口——断言不是空转", async ({ page }) => {
    await gotoRail(page, 380);
    inViewport(await page.getByTestId("rail-profile-menu").boundingBox(), 380);
    await page.addStyleTag({
      content: [
        // In V2 the middle section also contains the fixed app picker. Undo
        // both flex constraints to reproduce the old, non-scrolling layout.
        '[data-testid="shell-rail"] > :has(> [data-testid="rail-scroll"]){flex:none!important;min-height:auto!important}',
        '[data-testid="rail-scroll"]{overflow:visible!important;flex:none!important;min-height:auto!important}',
      ].join("\n"),
    });
    const box = await page.getByTestId("rail-profile-menu").boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeGreaterThan(380);
  });
});
