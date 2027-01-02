import { NextRequest } from "next/server";
import { AIDT_GROUP_BODY_LIMIT_BYTES, operations, type AidtGroupWorkshop } from "@repo/contracts/aidt-groups";
import { AIDT_COVER_MAX_CHARS } from "@repo/contracts/aidt-cover";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/aidt-cloud/[[...path]]/route";
import { createStarterWorkshop, getCloudAidtStore, type CloudWorkshop } from "@/lib/aidt/cloud-aidt-store";
import { getAidtCloudCollab } from "@/lib/aidt/aidt-cloud-collab";

const id = "ws-09dd7eb9-85f6-4216-a1df-53b91b659590";
const path = "workshops/" + id;
const scope = {
  authorization: "Bearer member-token",
  "x-aidt-project-id": "project-1",
  "x-aidt-group-id": id,
};
const version = { ...scope, "x-aidt-revision": "0", "x-aidt-execution": "template" };
const local = { ...version, "x-aidt-execution": "local" };
const cloudHeaders = { ...version, "x-aidt-execution": "cloud" };
const binding = { modelId: "workspacex-cloud", provider: "WorkspaceX" };
const cloud = {
  ...binding, enabled: true, selectionMode: "explicit-user", preset: "hybrid-cn", slotId: "chat.reasoning",
  explicitUserCloudConsent: true, explicitPrivacyOverride: false, authorizationBinding: { ...binding, userId: "u1" },
};
const group = {
  id, memberIds: ["u1", "u2"], name: "一组", revision: 0, canOpen: true,
  updatedAt: "2026-12-25T00:00:00.000Z", completedSteps: 0, reported: false,
};
const initial = { group, workshop: null, projectName: "社区调研", memberNames: ["甲", "乙"] };
const fetchApi = vi.fn<typeof fetch>();
const request = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", route: string,
  headers: Record<string, string>, body?: unknown) =>
  ({ GET, POST, PATCH, PUT, DELETE })[method](
    new NextRequest("https://app.example/aidt-cloud-bridge/" + route, {
      method, headers, body: JSON.stringify(body),
    }),
    { params: { path: route.split("/") } },
  );

describe("project group AIDT workshop bridge", () => {
  beforeEach(() => {
    vi.stubEnv("API_INTERNAL_URL", "http://api:3200/");
    vi.stubEnv("AIDT_ENGINE_URL", "");
    vi.stubGlobal("fetch", fetchApi.mockReset());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("loads a single blank group, sharing neither the starter nor browser-supplied identity", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(initial));
    const res = await request("GET", "workshops", {
      ...scope, host: "untrusted.example", cookie: "unrelated", "x-user-id": "spoof",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-aidt-revision")).toBe("0");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { workshops, active } = await res.json();
    expect(workshops).toHaveLength(1);
    expect(active).toMatchObject({ id, title: "社区调研", teamName: "一组", members: "甲、乙", tags: [] });
    expect(active.steps).toHaveLength(6);
    expect(fetchApi).toHaveBeenCalledWith("http://api:3200/projects/project-1/aidt-groups/" + id, expect.objectContaining({
      headers: { authorization: scope.authorization }, cache: "no-store", redirect: "error",
    }));
    expect(getCloudAidtStore().get(id)).toBeNull();
  });

  it("persists changes at the loaded revision, rehydrates them with fresh membership and never touches legacy collab", async () => {
    const collab = vi.spyOn(getAidtCloudCollab(), "recordDataUpdate");
    const next = { ...group, revision: 1 };
    fetchApi.mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json({ group: next }));
    const res = await request("POST", path + "/steps/0/message", version, { message: "校园食堂排队" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-aidt-revision")).toBe("1");
    expect(collab).not.toHaveBeenCalled();
    const [url, init] = fetchApi.mock.calls[1]!;
    expect(url).toBe(fetchApi.mock.calls[0]![0]);
    expect(init?.method).toBe("PUT");
    const saved = JSON.parse(String(init?.body)) as { workshop: CloudWorkshop; revision: number };
    expect(saved.revision).toBe(0);
    expect(saved.workshop).toEqual((await res.json()).workshop);
    expect(saved.workshop.steps[0]?.notes[0]?.value).toBe("校园食堂排队");
    fetchApi.mockResolvedValueOnce(Response.json({
      ...initial, group: { ...next, name: "新组名" }, workshop: saved.workshop,
      projectName: "新项目名", memberNames: ["甲", "丙"],
    }));
    const read = await request("GET", path, { ...scope, "x-aidt-revision": "1" });
    expect((await read.json()).workshop).toMatchObject({
      ...saved.workshop, title: "新项目名", teamName: "新组名", members: "甲、丙",
    });
    expect(getCloudAidtStore().get(id)).toBeNull();
  });

  it("rejects missing credentials, partial scopes, path mismatches and legacy project administration", async () => {
    const stripped = new NextRequest("https://app.example/api/aidt-cloud/workshops?projectWorkshop=1");
    expect((await GET(stripped, { params: { path: ["workshops"] } })).ok).toBe(false);
    for (const headers of [{ "x-aidt-project-id": "p" }, { ...scope, authorization: "" },
      { ...scope, "x-aidt-project-id": "../fake" }, { ...scope, "x-aidt-group-id": "ws-another" }]) {
      expect((await request("GET", path, headers)).status).toBeGreaterThanOrEqual(400);
    }
    expect((await request("POST", path + "/steps/0/message", scope)).ok).toBe(false);
    expect((await request("POST", path + "/steps/0/message", version, { projectId: "wrong-project" })).ok).toBe(false);
    expect((await request("POST", "workshops", version)).ok).toBe(false);
    expect((await request("DELETE", path, version)).ok).toBe(false);
    expect((await request("PATCH", path + "/share", version)).ok).toBe(false);
    expect((await request("GET", path + "/collab", version)).ok).toBe(false);
    expect((await request("GET", "invitations/mine", version)).ok).toBe(false);
    expect(fetchApi).not.toHaveBeenCalled();
  });

  it("does not create revision conflicts when opening a step or resending identical engine settings", async () => {
    fetchApi.mockImplementation(async () => Response.json(initial));
    const enter = await request("POST", path + "/steps/0/enter", version);
    const repeat = await request("PATCH", path, version, { engine: { lang: "zh" } });
    expect(enter.headers.get("x-aidt-revision")).toBe("0");
    expect(repeat.headers.get("x-aidt-revision")).toBe("0");
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
  });

  it("cleans untrusted saved and draft card HTML on read, direct save and step sync, retaining editable content and images", async () => {
    const image = "data:image/png;base64," + "A".repeat(100_000);
    const html = '<article id="card1"><div data-field="成员" contenteditable="true" style="color:red">' +
      '<script>alert(0)</script><img src="https://tracker.invalid/s" onerror="alert(1)">' +
      '<img src="data:text/html;base64,AA"><iframe srcdoc="bad"></iframe>' +
      '<img src="./assets/logo-horizontal.png"><img src="' + image + '">甲</div></article>';
    const workshop = { ...createStarterWorkshop(), id };
    workshop.artifacts.saved[0] = html;
    workshop.artifacts.drafts[0] = html;
    fetchApi.mockImplementation(async (_, init) => Response.json(init?.method === "PUT"
      ? { group: { ...group, revision: 1 } } : { ...initial, workshop }));
    const reads = [
      await request("GET", path, version),
      await request("PUT", path + "/artifacts/0", version, { html }),
      await request("POST", path + "/steps/0/action", version, {
        action: "sync_artifacts", artifacts: [{ index: 0, html }],
      }),
    ];
    for (const res of reads) {
      expect(res.status).toBe(200);
      const { artifacts } = (await res.json()).workshop as CloudWorkshop;
      for (const card of [artifacts.saved[0], artifacts.drafts[0]]) {
        expect(card).toContain('data-field="成员"');
        expect(card).toContain('contenteditable="true"');
        expect(card).toContain("logo-horizontal.png");
        expect(card).toContain(image);
        expect(card).not.toMatch(/alert|script|iframe|onerror|tracker|text\/html/);
      }
    }
    const writes = fetchApi.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(writes).toHaveLength(2);
    for (const [, init] of writes) {
      const { workshop: saved } = JSON.parse(String(init?.body));
      expect(JSON.stringify(saved.artifacts)).not.toMatch(/alert|script|iframe|onerror|tracker|text\/html/);
    }
  });

  it("does not accept client membership changes or unauthorized, foreign or damaged snapshots", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(initial));
    expect((await request("PATCH", path, version, { members: "他人" })).ok).toBe(false);
    fetchApi.mockReset();
    for (const data of [
      { ...initial, group: { ...group, canOpen: false } },
      { ...initial, group: { ...group, id: "ws-another" } },
      { ...initial, workshop: { id: "ws-another" } },
      { ...initial, workshop: { id } },
    ]) {
      fetchApi.mockResolvedValueOnce(Response.json(data));
      expect((await request("GET", path, version)).ok).toBe(false);
    }
  });

  it("preserves revision conflicts both before mutation and during the upstream compare-and-set", async () => {
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, group: { ...group, revision: 2 } }));
    const endpoint = path + "/report";
    expect((await request("PUT", endpoint, version, { markdown: "旧稿" })).status).toBe(409);
    expect(fetchApi).toHaveBeenCalledTimes(1);
    fetchApi.mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(new Response("private upstream detail", { status: 409 }));
    const conflict = await request("PUT", endpoint, version, { markdown: "冲突稿" });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe("AIDT_GROUP_REVISION_CONFLICT");
    expect(fetchApi).toHaveBeenCalledTimes(3);
  });

  it("round-trips all six steps and the report through the API contract without changing a sibling group", async () => {
    const sibling = "ws-cdcaef48-20b0-44b8-90ef-581ddabc3b5e";
    let workshop: AidtGroupWorkshop | null = null;
    let revision = 0;
    fetchApi.mockImplementation(async (url, init) => {
      if (String(url).endsWith("/" + sibling)) {
        return Response.json({ ...initial, group: { ...group, id: sibling, name: "二组" } });
      }
      if (init?.method === "PUT") {
        const input = operations.save.in.parse(JSON.parse(String(init.body)));
        if (input.revision !== revision || input.workshop.id !== id) return new Response(null, { status: 409 });
        workshop = input.workshop;
        revision++;
        return Response.json({ group: { ...group, revision } });
      }
      return Response.json({ ...initial, workshop, group: { ...group, revision } });
    });
    const headers = () => ({ ...version, "x-aidt-revision": String(revision) });
    async function step(index: number, body: string | Record<string, unknown>): Promise<CloudWorkshop> {
      const message = typeof body === "string";
      const res = await request("POST", path + "/steps/" + index + (message ? "/message" : "/action"),
        headers(), message ? { message: body } : body);
      expect(res.status).toBe(200);
      expect(res.headers.get("x-aidt-revision")).toBe(String(revision));
      return (await res.json()).workshop;
    }
    const confirm = { action: "confirm_step" };
    await step(0, "社区居民周末去图书馆，走到门口才知道自习室已经满座了。");
    await step(0, { action: "choose_topic", index: 0 });
    await step(0, confirm);
    await step(1, "经常周末到馆的居民");
    await step(1, { action: "confirm_guide" });
    await step(1, { action: "save_discovery_card", quote: "走了半小时又白跑一趟。", observation: "到门口问了保安就离开了。" });
    await step(1, confirm);
    await step(2, { action: "generate_personas" });
    await step(2, { action: "confirm_personas" });
    await step(2, "怎样让居民提前知道馆内有无空位？");
    await step(2, { action: "choose_hmw", index: 0 });
    await step(2, confirm);
    await step(3, "在社区入口公示馆内空位");
    const ideas = await step(3, { action: "generate_top3_idea_cards", rawInputs: ["社区入口看板", "余座小程序", "电话查询"] });
    await step(3, { action: "select_top3_idea_card", cardId: ideas.steps[3]?.top3Cards?.[0]?.id });
    await step(3, confirm);
    await step(4, "空位展示屏");
    await step(4, { action: "upload_prototype_image", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lGQAAAAASUVORK5CYII=" });
    await step(4, confirm);
    await step(5, { action: "update_field", key: "测试目标", value: "能否快速判断还有没有空位" });
    await step(5, { action: "save_feedback_grid", positive: "居民看懂了剩余座位数",
      question: "最后更新时间", improvements: "补上最后更新时间" });
    expect((await step(5, confirm)).steps[5]?.confirmed).toBe(true);
    const report = await request("POST", path + "/report/generate", headers());
    const markdown = (await report.json()).workshop.report.markdown;
    expect(markdown).toContain("6 / 6");
    expect(markdown).toContain("小组成员：甲、乙");
    const reviewed = await request("PUT", path + "/report", headers(), { markdown, confirmed: true, archived: false });
    expect((await reviewed.json()).workshop.report).toMatchObject({ confirmed: true, archived: false });
    const persisted = await request("GET", path, scope);
    const saved = (await persisted.json()).workshop;
    expect(saved.steps[5]).toMatchObject({ confirmed: true, fields: { 本轮改进: "补上最后更新时间" } });
    expect(saved.report).toMatchObject({ confirmed: true, archived: false });
    const archived = await request("PUT", path + "/report", headers(), { markdown, confirmed: true, archived: true });
    expect((await archived.json()).workshop.report).toMatchObject({ confirmed: true, archived: true });
    const reloaded = await request("GET", path + "/report/markdown", scope);
    expect(await reloaded.text()).toContain("社区调研");
    const other = await request("GET", "workshops", { ...scope, "x-aidt-group-id": sibling });
    expect((await other.json()).workshops).toMatchObject([{ id: sibling, teamName: "二组", confirmedCount: 0 }]);
  });

  it("creates a template screen plan without generation calls or empty image versions", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(initial));
    const result = await request("POST", path + "/steps/4/action", version, {
      action: "generate_prototype_image", iterationNote: "蓝色的手机预约页，选择日期、时间段",
    });
    expect(result.status).toBe(200);
    expect(result.headers.get("x-aidt-revision")).toBe("0");
    expect(await result.json()).toMatchObject({
      aiPowered: false, uiPlan: { layout: "mobile", accent: "#2862bf", cta: "确认预约" },
    });
    expect(fetchApi).toHaveBeenCalledTimes(1);
  });

  it("saves validated model parts and preview through the authorized group, even with a desktop engine", async () => {
    vi.stubEnv("AIDT_ENGINE_URL", "http://engine:8160/");
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.artifacts.saved[0] = "<div>private interview</div>";
    const parts = [{ shape: "sphere", position: [0, 1, 0], size: [2, 2, 2], color: "#2862bf" }];
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: JSON.stringify({ parts }), model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/4/action", cloudHeaders,
      { action: "generate_prototype_3d", iterationNote: "蓝色球体", cloud });
    expect(res.status).toBe(200);
    const [url, call] = fetchApi.mock.calls[1]!;
    expect(url).toBe("http://api:3200/projects/project-1/aidt-groups/" + id + "/generate");
    const { prompt } = operations.generate.in.parse(JSON.parse(String(call?.body)));
    expect(prompt).toContain("蓝色球体");
    expect(prompt).not.toMatch(/private interview|member-token|甲、乙/);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    const model = (await res.json()).workshop.steps[4].forma3dGallery.at(-1);
    expect(model).toMatchObject({ parts, script: "", note: "蓝色球体" });
    expect(saved.workshop.steps[4]).toMatchObject({ selectedForma3dId: model.id });
    const next = { ...initial, workshop: saved.workshop, group: { ...group, revision: 1 } };
    const preview = { action: "set_prototype_3d_preview", versionId: model.id, cloud };
    const headers = { ...cloudHeaders, "x-aidt-revision": "1" };
    fetchApi.mockResolvedValueOnce(Response.json(next));
    const bad = await request("POST", path + "/steps/4/action", headers, { ...preview, dataUrl: "https://example.com/" });
    expect(bad.status).toBe(400);
    expect(fetchApi).toHaveBeenCalledTimes(4);
    fetchApi.mockResolvedValueOnce(Response.json(next)).mockResolvedValueOnce(Response.json({ group: { ...group, revision: 2 } }));
    const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDv+kgAAAABJRU5ErkJggg==";
    const rendered = await request("POST", path + "/steps/4/action", headers, { ...preview, dataUrl });
    expect((await rendered.json()).workshop.steps[4].forma3dGallery.at(-1).previewDataUrl).toBe(dataUrl);
    expect(fetchApi.mock.calls[5]![1]?.method).toBe("PUT");
  });

  it("rejects empty prompts and malformed 3D plans without persisting any edits", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ model: "org-model", text: '{"parts":[],"script":"untrusted"}' }));
    const action = "generate_prototype_3d";
    const url = path + "/steps/4/action";
    expect((await request("POST", url, version, { action, iterationNote: " " })).status).toBe(422);
    const invalid = await request("POST", url, cloudHeaders, { action, iterationNote: "画一个茶杯", cloud });
    expect(invalid.status).toBe(403);
    expect(await invalid.text()).toContain("CLOUD_STRUCTURED_ANSWER_INVALID");
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET", "POST"]);
  });

  it("saves inline iteration edits together with the decision used by confirmation and reports", async () => {
    const workshop = { ...createStarterWorkshop(), id };
    workshop.steps[5]!.fields["本轮改进"] = "旧决定";
    workshop.steps[5]!.confirmed = true;
    workshop.report = { ...workshop.report, markdown: "# 已审阅", confirmed: true };
    fetchApi.mockImplementation(async (_, init) => Response.json(init?.method === "PUT"
      ? { group: { ...group, revision: 1 } } : { ...initial, workshop }));
    const improvements = "将报名按钮移到页首\n显示名额";
    const html = `<article><div class="now"><div data-field="当前要改进的列表">${improvements}</div></div></article>`;
    const res = await request("PUT", path + "/artifacts/9", version, { html, improvements });
    expect(res.status).toBe(200);
    const saved = (await res.json()).workshop as CloudWorkshop;
    expect(saved.steps[5]).toMatchObject({ confirmed: false, fields: { 本轮改进: improvements, 优先改进项: improvements } });
    expect(saved.artifacts.saved[9]).toContain(improvements);
    expect(saved.report).toMatchObject({ confirmed: false, needsReview: true });
  });

  it("propagates access denial and never reports a failed write as saved", async () => {
    fetchApi.mockResolvedValueOnce(new Response("private detail", { status: 403 }));
    const denied = await request("GET", "workshops", scope);
    expect(denied.status).toBe(403);
    expect(await denied.text()).not.toContain("private detail");
    fetchApi.mockResolvedValueOnce(Response.json(initial)).mockRejectedValueOnce(new Error("member-token"));
    const failed = await request("POST", path + "/report/generate", version);
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("member-token");
  });

  it("runs local messages on the authorized snapshot only and saves the synchronous result by revision", async () => {
    vi.stubEnv("AIDT_ENGINE_URL", "http://engine:8160/");
    fetchApi.mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ ok: true, activeModel: "qwen2.5:1.5b", port: 11434 }))
      .mockImplementationOnce(async (url, init) => {
        expect(String(url)).toBe("http://engine:8160/api/group-workshop/execute");
        expect(new Headers(init?.headers).get("authorization")).toBeNull();
        expect(init?.redirect).toBe("error");
        const input = JSON.parse(String(init?.body));
        expect(input.path).toBe("/api/" + path + "/steps/0/message");
        expect(input.body).toMatchObject({ message: "预约", asyncJob: false, engine: { model: "qwen2.5:1.5b" } });
        expect(input.body.cloud).toBeUndefined();
        expect(input.workshop.id).toBe(id);
        input.workshop.steps[0].notes.push({ value: "预约", reply: "本地回答", aiPowered: true });
        input.workshop.members = "untrusted";
        return Response.json({ workshop: input.workshop, result: { aiPowered: true, reply: "本地回答" } });
      })
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/0/message", local, { message: "预约", asyncJob: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-aidt-revision")).toBe("1");
    expect(await res.json()).toMatchObject({ aiPowered: true, reply: "本地回答", workshop: { members: "甲、乙" } });
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[3]![1]?.body)));
    expect(saved.workshop.steps[0]?.notes[0]?.reply).toBe("本地回答");
    expect(saved.revision).toBe(0);
    expect(getCloudAidtStore().get(id)).toBeNull();
  });

  it("sends a token only to the trusted engine for an explicit managed selection and never saves failed generation", async () => {
    vi.stubEnv("AIDT_ENGINE_URL", "http://engine:8160");
    fetchApi.mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ error: "private detail CLOUD_ORG_CREDIT_REQUIRED" }, { status: 403 }));
    const res = await request("POST", path + "/steps/4/generate-image", cloudHeaders, { cloud });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "cloud_execution_blocked", message: "CLOUD_ORG_CREDIT_REQUIRED" });
    expect(fetchApi).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchApi.mock.calls[1]![1]?.headers).get("authorization")).toBe(scope.authorization);
    expect(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)).body.cloud).toEqual(cloud);
  });

  it("doesn't require model discovery for local card edits and rejects a snapshot for any sibling", async () => {
    vi.stubEnv("AIDT_ENGINE_URL", "http://engine:8160");
    fetchApi.mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json({
      workshop: { ...createStarterWorkshop(), id: "ws-another" }, result: { ok: true },
    }));
    const res = await request("POST", path + "/steps/0/action", local, { action: "sync_artifacts", artifacts: [] });
    expect(res.status).toBe(502);
    expect(fetchApi).toHaveBeenCalledTimes(2);
    expect(String(fetchApi.mock.calls[1]![0])).toBe("http://engine:8160/api/group-workshop/execute");
  });

  it("neither invokes nor bills the model on stale or unauthorized writes", async () => {
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, group: { ...group, revision: 2 } }))
      .mockResolvedValueOnce(Response.json({ ...initial, group: { ...group, canOpen: false } }));
    const write = () => request("POST", path + "/steps/0/message", cloudHeaders, { message: "预约", cloud });
    expect((await write()).status).toBe(409);
    expect((await write()).status).toBe(403);
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
  });

  it("keeps ordinary edits free of inference even when the host has selected a managed model", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/0/action", cloudHeaders,
      { action: "save_fields", fields: { 目标用户: "学生" }, cloud });
    expect(res.status).toBe(200);
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "PUT"]);
    expect(fetchApi.mock.calls[1]![1]?.body).not.toContain("authorizationBinding");
  });

  it.each(["message", "regenerate_interview_guide", "summarize_activity"])("grounds a managed guide in the interview brief for %s", async action => {
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.steps[0]!.chosen = "怎样验证客户的付费意愿？";
    snapshot.steps[0]!.fields = { 目标用户: "创业者", 具体场景: "课程试售", 遇到的问题: "有试听却未成交" };
    snapshot.steps[1]!.fields = { 访谈对象: "课程创始人", 想了解什么: "报价后的实际行动" };
    snapshot.steps[1]!.guideDraft = { 主要问题: "第一批学员是怎么找到的？", 扩展问题: "他们当时做了什么？" };
    snapshot.steps[2]!.fields = { 画像: "不要带入后续访谈原话" };
    const guide = { 主要问题: "你上次如何向学员报价？\n学员当场做了什么？", 扩展问题: "试听后有哪些后续联系？\n哪些记录能核实付款？" };
    const revise = action === "regenerate_interview_guide";
    const result = revise ? guide : { guide, reply: "请核对提纲" };
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: JSON.stringify(result), model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const message = "访谈对象：课程创始人，想了解什么：报价后的实际行动";
    const route = path + "/steps/1/" + (action === "message" ? "message" : "action");
    const body = revise ? { action, feedback: "追问真实成交记录" } : action === "message" ? { message } : { action, transcript: message };
    const res = await request("POST", route, cloudHeaders, { ...body, cloud });
    expect(res.status).toBe(200);
    const { prompt, instruction } = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(instruction).toContain("实际受访者");
    expect(JSON.parse(prompt)).toMatchObject({ topic: snapshot.steps[0]!.chosen, scene: "课程试售", problem: "有试听却未成交",
      interviewee: "课程创始人", goal: "报价后的实际行动", previous: Object.values(snapshot.steps[1]!.guideDraft!) });
    expect(prompt).not.toMatch(/不要带入后续访谈原话|member-token/);
    if (revise) expect(prompt).toContain("追问真实成交记录");
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[1]?.guideDraft).toEqual(guide);
  });

  it.each([1, 2])("answers a method question without regenerating the current card at index %i", async index => {
    const workshop = { ...createStarterWorkshop(), id };
    const stage = workshop.steps[index]!;
    Object.assign(stage, {
      guideDraft: { 主要问题: "上次怎么走的？", 扩展问题: "后来呢？" }, guideVersion: 2,
      personaConfirmed: true, hmwOriginal: "如何帮乘客找路？", hmwRewrites: ["先看哪条路？"],
      interviewTranscript: "完整转录",
    });
    workshop.steps[5]!.fields["测试目标"] = "尚未开始的任务";
    const text = "Use a concrete action from the last trip.";
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop }))
      .mockResolvedValueOnce(Response.json({ text, model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const message = "Can you give me an example?";
    const result = await request("POST", path + "/steps/" + index + "/message", cloudHeaders, {
      message, engine: { lang: "en" }, cloud,
    });
    expect(result.status).toBe(200);
    const { reply } = await result.json();
    expect(reply).toContain(text);
    const { instruction, prompt } = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(instruction).toContain("English");
    expect(prompt).toContain(message);
    expect(prompt).not.toMatch(/完整转录|尚未开始的任务|member-token/);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[index]).toEqual({
      ...stage, notes: [expect.objectContaining({ guideOnly: true, aiPowered: true, value: message, reply })],
    });
  });

  it("keeps a completed step locked and does not send interviews for a new guide", async () => {
    const snapshot = { ...createStarterWorkshop(), id };
    Object.assign(snapshot.steps[1]!, { confirmed: true, ready: true, guideVersion: 2,
      guideDraft: { 主要问题: "上一次怎样报价？", 扩展问题: "你如何判断是否成交？" } });
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/1/message", cloudHeaders, { message: "重新生成访谈问题", cloud });
    expect(res.status).toBe(200);
    expect((await res.json()).reply).toContain("本步成果已确认");
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "PUT"]);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(saved.workshop.steps[1]).toMatchObject({ confirmed: true, ready: true, guideVersion: 2,
      guideDraft: snapshot.steps[1]!.guideDraft });
  });

  it.each(["template", "cloud", "unchanged"])("reopens a ready guide on an explicit chat request (%s)", async mode => {
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.steps[0]!.chosen = "创业者如何检验付费意愿？";
    snapshot.steps[0]!.fields = { 目标用户: "创业者", 具体场景: "课程试售" };
    const previous = { 主要问题: "你上次怎样报价？", 扩展问题: "谁在场？" };
    const participant = { id: "p", index: 1, interviewee: "小林", transcript: "已有访谈原文",
      selectedQuote: "原文", quoteOptions: [], context: "试售", behavior: "翻看合同" };
    Object.assign(snapshot.steps[1]!, { ready: true, guideVersion: 1, guideDraft: previous,
      interviews: [participant], activeInterviewId: participant.id, canConfirm: true });
    const message = "帮我重新生成一份新的访谈问题。";
    const guide = mode === "unchanged" ? { ...previous, 主要问题: "1. 你上次怎样报价？" }
      : { 主要问题: "试售时，学员是怎么回应报价的？", 扩展问题: "学员接下来做了什么？" };
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }));
    if (mode !== "template") fetchApi.mockResolvedValueOnce(Response.json({
      text: JSON.stringify({ guide, reply: "请核对新版" }), model: "org-model",
    }));
    fetchApi.mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/1/message", mode === "template" ? version : cloudHeaders,
      mode === "template" ? { message } : { message, cloud });
    if (mode === "unchanged") {
      expect(res.status).toBe(422);
      expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST"]);
      return;
    }
    expect(res.status).toBe(200);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls.at(-1)![1]?.body)));
    const step = saved.workshop.steps[1]!;
    expect(step).toMatchObject({ ready: false, canConfirm: false, guideVersion: 2,
      interviews: [participant], activeInterviewId: participant.id });
    expect(step.guideDraft).not.toEqual(previous);
    if (mode === "cloud") {
      const { instruction, prompt } = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
      expect(instruction).toContain("不同");
      expect(prompt).not.toMatch(/已有访谈原文|翻看合同/);
      expect(step.guideDraft).toEqual(guide);
    }
  });

  it("keeps generated action data scoped and does not allow a stale save to overwrite another editor", async () => {
    const questions = ["我们如何让到馆前的等待可预测？", "我们如何帮助学生挑选时段？", "我们如何降低白跑的概率？"];
    fetchApi.mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ text: JSON.stringify(questions), model: "org-model" }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }));
    const res = await request("POST", path + "/steps/2/action", cloudHeaders,
      { action: "regenerate_hmw", feedback: "关注空座信息", cloud });
    expect(res.status).toBe(409);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[2]?.hmwRewrites).toEqual(questions);
    expect(saved.workshop.id).toBe(id);
    expect(fetchApi.mock.calls[1]![1]?.body).toContain("关注空座信息");
    expect(fetchApi).toHaveBeenCalledTimes(3);
  });

  it("never switches a local or unauthorized request to cloud or a template", async () => {
    fetchApi.mockImplementation(async () => Response.json(initial));
    const route = path + "/steps/0/message";
    expect((await request("POST", route, local, { message: "你好" })).status).toBe(422);
    expect((await request("POST", route, local, { cloud })).status).toBe(403);
    expect((await request("POST", route, version, { cloud })).status).toBe(403);
    expect((await request("POST", route, { ...scope, "x-aidt-revision": "0" }, {})).status).toBe(400);
    for (const change of [{ preset: "local-only" }, { explicitUserCloudConsent: false }, { endpoint: "https://invalid" }]) {
      expect((await request("POST", route, cloudHeaders, { cloud: { ...cloud, ...change } })).status).toBe(403);
    }
    expect((await request("POST", path + "/steps/4/action", cloudHeaders, { cloud, action: "unknown" })).status).toBe(422);
    expect((await request("POST", path + "/steps/4/generate-image", cloudHeaders, { cloud })).status).toBe(403);
    expect(fetchApi.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  });

  it("lets a managed facilitator interpret an unfamiliar response without pre-filling the next field", async () => {
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.steps[0]!.fields = { 目标用户: "学生" };
    const message = "大脑一片空白，容我再琢磨琢磨";
    const reply = "没关系，我们可以慢慢回想。";
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: JSON.stringify({ fields: {}, reply, candidates: [] }), model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/0/message", cloudHeaders, { cloud, message });
    expect(res.status).toBe(200);
    const generation = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(JSON.parse(generation.prompt)).toEqual({ message, requestedField: "具体场景", known: { 目标用户: "学生", 具体场景: "", 遇到的问题: "" } });
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[0]).toMatchObject({
      fields: { 目标用户: "学生" }, candidates: null, canConfirm: false,
      notes: [{ guideOnly: true, aiPowered: true, reply: expect.stringContaining(reply) }],
    });
    expect(saved.workshop.steps[0]!.fields).not.toHaveProperty("具体场景");
  });

  it("answers a managed Step 01 question without regenerating or replacing the chosen proposition", async () => {
    const snapshot = { ...createStarterWorkshop(), id };
    const step = snapshot.steps[0]!;
    step.fields = { 目标用户: "学生", 具体场景: "午休", 遇到的问题: "等候太久" };
    step.candidates = ["观察排队", "查询等待时间", "比较替代方式"];
    step.chosen = step.candidates[0]!;
    step.ready = step.canConfirm = true;
    snapshot.steps[1]!.fields = { 访谈对象: "其他环节的材料" };
    const reply = "这里的用户指亲身经历这件事的人。比如你们观察到的排队学生。";
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: reply, model: "org-model" }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/0/message", cloudHeaders, { cloud, message: "用户是什么意思？" });
    const guided = reply + "\n\n你们已经选好了命题。请看一下问题方向卡，哪里还需要调整？";
    expect(await res.json()).toMatchObject({ aiPowered: true, reply: guided });
    const generation = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(generation.instruction).toContain("先直接回答");
    expect(generation.prompt).toContain("用户是什么意思");
    expect(generation.prompt).not.toContain("其他环节的材料");
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[0]).toMatchObject({
      fields: step.fields, chosen: step.chosen, candidates: step.candidates, canConfirm: true,
      notes: [{ guideOnly: true, aiPowered: true, reply: guided }],
    });
  });

  it("uses the metered project model for web messages and persists only the validated answer", async () => {
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.artifacts.saved[0] = "<div>unrelated content</div>";
    const candidates = ["从家里查询座位", "到馆前收到提醒", "先预约再到馆"];
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: JSON.stringify({ reply: "试试提前预约", candidates }), model: "org-model" }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/steps/0/message", cloudHeaders, { cloud,
      message: "目标用户：学生，具体场景：到馆，遇到的问题：没有空座" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ aiPowered: true, reply: "试试提前预约", model: "org-model" });
    const [url, init] = fetchApi.mock.calls[1]!;
    expect(url).toBe("http://api:3200/projects/project-1/aidt-groups/" + id + "/generate");
    expect(new Headers(init?.headers).get("authorization")).toBe(scope.authorization);
    const generation = operations.generate.in.parse(JSON.parse(String(init?.body)));
    expect(generation).toMatchObject({ revision: 0, cloud });
    expect(generation.prompt).toContain("空座");
    expect(generation.prompt).not.toMatch(/unrelated content|member-token|甲、乙/);
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.workshop.steps[0]).toMatchObject({ candidates, notes: [{ reply: "试试提前预约", aiPowered: true }] });
    expect(JSON.stringify(saved)).not.toMatch(/authorizationBinding|member-token/);
  });

  it("persists an actual model report, retaining accurate provenance", async () => {
    const snapshot = { ...createStarterWorkshop(), id };
    snapshot.steps.forEach(s => { s.confirmed = true; });
    const markdown = "# 访谈结果\n\n" + "图书馆尚未提供剩余座位信息，需核对最后更新时间。".repeat(6);
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: snapshot }))
      .mockResolvedValueOnce(Response.json({ text: markdown, model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", path + "/report/generate", cloudHeaders, { cloud, useLocalModel: true });
    expect((await res.json()).workshop.report).toMatchObject({
      model: "org-model", source: "cloud-llm", markdown: markdown + "\n\n- 小组成员：甲、乙", fallbackReason: null,
    });
    expect(fetchApi.mock.calls[1]![1]?.body).not.toContain("甲、乙");
    expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST", "PUT"]);
  });

  it.each([
    [402, { reasonCode: "CREDIT_REQUIRED" }, "CLOUD_CREDIT_REQUIRED"],
    [503, { reasonCode: "CREDIT_ACCOUNTING_UNAVAILABLE" }, "CLOUD_CREDIT_ACCOUNTING_UNAVAILABLE"],
    [200, { text: "not a valid answer", model: "org-model" }, "CLOUD_STRUCTURED_ANSWER_INVALID"],
  ] as const)("doesn't persist a template on invalid or denied model output (%s)", async (status, result, message) => {
    fetchApi.mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json(result, { status }));
    const res = await request("POST", path + "/steps/1/message", cloudHeaders, { cloud, message: "用户" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "cloud_execution_blocked", message });
    expect(fetchApi).toHaveBeenCalledTimes(2);
  });

  const portraitRoute = path + "/steps/2/action";
  const portrait = { action: "generate_persona_photo", personaId: "p1", explicitImageConsent: true };
  const jpeg = "data:image/jpeg;base64," + Buffer.from([255,216,255,224,0,255,217]).toString("base64");
  const drawRoute = path + "/steps/4/generate-storyboard-frame";
  const stepRoute = path + "/steps/4/action";
  const draw = { storyboardId: "current", frameIndex: 1, totalFrames: 6, frameTitle: "第2格",
    frameDesc: "登上公交车", imagePrompt: "车窗", iterationNote: "改成雨夜", style: "illustration", explicitImageConsent: true };
  function storyboard(count = 6) {
    const workshop = { ...createStarterWorkshop(), id };
    const frames = Array.from({ length: count }, (_, index) => ({
      index, title: "第" + (index + 1) + "格", desc: "登上公交车", imagePrompt: "车窗",
      iterationNote: index === 1 ? draw.iterationNote : "", dataUrl: jpeg,
    }));
    Object.assign(workshop.steps[4]!, {
      prototypeScenario: "storyboard", confirmed: false, activeStoryboardId: "current", storyboardFrames: frames,
      storyboardGallery: [{ id: "old", version: 1, title: "初稿", frames: frames.slice(0, 3) },
        { id: "current", version: 2, title: "第二版", frames }],
    });
    workshop.artifacts.saved[6] = workshop.artifacts.drafts[6] = "<p>初稿</p>";
    return { ...initial, workshop };
  }

  it.each([6, 9])("serially draws and reloads %i full-sized frames, preserving prior versions and syncing the board", async count => {
    const snapshot = storyboard(count);
    const step = snapshot.workshop.steps[4]!;
    const previous = step.storyboardGallery![0]!;
    const headers = count === 6 ? version : cloudHeaders;
    const selected = count === 6 ? {} : { cloud };
    const images = Array.from({ length: count }, (_, i) => "data:image/jpeg;base64," +
      Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc((AIDT_COVER_MAX_CHARS / 4 - 8) * 3, i),
        Buffer.from([255, 217])]).toString("base64"));
    let persisted: CloudWorkshop = snapshot.workshop;
    for (const [index, dataUrl] of images.entries()) {
      const { title, desc, imagePrompt, iterationNote } = step.storyboardFrames![index]!;
      fetchApi.mockReset().mockResolvedValueOnce(Response.json({ ...snapshot, workshop: persisted, group: { ...group, revision: index } }))
        .mockResolvedValueOnce(Response.json({ dataUrl }))
        .mockResolvedValueOnce(Response.json({ group: { ...group, revision: index + 1 } }));
      const res = await request("POST", drawRoute, { ...headers, "x-aidt-revision": String(index) }, {
        ...selected, ...draw, frameIndex: index, totalFrames: count, frameTitle: title + " ", frameDesc: desc, imagePrompt,
        iterationNote, arbitraryPrompt: "never forward to image service",
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-aidt-revision")).toBe(String(index + 1));
      const [url, init] = fetchApi.mock.calls[1]!;
      expect(url).toBe("http://api:3200/projects/project-1/aidt-groups/" + id + "/storyboard-image");
      expect(new Headers(init?.headers).get("authorization")).toBe(scope.authorization);
      expect(JSON.parse(String(init?.body))).toEqual({
        revision: index, storyboardId: "current", frameIndex: index, explicitImageConsent: true, iterationNote,
      });
      const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
      expect(saved.revision).toBe(index);
      persisted = saved.workshop as unknown as CloudWorkshop;
      const result = persisted.steps[4]!;
      expect(result.canConfirm).toBe(true);
      expect(result.storyboardGallery![0]).toEqual(previous);
      expect(result.storyboardGallery![1]!.frames).toEqual(result.storyboardFrames);
      expect(result.storyboardFrames).toEqual(step.storyboardFrames!.map((f, i) => i <= index ? { ...f, dataUrl: images[i] } : f));
      expect(persisted.artifacts.saved[6]).toBeNull();
      expect(persisted.artifacts.drafts[6]).toBeNull();
      expect((await res.json()).workshop).toEqual(persisted);
    }
    const html = images.map(src => '<img src="' + src + '" />').join("");
    fetchApi.mockReset().mockResolvedValueOnce(Response.json({ ...snapshot, workshop: persisted, group: { ...group, revision: count } }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: count + 1 } }));
    const sync = await request("POST", stepRoute, { ...headers, "x-aidt-revision": String(count) },
      { ...selected, action: "sync_artifacts", artifacts: [{ index: 6, html }] });
    expect(sync.status).toBe(200);
    const payload = String(fetchApi.mock.calls[1]![1]?.body);
    expect(Buffer.byteLength(payload)).toBeLessThan(AIDT_GROUP_BODY_LIMIT_BYTES);
    const saved = operations.save.in.parse(JSON.parse(payload));
    fetchApi.mockResolvedValueOnce(Response.json({ ...snapshot, workshop: saved.workshop, group: { ...group, revision: count + 1 } }));
    const read = (await (await request("GET", path, scope)).json()).workshop as CloudWorkshop;
    expect(read.steps[4]!.storyboardFrames).toEqual(persisted.steps[4]!.storyboardFrames);
    expect(read.artifacts.saved[6]).toBe(html);
    expect(read.artifacts.drafts[6]).toBe(html);
  });

  it("rejects stale frame identities, content or consent before billing and isolates failed draws and CAS conflicts", async () => {
    for (const patch of [
      { storyboardId: "old" }, { frameIndex: -1 }, { frameIndex: 6 }, { totalFrames: 9 }, { frameTitle: "其他格" },
      { frameDesc: "已更改" }, { imagePrompt: "其他画面" }, { iterationNote: "其他想法" }, { explicitImageConsent: false },
    ]) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(storyboard()));
      expect((await request("POST", drawRoute, version, { ...draw, ...patch })).ok).toBe(false);
      expect(fetchApi).toHaveBeenCalledTimes(1);
    }
    for (const [headers, body] of [[local, draw], [cloudHeaders, { ...draw, cloud: { ...cloud, explicitUserCloudConsent: false } }]] as const) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(storyboard()));
      expect((await request("POST", drawRoute, headers, body)).ok).toBe(false);
      expect(fetchApi).toHaveBeenCalledTimes(1);
    }
    const stale = structuredClone(storyboard());
    stale.workshop.steps[4]!.storyboardGallery![1]!.frames[1]!.imagePrompt = "已经变化";
    fetchApi.mockReset().mockResolvedValueOnce(Response.json(stale));
    expect((await request("POST", drawRoute, version, draw)).status).toBe(409);
    expect(fetchApi).toHaveBeenCalledTimes(1);
    for (const upstream of [Response.json({ dataUrl: "https://invalid" }), new Response("private", { status: 402 }),
      new Response("private", { status: 409 }), new Response("private", { status: 500 })]) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(storyboard())).mockResolvedValueOnce(upstream);
      const res = await request("POST", drawRoute, version, draw);
      expect(res.ok).toBe(false);
      expect(await res.text()).not.toContain("private");
      expect(fetchApi).toHaveBeenCalledTimes(2);
    }
    fetchApi.mockReset().mockResolvedValueOnce(Response.json(storyboard())).mockResolvedValueOnce(Response.json({ dataUrl: jpeg }))
      .mockResolvedValueOnce(new Response("{}", { status: 409 }));
    const conflict = await request("POST", drawRoute, version, draw);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).not.toHaveProperty("workshop");
  });

  it("sends only the selected frame's text for managed iteration and changes neither its image nor other frames", async () => {
    const snapshot = storyboard();
    const frames = snapshot.workshop.steps[4]!.storyboardFrames!;
    const revised = { title: "雨夜", desc: "雨夜登上公交车", imagePrompt: "淋雨的车窗" };
    fetchApi.mockResolvedValueOnce(Response.json(snapshot)).mockResolvedValueOnce(Response.json({ text: JSON.stringify(revised), model: "org-model" }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", stepRoute, cloudHeaders, { cloud, action: "infer_storyboard_frame", frames,
      storyboardId: "current", versionId: "current", frameIndex: 1, iterationNote: draw.iterationNote });
    expect(res.status).toBe(200);
    const { prompt } = operations.generate.in.parse(JSON.parse(String(fetchApi.mock.calls[1]![1]?.body)));
    expect(JSON.parse(prompt)).toEqual({ title: draw.frameTitle, desc: draw.frameDesc, imagePrompt: draw.imagePrompt, iterationNote: draw.iterationNote });
    const saved = (await res.json()).workshop.steps[4];
    expect(saved.storyboardFrames).toEqual(frames.map((f, i) => i === 1 ? { ...f, title: "02 · 雨夜", desc: revised.desc } : f));
    expect(saved.storyboardGallery[1].frames).toEqual(saved.storyboardFrames);
  });

  it("draws a newly created outline after saving the selected scene and reads it back on the same version", async () => {
    let workshop: AidtGroupWorkshop | null = null;
    let revision = 0;
    fetchApi.mockImplementation(async (url, init) => {
      if (init?.method === "GET") return Response.json({ ...initial, workshop, group: { ...group, revision } });
      if (String(url).endsWith("/storyboard-image")) return Response.json({ dataUrl: jpeg });
      const save = operations.save.in.parse(JSON.parse(String(init?.body)));
      if (save.revision !== revision) return new Response("{}", { status: 409 });
      workshop = save.workshop;
      return Response.json({ group: { ...group, revision: ++revision } });
    });
    const act = async (body: unknown, route = stepRoute) => {
      const res = await request("POST", route, { ...version, "x-aidt-revision": String(revision) }, body);
      expect(res.status).toBe(200);
      return (await res.json()).workshop.steps[4];
    };
    const outline = await act({ action: "regenerate_storyboard_frames", count: 6 });
    const frames = outline.storyboardFrames;
    const versionId = outline.activeStoryboardId;
    Object.assign(frames[1], { title: draw.frameTitle, desc: draw.frameDesc, imagePrompt: draw.imagePrompt,
      iterationNote: draw.iterationNote });
    await act({ action: "update_storyboard_frames", frames, versionId });
    await act({ ...draw, storyboardId: versionId }, drawRoute);
    const read = (await (await request("GET", path, scope)).json()).workshop.steps[4];
    frames[1].dataUrl = jpeg;
    expect(read.storyboardFrames).toEqual(frames);
    expect(read.storyboardGallery).toEqual([{ id: versionId, title: initial.projectName, version: 1, frames }]);
    expect(revision).toBe(3);
  });

  function people() {
    const workshop = { ...createStarterWorkshop(), id };
    Object.assign(workshop.steps[2]!, {
      activePersonaId: "p1", confirmed: false, personaCandidates: [
        { id: "p1", role: "教师", summary: "private interview" },
        { id: "p2", photoDataUrl: "data:image/png;base64,YWJj" },
      ],
    });
    return { ...initial, workshop };
  }

  it("generates only the selected portrait with explicit consent and persists it at the same revision", async () => {
    fetchApi.mockResolvedValueOnce(Response.json(people()))
      .mockResolvedValueOnce(Response.json({ dataUrl: jpeg }))
      .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
    const res = await request("POST", portraitRoute, version, { ...portrait, prompt: "ignored" });
    expect(res.headers.get("x-aidt-revision")).toBe("1");
    const [url, init] = fetchApi.mock.calls[1]!;
    expect(String(url)).toBe("http://api:3200/projects/project-1/aidt-groups/" + id + "/portrait");
    expect(new Headers(init?.headers).get("authorization")).toBe(scope.authorization);
    expect(JSON.parse(String(init?.body))).toEqual({ revision: 0, personaId: "p1", explicitImageConsent: true });
    const saved = operations.save.in.parse(JSON.parse(String(fetchApi.mock.calls[2]![1]?.body)));
    expect(saved.revision).toBe(0);
    expect(saved.workshop.steps[2]).toMatchObject({ personaPhoto: jpeg, personaCandidates: [
      { id: "p1", role: "教师", photoDataUrl: jpeg }, { id: "p2", photoDataUrl: "data:image/png;base64,YWJj" },
    ] });
    expect((await res.json()).workshop.steps[2]).toEqual(saved.workshop.steps[2]);
    fetchApi.mockResolvedValueOnce(Response.json({ ...initial, workshop: saved.workshop, group: { ...group, revision: 1 } }));
    expect((await (await request("GET", path, scope)).json()).workshop.steps[2].personaPhoto).toBe(jpeg);
  });

  it("rejects missing consent, local mode, invalid images and billing failures without replacing a photo", async () => {
    for (const [headers, body] of [[version, { ...portrait, explicitImageConsent: false }], [local, portrait]] as const) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(people()));
      expect((await request("POST", portraitRoute, headers, body)).ok).toBe(false);
      expect(fetchApi).toHaveBeenCalledTimes(1);
    }
    for (const upstream of [Response.json({ ok: true }), Response.json({ dataUrl: "https://invalid" }),
      Response.json({ reasonCode: "CREDIT_REQUIRED" }, { status: 402 })]) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(people())).mockResolvedValueOnce(upstream);
      const res = await request("POST", portraitRoute, cloudHeaders, { ...portrait, cloud });
      expect(res.ok).toBe(false);
      expect(fetchApi).toHaveBeenCalledTimes(2);
      if (upstream.status === 402) expect((await res.json()).error).toContain("额度不足");
    }
  });

  it("allows upload and removal without model requests and rejects external images", async () => {
    for (const action of ["upload_persona_photo", "delete_persona_photo"]) {
      fetchApi.mockReset().mockResolvedValueOnce(Response.json(people()))
        .mockResolvedValueOnce(Response.json({ group: { ...group, revision: 1 } }));
      const res = await request("POST", portraitRoute, version, { action, personaId: "p2", dataUrl: jpeg });
      expect((await res.json()).workshop.steps[2].personaCandidates[1].photoDataUrl)
        .toBe(action === "upload_persona_photo" ? jpeg : null);
      expect(fetchApi.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "PUT"]);
    }
    fetchApi.mockReset().mockResolvedValueOnce(Response.json(people()));
    const res = await request("POST", portraitRoute, version, { action: "upload_persona_photo", personaId: "p1", dataUrl: "https://external" });
    expect(res.status).toBe(422);
    expect(fetchApi).toHaveBeenCalledTimes(1);
  });
});
