import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/aidt-cloud/[[...path]]/route";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

const rawInputs = ["地磅实时显示净重", "双方核对等级后签字", "打印两联收购单"];
const generate = { action: "generate_top3_idea_cards", rawInputs, asyncJob: true, engine: { lang: "zh" } };
function project() {
  const store = getCloudAidtStore();
  const { workshop } = store.create({ title: "收购站" });
  const act = (body: Record<string, unknown>, index = 3) => {
    const path = ["workshops", workshop.id, "steps", String(index), "action"];
    return POST(new NextRequest("https://app.workspacex.cn/_aidt/api/" + path.join("/"), {
      method: "POST", body: JSON.stringify(body),
    }), { params: { path } });
  };
  return { workshop, act };
}

describe("Studio cloud ideation workflow", () => {
  it.each(["select", "regenerate"])("reopens a confirmed vote only after a valid explicit %s", async mode => {
    const { act, workshop } = project();
    const store = getCloudAidtStore();
    const step = (await (await act(generate)).json()).workshop.steps[3];
    await act({ action: "select_top3_idea_card", cardId: step.top3Cards[0].id });
    await act({ action: "confirm_step" });
    workshop.steps[4]!.confirmed = workshop.steps[5]!.confirmed = true;
    workshop.steps[4]!.fields["原型用途"] = "核验手绘草图";
    store.updateReport(workshop.id, { markdown: "保留原文", confirmed: true });
    const when = workshop.report.confirmedAt;
    expect(when).toBeTruthy();
    store.updateReport(workshop.id, { archived: true });
    expect(workshop.report.confirmedAt).toEqual(when);
    const before = JSON.stringify(workshop);
    const select = { action: "select_top3_idea_card", cardId: step.top3Cards[1].id };
    expect((await act({ ...select, reopen: "true" })).status).toBe(409);
    expect((await act({ ...select, reopen: true, cardId: "stale" })).status).toBe(422);
    expect((await act({ ...generate, reopen: true, rawInputs: ["duplicate", "duplicate", "3"] })).status).toBe(422);
    expect(JSON.stringify(workshop)).toBe(before);
    expect((await act({ ...(mode === "select" ? select : generate), reopen: true })).status).toBe(200);
    expect(workshop.steps[3]).toMatchObject({ confirmed: false, canConfirm: mode === "select" });
    expect(workshop.steps[4]!.fields["原型用途"]).toBe("核验手绘草图");
    expect(workshop.steps[4]!.fields["展示图说明"]).toBe(mode === "select" ? rawInputs[1] : undefined);
    for (const next of workshop.steps.slice(4)) expect(next).toMatchObject({ confirmed: false, needsReview: true });
    expect(workshop.report).toMatchObject({ confirmed: false, archived: false, markdown: "保留原文", needsReview: true });
    expect(workshop.report.confirmedAt).toBeUndefined();
  });

  it("refreshes the automatic prototype goal but keeps a manually edited description when reopening", async () => {
    const { act, workshop } = project();
    const step = (await (await act(generate)).json()).workshop.steps[3];
    await act({ action: "select_top3_idea_card", cardId: step.top3Cards[0].id });
    await act({ action: "confirm_step" });
    const prototype = workshop.steps[4]!;
    prototype.fields["展示图说明"] = "保留手绘草图";
    prototype.confirmed = true;
    const next = step.top3Cards[1];
    expect((await act({ action: "select_top3_idea_card", cardId: next.id, reopen: true })).status).toBe(200);
    expect(prototype.fields).toMatchObject({ 原型用途: next.validationGoal, 展示图说明: "保留手绘草图" });
  });

  it("archives each timer round with its own transcript and photos", async () => {
    const { act, workshop } = project();
    const round = { action: "summarize_activity", activityTitle: "第 1 轮 Crazy 8s", durationSeconds: 30,
      filterPhotos: true, roundPhotoIds: [] as string[], asyncJob: true };
    expect((await act({ ...round, transcript: " " })).status).toBe(422);
    const step = workshop.steps[3]!;
    const photo = { action: "upload_board_photo", dataUrl: "data:image/png;base64,YWJj" };
    await act(photo);
    const id = step.boardPhotos[0]!.id;
    await act({ ...round, transcript: rawInputs[0], roundPhotoIds: [id, "unknown"] });
    await act({ ...round, activityTitle: "第 2 轮 白板便利贴", transcript: rawInputs[1] });
    expect(step.activityLogs).toMatchObject([
      { title: round.activityTitle, transcript: rawInputs[0], aiPowered: false, photoIds: [id] },
      { title: "第 2 轮 白板便利贴", transcript: rawInputs[1], aiPowered: false, photoIds: [] },
    ]);
    expect(step.activityLogs[0]!.summary).toContain(rawInputs[0]);
    expect(step.activityLogs[1]!.summary).not.toContain(rawInputs[0]);
    expect(step.canConfirm).toBe(false);
  });

  it("selects a real card, fills the printed sheet, carries it into step 05 and confirms", async () => {
    const { act, workshop } = project();
    await act({ action: "save_fields", fields: { 具体场景: "果农交货" } }, 0);
    await act({ action: "choose_hmw", text: "如何减少验级争议？" }, 2);
    const step = (await (await act(generate)).json()).workshop.steps[3];
    expect(step.top3Cards).toHaveLength(3);
    expect(step.canConfirm).toBe(false);
    const second = step.top3Cards[1];
    expect(second).toMatchObject({ rank: 2, rawInput: rawInputs[1], hmwFit: "如何减少验级争议？" });
    expect(second.usageScenario).toContain("果农交货");
    await act({ action: "select_top3_idea_card", cardId: second.id });
    const selected = workshop.steps[3]!;
    expect(selected).toMatchObject({ selectedTop3Id: second.id, canConfirm: true, confirmed: false,
      fields: { 一句话点子: rawInputs[1], 使用过程: second.usageScenario, 怎么测试: second.validationGoal } });
    expect(workshop.steps[4]!.fields["原型用途"]).toContain(rawInputs[1]);
    expect(workshop.steps[4]!.fields["展示图说明"]).toContain(rawInputs[1]);
    const artifacts = [{ index: 5, html: "<article>收购单</article>" }];
    await act({ action: "sync_artifacts", artifacts });
    await act({ action: "confirm_step", artifacts });
    expect(selected.confirmed).toBe(true);
    expect(workshop.artifacts.saved[5]).toBe(artifacts[0]!.html);
  });

  it("rejects bad card ids, duplicate ideas, wrong steps and photo-only generation without losing work", async () => {
    const { act, workshop } = project();
    expect((await act(generate, 4)).status).toBe(400);
    const dataUrl = "data:image/jpeg;base64,Zm9v";
    await act({ action: "upload_top3_combined_photo", name: "top.jpg", dataUrl });
    expect(workshop.steps[3]).toMatchObject({ top3CombinedPhoto: { dataUrl } });
    expect((await act({ ...generate, rawInputs: [] })).status).toBe(422);
    await act({ action: "upload_top3_photo", rank: 2, dataUrl, name: "fruit.jpg", rawInput: rawInputs[1] });
    const step = (await (await act(generate)).json()).workshop.steps[3];
    expect(step.top3Cards[1].photoDataUrl).toBe(dataUrl);
    const before = JSON.stringify(workshop);
    expect((await act({ action: "select_top3_idea_card", cardId: "bogus" })).status).toBe(422);
    expect((await act({ ...generate, rawInputs: ["同一个", "同一个", "另一个"] })).status).toBe(422);
    expect((await act({ action: "upload_top3_photo", rank: 1, dataUrl: '"><i>' })).status).toBe(400);
    expect(JSON.stringify(workshop)).toBe(before);
  });

  it("regenerates from previously entered notes, invalidating stale picks", async () => {
    const { act, workshop } = project();
    const step = (await (await act(generate)).json()).workshop.steps[3];
    const select = { action: "select_top3_idea_card", cardId: step.top3Cards[0].id };
    await act(select);
    const regenerated = (await (await act({ ...generate, rawInputs: [] })).json()).workshop.steps[3];
    expect(regenerated.top3Cards[0].rawInput).toBe(rawInputs[0]);
    expect(regenerated.canConfirm).toBe(false);
    expect((await act(select)).status).toBe(422);
    expect(workshop.steps[3]!.fields["一句话点子"]).toBeUndefined();
    expect(workshop.steps[4]!.fields["展示图说明"]).toBeUndefined();
  });

  it("preserves manually edited prototype notes and rejects changes after confirmation", async () => {
    const { act, workshop } = project();
    const step = (await (await act(generate)).json()).workshop.steps[3];
    const select = (index: number) => act({ action: "select_top3_idea_card", cardId: step.top3Cards[index].id });
    await select(0);
    await act({ action: "save_fields", fields: { 展示图说明: "手绘草图" } }, 4);
    await select(1);
    expect(workshop.steps[4]!.fields["原型用途"]).toContain(rawInputs[1]);
    expect(workshop.steps[4]!.fields["展示图说明"]).toBe("手绘草图");
    await act({ action: "confirm_step" });
    const before = JSON.stringify(workshop);
    expect((await act(generate)).status).toBe(409);
    expect((await select(2)).status).toBe(409);
    expect(JSON.stringify(workshop)).toBe(before);
  });
});
