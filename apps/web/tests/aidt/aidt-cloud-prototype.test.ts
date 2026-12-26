import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/aidt-cloud/[[...path]]/route";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

const base = "https://app.workspacex.cn/_aidt/api/";
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDv+kgAAAABJRU5ErkJggg==";
const secondImage = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lGQAAAAASUVORK5CYII=";

function start() {
  const { workshop } = getCloudAidtStore().create({ title: "共享单车停车指引" });
  workshop.steps[3]!.fields["最想验证什么"] = "骑行人能否找到停车区？";
  return workshop;
}

function act(id: string, body: Record<string, unknown>, index = "4") {
  const path = ["workshops", id, "steps", index, "action"];
  return POST(new NextRequest(base + path.join("/"), { method: "POST", body: JSON.stringify(body) }),
    { params: { path } });
}

async function loaded(id: string) {
  const path = ["workshops", id];
  const result = await GET(new NextRequest(base + path.join("/")), { params: { path } });
  return (await result.json()).workshop.steps[4];
}

describe("Studio cloud prototype actions from the step 05 UI", () => {
  it("uploads, switches back to V1, and carries the selected image into testing after explicit confirmation", async () => {
    const { id } = start();
    await act(id, { action: "set_prototype_config", scenario: "app", style: "wireframe" });
    expect(await loaded(id)).toMatchObject({ prototypeScenario: "app", prototypeStyle: "wireframe", canConfirm: false });
    await act(id, { action: "upload_prototype_image", dataUrl: image });
    const first = await loaded(id);
    expect(first).toMatchObject({
      canConfirm: true, confirmed: false, customPrototypeImage: image,
      fields: { 原型用途: "骑行人能否找到停车区？" },
      prototypeGallery: [{ version: 1, dataUrl: image, style: "wireframe" }],
    });
    await act(id, { action: "update_field", key: "原型用途", value: "判断车头方向" });
    await act(id, { action: "upload_prototype_image", dataUrl: secondImage });
    const second = await loaded(id);
    expect(second.prototypeGallery).toHaveLength(2);
    expect(second.selectedPrototypeId).toEqual(second.prototypeGallery[1].id);
    await act(id, { action: "select_prototype_version", versionId: first.selectedPrototypeId });
    expect(await loaded(id)).toMatchObject({
      customPrototypeImage: image, selectedPrototypeId: first.selectedPrototypeId,
      fields: { 原型用途: "判断车头方向" }, confirmed: false,
    });
    await act(id, { action: "confirm_step" });
    const path = ["workshops", id, "steps", "5", "enter"];
    const result = await POST(new NextRequest(base + path.join("/"), { method: "POST" }), { params: { path } });
    const prototype = (await result.json()).workshop.steps[4];
    expect(prototype).toMatchObject({ confirmed: true, customPrototypeImage: image });
    expect(prototype.prototypeGallery.map((item: { dataUrl: string }) => item.dataUrl)).toEqual([image, secondImage]);
    await act(id, { action: "upload_prototype_image", dataUrl: image });
    expect(await loaded(id)).toMatchObject({ confirmed: false, needsReview: true });
  });

  it("keeps storyboards editable and requires a real visual for confirmation", async () => {
    const { id } = start();
    await act(id, { action: "regenerate_storyboard_frames", count: 3 });
    const draft = await loaded(id);
    expect(draft.storyboardFrames).toHaveLength(3);
    expect(draft.canConfirm).toBe(false);
    await act(id, { action: "confirm_step" });
    expect((await loaded(id)).confirmed).toBe(false);
    const frames = draft.storyboardFrames;
    frames[0] = { ...frames[0], title: "进入停车区", desc: "看地面箭头", dataUrl: image };
    await act(id, { action: "update_storyboard_frames", frames });
    expect(await loaded(id)).toMatchObject({ canConfirm: true, confirmed: false, storyboardFrames: frames });
    await act(id, { action: "regenerate_storyboard_frames", count: 6 });
    const next = await loaded(id);
    expect(next.canConfirm).toBe(false);
    expect(next.storyboardFrames).toHaveLength(6);
    const stale = await act(id, { action: "update_storyboard_frames", versionId: draft.activeStoryboardId, frames });
    expect(stale.status).toBe(409);
    expect(await loaded(id)).toEqual(next);
    await act(id, { action: "select_storyboard_version", versionId: draft.activeStoryboardId });
    expect((await loaded(id)).storyboardFrames[0]).toMatchObject(frames[0]);
    await act(id, { action: "delete_storyboard_version", versionId: next.activeStoryboardId });
    await act(id, { action: "confirm_step" });
    expect(await loaded(id)).toMatchObject({ confirmed: true, storyboardFrames: frames });
  });

  it("rejects malformed inputs and missing versions without altering the existing project", async () => {
    const { id } = start();
    await act(id, { action: "upload_prototype_image", dataUrl: image });
    const before = await loaded(id);
    for (const body of [
      { action: "save_storyboard" },
      { action: "upload_prototype_image", dataUrl: "https://external.invalid/image" },
      { action: "update_storyboard_frames", frames: [{ dataUrl: 'x" onerror="alert(0)' }] },
      { action: "update_storyboard_frames", frames: [] },
      { action: "regenerate_storyboard_frames", count: 20 },
      { action: "select_prototype_version", versionId: "absent" },
      { action: "select_storyboard_version", versionId: "absent" },
    ]) {
      expect((await act(id, body)).ok).toBe(false);
    }
    expect((await act(id, { action: "upload_prototype_image", dataUrl: image }, "3")).status).toBe(400);
    expect(await loaded(id)).toEqual(before);
  });

  it("keeps draft ideas and prompts with each version and applies a template idea only once to its own panel", async () => {
    const { id } = start();
    await act(id, { action: "regenerate_storyboard_frames", count: 6 });
    const draft = await loaded(id);
    const versionId = draft.activeStoryboardId;
    const frames = draft.storyboardFrames;
    const iterationNote = "换成雨夜";
    Object.assign(frames[2], { title: "路口", desc: "看信号灯", imagePrompt: "红绿灯", iterationNote, dataUrl: image });
    frames[3].iterationNote = "远处有行人";
    expect((await act(id, { action: "update_storyboard_frames", versionId, frames })).ok).toBe(true);
    await act(id, { action: "regenerate_storyboard_frames", count: 9 });
    expect((await loaded(id)).storyboardFrames).toHaveLength(9);
    const update = { action: "infer_storyboard_frame", versionId, frameIndex: 2, iterationNote, frames };
    expect((await act(id, update)).ok).toBe(false);
    await act(id, { action: "select_storyboard_version", versionId });
    expect((await loaded(id)).storyboardFrames).toEqual(frames);
    expect((await act(id, update)).ok).toBe(true);
    expect((await act(id, update)).ok).toBe(true);
    const latest = await loaded(id);
    Object.assign(frames[2], { desc: "看信号灯 换成雨夜", iterationNote: "" });
    expect(latest.storyboardFrames).toEqual(frames);
    expect(latest.storyboardGallery[0].frames).toEqual(frames);
  });
});
