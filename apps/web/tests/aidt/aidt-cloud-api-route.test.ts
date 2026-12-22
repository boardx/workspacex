import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  DELETE,
  GET,
  PATCH,
  POST,
  PUT,
} from "@/app/api/aidt-cloud/[[...path]]/route";

function makeReq(url: string, init?: ConstructorParameters<typeof NextRequest>[1]): NextRequest {
  return new NextRequest(url, init);
}

describe("Cloud Web /_aidt/api/[[...path]] route handler", () => {
  it("returns cloud-web status for /status and /health", async () => {
    const statusRes = await GET(makeReq("https://devapp.boardx.us/_aidt/api/status"), {
      params: { path: ["status"] },
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as Record<string, unknown>;
    expect(statusJson).toMatchObject({
      ok: true,
      mode: "cloud-web",
      connected: true,
      active_model: "workspacex-cloud",
      model: "workspacex-cloud",
      managed_by_workspacex: true,
    });

    const healthRes = await GET(makeReq("https://devapp.boardx.us/_aidt/api/health"), {
      params: { path: ["health"] },
    });
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    expect(healthJson.ok).toBe(true);
    expect(healthJson.mode).toBe("cloud-web");
  });

  it("supports full workshop CRUD, 7-step progression, artifacts, and report generation", async () => {
    const listRes = await GET(makeReq("https://devapp.boardx.us/_aidt/api/workshops"), {
      params: { path: ["workshops"] },
    });
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      workshops: Array<{ id: string }>;
      active: { id: string; steps: unknown[] };
    };
    expect(listData.workshops.length).toBeGreaterThanOrEqual(1);
    expect(listData.active.steps).toHaveLength(6);

    const createRes = await POST(
      makeReq("https://devapp.boardx.us/_aidt/api/workshops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Cloud Browser Test Workshop", teamName: "Alpha" }),
      }),
      { params: { path: ["workshops"] } },
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { workshop: { id: string; title: string } };
    expect(created.workshop.title).toBe("Cloud Browser Test Workshop");

    const wsId = created.workshop.id;

    const patchRes = await PATCH(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Renamed Cloud Workshop" }),
      }),
      { params: { path: ["workshops", wsId] } },
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { workshop: { title: string } };
    expect(patched.workshop.title).toBe("Renamed Cloud Workshop");

    const msgRes = await POST(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}/steps/0/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Campus dining queue optimization" }),
      }),
      { params: { path: ["workshops", wsId, "steps", "0", "message"] } },
    );
    expect(msgRes.status).toBe(200);
    const msgJson = (await msgRes.json()) as { ok: boolean; reply: string };
    expect(msgJson.ok).toBe(true);
    expect(msgJson.reply).toContain("Campus dining queue optimization");

    // The workshop must select a topic before it can confirm and proceed to interviews.
    const choice = await POST(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}/steps/0/action`, {
        method: "POST",
        body: JSON.stringify({ action: "choose_topic", index: 0 }),
      }),
      { params: { path: ["workshops", wsId, "steps", "0", "action"] } },
    );
    expect((await choice.json()).workshop.steps[0].canConfirm).toBe(true);

    const confirmRes = await POST(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}/steps/0/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_step" }),
      }),
      { params: { path: ["workshops", wsId, "steps", "0", "action"] } },
    );
    expect(confirmRes.status).toBe(200);
    const confirmed = (await confirmRes.json()) as {
      workshop: { steps: Array<{ confirmed: boolean }> };
    };
    expect(confirmed.workshop.steps[0]?.confirmed).toBe(true);

    const artifactRes = await PUT(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}/artifacts/0`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: "<article>Proposition Card</article>" }),
      }),
      { params: { path: ["workshops", wsId, "artifacts", "0"] } },
    );
    expect(artifactRes.status).toBe(200);

    const reportRes = await POST(
      makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}/report/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: { path: ["workshops", wsId, "report", "generate"] } },
    );
    expect(reportRes.status).toBe(200);
    const reportJson = (await reportRes.json()) as {
      workshop: { report: { markdown: string | null } };
    };
    expect(reportJson.workshop.report.markdown).toContain("Renamed Cloud Workshop");

    const delRes = await DELETE(makeReq(`https://devapp.boardx.us/_aidt/api/workshops/${wsId}`), {
      params: { path: ["workshops", wsId] },
    });
    expect(delRes.status).toBe(200);
  });

  it("serves Design Thinking Academy textbooks and /chat without 404", async () => {
    const academyRes = await GET(makeReq("https://devapp.boardx.us/_aidt/api/academy/textbooks"), {
      params: { path: ["academy", "textbooks"] },
    });
    expect(academyRes.status).toBe(200);
    const academyJson = (await academyRes.json()) as {
      ok: boolean;
      textbooks: Array<{ id: string }>;
    };
    expect(academyJson.ok).toBe(true);
    expect(academyJson.textbooks.length).toBe(7);

    const chatRes = await POST(
      makeReq("https://devapp.boardx.us/_aidt/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Help me frame an HMW question", stepIndex: 2, lang: "en" }),
      }),
      { params: { path: ["chat"] } },
    );
    expect(chatRes.status).toBe(200);
    const chatJson = (await chatRes.json()) as { ok: boolean; reply: string };
    expect(chatJson.ok).toBe(true);
    expect(chatJson.reply).toContain("Define");
  });
});
