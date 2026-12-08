import { setShellLocale } from "./shell-locale";
import { expect, test, type Response } from "@playwright/test";
import { workflowRuntime } from "@repo/contracts";
import { FULLSTACK_E2E as F } from "./fullstack-smoke-fixture";
const C = workflowRuntime.workflowRuntime;
const listPath = `/__fullstack_api${C.listMyInstances.path}`;
function listResponse(response: Response) { return new URL(response.url()).pathname === listPath && response.request().method() === "GET"; }

test("My runs preserves persisted raw goals and own visibility while locale changes do not reread", async ({ page }, info) => {
  await info.attach("verification-boundary", { body: Buffer.from("Real API/PG reads of five seeded precondition instances in a private org; two owned rows visible in the selected project. No workflow execution, model quality or approval behavior claim."), contentType: "text/plain" });
  const reads: string[] = [];
  page.on("request", (request) => { if (request.method() === "GET" && new URL(request.url()).pathname === listPath) reads.push(request.url()); });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto("/login");
  await page.getByTestId("login-email").fill(F.workflowRunsEmail);
  await page.getByTestId("login-password").fill(F.workflowRunsPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  const [initial] = await Promise.all([page.waitForResponse(listResponse), page.goto(`/workflows/runs?projectId=${encodeURIComponent(F.workflowRunsProjectId)}`)]);
  expect(initial.status()).toBe(200);
  expect(new URL(initial.url()).searchParams.get("projectId")).toBe(F.workflowRunsProjectId);
  const before = C.listMyInstances.out.parse(await initial.json());
  expect(before.items).toHaveLength(2);
  expect(before.items.every((item) => item.initiatorUserId === F.workflowRunsUserId)).toBe(true);
  expect(new Set(before.items.map((item) => item.status))).toEqual(new Set(["succeeded", "failed"]));
  expect(before.items.every((item) => item.goal === F.workflowRunsGoal)).toBe(true);
  const list = page.getByTestId("workflow-run-list");
  await expect(list.locator("li")).toHaveCount(2);
  const count = reads.length;
  await setShellLocale(page, "en");
  await expect(page.getByTestId("workflow-page-title")).toHaveText("My runs");
  await expect(list).toContainText("Completed"); await expect(list).toContainText("Failed");
  await expect(list).toContainText(`Goal: ${F.workflowRunsGoal}`);
  await expect(list).toContainText(F.workflowRunsKey);
  await expect(list).not.toContainText("Private peer goal");
  await expect(list).not.toContainText("Other project goal");
  await expect(list).not.toContainText("Personal run goal");
  await setShellLocale(page, "zh-CN");
  await expect(page.getByTestId("workflow-page-title")).toHaveText("我的运行");
  await expect(list).toContainText("已完成"); await expect(list).toContainText("失败");
  await setShellLocale(page, "en");
  expect(reads).toHaveLength(count);
  await expect(page.getByTestId("workflow-nav-back-to-project")).toHaveAttribute("href", `/projects/${encodeURIComponent(F.workflowRunsProjectId)}`);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(list).toBeInViewport({ ratio: 1 });
    for (const link of await list.locator("li > a").all()) {
      const box = await link.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    for (const control of await list.locator('[data-testid="workflow-run-status"], time, [data-testid="workflow-run-goal"], [data-testid="workflow-run-initiator"]').all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`workflow-runs-${width}-en.png`) });
  }
  await page.setViewportSize({ width: 1280, height: 1000 });
  const [reload] = await Promise.all([page.waitForResponse(listResponse), page.reload()]);
  const after = C.listMyInstances.out.parse(await reload.json());
  expect(after.items).toEqual(before.items);
  await expect(page.getByTestId("workflow-page-title")).toHaveText("My runs");
  await expect(list.locator(`a[href="/workflows/runs/${encodeURIComponent(F.workflowRunsInstanceId)}?projectId=${encodeURIComponent(F.workflowRunsProjectId)}"]`)).toBeVisible();

  const approvalPath = `/__fullstack_api${C.listMyApprovals.path}`;
  const approvals = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === approvalPath && url.searchParams.get("projectId") === F.workflowRunsProjectId
      && url.searchParams.get("includeDecided") !== "true";
  });
  const history = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === approvalPath && url.searchParams.get("projectId") === F.workflowRunsProjectId
      && url.searchParams.get("includeDecided") === "true";
  });
  await page.getByTestId("workflow-nav-approvals").click();
  for (const response of await Promise.all([approvals, history])) {
    expect(C.listMyApprovals.out.parse(await response.json())).toEqual({ items: [] });
  }
  await expect(page.getByTestId("workflow-decided-empty")).toBeVisible();
  await page.getByTestId("workflow-nav-runs").click();
  await expect(list.locator("li")).toHaveCount(2);
  await page.goto(`/workflows/runs?projectId=${encodeURIComponent(F.workflowRunsProjectId + "-empty")}`);
  await expect(page.getByTestId("workflow-run-list-empty")).toBeVisible();
  await page.goto("/workflows/runs");
  await expect(list.locator("li")).toHaveCount(4);
  await expect(list).toContainText("Other project goal");
  await expect(list).toContainText("Personal run goal");
});
