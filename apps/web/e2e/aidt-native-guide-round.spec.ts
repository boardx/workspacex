import {expect, test} from "@playwright/test";
import {AIDT_STAGE_IDENTITIES} from "@repo/contracts/aidt-run-context";
import {AidtGuideState} from "@repo/contracts/aidt-workshop/guide";
import {aidtProblemEntityHasConfirmation} from "@repo/contracts/aidt-workshop/completion";
import {readAidtProblemEntityDraft} from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import {operations} from "@repo/contracts/aidt-stages";
import {FULLSTACK_E2E} from "./fullstack-smoke-fixture";
import {aidtFixtureApi, assertNativeGuideReceipt, createAidtFixtureProject, guideBrowserScope, sendAidtChatMessage, sendGuideMessage} from "./aidt-guide-fixture";
import {prepareGuideStage} from "./aidt-guide-stage-fixture";
import {V2_SEND_WIRE} from "./chat-v2-send";
import {selectWorkbenchAgent} from "./support/workbench-run-evidence";

const stages = [
  [1, "要赶晚班接驳车的学生"], [2, "午休时段负责配餐的老师"], [3, "原先以为排队是由取餐窗口太少造成的"],
  [4, "先比较领取时段，再选择领取窗口"], [5, "让学生读懂食堂窗口等待时长"], [6, "观察学生能否独立找到等候较短的窗口"],
  [7, "两人负责研究，两人负责设计"],
] as const;

for (const [stageId, answer] of stages) {
  test(`stage ${stageId} keeps native chat, partial round and student confirmation after reload`, async ({page}) => {
    test.setTimeout(stageId === 1 ? 240_000 : 150_000);
    await page.goto("/login");
    await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
    await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/home$/);
    const projectId = await createAidtFixtureProject(page, "原生对话收尾 · " + stageId);
    const entity = await prepareGuideStage(page, projectId, stageId, true) ?? "group-report";
    const stage = Math.min(stageId,6);
    const bindingReady = page.waitForResponse(async r => r.request().method() === "PUT" && new URL(r.url()).pathname.endsWith(
      `/projects/${projectId}/aidt/stages/${stage}/entities/${entity}/thread`) && r.ok() && !!(await r.json()).defaultAgentId);
    await page.goto(`/aidt/${projectId}?step=${stage}` + (stageId === 7 ? "&summary=1" : "&entity="+entity));
    if (stageId === 7) await page.getByRole("link", {name:/打开小组研究报告/}).click();
    const binding = operations.entityThread.out.parse(await (await bindingReady).json());
    expect(binding.defaultAgentId).toBeTruthy();
    await expect.poll(() => guideBrowserScope(page).threadId).toBe(binding.threadId);
    const step = page.getByTestId("aidt-field-guide");
    await expect(step.getByRole("button", {name:"结束本轮",exact:true})).toBeEnabled();
    await expect(page.getByTestId("copilotkit-v2-input")).toBeEditable();
    const name = stageId === 7 ? "生成项目报告" : AIDT_STAGE_IDENTITIES.find(step => step.id === stageId)!.title;
    await expect(page.getByRole("button", {name:"当前数字人：AIDT · " + name + "，点击更换", exact:true})).toBeVisible();
    const read = async () => AidtGuideState.parse(await aidtFixtureApi(page, guideBrowserScope(page).guidePath));
    const before = await read();
    expect(before.currentField).not.toBeNull();
    const requests: string[] = [];
    let nativeSends = 0;
    page.on("request", req => {
      if (req.method() !== "POST") return;
      const pathname = new URL(req.url()).pathname;
      if (V2_SEND_WIRE.test(pathname)) nativeSends++;
      if (pathname.endsWith("/guide")) requests.push(req.postDataJSON().action);
    });
    const {state:answered,assistant} = await sendGuideMessage(page,answer);
    expect(assistant.agentId).toBe(binding.defaultAgentId);
    expect(answered.confirmed[before.currentField!.id]).toBe(answer);
    expect(await assertNativeGuideReceipt(page,assistant.agentRunId!,binding.defaultAgentId!)).toBe(answer);
    const facts = answered.confirmed;
    const {state:choice,assistant:endReply} = await sendGuideMessage(page, "请结束本轮");
    expect(choice.round?.phase).toBe("choosing");
    expect(choice.confirmed).toEqual(facts);
    expect(await assertNativeGuideReceipt(page,endReply.agentRunId!,binding.defaultAgentId!)).toBe("请结束本轮");
    await expect(step.getByTestId("aidt-guide-confirm")).toHaveCount(0);
    await step.getByRole("button",{name:"直接结束",exact:true}).click();
    await expect(step.getByRole("heading",{name:"核对本轮摘要"})).toBeVisible();
    const review = await read();
    expect(review.round).toMatchObject({phase:"review",mode:"direct",suggestions:[]});
    expect(review.round!.missing.length).toBeGreaterThan(0);
    await page.reload();
    await expect(step.getByRole("button",{name:"确认结束本轮"})).toBeEnabled();
    expect((await read()).round).toEqual(review.round);
    await step.getByRole("button",{name:"确认结束本轮",exact:true}).click();
    await expect(step.getByRole("heading",{name:"本轮已结束"})).toBeVisible();
    const closed = await read();
    expect(closed.confirmed).toEqual(facts);
    expect(closed.exchanges ?? []).toEqual([]);
    expect(closed.artifactRevision).toBe(answered.artifactRevision);
    expect(closed.round).toEqual({...review.round,phase:"closed"});
    const progress = operations.list.out.parse(await aidtFixtureApi(page, "/projects/" + projectId + "/aidt/stages"));
    if (stageId < 6) expect(progress.items.find(item => item.stageId === stageId+1)?.unlocked).toBe(false);
    if (stageId === 6) expect(progress.reportUnlocked).toBe(false);
    if (stageId === 7) expect(progress.reportConfirmed).toBe(false);
    expect(requests).toEqual(["endDirect","confirmRound"]);
    expect(nativeSends).toBe(2);
    await page.reload();
    await expect(step.getByRole("heading",{name:"本轮已结束"})).toBeVisible();
    await expect(step.locator("dd")).toContainText([answer]);
    expect((await read()).round).toEqual(closed.round);
    await page.screenshot({path:test.info().outputPath("partial-round.png"),fullPage:true});
    if (stageId === 1) {
      await step.getByRole("button",{name:"继续补充"}).click();
      await step.getByRole("button",{name:"结束本轮",exact:true}).click();
      const choosing = await read();
      await selectWorkbenchAgent(page, FULLSTACK_E2E.agentId);
      const alternate = await sendAidtChatMessage(page, "请解释什么是研究假设。");
      expect(alternate.agentId).toBe(FULLSTACK_E2E.agentId);
      expect(guideBrowserScope(page).threadId).toBe(binding.threadId);
      expect(await read()).toEqual(choosing);
      await step.getByRole("button", {name:"切回本步骤 Agent 以推理补充"}).click();
      await step.getByRole("button",{name:"让 AI 推理补充"}).click();
      await expect(step.getByText("AI 推测，尚待验证")).toBeVisible();
      const inferred = await read();
      expect(inferred.round).toMatchObject({phase:"review",mode:"infer",suggestions:[{fieldId:"scene"}]});
      expect(inferred.round!.missing).toContain("scene");
      expect(inferred.confirmed).toEqual(facts);
      expect(inferred.artifactRevision).toBe(answered.artifactRevision);
      await step.getByRole("button",{name:"继续补充"}).click();
      await expect(step.getByRole("button",{name:"结束本轮",exact:true})).toBeEnabled();
      let ready = await read();
      const remainingAnswers = [
        ["scene", "晚自习结束后在校门口等最后一班接驳车"],
        ["initial", "学生看不到末班车是否已离开，无法决定继续等待还是步行"],
        ["whyWorthStudying", "错过接驳车会延长夜间独自步行的时间"],
        ["problemSources", "我们的猜测"],
        ["sourceDetails", "这是小组讨论提出的假设，尚未开展访谈或实地观察。"],
      ] as const;
      for (const [field, value] of remainingAnswers) {
        expect(ready.currentField?.id).toBe(field);
        const turn = await sendGuideMessage(page, value);
        expect(turn.assistant.agentId).toBe(binding.defaultAgentId);
        expect(turn.state.confirmed[field]).toBe(value);
        expect(turn.state.artifactRevision).toBeGreaterThan(ready.artifactRevision);
        ready = turn.state;
      }
      expect(ready.phase).toBe("ready");
      const stagePath = "/projects/" + projectId + "/aidt/stages/1";
      const readStage = async () => operations.get.out.parse(await aidtFixtureApi(page, stagePath)).stage!;
      const beforeConfirmation = await readStage();
      expect(beforeConfirmation.revision).toBe(ready.artifactRevision);
      expect(await aidtProblemEntityHasConfirmation(beforeConfirmation, entity)).toBe(false);
      const {state:finalChoice} = await sendGuideMessage(page, "请结束本轮");
      expect(finalChoice.round?.phase).toBe("choosing");
      await step.getByRole("button",{name:"直接结束",exact:true}).click();
      const confirm = step.getByRole("button",{name:"确认并生成问题方向卡",exact:true});
      await expect(confirm).toBeEnabled();
      expect((await read()).round).toMatchObject({phase:"review", mode:"direct", missing:[], blockers:[], suggestions:[]});
      await expect(page.locator('[data-aidt-artifact-stage="1"]')).toHaveCount(0);
      // No reload between the final native write and confirmation. The parent
      // must use the stage revision the student reviewed for the artifact CAS.
      const save = page.waitForResponse(res => res.request().method() === "PUT" && new URL(res.url()).pathname.endsWith(stagePath));
      await confirm.click();
      const response = await save;
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON().expectedRevision).toBe(ready.artifactRevision);
      const saved = await readStage();
      expect(saved.revision).toBe(beforeConfirmation.revision + 1);
      expect(await aidtProblemEntityHasConfirmation(saved, entity)).toBe(true);
      expect(readAidtProblemEntityDraft(saved.content.draft, entity).fields).toMatchObject({
        rewrittenTheme:ready.confirmed.initial, sourceDetails:ready.confirmed.sourceDetails,
      });
      await page.reload();
      await expect(step.getByText("已生成问题方向卡")).toBeVisible();
      await expect(page.locator('[data-aidt-artifact-stage="1"]')).toContainText(remainingAnswers[1][1]);
      const afterGeneration = operations.list.out.parse(await aidtFixtureApi(page, "/projects/" + projectId + "/aidt/stages"));
      expect(afterGeneration.items.find(item => item.stageId === 2)?.unlocked).toBe(true);
      await page.screenshot({path:test.info().outputPath("confirmed-direction-card.png"),fullPage:true});
    }
  });
}
