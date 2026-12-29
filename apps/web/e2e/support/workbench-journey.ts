import { expect, type Page } from "@playwright/test";

/** These journeys need a persisted, empty project thread before they can edit its roster. */
export async function createNamedWorkbenchThread(
  page: Page,
  title: string,
  projectId: string,
  visibilityScope: "private" | "plenary" = "private",
): Promise<string> {
  const token = await page.evaluate(() => localStorage.getItem("wsx.sessionToken"));
  const response = await page.request.post("/__fullstack_api/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      op: "create",
      projectId,
      threadId: null,
      groupId: null,
      title: null,
      visibilityScope,
      expectedVersion: null,
      reason: null,
    },
  });
  expect(response.ok()).toBe(true);
  const threadId = (await response.json()).threadId as string;
  await page.goto(`/chat/${encodeURIComponent(threadId)}?projectId=${encodeURIComponent(projectId)}`);
  const card = page.getByTestId(`chat-thread-${threadId}`);
  await expect(card).toHaveAttribute("data-selected", "true");
  await expect(card).toBeVisible();
  await card.locator("..").getByTestId("chat-thread-card-menu-trigger").click();
  await page.getByTestId("chat-thread-rename").click();
  await page.getByTestId("chat-thread-title-input").fill(title);
  await page.getByTestId("chat-thread-title-submit").click();
  await expect(card).toContainText(title);
  const detail = await page.request.get(`/__fullstack_api/chat/threads/${threadId}?projectId=${projectId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(detail.ok()).toBe(true);
  expect((await detail.json()).thread.projectId).toBe(projectId);
  return threadId;
}

export async function openWorkbenchRoster(page: Page): Promise<void> {
  const tab = page.getByTestId("chat-task-workbench-inspector-tab-roster");
  const expand = page.getByTestId("chat-task-workbench-inspector-expand");
  const overview = page.getByTestId("chat-session-overview").getByRole("button", { name: /^(助手|Assistants)(?:\s|$)/u });
  await expect(tab.or(expand).or(overview).first()).toBeVisible();
  if (await expand.isVisible() && !await tab.isVisible()) {
    await expand.click();
  }
  await expect(tab.or(overview).first()).toBeVisible();
  if (await overview.isVisible()) await overview.click();
  else await tab.click();
  await expect(page.getByTestId("chat-roster-edit")).toBeVisible();
}
