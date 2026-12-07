import { expect, type Page } from "@playwright/test";

/** Follow the live card's tools link in the same test tab, preserving the bound thread and sources. */
export async function openCardTools(page: Page) {
  await page.getByLabel("讨论选项").click();
  const link = page.getByRole("link", { name: /工具与历史对话/ });
  await expect(link).toBeVisible();
  await page.goto((await link.getAttribute("href"))!);
  await expect(page.getByRole("link", { name: "返回卡片引导" })).toBeVisible();
}

export async function returnToCardGuide(page: Page) {
  await page.getByRole("link", { name: "返回卡片引导" }).click();
  await expect(page.getByTestId("aidt-guide-transcript")).toBeVisible();
}
