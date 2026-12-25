import { NextRequest } from "next/server";
import { operations, type AidtGroupWorkshop } from "@repo/contracts/aidt-groups";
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
const version = { ...scope, "x-aidt-revision": "0" };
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
    const headers = () => ({ ...scope, "x-aidt-revision": String(revision) });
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
    await step(5, "能否快速判断还有没有空位");
    await step(5, "居民看懂了剩余座位数，还想知道最后更新时间");
    await step(5, confirm);
    const report = await request("POST", path + "/report/generate", headers());
    expect((await report.json()).workshop.report.markdown).toContain("6 / 6");
    const reloaded = await request("GET", path + "/report/markdown", scope);
    expect(await reloaded.text()).toContain("社区调研");
    const other = await request("GET", "workshops", { ...scope, "x-aidt-group-id": sibling });
    expect((await other.json()).workshops).toMatchObject([{ id: sibling, teamName: "二组", confirmedCount: 0 }]);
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
});
