import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/aidt-cloud/[[...path]]/route";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

function act(id: string, body: Record<string, unknown>, step = "2") {
  const path = ["workshops", id, "steps", step, "action"];
  return POST(new NextRequest("https://app.workspacex.cn/_aidt/api/" + path.join("/"), {
    method: "POST", body: JSON.stringify(body),
  }), { params: { path } });
}

const quote = "看房前我想确认物业费用";
const observation = "在两份报价间反复切换";
async function interview() {
  const { workshop } = getCloudAidtStore().create({ title: "看房体验" });
  await act(workshop.id, { action: "save_discovery_card", quote, observation }, "1");
  return workshop;
}

describe("Studio step 03 persona actions in cloud web", () => {
  it.each([3, 4, 5])("turns one discovery card into %i distinct evidence-based drafts", async (count) => {
    const workshop = await interview();
    const before = JSON.stringify(workshop.steps[1]);
    const res = await act(workshop.id, { action: "synthesize_personas", count, append: false });
    expect(res.status).toBe(200);
    const step = (await res.json()).workshop.steps[2];
    expect(step.personaCandidates).toHaveLength(count);
    expect(new Set(step.personaCandidates.map((p: { id: string }) => p.id)).size).toBe(count);
    expect(new Set(step.personaCandidates.map((p: { name: string }) => p.name)).size).toBe(count);
    for (const p of step.personaCandidates) {
      expect(p.details["姓名"]).toBeTruthy();
      expect(JSON.stringify(p.details)).toContain(quote);
      expect(JSON.stringify(p.details)).toContain(observation);
      expect(p.coreNeed && p.scene && p.barrier && p.outcome).toBeTruthy();
    }
    expect(step.activePersonaId).toBe(step.personaCandidates[0].id);
    expect(step.personaChosen).toBe(step.personaCandidates[0].name);
    expect(step.personaDetails).toEqual(step.personaCandidates[0].details);
    expect(step.personaConfirmed).toBe(false);
    expect(step.canConfirm).toBe(false);
    expect(JSON.stringify(workshop.steps[1])).toBe(before);
  });

  it("retains the first cards on append, replaces on regenerate and saves the right pane", async () => {
    const { id } = await interview();
    const generate = { action: "synthesize_personas", count: 3 };
    const before = (await (await act(id, generate)).json()).workshop.steps[2].personaCandidates;
    const appended = (await (await act(id, { ...generate, count: 1, append: true })).json()).workshop.steps[2];
    expect(appended.personaCandidates).toHaveLength(4);
    expect(appended.personaCandidates.slice(0, 3)).toEqual(before);
    const next = (await (await act(id, generate)).json()).workshop.steps[2];
    expect(next.personaCandidates).toHaveLength(3);
    expect(next.personaCandidates[0].id).not.toBe(before[0].id);
    const html = '<article id="card4">3-1</article>';
    await act(id, { action: "sync_artifacts", artifacts: [{ index: 3, html }] });
    const loaded = await GET(new NextRequest("https://app.workspacex.cn/_aidt/api/workshops/" + id),
      { params: { path: ["workshops", id] } });
    const saved = (await loaded.json()).workshop;
    expect(saved.artifacts.saved[3]).toBe(html);
    expect(saved.artifacts.drafts[3]).toBe(html);
    expect(saved.steps[2].personaCandidates).toEqual(next.personaCandidates);
    await act(id, { action: "confirm_personas_stage" });
    expect(getCloudAidtStore().get(id)?.steps[2]?.personaConfirmed).toBe(true);
    await act(id, { action: "reopen_personas_stage" });
    expect(getCloudAidtStore().get(id)?.steps[2]?.personaConfirmed).toBe(false);
    await act(id, { action: "confirm_personas_stage" });
    await act(id, { action: "choose_hmw", text: "我们如何能够帮助用户比较费用？" });
    expect(getCloudAidtStore().get(id)?.steps[2]?.canConfirm).toBe(true);
  });

  it("uses transcript or legacy discovery fields without inventing budget concerns", async () => {
    const { workshop } = getCloudAidtStore().create({ title: "晚自习" });
    const discovery = workshop.steps[1]!;
    const quote = "等车太久会赶不上晚自习";
    discovery.fields = { 一句原话: quote, 当时情境: "放学后" };
    const body = { action: "synthesize_personas", count: 5 };
    const result = await act(workshop.id, body);
    expect(result.status).toBe(200);
    const step = (await result.json()).workshop.steps[2];
    expect(step.personaCandidates[0].summary).toContain(quote);
    expect(JSON.stringify(step.personaCandidates)).not.toContain("预算敏感型");
    expect(step.notes.at(-1).aiPowered).toBe(false);
    discovery.fields = {};
    await act(workshop.id, { action: "confirm_guide" }, "1");
    await act(workshop.id, { action: "save_interview_transcript", transcript: "Waiting for the bus" }, "1");
    const english = await act(workshop.id, { ...body, engine: { lang: "en" } });
    expect((await english.json()).workshop.steps[2].personaCandidates[0].summary).toContain("Waiting for the bus");
  });

  it("preserves existing results when a request is invalid or unsupported", async () => {
    const workshop = await interview();
    const body = { action: "synthesize_personas", count: 3 };
    await act(workshop.id, body);
    const before = JSON.stringify(workshop);
    expect((await act(workshop.id, { ...body, count: 1000 })).status).toBe(400);
    expect((await act(workshop.id, { action: "unknown_persona_action" })).status).toBe(422);
    expect(JSON.stringify(workshop)).toBe(before);
  });

  it("never substitutes another workshop or silently succeeds on empty input", async () => {
    const { workshop } = getCloudAidtStore().create({ title: "未访谈" });
    const body = { action: "synthesize_personas", count: 3 };
    const before = JSON.stringify(workshop);
    expect((await act("not-found", body)).status).toBe(404);
    expect((await act(workshop.id, body, "1")).status).toBe(400);
    expect((await act(workshop.id, body)).status).toBe(422);
    expect((await act(workshop.id, { action: "confirm_personas_stage" })).status).toBe(422);
    expect(JSON.stringify(workshop)).toBe(before);
  });
});
