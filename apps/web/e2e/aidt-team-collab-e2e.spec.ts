import { test, expect } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Live Multi-User AIDT Cloud Collaboration E2E (Invite -> Accept -> Admin Edit -> Data Sharing)
 */
const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  path.resolve(process.cwd(), "test-results/aidt-team-collab");

test.describe("AIDT Multi-User Cloud Collaboration E2E (Invite, Accept, Admin Edit & Share)", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test("Admin invites teammate, teammate accepts & receives live data, admin edits member, and enables share link", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    const baseUrl = process.env.PLAYWRIGHT_BASE_URL || "";
    await page.goto(`${baseUrl}/aidt?guest=1`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("aidt-studio-team-collab-toggle")).toBeVisible({
      timeout: 25_000,
    });

    // 1. Open Team & Share Drawer
    await page.getByTestId("aidt-studio-team-collab-toggle").click();
    await expect(page.getByTestId("aidt-team-collab-drawer")).toBeVisible();
    await expect(page.getByTestId("aidt-collab-members-panel")).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "aidt-collab-01-members-admin.png"),
      fullPage: false,
    });

    // 2. Switch to Invites tab -> Admin sends invite to Bob
    await page.getByTestId("aidt-collab-tab-invites").click();
    await page.getByTestId("aidt-invite-email-input").fill("bob@aidt-team.edu");
    await page.getByTestId("aidt-invite-name-input").fill("Bob 队员");
    await page.getByTestId("aidt-send-invite-btn").click();
    await expect(page.getByTestId("aidt-collab-notice")).toContainText("加入码");
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "aidt-collab-02-invite-sent.png"),
      fullPage: false,
    });

    // Extract the 6-char invite code from the notice text & accept via API as Bob
    const noticeText = await page.getByTestId("aidt-collab-notice").innerText();
    const codeMatch = /[A-Z0-9]{6}/.exec(noticeText);
    expect(codeMatch).not.toBeNull();
    const inviteCode = codeMatch![0]!;

    const acceptRes = await page.request.post(
      `${baseUrl}/api/aidt-cloud/invitations/${encodeURIComponent(inviteCode)}/accept`,
      {
        headers: {
          "x-aidt-actor-id": "e2e-bob",
          "x-aidt-actor-name": "Bob 队员",
          "x-aidt-actor-email": "bob@aidt-team.edu",
        },
        data: {},
      },
    );
    expect(acceptRes.ok()).toBe(true);
    const acceptBody = (await acceptRes.json()) as {
      ok: boolean;
      workshop?: { id: string; title: string };
    };
    expect(acceptBody.ok).toBe(true);
    expect(acceptBody.workshop?.id).toBeTruthy();

    // 3. Refresh Members tab -> Bob now appears -> Admin edits Bob's name & promotes role
    await page.getByTestId("aidt-collab-tab-members").click();
    await page.getByTestId("aidt-collab-refresh-btn").click();
    await expect(page.getByTestId("aidt-collab-members-panel")).toContainText("Bob 队员");

    const editBtns = page.locator('[data-testid^="aidt-edit-member-btn-"]');
    await editBtns.last().click();
    await page.getByTestId("aidt-edit-member-name-input").fill("Bob（副组长）");
    await page.getByTestId("aidt-edit-member-role-select").selectOption("admin");
    await page.getByTestId("aidt-save-member-edit-btn").click();
    await expect(page.getByTestId("aidt-collab-members-panel")).toContainText("Bob（副组长）");
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "aidt-collab-03-member-edited.png"),
      fullPage: false,
    });

    // 4. Switch to Data Share tab -> enable link_edit sharing & verify live activity feed
    await page.getByTestId("aidt-collab-tab-share").click();
    await page.getByTestId("aidt-share-mode-link_edit").click();
    await expect(page.getByTestId("aidt-share-url-input")).toBeVisible();
    await expect(page.getByTestId("aidt-collab-activity-feed")).toContainText("Bob");
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "aidt-collab-04-data-share-live.png"),
      fullPage: false,
    });
  });
});
