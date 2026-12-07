import {expect, test} from "@playwright/test";
import {AIDT_STAGE_IDENTITIES} from "@repo/contracts/aidt-run-context";
import {AidtGuideState} from "@repo/contracts/aidt-workshop/guide";
import {aidtProblemEntityHasConfirmation} from "@repo/contracts/aidt-workshop/completion";
import {readAidtProblemEntityDraft} from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import {readAidtInterviewMaterials, readAidtInterviews} from "@repo/contracts/aidt-workshop/aidt-interviews";
import {aidtResearchContentPath} from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import {operations} from "@repo/contracts/aidt-stages";
import {FULLSTACK_E2E} from "./fullstack-smoke-fixture";
import {aidtFixtureApi, assertNativeGuideReceipt, createAidtFixtureProject, guideBrowserScope, sendAidtChatMessage, sendGuideMessage} from "./aidt-guide-fixture";
import {prepareGuideStage} from "./aidt-guide-stage-fixture";
import {bearerOf, sendViaWorkbench, V2_SEND_WIRE} from "./chat-v2-send";
import {selectWorkbenchAgent} from "./support/workbench-run-evidence";
import {modelHistoryProbe, privateInterviewMarker} from "./aidt-native-round-data";

const stages = [
  [1, "要赶晚班接驳车的学生"], [2, "午休时段负责配餐的老师"], [3, "原先以为排队是由取餐窗口太少造成的"],
  [4, "先比较领取时段，再选择领取窗口"], [5, "让学生读懂食堂窗口等待时长"], [6, "观察学生能否独立找到等候较短的窗口"],
  [7, "两人负责研究，两人负责设计"],
] as const;

for (const [stageId, answer] of stages) {
  test(`stage ${stageId} keeps native chat, partial round and student confirmation after reload`, async ({page}) => {
    test.setTimeout(stageId <= 2 ? 240_000 : 150_000);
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
    const binding = operations.entityThread.out.parse(await (await bindingReady).json());
    expect(binding.defaultAgentId).toBeTruthy();
    await expect.poll(() => guideBrowserScope(page).threadId).toBe(binding.threadId);
    const step = page.getByTestId("aidt-field-guide");
    if (stageId !== 2) await expect(step.getByRole("button", {name:"结束本轮",exact:true})).toBeEnabled();
    await expect(page.getByTestId("copilotkit-v2-input")).toBeEditable();
    const name = stageId === 7 ? "生成项目报告" : AIDT_STAGE_IDENTITIES.find(step => step.id === stageId)!.title;
    await expect(page.getByRole("button", {name:"当前数字人：AIDT · " + name + "，点击更换", exact:true})).toBeVisible();
    const command = async (text: string) => {
      const input = page.getByTestId("copilotkit-v2-input");
      await input.fill(text);
      await input.press("Enter");
      await expect(input).toHaveValue("");
    };
    const read = async () => AidtGuideState.parse(await aidtFixtureApi(page, guideBrowserScope(page).guidePath));
    const before = await read();
    expect(before.currentField).not.toBeNull();
    const materialProgress = page.getByRole("region", {name:"本步材料进度"});
    await expect(materialProgress.locator('[aria-current="step"]')).toContainText(before.currentField!.label);
    await expect(step.getByRole("region", {name:"本步材料进度"})).toHaveCount(0);
    await expect(page.getByLabel("讨论选项")).toHaveCount(0);
    const currentTask = materialProgress.locator('[aria-current="step"] button');
    await currentTask.click();
    const editor = page.getByRole("dialog", {name:"编辑「" + before.currentField!.label + "」"});
    await expect(editor).toBeVisible();
    await editor.getByRole("button", {name:"取消",exact:true}).click();
    expect((await read()).revision).toBe(before.revision);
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
    if (stageId === 2) await command("直接结束");
    else await step.getByRole("button",{name:"直接结束",exact:true}).click();
    await expect(step.getByRole("heading",{name:"核对本轮摘要"})).toBeVisible();
    const review = await read();
    expect(review.round).toMatchObject({phase:"review",mode:"direct",suggestions:[]});
    expect(review.round!.missing.length).toBeGreaterThan(0);
    await page.reload();
    await expect(step.getByRole("heading",{name:"核对本轮摘要"})).toBeVisible();
    expect((await read()).round).toEqual(review.round);
    if (stageId === 2) await command("确认发现卡");
    else await step.getByRole("button",{name:"确认结束本轮",exact:true}).click();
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
    if (stageId === 2) {
      await command("继续补充");
      await expect.poll(async () => (await read()).round).toBeUndefined();
      await sendGuideMessage(page, "了解配餐老师怎样决定开放哪个取餐窗口");
      const outline = "1. 请描述最近一次安排窗口的经历？\n2. 当时你怎样决定开放哪个窗口？";
      const proposal = await sendGuideMessage(page, outline);
      expect(proposal.state.proposal?.value).toBe(outline);
      const adopted = await sendGuideMessage(page, "确认这份访谈提纲");
      expect(adopted.state.confirmed.interviewQuestions).toBe(outline);
      const stagePath = "/projects/" + projectId + "/aidt/stages/2";
      const stageHead = async () => operations.get.out.parse(await aidtFixtureApi(page, stagePath)).stage!;
      const readInterview = async () => readAidtInterviews((await stageHead()).content.draft.fields).find(item => item.id === entity)!;
      expect((await readInterview()).consent).toBeNull();
      const grantedText = "已获授权：共享文字记录";
      const granted = await sendGuideMessage(page, grantedText);
      await expect.poll(async () => (await readInterview()).consent?.notes).toBe(true);
      expect(await assertNativeGuideReceipt(page, granted.assistant.agentRunId!, binding.defaultAgentId!, (await stageHead()).revision)).toBe(grantedText);
      const content = "合成访谈练习：当时排队的学生分成两组，老师重新安排了窗口。\n".repeat(106) + "最后一段保留原话与标点。" + privateInterviewMarker;
      const original = "原文：" + content;
      expect(original.length).toBeGreaterThan(2000);
      const attached = await sendGuideMessage(page, original);
      const files = async () => readAidtInterviewMaterials((await stageHead()).content.draft.fields, entity, projectId);
      await expect.poll(async () => (await files()).length).toBe(1);
      const file = (await files())[0]!.reference;
      expect(file.bytes).toBe(Buffer.byteLength(content));
      const bytes = await page.request.get("/__fullstack_api" + aidtResearchContentPath(file), {headers:{authorization:"Bearer " + await bearerOf(page)}});
      expect(bytes.ok()).toBe(true);
      expect((await bytes.body()).toString("utf8")).toBe(content);
      expect(await assertNativeGuideReceipt(page, attached.assistant.agentRunId!, binding.defaultAgentId!, (await stageHead()).revision)).toBe(original);
      expect(attached.assistant.text).toContain(privateInterviewMarker);
      const history = async () => {
        const response = await page.request.get("/__fullstack_api/chat/threads/"+binding.threadId+"/messages?limit=100", {
          headers:{authorization:"Bearer "+await bearerOf(page)},
        });
        expect(response.ok()).toBe(true);
        expect(response.headers()["cache-control"]).toMatch(/\bno-store\b/);
        return response.json() as Promise<{messages:{text:string}[];privacyEpoch:number}>;
      };
      const authorized = await history();
      expect(authorized.messages.filter(message=>message.text.includes(privateInterviewMarker)).length).toBeGreaterThanOrEqual(2);
      await page.reload();
      await expect(step.getByText(/原件 1 ·/)).toBeVisible();
      await expect(step).toContainText("已记录的授权：共享文字记录");
      await sendViaWorkbench(page,"撤回授权：共享文字记录");
      await expect.poll(async () => (await readInterview()).consent).toBeNull();
      expect(await files()).toHaveLength(0);
      await expect(step.getByText(/原件 1 ·/)).toHaveCount(0);
      expect((await read()).confirmed.quote).toBeUndefined();
      const chatMessages = page.getByTestId("copilotkit-v2-messages");
      await expect.poll(async () => (await history()).privacyEpoch).toBeGreaterThan(authorized.privacyEpoch);
      expect(JSON.stringify((await history()).messages)).not.toContain(privateInterviewMarker);
      await expect(chatMessages).not.toContainText(privateInterviewMarker);
      await page.reload();
      await expect(step).toBeVisible();
      await expect(chatMessages).not.toContainText(privateInterviewMarker);
      await selectWorkbenchAgent(page, FULLSTACK_E2E.agentId);
      const probe = await sendAidtChatMessage(page,modelHistoryProbe);
      expect(probe.agentId).toBe(FULLSTACK_E2E.agentId);
      expect(probe.text).toContain("[material absent]");
      await selectWorkbenchAgent(page,binding.defaultAgentId!);
      await sendGuideMessage(page,grantedText);
      await expect.poll(async () => (await readInterview()).consent?.notes).toBe(true);
      expect(await files()).toHaveLength(0);
      expect(JSON.stringify((await history()).messages)).not.toContain(privateInterviewMarker);
      await expect(chatMessages).not.toContainText(privateInterviewMarker);
    }
    if (stageId === 1) {
      await step.getByRole("button",{name:"继续补充"}).click();
      await step.getByRole("button",{name:"结束本轮",exact:true}).click();
      const choosing = await read();
      const checklist = step.getByRole("region", {name:"结束前核对材料"});
      await expect(checklist).toContainText("具体场景");
      await expect(checklist).toContainText("继续补充");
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
      await expect(step.getByText("已生成：问题方向卡")).toBeVisible();
      await expect(page.locator('[data-aidt-artifact-stage="1"]')).toContainText(remainingAnswers[1][1]);
      const afterGeneration = operations.list.out.parse(await aidtFixtureApi(page, "/projects/" + projectId + "/aidt/stages"));
      expect(afterGeneration.items.find(item => item.stageId === 2)?.unlocked).toBe(true);
      await page.screenshot({path:test.info().outputPath("confirmed-direction-card.png"),fullPage:true});
    }
  });
}

for (const [stageId, answer] of stages) {
  test(`stage ${stageId} saves a quick task entry through the dialog`, async ({page}) => {
    test.setTimeout(stageId <= 2 ? 240_000 : 150_000);
    await page.goto("/login");
    await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
    await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/home$/);
    const projectId = await createAidtFixtureProject(page, "原生对话收尾 · " + stageId);
    const entity = await prepareGuideStage(page, projectId, stageId, true) ?? "group-report";
    const stage = Math.min(stageId,6);
    await page.goto(`/aidt/${projectId}?step=${stage}` + (stageId === 7 ? "&summary=1" : "&entity="+entity));
    const task = page.getByLabel("本步材料进度").locator('[aria-current="step"] button');
    await task.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", {name:"取消", exact:true}).click();
    await task.click();
    const read = async () => AidtGuideState.parse(await aidtFixtureApi(page, guideBrowserScope(page).guidePath));
    const field = (await read()).currentField!;
    await dialog.getByRole("textbox").fill(answer);
    await dialog.getByRole("button", {name:"确定",exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await read()).confirmed[field.id]).toBe(answer);
    if (stageId === 1) {
      await task.click();
      await dialog.getByRole("textbox", {name:"具体场景"}).fill("北京");
      await dialog.getByRole("button", {name:"确定",exact:true}).click();
      await expect(task).toContainText("遇到的问题");
    }
    await page.reload();
    const restored = await read();
    expect(restored.confirmed[field.id]).toBe(answer);
    expect(restored.proposal).toBeNull();
    await expect(page.getByRole("button", {name:"确认这一项",exact:true})).toHaveCount(0);
    if (stageId === 1) await expect(task).toContainText("遇到的问题");
  });
}
