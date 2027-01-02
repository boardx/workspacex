import { NextResponse } from "next/server";
import { z } from "zod";
import { operations, type AidtGroupWorkshop } from "@repo/contracts/aidt-groups";
import { interviewGuideRequest } from "../../../aidt-studio/web/interviewGuideRequest";
import { recomputeCloudStepGate, type CloudWorkshop } from "./cloud-aidt-store";
import { CloudActionError } from "./cloud-personas";
import { storyboardTarget } from "./cloud-prototype";
import { managedTask, managedTopicTask, modelActions, revisionActions } from "./group-managed-task";
import { prototypeTask, isPrototypeGeneration } from "./prototype-generation";

type Operation = {
  execution: string | null;
  segments: string[];
  body: Record<string, unknown>;
  workshop: CloudWorkshop;
  authorization: string;
  revision: number;
  url: string;
  signal: AbortSignal;
  edit: () => Promise<NextResponse>;
  restore: (snapshot: AidtGroupWorkshop) => CloudWorkshop;
  failure: (status: number) => NextResponse;
};

// The legacy store treats unknown actions as a successful no-op. Never report
// an unsupported operation as a saved edit or a successful model invocation.
const edits = new Set([
  "confirm_step", "choose_topic", "rechoose_topic", "confirm_guide", "add_interview", "select_interview",
  "update_interview_meta", "delete_interview", "save_interview_transcript", "save_discovery_card",
  "upload_discovery_photo", "delete_discovery_photo", "confirm_personas", "confirm_personas_stage",
  "upload_persona_photo", "delete_persona_photo", "reopen_personas_stage", "choose_hmw", "upload_top3_combined_photo", "upload_top3_photo",
  "select_top3_idea_card", "select_top3_idea", "save_feedback_grid", "sync_artifacts", "save_fields",
  "upload_board_photo", "delete_board_photo", "save_activity_transcript", "set_prototype_config",
  "upload_prototype_image", "select_prototype_version", "save_storyboard", "update_storyboard_frames",
  "set_prototype_3d_preview", "select_forma_version",
  "select_storyboard_version", "delete_storyboard_version", "update_storyboard_panels", "approve_storyboard",
]);
const enginePaths = /^steps\/(?:[0-5]\/(?:action|message|voice-duplex)|4\/(?:generate-image|generate-storyboard-frame|generate-ppt-slide|forma-options))$|^report\/generate$/;
function isEdit(op: Operation) {
  return op.segments[4] === "action" && typeof op.body.action === "string" &&
    (edits.has(op.body.action) || op.body.action === "update_field" &&
      (op.segments[3] === "4" || op.segments[3] === "5" && op.body.key === "测试目标"));
}
const managed = operations.generate.in.shape.cloud;
export function usesPrototypePlans(execution: string | null, body: Record<string, unknown>) {
  return execution === "template" || (execution === "cloud" && managed.safeParse(body.cloud).success);
}
const cloudId = z.string().trim().min(1).max(200);
// Desktop can also select a provider configured by the trusted engine. No
// user-provided endpoint, token, or local-only policy crosses this boundary.
const provider = managed.extend({
  modelId: cloudId, provider: cloudId,
  authorizationBinding: managed.shape.authorizationBinding.extend({ modelId: cloudId, provider: cloudId }),
}).refine(c => c.modelId !== "workspacex-cloud" && c.modelId === c.authorizationBinding.modelId &&
  c.provider === c.authorizationBinding.provider);

function blocked(message: string) {
  return NextResponse.json({ ok: false, code: "cloud_execution_blocked", error: "cloud_execution_blocked", message },
    { status: 403, headers: { "Cache-Control": "private, no-store" } });
}

function unavailable(status = 502, error = "所选模型暂时无法完成请求，小组工作坊未更改。") {
  return NextResponse.json({ ok: false, code: "AIDT_GROUP_EXECUTION_FAILED", error },
    { status, headers: { "Cache-Control": "private, no-store" } });
}

async function cloudFailure(response: Response) {
  // Only convey known reason codes to the frame, never provider diagnostics.
  const reason = (await response.text()).match(/\b(?:CLOUD_(?:(?:(?:PERSONAL|ORG|MEMBER)_)?CREDIT_REQUIRED|CREDIT_ACCOUNTING_UNAVAILABLE|ENDPOINT_UNCONFIGURED|SESSION_REJECTED|STRUCTURED_ANSWER_INVALID|PLAN_[A-Z_]+)|MANAGED_TEXT_ONLY|MONTHLY_TOKEN_BUDGET_EXCEEDED|CREDIT_ACCOUNTING_UNAVAILABLE|CREDIT_REQUIRED)\b/)?.[0];
  if (reason?.startsWith("CREDIT_")) return blocked("CLOUD_" + reason);
  if (reason) return blocked(reason);
  if (response.status === 402) return blocked("CLOUD_CREDIT_REQUIRED");
  if (response.status === 403) return blocked("请检查本次云端模型授权。");
  return unavailable();
}

const fetchOptions = { cache: "no-store", redirect: "error" } as const;

async function engine(op: Operation, base: string) {
  const { authorization, execution, segments, workshop, body, revision, signal } = op;
  const url = new URL(base.replace(/\/+$/, "") + "/api/");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return unavailable();
  }
  const headers = new Headers({ "content-type": "application/json" });
  const payload: Record<string, unknown> = { ...body, asyncJob: false };
  if (execution === "cloud") {
    const binding = managed.safeParse(body.cloud);
    if (binding.success) headers.set("authorization", authorization);
    else if (!provider.safeParse(body.cloud).success) return blocked("请先授权所选的云端模型。");
  } else if (!isEdit(op)) {
    // New web snapshots use a cloud placeholder until the first local model
    // selection. Resolve that placeholder from this engine, never from a cloud
    // default or the user's independent workshop store.
    const params = z.object({ port: z.number().int().optional(), model: z.string().optional(),
      lang: z.string().optional() }).strict().parse(body.engine ?? {});
    const settings = { ...workshop.engine, ...params };
    if (!settings.model?.trim() || settings.model === "workspacex-cloud") {
      const status = await fetch(new URL("engine/status", url), { ...fetchOptions, signal });
      const info = status.ok ? await status.json() : null;
      if (!info?.ok || typeof info.activeModel !== "string" || !info.activeModel ||
          info.activeModel === "workspacex-cloud") return unavailable(422, "请在模型管理中选择可用的本地模型。");
      settings.model = info.activeModel;
      settings.port = info.port ?? 11434;
    }
    if (/(?:^|[-:])cloud$/i.test(settings.model.trim())) return unavailable(422, "A 模式仅允许本地模型。");
    workshop.engine = settings;
    payload.engine = settings;
  }
  const response = await fetch(new URL("group-workshop/execute", url), {
    ...fetchOptions, method: "POST", signal, headers,
    body: JSON.stringify({ path: "/api/" + segments.join("/"), workshop, body: payload }),
  });
  if (!response.ok) {
    if (execution === "cloud") return cloudFailure(response);
    return response.status === 400 || response.status === 422
      ? unavailable(422, "当前操作无法执行，请检查工作坊步骤及本地模型配置。") : unavailable();
  }
  const data = await response.json();
  const result = z.record(z.unknown()).parse(data.result);
  const snapshot = operations.save.in.parse({ revision, workshop: data.workshop }).workshop;
  if (snapshot.id !== workshop.id || result.ok === false || result.jobId ||
      (segments[2] === "report" && snapshot.report.source !== (execution === "cloud" ? "cloud-llm" : "local-llm"))) {
    return unavailable();
  }
  Object.assign(workshop, op.restore(snapshot));
  if (segments[2] === "report") appendRoster(workshop);
  return NextResponse.json({ ...result, workshop });
}

// Add the authoritative roster after inference. Do not send member names to a
// managed text provider or trust a model to reproduce them.
function appendRoster(workshop: CloudWorkshop) {
  const { markdown } = workshop.report;
  if (!markdown || !workshop.members) return;
  const members = workshop.members.replace(/[\r\n]+/g, " ").replace(/[\\`*_{}\[\]<>|]/g, "\\$&");
  const label = workshop.engine.lang === "en" ? "Members: " : "小组成员：";
  const entry = "- " + label + members;
  const existing = /^[-*] (?:Members: |小组成员：).*$/mi;
  workshop.report.markdown = existing.test(markdown)
    ? markdown.replace(existing, () => entry)
    : markdown.trimEnd() + "\n\n" + entry;
}

async function generate(op: Operation, action: string) {
  const { revision, authorization, workshop, url, body, signal, segments } = op;
  const binding = managed.safeParse(body.cloud);
  if (!binding.success) return blocked("CLOUD_ENDPOINT_UNCONFIGURED");
  const report = segments[2] === "report";
  if ((!report && !["message", "action"].includes(segments[4]!)) ||
      (Array.isArray(body.images) && body.images.length) || body.audioBase64 || body.dataUrl ||
      (action === "summarize_activity" && !String(body.transcript ?? "").trim())) return blocked("MANAGED_TEXT_ONLY");

  // For free-form Step 01 input, let the model distinguish help from evidence
  // before any positional template can supply an unverified premise.
  const topic = segments[3] === "0" && segments[4] === "message" ? managedTopicTask(workshop, body) : null;
  const prototype = isPrototypeGeneration(segments, action);
  const previousGuide = workshop.steps[1]?.guideDraft;
  const previousCandidates = workshop.steps[0]?.candidates;
  if (!topic && !report && !prototype && !revisionActions.has(action)) {
    const draft = await op.edit();
    if (!draft.ok) return draft;
    // A correction to an existing brief is a direct edit. Keep the updated
    // candidates (or unchanged selection) and the precise acknowledgement.
    if (segments[3] === "0" && action === "message" && previousCandidates?.length &&
        !workshop.steps[0]?.notes.at(-1)?.guideOnly) return draft;
    // Recording a quote / observation never requires a model or sending
    // participants' material to a general-purpose conversation prompt.
    if (segments[3] === "1" && action === "message" && workshop.steps[1]?.ready &&
        !workshop.steps[1]?.notes.at(-1)?.guideOnly) return draft;
    // A locked or unchanged guide already has a reply. Don't send the
    // interview records through the general-purpose conversation task.
    if (segments[3] === "1" && action === "message" && previousGuide === workshop.steps[1]?.guideDraft &&
        interviewGuideRequest(String(body.message ?? body.text ?? "")) !== undefined) return draft;
  }
  const task = topic ?? (prototype ? prototypeTask(workshop, action, body) : managedTask(workshop, Number(segments[3]), action, body, previousGuide));
  if (!task) return unavailable(422, "请检查当前步骤和输入内容后重试。");
  const request = operations.generate.in.parse({
    revision, cloud: binding.data, instruction: task.instruction, prompt: task.prompt,
  });
  const response = await fetch(url + "/generate", {
    ...fetchOptions, method: operations.generate.method, signal,
    headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) {
    if ([401, 403, 404, 409].includes(response.status)) return op.failure(response.status);
    return cloudFailure(response);
  }
  const { text, model } = operations.generate.out.parse(await response.json());
  try {
    const result = task.apply(text, model);
    if (report) appendRoster(workshop);
    if (action !== "suggest_quote_hint") workshop.updatedAt = new Date().toISOString();
    return NextResponse.json({ ok: true, aiPowered: true, model, ...result, workshop });
  } catch (error) {
    if (error instanceof CloudActionError) return unavailable(error.status, error.message);
    return blocked("CLOUD_STRUCTURED_ANSWER_INVALID");
  }
}

// Image consent is independent of the optional text model. The API builds the prompt
// from the saved persona at this revision. Never trust a client prompt or a remote URL.
async function generatePortrait(op: Operation) {
  const { authorization, body, workshop, revision, signal, url } = op;
  const step = workshop.steps[2];
  const person = step?.personaCandidates?.find(p => p.id === body.personaId);
  if (!step || !person || step.confirmed) return unavailable(422, "请检查要修改的画像和步骤。");
  if (body.explicitImageConsent !== true || (op.execution === "cloud" && !managed.safeParse(body.cloud).success)) {
    return unavailable(422, "请确认使用工作区图片服务生成肖像。");
  }
  const input = operations.portrait.in.parse({ revision, personaId: person.id, explicitImageConsent: true });
  const response = await fetch(url + "/portrait", {
    ...fetchOptions, method: operations.portrait.method, signal, body: JSON.stringify(input),
    headers: { authorization, "content-type": "application/json" },
  });
  if (!response.ok) {
    if ([401, 403, 404, 409].includes(response.status)) return op.failure(response.status);
    if (response.status === 402) return unavailable(402, "可用额度不足，暂时无法生成肖像。");
    return unavailable(502, "肖像生成失败，请重试或联系管理员检查图片模型和计费配置。");
  }
  const result = operations.portrait.out.safeParse(await response.json());
  if (!result.success) return unavailable(502, "图片服务未返回有效肖像，请重试。");
  person.photoDataUrl = result.data.dataUrl;
  if (step.activePersonaId === person.id) step.personaPhoto = person.photoDataUrl;
  workshop.updatedAt = new Date().toISOString();
  return NextResponse.json({ ok: true, workshop });
}

async function generateStoryboardImage(op: Operation) {
  const { authorization, body, workshop, revision, signal, url } = op;
  const step = workshop.steps[4]!;
  if (op.execution === "cloud" && !managed.safeParse(body.cloud).success) return blocked("CLOUD_AUTH_REQUIRED");
  const operation = operations.storyboardImage;
  const input = operation.in.safeParse({
    revision, storyboardId: body.storyboardId, frameIndex: body.frameIndex,
    explicitImageConsent: body.explicitImageConsent, iterationNote: body.iterationNote,
  });
  if (!input.success || step.confirmed) return unavailable(422, "请检查故事板和本次图片生成授权。");
  const { frame, count, update } = storyboardTarget(workshop, body);
  // The Studio saves before drawing. Reject stale form data before billing.
  // Only the version and position identify the saved text for the API.
  if (body.totalFrames !== count || typeof body.frameTitle !== "string" || body.frameTitle.trim() !== frame.title.trim() ||
      typeof body.frameDesc !== "string" || body.frameDesc.trim() !== frame.desc.trim() ||
      typeof body.imagePrompt !== "string" || body.imagePrompt.trim() !== (frame.imagePrompt ?? "").trim() ||
      (input.data.iterationNote ?? "") !== (frame.iterationNote ?? "").trim() ||
      (body.style ?? "illustration") !== (step.prototypeStyle || "illustration")) {
    return op.failure(409);
  }
  const response = await fetch(url + "/storyboard-image", {
    ...fetchOptions, method: operation.method, signal, body: JSON.stringify(input.data),
    headers: { authorization, "content-type": "application/json" },
  });
  if (!response.ok) {
    if ([401, 403, 404, 409, 413].includes(response.status)) return op.failure(response.status);
    if (response.status === 402) return unavailable(402, "可用额度不足，暂时无法生成分镜图。");
    if (response.status === 400) return unavailable(422, "请检查本格的文字、画面提示词和补充想法。");
    return unavailable(502, "生成分镜图失败，请重试或联系管理员检查图片服务。");
  }
  const result = operation.out.safeParse(await response.json());
  if (!result.success) return unavailable(502, "图片服务未返回有效分镜图，请重试。");
  update({ dataUrl: result.data.dataUrl });
  recomputeCloudStepGate(4, step);
  workshop.updatedAt = new Date().toISOString();
  return NextResponse.json({ ok: true, workshop });
}

export async function executeGroupOperation(op: Operation): Promise<NextResponse> {
  const { execution, segments, body } = op;
  const path = segments.slice(2).join("/");
  if (execution === "cloud" ? !body.cloud || body.useLocalModel === false : body.cloud != null) {
    return blocked("请重新确认当前模式和云端模型授权。");
  }
  if (path === "report/fact" || segments[4] === "enter") return op.edit();
  if (!enginePaths.test(path)) return unavailable(422, "小组工作坊暂不支持此操作。");
  if (execution !== "local" && execution !== "cloud" && execution !== "template") return op.failure(400);
  const base = process.env.AIDT_ENGINE_URL?.trim();
  if (path === "report/generate" && body.useLocalModel === false) return op.edit();
  try {
    // Managed plans and their rendered previews belong to the group snapshot.
    // Keep a desktop's local or separately configured provider on its own engine.
    const plans = path === "steps/4/action" && usesPrototypePlans(execution, body);
    if (plans && isPrototypeGeneration(segments, body.action)) {
      if (execution === "cloud") return await generate(op, body.action);
      const task = prototypeTask(op.workshop, body.action, body);
      if (!task) return unavailable(422, "请填写 1 至 1200 字的原型描述。");
      return NextResponse.json({ ok: true, aiPowered: false, ...task.template(), workshop: op.workshop });
    }
    if (plans && isEdit(op)) return op.edit();
    if (execution !== "template" && base) return await engine(op, base);
    if (execution === "local") return unavailable(422, "未连接本地引擎，请在 WorkspaceX 客户端检查模型管理。");
    if (path === "steps/4/generate-storyboard-frame") return await generateStoryboardImage(op);
    const action = segments[4] === "action" ? body.action : segments[4] ?? "report";
    if (typeof action !== "string") return op.failure(400);
    if (segments[4] === "action") {
      if (path === "steps/2/action" && action === "generate_persona_photo") return await generatePortrait(op);
      if (isEdit(op)) return op.edit();
      if (!modelActions.has(action) && !(execution === "cloud" && revisionActions.has(action))) {
        return unavailable(422, "网页版工作坊暂不支持此操作。");
      }
    }
    if (execution === "cloud") return await generate(op, action);
    if (body.useLocalModel === true) return unavailable(422, "请先选择可用的模型。");
    return await op.edit();
  } catch (error) {
    if (error instanceof CloudActionError) return unavailable(error.status, error.message);
    return unavailable();
  }
}
