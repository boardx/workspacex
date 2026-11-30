import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf } from "./chat-v2-send";
import { selectWorkbenchAgent } from "./support/workbench-run-evidence";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

test("S158 report is downloadable after ordinary member reopens Chat", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const admin = await browser.newPage({ baseURL: info.project.use.baseURL });
  let skillId: string;
  try {
    await login(admin, fixture.seedAdminEmail);
    const response = await admin.request.post(
      `http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/admin/skills/starter-pack-imports`,
      { headers: { Authorization: `Bearer ${await bearerOf(admin)}` },
        data: { packId: "work-data-validation", packVersion: "0.1.0", idempotencyKey: randomUUID() } },
    );
    expect(response.status(), await response.text()).toBe(201);
    [skillId] = (await response.json()).skillIds;
    expect(skillId).toBeTruthy();
  } finally {
    await admin.close();
  }

  await login(page, fixture.email);
  const thread = fixture.causalCheckThreadId;
  const url = `/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`;
  await page.goto(url);
  await selectWorkbenchAgent(page, fixture.agentId);
  await page.getByTestId("chat-skill-mount").click();
  await page.getByTestId(`chat-skill-mount-option-${skillId}`).click();
  await expect(page.getByTestId(`chat-skill-mounted-${skillId}`)).toBeVisible();

  await page.getByTestId("copilotkit-v2-input").fill("S158-BROWSER-VALIDATE: check the synthetic duplicate key");
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page.getByText("Validation report ready.", { exact: true })).toBeVisible({ timeout: 90_000 });
  await page.reload();
  await expect(page.getByTestId(`chat-thread-${thread}`)).toBeVisible();
  await page.getByTestId("chat-task-workbench-inspector-tab-materials").click();
  await page.getByTestId("chat-materials-panel").getByText("s158-browser.json", { exact: true }).click();
  await expect(page.getByTestId("chat-inspector-file-view")).toBeVisible();
  await page.getByTestId("chat-inspector-artifact-enlarge").click();
  const downloading = page.waitForEvent("download");
  await page.getByTestId("chat-attachment-preview-download").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("s158-browser.json");
  expect(JSON.parse(await readFile((await download.path())!, "utf8"))).toMatchObject({
    gate: "block",
    datasets: [{ rules: [{ failureCount: 0 }, { rule: "primary-key", failureCount: 1, sampleRows: [2] }] }],
  });
  await page.screenshot({ path: info.outputPath("s158-report-reopened.png") });
});
