import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

async function login(page: Page, owner: boolean) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(owner ? FULLSTACK_E2E.collaborationAdminEmail : FULLSTACK_E2E.collaborationMemberEmail);
  await page.getByTestId("login-password").fill(owner ? FULLSTACK_E2E.collaborationAdminPassword : FULLSTACK_E2E.collaborationMemberPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/aidt");
  await expect(page.getByTestId("aidt-home")).toBeVisible();
}

// Run with the isolated fullstack fixture and the built embedded Studio.
test("project membership and independent AIDT workshops across two signed-in browsers", async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const name = "AIDT QA " + randomUUID().slice(0, 8);
  await login(page, true);
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(name);
  await page.getByTestId("project-new-create").click();
  await expect(page.getByTestId("aidt-project-groups")).toBeVisible();
  await page.getByRole("link", { name: "项目成员", exact: true }).click();
  const org = page.getByTestId("aidt-invite-from-org");
  await org.getByRole("searchbox").fill(FULLSTACK_E2E.collaborationMemberEmail);
  const memberOption = org.getByRole("checkbox", { name: FULLSTACK_E2E.collaborationMemberEmail });
  await memberOption.check();
  const invited = page.waitForResponse(response => response.request().method() === "POST" &&
    new URL(response.url()).pathname.endsWith("/invitations/organization"));
  await org.getByRole("button", { name: /发送邀请/ }).click();
  const receipt = await invited;
  expect(receipt.ok()).toBeTruthy();
  expect(receipt.request().postDataJSON()).toEqual({ projectId: expect.any(String), userIds: [expect.any(String)] });
  // A pending email is not a membership, even if the isolated fixture has no mail transport.
  await expect(page.getByTestId("project-invite-pending-list")).toContainText(FULLSTACK_E2E.collaborationMemberEmail);
  await expect(page.getByTestId("aidt-project-members").getByRole("heading", { name: "项目成员 (1)" })).toBeVisible();
  await expect(page.getByTestId("aidt-invite-by-link")).toBeVisible();
  await page.getByTestId("project-invite-url-generate").click();
  const inviteUrl = await page.getByTestId("project-invite-url-value").inputValue();
  const invitation = new URL(inviteUrl);
  await page.getByRole("link", { name: "项目小组" }).click();
  const card = (p: Page, group: string) => p.getByRole("listitem").filter({ has: p.getByRole("heading", { name: group, exact: true }) });
  for (const group of ["访谈组", "观察组"]) {
    await page.getByRole("button", { name: "新建小组" }).click();
    await page.getByRole("dialog").getByLabel("小组名称").fill(group);
    await page.getByRole("dialog").getByRole("button", { name: "创建小组" }).click();
    await expect(card(page, group)).toBeVisible();
    await expect(card(page, group)).toContainText("暂无成员");
    await expect(card(page, group)).not.toContainText(/#Design Thinking|#进行中/);
  }

  const open = async (p: Page, group: string) => {
    await card(p, group).getByRole("link", { name: "进入工作坊" }).click();
    const frame = p.frameLocator('[data-testid="aidt-studio-iframe"]');
    await frame.locator('.dt-hex-btn[data-step="0"]').click();
    await expect(p.getByTestId("aidt-studio-team-collab-toggle")).toHaveCount(0);
    await expect(frame.locator("#chat-input")).toBeVisible();
    return frame;
  };
  const member = await browser.newPage({ baseURL });
  try {
    await login(member, false);
    await expect(member.getByRole("link").filter({ hasText: name })).toHaveCount(0);
    await member.goto(invitation.pathname + invitation.search);
    await member.getByTestId("project-join-accept-button").click();
    await expect(member.getByTestId("aidt-project-groups")).toBeVisible();
    await card(member, "访谈组").getByRole("button", { name: "加入小组" }).click();
    await expect(card(member, "访谈组")).toContainText("1 人");
    await member.reload();
    await expect(card(member, "访谈组")).toContainText("1 人");
    await expect(card(member, "访谈组")).toContainText("Collaboration member");
    await expect(card(member, "访谈组")).not.toContainText(/#Design Thinking|#进行中/);
    const frame = await open(member, "访谈组");
    const input = "设计任务 " + name + "。居民在社区食堂排队时看不清菜单，经常需要反复询问。";
    await frame.locator("#chat-input").fill(input);
    const saved = member.waitForResponse(r => r.url().includes("/steps/0/message"));
    await frame.locator("#chat-input").press("Enter");
    expect((await saved).ok()).toBeTruthy();

    const first = await open(page, "访谈组");
    await expect(first.locator("body")).toContainText(input);
    await page.getByTestId("aidt-studio-back").click();
    const second = await open(page, "观察组");
    await expect(second.locator("body")).not.toContainText(input);
    await member.goto(page.url());
    await expect(member.getByTestId("aidt-project-groups").getByRole("alert")).toBeVisible();
    await expect(member.getByTestId("aidt-studio-iframe")).toHaveCount(0);
  } finally {
    await member.close();
  }
});
