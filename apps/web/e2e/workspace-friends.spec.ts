import { expect, test, type Page } from "@playwright/test";
import { workspaceMessaging } from "@repo/contracts";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

const { operations } = workspaceMessaging;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 45_000 });
}

async function messagingRequest(page: Page, path: string, data?: object) {
  const token = await page.evaluate(() => localStorage.getItem("wsx.sessionToken"));
  if (!token) throw new Error("An authenticated test browser is required");
  return page.request.fetch(`/__fullstack_api${path}`, {
    headers: { authorization: `Bearer ${token}` },
    ...(data === undefined ? {} : { method: "POST", data }),
  });
}

async function openWorkspaceMessages(page: Page) {
  await page.getByTestId("rail-workspace-messaging").click();
  await expect(page).toHaveURL(/\/workspace\/messages$/);
  await expect(page.getByRole("textbox", { name: "查找同事" })).toBeVisible();
}

test("同组织好友申请跨浏览器持久化，重复提交和无权处理不改变关系", async ({ browser, page, baseURL }) => {
  test.setTimeout(150_000);
  const recipientContext = await browser.newContext({ baseURL, locale: "zh-CN" });
  const thirdContext = await browser.newContext({ baseURL, locale: "zh-CN" });
  const outsiderContext = await browser.newContext({ baseURL, locale: "zh-CN" });
  try {
    const recipient = await recipientContext.newPage();
    const third = await thirdContext.newPage();
    const outsider = await outsiderContext.newPage();
    await Promise.all([
      signIn(page, FULLSTACK_E2E.collaborationLeadEmail, FULLSTACK_E2E.collaborationLeadPassword),
      signIn(recipient, FULLSTACK_E2E.collaborationMemberEmail, FULLSTACK_E2E.collaborationMemberPassword),
      signIn(third, FULLSTACK_E2E.collaborationAdminEmail, FULLSTACK_E2E.collaborationAdminPassword),
      signIn(outsider, FULLSTACK_E2E.workflowRunsEmail, FULLSTACK_E2E.workflowRunsPassword),
    ]);

    const colleagueResponse = await messagingRequest(page, operations.listColleagues.path);
    expect(colleagueResponse.status()).toBe(200);
    const colleagues = operations.listColleagues.out.parse(await colleagueResponse.json()).items;
    const peer = colleagues.find(person => person.userId === FULLSTACK_E2E.collaborationMemberUserId);
    expect(peer).toBeDefined();
    expect(colleagues.some(person => person.userId === FULLSTACK_E2E.workflowRunsUserId)).toBe(false);
    expect(colleagues.some(person => person.userId === FULLSTACK_E2E.collaborationLeadUserId)).toBe(false);

    await openWorkspaceMessages(page);
    const searchResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return response.request().method() === "GET" && url.pathname.endsWith(operations.listColleagues.path)
        && url.searchParams.get("query") === peer?.displayName;
    });
    await page.getByRole("textbox", { name: "查找同事" }).fill(peer!.displayName);
    const search = await searchResponse;
    expect(search.status()).toBe(200);
    expect(operations.listColleagues.out.parse(await search.json()).items.map(({ userId }) => userId)).toEqual([peer!.userId]);
    await page.getByTestId(`workspace-colleague-${peer!.userId}`).click();
    const sent = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname.endsWith(operations.requestFriend.path));
    await page.getByRole("button", { name: "加好友", exact: true }).click();
    const sentResponse = await sent;
    expect(sentResponse.ok()).toBe(true);
    const relation = operations.requestFriend.out.parse(await sentResponse.json());
    expect(relation).toMatchObject({ direction: "outgoing", state: "pending", version: 1 });
    await expect(page.getByText("已发送好友申请", { exact: true })).toBeVisible();

    const retries = await Promise.all(Array.from({ length: 3 }, () => messagingRequest(
      page, operations.requestFriend.path, { peerUserId: FULLSTACK_E2E.collaborationMemberUserId },
    )));
    for (const retry of retries) {
      expect(retry.ok()).toBe(true);
      expect(operations.requestFriend.out.parse(await retry.json())).toEqual(relation);
    }
    const path = operations.resolveFriendRequest.path.replace(":relationId", relation.relationId);
    const accept = { decision: "accept", expectedVersion: relation.version };
    const blocked = await Promise.all([
      messagingRequest(third, path, accept),
      messagingRequest(outsider, path, accept),
      messagingRequest(outsider, operations.requestFriend.path, { peerUserId: FULLSTACK_E2E.collaborationMemberUserId }),
    ]);
    for (const response of blocked) expect(response.status()).toBe(404);
    const unchanged = await messagingRequest(page, operations.listFriends.path);
    expect(operations.listFriends.out.parse(await unchanged.json()).items).toEqual([relation]);
    const self = await messagingRequest(page, operations.requestFriend.path, { peerUserId: FULLSTACK_E2E.collaborationLeadUserId });
    expect(self.status()).toBe(400);
    expect(await self.json()).toMatchObject({ reasonCode: "SELF_TARGET" });

    await openWorkspaceMessages(recipient);
    await recipient.getByTestId(`workspace-friend-${FULLSTACK_E2E.collaborationLeadUserId}`).click();
    await recipient.getByRole("button", { name: "接受好友申请", exact: true }).click();
    await expect(recipient.getByText("已是好友", { exact: true })).toBeVisible();
    const stale = await messagingRequest(recipient, path, accept);
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({ reasonCode: "VERSION_CHANGED" });

    await Promise.all([page.reload(), recipient.reload()]);
    const actorIds = [FULLSTACK_E2E.collaborationMemberUserId, FULLSTACK_E2E.collaborationLeadUserId];
    for (const [index, actor] of [page, recipient].entries()) {
      await actor.getByTestId(`workspace-friend-${actorIds[index]}`).click();
      await expect(actor.getByText("已是好友", { exact: true })).toBeVisible();
      const response = await messagingRequest(actor, operations.listFriends.path);
      expect(operations.listFriends.out.parse(await response.json()).items).toMatchObject([
        { relationId: relation.relationId, state: "accepted", version: 2 },
      ]);
    }

    await recipient.setViewportSize({ width: 390, height: 844 });
    await recipient.goto("/home");
    await recipient.getByTestId("mobile-tab-workspace-messaging").click();
    await expect(recipient).toHaveURL(/\/workspace\/messages$/);
    await expect(recipient.getByTestId(`workspace-friend-${FULLSTACK_E2E.collaborationLeadUserId}`)).toBeVisible();

    const simultaneous = await Promise.all([
      messagingRequest(page, operations.requestFriend.path, { peerUserId: FULLSTACK_E2E.collaborationAdminUserId }),
      messagingRequest(third, operations.requestFriend.path, { peerUserId: FULLSTACK_E2E.collaborationLeadUserId }),
    ]);
    const pair = await Promise.all(simultaneous.map(async (response) => {
      expect(response.ok()).toBe(true);
      return operations.requestFriend.out.parse(await response.json());
    }));
    expect(pair[0]?.relationId).toBe(pair[1]?.relationId);
    expect(pair.map(({ direction }) => direction).sort()).toEqual(["incoming", "outgoing"]);
    expect(pair.map(({ state, version }) => ({ state, version }))).toEqual([
      { state: "pending", version: 1 }, { state: "pending", version: 1 },
    ]);
    console.log("F01 verified: real directory filter, shared relation, concurrent requests, refresh, mobile navigation, and authorization");
  } finally {
    await Promise.all([recipientContext.close(), thirdContext.close(), outsiderContext.close()]);
  }
});
