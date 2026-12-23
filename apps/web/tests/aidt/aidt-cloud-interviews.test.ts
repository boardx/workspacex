import { describe, expect, it } from "vitest";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

function interviews() {
  const store = getCloudAidtStore();
  const { workshop } = store.create({ title: "校门等车" });
  const act = (action: string, payload = {}) => store.applyStepAction(workshop.id, 1, { action, ...payload });
  const step = workshop.steps[1]!;
  act("confirm_guide");
  const first = step.activeInterviewId!;
  act("add_interview");
  const second = step.activeInterviewId!;
  return { store, workshop, step, act, first, second };
}

describe("cloud interview ownership", () => {
  it("keeps late transcriptions, quotes and photos with the original participant", () => {
    const { store, workshop, step, act, first, second } = interviews();
    act("save_interview_transcript", { interviewId: first, transcript: "完整访谈不应写入报告" });
    act("save_discovery_card", { interviewId: first, interviewee: "小黄", quote: "等不到车", observation: "多次刷手机" });
    act("upload_discovery_photo", { interviewId: first, dataUrl: "data:image/png;base64,AAAA" });
    act("save_discovery_card", { interviewId: second, interviewee: "小林", quote: "找不到站牌", observation: "抬头找路" });
    expect(step.activeInterviewId).toBe(second);
    expect(step.interviews[0]).toMatchObject({
      selectedQuote: "等不到车", behavior: "多次刷手机", transcript: "完整访谈不应写入报告",
      photoDataUrl: "data:image/png;base64,AAAA",
    });
    expect(step.interviews[1]).toMatchObject({ selectedQuote: "找不到站牌", photoDataUrl: null });
    const report = store.generateReport(workshop.id)!.report.markdown!;
    expect(report).toMatch(/小黄[\s\S]*等不到车[\s\S]*多次刷手机[\s\S]*小林[\s\S]*找不到站牌[\s\S]*抬头找路/);
    expect(report).not.toContain("完整访谈不应写入报告");
    act("delete_discovery_photo", { interviewId: first });
    expect(step.interviews[0]!.photoDataUrl).toBeNull();
  });

  it("rejects updates after removal and drops stale completed-card fields", () => {
    const { workshop, step, act, first, second } = interviews();
    act("save_discovery_card", { interviewId: first, quote: "找不到人", observation: "求助" });
    expect(step.canConfirm).toBe(true);
    act("delete_interview", { interviewId: first });
    expect(step.activeInterviewId).toBe(second);
    expect(step.canConfirm).toBe(false);
    expect(step.fields["一句原话"]).toBeFalsy();
    const before = JSON.stringify(workshop);
    for (const action of ["save_interview_transcript", "save_discovery_card", "upload_discovery_photo", "delete_discovery_photo"]) {
      expect(() => act(action, { interviewId: first, transcript: "错误记录", quote: "错误引语", dataUrl: "bad" })).toThrow();
    }
    expect(JSON.stringify(workshop)).toEqual(before);
  });
});
