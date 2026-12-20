import { expect, test, type Page } from "@playwright/test";

test.use({
  locale: "zh-CN",
  viewport: { width: 1440, height: 960 },
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
test.setTimeout(120_000);

async function create(page: Page, mode: "real" | "sim") {
  await page.goto("/itv?guest=1");
  await page.getByTestId("itv-create").click();
  await page.getByTestId("itv-create-name").fill("采购流程复盘");
  await page.getByTestId("goal").fill("采购审批中，哪些材料需要反复核对？");
  await page.getByTestId("to-" + mode + "-people").click();
  await expect(page).toHaveURL(/\/itv\/[^/]+\/setup/, { timeout: 60_000 });
  await expect(page.getByTestId("screen-" + mode + "-people")).toBeVisible();
  await expect(page.getByTestId("itv-markdown-intake")).toHaveCount(0);
}

test("expert cards, shared and personal questions, follow-up and history recovery", async ({
  page,
}) => {
  const by = (id: string) => page.getByTestId(id);
  await create(page, "sim");
  await by("dir-pick-0").click();
  await by("dir-pick-1").click();
  await by("gen-sim").click();
  await expect(by("common-list")).toBeVisible();
  await expect(by("personal-list")).toBeVisible();
  await by("confirm-guide").click();
  await by("one").click();
  await expect(by("sim-answer")).toBeVisible();
  await by("probe").fill("还应该找谁核实？");
  await by("ask").click();
  await expect(by("probe-answer")).toBeVisible();
  await by("all").click();
  await by("make-sim-report").click();
  await expect(by("generated")).toContainText("共有题对照");
  await by("itv-return-history").click();
  await page.locator(".hist-action").first().click();
  await expect(by("generated")).toContainText("还应该找谁核实？");
});

test("separate consent and recordings survive reload and lead to one traceable report", async ({
  page,
}) => {
  const by = (id: string) => page.getByTestId(id);
  await create(page, "real");
  for (const role of ["采购经理", "财务负责人"]) {
    await by("add-person").click();
    await by("role").fill(role);
    await by("focus").fill(role + "的上一次审核");
    await by("save-person").click();
  }
  await by("gen-real").click();
  await expect(by("total")).toContainText("12 条");
  await by("confirm-guide").click();
  const names: string[] = [];
  for (const i of [0, 1]) {
    await by("switch-" + i).click();
    await expect(by("rec-start")).toBeDisabled();
    await by("consent").click();
    await by("rec-start").click();
    await expect(by("rec-pause")).toBeVisible();
    await expect(by("switch-" + (1 - i))).toBeDisabled();
    await by("answer-0").fill(
      i ? "我退回了两张申请单。" : "报价需要重新确认。",
    );
    await expect(by("rec-time")).not.toHaveText("00:00");
    await by("stamp-0").click();
    await by("jump-4").click();
    await by("answer-4").fill(i ? "希望单列税额。" : "我自己做了对比表。");
    await by("rec-stop").click();
    await expect(by("rec-player")).toBeVisible();
    const name = await by("rec-download").getAttribute("download");
    expect(name).toBeTruthy();
    names.push(name!);
    await by("finish-record").click();
    await by("approve-all").click();
    if (!i) await by("back-rec").click();
  }
  expect(names[0]).not.toBe(names[1]);
  await expect(
    page.getByText("已保存在此浏览器", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await by("back-rec").click();
  await expect(by("rec-download")).toHaveAttribute("download", names[1]!);
  await by("switch-0").click();
  await expect(by("rec-download")).toHaveAttribute("download", names[0]!);
  await by("finish-record").click();
  await by("make-real-report").click();
  await by("compile").click();
  await expect(by("generated")).toContainText("单列税额");
  await expect(by("generated")).toContainText("对比表");
  await by("ref-P02-5").click();
  await expect(by("answer-4")).toHaveValue("希望单列税额。");
});
