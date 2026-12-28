import { expect, type Page } from "@playwright/test";

export async function setShellLocale(page: Page, locale: "en" | "zh-CN") {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768;
  await page.getByTestId(mobile ? "mobile-apps" : "rail-profile-menu").click();
  const toggle = page.getByTestId(mobile ? "mobile-language-toggle" : "rail-language-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("lang") === locale) await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await page.keyboard.press("Escape");
}
