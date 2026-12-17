import { NextRequest, NextResponse } from "next/server";
import {
  buildStepGuidanceReply,
  buildWorkshopReportMarkdown,
  CLOUD_ACADEMY_TEXTBOOKS,
  getCloudAidtStore,
} from "@/lib/aidt/cloud-aidt-store";
import { WORKSPACEX_CURRENT_VERSION } from "@/lib/desktop-update";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: { path?: string[] } | Promise<{ path?: string[] }>;
};

async function resolveSegments(context: RouteContext): Promise<string[]> {
  const resolved = await context.params;
  return Array.isArray(resolved?.path) ? resolved.path.map((s) => decodeURIComponent(s)) : [];
}

async function readJsonBody(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const parsed = (await request.json()) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function buildCloudStatusPayload() {
  return {
    ok: true,
    mode: "cloud-web",
    connected: true,
    active_model: "workspacex-cloud",
    model: "workspacex-cloud",
    managed_by_workspacex: true,
    version: WORKSPACEX_CURRENT_VERSION,
  };
}

function buildCloudModelsCatalog() {
  return {
    ok: true,
    mode: "cloud-web",
    managed_by_workspacex: true,
    models: [
      {
        id: "workspacex-cloud-llm",
        name: "WorkspaceX Cloud AI",
        category: "llm",
        provider: "bundled",
        installed: true,
        status: "completed",
        sizeLabel: "Cloud",
      },
      {
        id: "qwen3-tts-q5-k",
        name: "WorkspaceX Cloud Voice",
        category: "voice",
        provider: "bundled",
        installed: true,
        status: "completed",
        sizeLabel: "Cloud",
      },
      {
        id: "workspacex-cloud-image",
        name: "WorkspaceX Cloud Image",
        category: "image",
        provider: "bundled",
        installed: true,
        status: "completed",
        sizeLabel: "Cloud",
      },
    ],
  };
}

export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const segments = await resolveSegments(context);
  const store = getCloudAidtStore();

  if (segments.length === 0 || segments[0] === "status" || segments[0] === "health") {
    return NextResponse.json(buildCloudStatusPayload());
  }

  if (segments[0] === "academy") {
    if (segments.length === 1 || segments[1] === "textbooks" || segments[1] === "concepts" || segments[1] === "steps") {
      return NextResponse.json({
        ok: true,
        mode: "cloud-web",
        total: CLOUD_ACADEMY_TEXTBOOKS.length,
        textbooks: CLOUD_ACADEMY_TEXTBOOKS,
        items: CLOUD_ACADEMY_TEXTBOOKS,
      });
    }
    const targetId = segments[segments.length - 1];
    const textbook = CLOUD_ACADEMY_TEXTBOOKS.find(
      (item) => item.id === targetId || item.stepNum === targetId || String(item.stepIndex) === targetId,
    );
    if (textbook) {
      return NextResponse.json({ ok: true, mode: "cloud-web", textbook, item: textbook });
    }
    return NextResponse.json({
      ok: true,
      mode: "cloud-web",
      textbooks: CLOUD_ACADEMY_TEXTBOOKS,
      items: CLOUD_ACADEMY_TEXTBOOKS,
    });
  }

  if (segments[0] === "engine") {
    return NextResponse.json({
      ok: true,
      installed: true,
      port: 11434,
      models: [
        {
          name: "workspacex-cloud",
          size: 0,
          digest: "cloud-web",
          modified_at: new Date().toISOString(),
        },
      ],
      activeModel: "workspacex-cloud",
      vision: true,
      maxImages: 4,
      mode: "cloud-web",
      managed_by_workspacex: true,
      message: "WorkspaceX Cloud AI Connected",
    });
  }

  if (segments[0] === "models") {
    return NextResponse.json(buildCloudModelsCatalog());
  }

  if (segments[0] === "voice") {
    if (segments[1] === "cloud") {
      return NextResponse.json({
        ok: true,
        configured: true,
        provider: "workspacex-cloud",
        mode: "cloud-web",
      });
    }
    return NextResponse.json({
      ok: true,
      mode: "cloud-web",
      port: 8088,
      model: "workspacex-cloud-voice",
      duplex: false,
      message: "Managed by WorkspaceX Cloud",
    });
  }

  if (segments[0] === "image") {
    return NextResponse.json({
      ok: true,
      port: 8099,
      model: "workspacex-cloud-image",
      device: "cloud",
      message: "WorkspaceX Cloud Image Ready",
    });
  }

  if (segments[0] === "forma") {
    return NextResponse.json({
      ok: true,
      version: "cloud-1.0",
      message: "WorkspaceX Cloud 3D Ready",
      templates: [],
    });
  }

  if (segments[0] === "update") {
    return NextResponse.json({
      ok: true,
      hasUpdate: false,
      currentVersion: WORKSPACEX_CURRENT_VERSION,
      latestVersion: WORKSPACEX_CURRENT_VERSION,
      managedByWorkspaceX: true,
    });
  }

  if (segments[0] === "workshops") {
    if (segments.length === 1) {
      return NextResponse.json(store.list());
    }
    const workshopId = segments[1]!;
    const ws = store.get(workshopId);
    if (!ws) {
      const fallback = store.list();
      return NextResponse.json({ workshop: fallback.active, workshops: fallback.workshops });
    }
    if (segments.length === 2) {
      return NextResponse.json({ workshop: ws });
    }
    if (segments[2] === "report" && segments[3] === "markdown") {
      const md = ws.report.markdown ?? buildWorkshopReportMarkdown(ws);
      return new NextResponse(md, {
        status: 200,
        headers: { "Content-Type": "text/markdown; charset=utf-8" },
      });
    }
    return NextResponse.json({ workshop: ws });
  }

  if (segments[0] === "jobs" && segments[1]) {
    return NextResponse.json({
      ok: true,
      id: segments[1],
      status: "completed",
      result: { workshop: store.list().active },
    });
  }

  return NextResponse.json({
    ok: true,
    mode: "cloud-web",
    path: `/${segments.join("/")}`,
    query: Object.fromEntries(request.nextUrl.searchParams.entries()),
  });
}

export async function POST(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const segments = await resolveSegments(context);
  const body = await readJsonBody(request);
  const store = getCloudAidtStore();

  if (segments[0] === "workshops") {
    if (segments.length === 1) {
      const created = store.create({
        title: typeof body.title === "string" ? body.title : undefined,
        teamName: typeof body.teamName === "string" ? body.teamName : undefined,
        members: typeof body.members === "string" ? body.members : undefined,
        tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
        lang: typeof body.lang === "string" ? body.lang : undefined,
      });
      return NextResponse.json(created, { status: 201 });
    }

    const workshopId = segments[1]!;
    if (segments[2] === "steps" && segments[3]) {
      const stepIndex = Number.parseInt(segments[3], 10);
      const subAction = segments[4] ?? "";
      if (subAction === "enter") {
        const ws = store.enterStep(workshopId, Number.isNaN(stepIndex) ? 0 : stepIndex) ?? store.list().active;
        return NextResponse.json({ workshop: ws });
      }
      if (subAction === "message" || subAction === "voice-duplex") {
        const msg =
          typeof body.message === "string"
            ? body.message
            : typeof body.text === "string"
              ? body.text
              : "";
        const lang = typeof body.lang === "string" ? body.lang : undefined;
        const result = store.addStepMessage(
          workshopId,
          Number.isNaN(stepIndex) ? 0 : stepIndex,
          msg,
          lang,
        );
        if (result) {
          return NextResponse.json({ ok: true, ...result });
        }
        const fallback = store.list().active;
        return NextResponse.json({
          ok: true,
          workshop: fallback,
          reply: buildStepGuidanceReply(Number.isNaN(stepIndex) ? 0 : stepIndex, msg, lang || "zh"),
          aiPowered: true,
        });
      }
      if (subAction === "action") {
        const ws =
          store.applyStepAction(workshopId, Number.isNaN(stepIndex) ? 0 : stepIndex, body) ??
          store.list().active;
        return NextResponse.json({ ok: true, workshop: ws });
      }
      const ws = store.get(workshopId) ?? store.list().active;
      return NextResponse.json({
        ok: true,
        mode: "cloud-web",
        workshop: ws,
        message: "Cloud web prototype guidance ready",
      });
    }

    if (segments[2] === "report") {
      if (segments[3] === "generate") {
        const ws = store.generateReport(workshopId) ?? store.list().active;
        return NextResponse.json({ ok: true, workshop: ws });
      }
      if (segments[3] === "fact") {
        const key = typeof body.key === "string" ? body.key : "note";
        const value = typeof body.value === "string" ? body.value : "";
        const ws = store.updateReport(workshopId, { facts: { [key]: value } }) ?? store.list().active;
        return NextResponse.json({ ok: true, workshop: ws });
      }
    }
  }

  if (segments[0] === "chat" || segments[0] === "step") {
    const stepIndex = typeof body.stepIndex === "number" ? body.stepIndex : 0;
    const msg =
      typeof body.message === "string"
        ? body.message
        : typeof body.prompt === "string"
          ? body.prompt
          : "";
    const lang = typeof body.lang === "string" ? body.lang : "zh";
    return NextResponse.json({
      ok: true,
      mode: "cloud-web",
      model: "workspacex-cloud",
      reply: buildStepGuidanceReply(stepIndex, msg, lang),
      aiPowered: true,
    });
  }

  if (segments[0] === "engine") {
    if (segments[1] === "test") {
      return NextResponse.json({
        ok: true,
        model: "workspacex-cloud",
        elapsedMs: 12,
        reply: "WorkspaceX Cloud AI is ready.",
      });
    }
    return NextResponse.json({
      ok: true,
      installed: true,
      port: 11434,
      models: [
        {
          name: "workspacex-cloud",
          size: 0,
          digest: "cloud-web",
          modified_at: new Date().toISOString(),
        },
      ],
      activeModel: "workspacex-cloud",
      vision: true,
      maxImages: 4,
      mode: "cloud-web",
      managed_by_workspacex: true,
      message: "WorkspaceX Cloud AI Connected",
    });
  }

  if (segments[0] === "voice") {
    if (segments[1] === "cloud") {
      return NextResponse.json({ ok: true, configured: true, provider: "workspacex-cloud" });
    }
    if (segments[1] === "stt") {
      return NextResponse.json({ ok: true, text: "", mode: "cloud-web" });
    }
    return NextResponse.json({
      ok: true,
      mode: "cloud-web",
      port: 8088,
      model: "workspacex-cloud-voice",
      duplex: false,
      message: "Managed by WorkspaceX Cloud",
    });
  }

  if (segments[0] === "image") {
    return NextResponse.json({
      ok: true,
      port: 8099,
      model: "workspacex-cloud-image",
      device: "cloud",
      message: "WorkspaceX Cloud Image Ready",
    });
  }

  if (segments[0] === "models") {
    return NextResponse.json(buildCloudModelsCatalog());
  }

  return NextResponse.json({
    ok: true,
    mode: "cloud-web",
    path: `/${segments.join("/")}`,
  });
}

export async function PATCH(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const segments = await resolveSegments(context);
  const body = await readJsonBody(request);
  const store = getCloudAidtStore();

  if (segments[0] === "workshops" && segments[1]) {
    const updated = store.patch(segments[1], {
      title: typeof body.title === "string" ? body.title : undefined,
      teamName: typeof body.teamName === "string" ? body.teamName : undefined,
      members: typeof body.members === "string" ? body.members : undefined,
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
      engine:
        body.engine && typeof body.engine === "object"
          ? (body.engine as { port?: number; model?: string; lang?: string })
          : undefined,
    });
    if (updated) {
      return NextResponse.json(updated);
    }
    const fallback = store.list();
    return NextResponse.json({ workshop: fallback.active, workshops: fallback.workshops });
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
}

export async function PUT(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const segments = await resolveSegments(context);
  const body = await readJsonBody(request);
  const store = getCloudAidtStore();

  if (segments[0] === "workshops" && segments[1]) {
    const workshopId = segments[1];
    if (segments[2] === "artifacts" && segments[3]) {
      const idx = Number.parseInt(segments[3], 10);
      const html = typeof body.html === "string" ? body.html : "";
      const saved = store.saveArtifact(workshopId, Number.isNaN(idx) ? 0 : idx, html);
      if (saved) {
        return NextResponse.json(saved);
      }
      return NextResponse.json({ workshop: store.list().active, ownerStep: 0 });
    }
    if (segments[2] === "report") {
      const ws =
        store.updateReport(workshopId, {
          markdown: typeof body.markdown === "string" ? body.markdown : undefined,
          confirmed: typeof body.confirmed === "boolean" ? body.confirmed : undefined,
          facts:
            body.facts && typeof body.facts === "object"
              ? (body.facts as Record<string, string>)
              : undefined,
        }) ?? store.list().active;
      return NextResponse.json({ ok: true, workshop: ws });
    }
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
}

export async function DELETE(_request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const segments = await resolveSegments(context);
  const store = getCloudAidtStore();

  if (segments[0] === "workshops" && segments[1]) {
    return NextResponse.json(store.delete(segments[1]));
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
}
