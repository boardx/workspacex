import { NextRequest, NextResponse } from "next/server";
import { messageLanguage } from "@/lib/aidt/workshop-dialogue";
import { cloudVoiceStatus, transcribeCloudSpeech } from "@/lib/aidt/cloud-speech";
import { withWorkshopStore, type WorkshopHandler } from "@/lib/aidt/group-workshop";
import { quoteHint } from "@/lib/aidt/cloud-workshop-input";
import { CloudActionError } from "@/lib/aidt/cloud-personas";
import {
  buildStepGuidanceReply,
  buildWorkshopReportMarkdown,
  CLOUD_ACADEMY_TEXTBOOKS,
} from "@/lib/aidt/cloud-aidt-store";
import {
  AidtCollabError,
  getAidtCloudCollab,
  resolveAidtActorFromHeaders,
  type AidtMemberRole,
  type AidtShareMode,
} from "@/lib/aidt/aidt-cloud-collab";
import { WORKSPACEX_CURRENT_VERSION } from "@/lib/desktop-update";

function handleCollabError(error: unknown): NextResponse {
  if (error instanceof AidtCollabError) {
    return NextResponse.json(
      { ok: false, code: error.code, error: error.message },
      { status: error.status },
    );
  }
  return NextResponse.json(
    { ok: false, code: "COLLAB_INTERNAL_ERROR", error: "协作操作失败，请稍后重试。" },
    { status: 500 },
  );
}

function workshopNotFound() {
  return NextResponse.json(
    { ok: false, code: "WORKSHOP_NOT_FOUND", error: "未找到原工作坊，请返回项目列表并检查同步状态。" },
    { status: 404 },
  );
}

export const dynamic = "force-dynamic";

type RouteContext = {
  params: { path?: string[] } | Promise<{ path?: string[] }>;
};

async function resolveSegments(context: RouteContext): Promise<string[]> {
  const resolved = await context.params;
  return Array.isArray(resolved?.path) ? resolved.path.map((s) => decodeURIComponent(s)) : [];
}

function route(method: Parameters<typeof withWorkshopStore>[0], handler: WorkshopHandler) {
  return async (request: NextRequest, context: RouteContext) =>
    withWorkshopStore(method, request, await resolveSegments(context), handler);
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

export const GET = route("GET", async (request, segments, store) => {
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
    return cloudVoiceStatus();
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

  if (segments[0] === "invitations" && segments[1] === "mine") {
    const actor = resolveAidtActorFromHeaders(request.headers);
    const collab = getAidtCloudCollab();
    return NextResponse.json({
      ok: true,
      invitations: collab.listMyInvitations(actor),
    });
  }

  if (segments[0] === "share" && segments[1]) {
    try {
      const actor = resolveAidtActorFromHeaders(request.headers);
      const collab = getAidtCloudCollab();
      const autoJoin = request.nextUrl.searchParams.get("join") === "1";
      const result = collab.accessByShareCode(
        segments[1],
        actor,
        (id) => store.get(id),
        autoJoin,
      );
      return NextResponse.json({ ok: true, ...result });
    } catch (error) {
      return handleCollabError(error);
    }
  }

  if (segments[0] === "workshops") {
    if (segments.length === 1) {
      return NextResponse.json(store.list());
    }
    const workshopId = segments[1]!;
    const ws = store.get(workshopId);
    if (!ws) {
      return workshopNotFound();
    }
    if (segments[2] === "collab") {
      const actor = resolveAidtActorFromHeaders(request.headers);
      const collab = getAidtCloudCollab();
      return NextResponse.json({
        ok: true,
        collab: collab.getSnapshot(ws, actor),
        workshop: ws,
      });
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
    return NextResponse.json({ ok: false, status: "error", error: "工作坊任务不存在。" }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    mode: "cloud-web",
    path: `/${segments.join("/")}`,
    query: Object.fromEntries(request.nextUrl.searchParams.entries()),
  });
});

export const POST = route("POST", async (request, segments, store, groupBody) => {
  if (segments[0] === "voice" && (segments[1] === "stt" || segments[1] === "transcribe")) {
    return transcribeCloudSpeech(request);
  }
  const body = groupBody ?? await readJsonBody(request);

  if (segments[0] === "invitations" && segments[1]) {
    const tokenOrCode = segments[1];
    const action = segments[2] ?? "";
    const actor = resolveAidtActorFromHeaders(request.headers, {
      userId: typeof body.userId === "string" ? body.userId : undefined,
      name: typeof body.name === "string" ? body.name : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
    });
    const collab = getAidtCloudCollab();
    try {
      if (action === "accept") {
        const result = collab.acceptInvitation(tokenOrCode, actor, (id) => store.get(id));
        return NextResponse.json({ ok: true, ...result });
      }
      if (action === "decline") {
        const invitation = collab.declineInvitation(tokenOrCode, actor);
        return NextResponse.json({ ok: true, invitation });
      }
    } catch (error) {
      return handleCollabError(error);
    }
  }

  if (segments[0] === "workshops") {
    if (segments.length === 1) {
      const actor = resolveAidtActorFromHeaders(request.headers);
      const created = store.create({
        title: typeof body.title === "string" ? body.title : undefined,
        teamName: typeof body.teamName === "string" ? body.teamName : undefined,
        members: typeof body.members === "string" ? body.members : undefined,
        tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
        lang: typeof body.lang === "string" ? body.lang : undefined,
      });
      const collabSnapshot = getAidtCloudCollab().getSnapshot(created.workshop, actor);
      return NextResponse.json({ ...created, collab: collabSnapshot }, { status: 201 });
    }

    const workshopId = segments[1]!;
    if (segments[2] === "invitations") {
      const ws = store.get(workshopId);
      if (!ws) {
        return NextResponse.json(
          { ok: false, code: "WORKSHOP_NOT_FOUND", error: "工作坊不存在。" },
          { status: 404 },
        );
      }
      try {
        const actor = resolveAidtActorFromHeaders(request.headers);
        const result = getAidtCloudCollab().sendInvitation(ws, actor, {
          email: typeof body.email === "string" ? body.email : "",
          name: typeof body.name === "string" ? body.name : undefined,
          role:
            body.role === "admin" || body.role === "member" || body.role === "viewer"
              ? (body.role as AidtMemberRole)
              : "member",
        });
        return NextResponse.json({ ok: true, ...result }, { status: 201 });
      } catch (error) {
        return handleCollabError(error);
      }
    }

    if (segments[2] === "steps" && segments[3]) {
      const stepIndex = Number(segments[3]);
      if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > 5 || String(stepIndex) !== segments[3]) {
        return NextResponse.json({ ok: false, error: "工作坊步骤无效。" }, { status: 400 });
      }
      const subAction = segments[4] ?? "";
      const actor = groupBody ? null : resolveAidtActorFromHeaders(request.headers);
      if (subAction === "enter") {
        const ws = store.enterStep(workshopId, stepIndex);
        if (!ws) return workshopNotFound();
        return NextResponse.json({ workshop: ws });
      }
      if (subAction === "voice-duplex") {
        // Cloud Studio has no duplex engine. Never turn an unsupported audio turn into a blank workshop note.
        return NextResponse.json({ ok: false, code: "STT_UNAVAILABLE", error: "语音对话暂不可用，请刷新页面或改用文字。" }, { status: 503 });
      }
      if (subAction === "message") {
        const msg =
          typeof body.message === "string"
            ? body.message
            : typeof body.text === "string"
              ? body.text
              : "";
        const lang = messageLanguage(body);
        const result = store.addStepMessage(
          workshopId,
          stepIndex,
          msg,
          lang,
        );
        if (result) {
          if (actor) getAidtCloudCollab().recordDataUpdate(
            result.workshop,
            actor,
            `在第 ${stepIndex + 1} 步添加了协同笔记`,
          );
          return NextResponse.json({ ok: true, ...result });
        }
        return workshopNotFound();
      }
      if (subAction === "action") {
        let ws;
        try {
          if (stepIndex === 1 && body.action === "suggest_quote_hint" && store.get(workshopId)) {
            return NextResponse.json({ ok: true, ...quoteHint(body.transcript) });
          }
          ws = store.applyStepAction(workshopId, stepIndex, body);
        } catch (error) {
          if (!(error instanceof CloudActionError)) throw error;
          return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status: error.status });
        }
        if (!ws) {
          return NextResponse.json(
            { ok: false, code: "WORKSHOP_STEP_NOT_FOUND", error: "未找到原工作坊或步骤，请检查同步状态后重试。" },
            { status: 404 },
          );
        }
        if (actor) getAidtCloudCollab().recordDataUpdate(
          ws,
          actor,
          `更新了第 ${stepIndex + 1} 步工作坊数据`,
        );
        return NextResponse.json({ ok: true, workshop: ws });
      }
      return NextResponse.json({ ok: false, error: "网页版暂不支持此生成操作，请上传原型图。" }, { status: 501 });
    }

    if (segments[2] === "report") {
      if (segments[3] === "generate") {
        const ws = store.generateReport(workshopId);
        if (!ws) return workshopNotFound();
        return NextResponse.json({ ok: true, workshop: ws });
      }
      if (segments[3] === "fact") {
        const key = typeof body.id === "string" ? body.id : typeof body.key === "string" ? body.key : "note";
        const value = typeof body.value === "string" ? body.value : "";
        const ws = store.updateReport(workshopId, { facts: { [key]: value } });
        if (!ws) return workshopNotFound();
        return NextResponse.json({ ok: true, workshop: ws });
      }
    }
  }

  if (segments[0] === "export" && segments[1] === "pdf") {
    return NextResponse.json({ ok: false, code: "BROWSER_PRINT", error: "请使用浏览器打印并另存为 PDF。" }, { status: 501 });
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
      aiPowered: false,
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
    return cloudVoiceStatus();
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
});

export const PATCH = route("PATCH", async (request, segments, store, groupBody) => {
  const body = groupBody ?? await readJsonBody(request);

  if (segments[0] === "workshops" && segments[1]) {
    const workshopId = segments[1];
    if (segments[2] === "members" && segments[3]) {
      const ws = store.get(workshopId);
      if (!ws) {
        return NextResponse.json(
          { ok: false, code: "WORKSHOP_NOT_FOUND", error: "工作坊不存在。" },
          { status: 404 },
        );
      }
      try {
        const actor = resolveAidtActorFromHeaders(request.headers);
        const collab = getAidtCloudCollab().updateMember(ws, actor, segments[3], {
          name: typeof body.name === "string" ? body.name : undefined,
          role:
            body.role === "admin" || body.role === "member" || body.role === "viewer"
              ? (body.role as AidtMemberRole)
              : undefined,
        });
        return NextResponse.json({ ok: true, collab, workshop: ws });
      } catch (error) {
        return handleCollabError(error);
      }
    }
    if (segments[2] === "share") {
      const ws = store.get(workshopId);
      if (!ws) {
        return NextResponse.json(
          { ok: false, code: "WORKSHOP_NOT_FOUND", error: "工作坊不存在。" },
          { status: 404 },
        );
      }
      try {
        const actor = resolveAidtActorFromHeaders(request.headers);
        const mode: AidtShareMode =
          body.mode === "link_read" || body.mode === "link_edit" ? body.mode : "team";
        const collab = getAidtCloudCollab().updateSharePolicy(ws, actor, {
          mode,
          rotateCode: body.rotateCode === true,
        });
        return NextResponse.json({ ok: true, collab, workshop: ws });
      } catch (error) {
        return handleCollabError(error);
      }
    }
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
    return workshopNotFound();
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
});

export const PUT = route("PUT", async (request, segments, store, groupBody) => {
  const body = groupBody ?? await readJsonBody(request);

  if (segments[0] === "workshops" && segments[1]) {
    const workshopId = segments[1];
    if (segments[2] === "artifacts" && segments[3]) {
      const idx = Number(segments[3]);
      if (!Number.isInteger(idx) || idx < 0 || String(idx) !== segments[3]) {
        return NextResponse.json({ ok: false, error: "产物编号无效。" }, { status: 400 });
      }
      const html = typeof body.html === "string" ? body.html : "";
      const saved = store.saveArtifact(workshopId, idx, html,
        typeof body.improvements === "string" ? body.improvements : undefined);
      if (saved) {
        return NextResponse.json(saved);
      }
      return workshopNotFound();
    }
    if (segments[2] === "report") {
      const ws =
        store.updateReport(workshopId, {
          markdown: typeof body.markdown === "string" ? body.markdown : undefined,
          confirmed: typeof body.confirmed === "boolean" ? body.confirmed : undefined,
          archived: typeof body.archived === "boolean" ? body.archived : undefined,
          facts:
            body.facts && typeof body.facts === "object"
              ? (body.facts as Record<string, string>)
              : undefined,
        });
      if (!ws) return workshopNotFound();
      return NextResponse.json({ ok: true, workshop: ws });
    }
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
});

export const DELETE = route("DELETE", async (request, segments, store) => {
  if (segments[0] === "workshops" && segments[1]) {
    const workshopId = segments[1];
    if (segments[2] === "members" && segments[3]) {
      const ws = store.get(workshopId);
      if (!ws) {
        return NextResponse.json(
          { ok: false, code: "WORKSHOP_NOT_FOUND", error: "工作坊不存在。" },
          { status: 404 },
        );
      }
      try {
        const actor = resolveAidtActorFromHeaders(request.headers);
        const collab = getAidtCloudCollab().removeMember(ws, actor, segments[3]);
        return NextResponse.json({ ok: true, collab, workshop: ws });
      } catch (error) {
        return handleCollabError(error);
      }
    }
    if (segments[2] === "invitations" && segments[3]) {
      const ws = store.get(workshopId);
      if (!ws) {
        return NextResponse.json(
          { ok: false, code: "WORKSHOP_NOT_FOUND", error: "工作坊不存在。" },
          { status: 404 },
        );
      }
      try {
        const actor = resolveAidtActorFromHeaders(request.headers);
        const collab = getAidtCloudCollab().revokeInvitation(ws, actor, segments[3]);
        return NextResponse.json({ ok: true, collab, workshop: ws });
      } catch (error) {
        return handleCollabError(error);
      }
    }
    return NextResponse.json(store.delete(segments[1]));
  }

  return NextResponse.json({ ok: true, mode: "cloud-web", path: `/${segments.join("/")}` });
});
