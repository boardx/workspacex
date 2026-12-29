import { randomUUID } from "node:crypto";
import { AIDT_STORYBOARD_LIMITS as limits } from "@repo/contracts/aidt-groups";
import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";
import { CloudActionError } from "./cloud-personas";
import { uiPlanSchema, type Part, type UiPlan } from "./prototype-plans";

export type StoryboardFrame = {
  index?: number; title: string; desc: string; imagePrompt?: string; iterationNote?: string; dataUrl?: string | null;
};
export type StoryboardDeck = {
  id: string; version: number; title: string; frames: StoryboardFrame[];
};
export type AidtPrototypeImage = {
  id: string; version: number; dataUrl: string; note: string; style?: string; scenario?: string;
  uiPlan?: UiPlan;
};
export type PrototypeModel = {
  id: string; version: number; parts?: Part[]; note?: string; previewDataUrl: string;
  script: string; createdAt: string;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// The editor sends canvas exports. Accept only embedded raster images, never
// URLs or arbitrary HTML, since the gallery renders these in an img attribute.
function image(value: unknown) {
  if (typeof value !== "string" || value.length > 28_000_000 ||
      !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)) {
    throw new CloudActionError(400, "INVALID_PROTOTYPE_IMAGE", "请上传 PNG、JPEG 或 WebP 格式的原型图片。");
  }
  return value;
}

function readFrames(input: unknown): StoryboardFrame[] {
  if (!Array.isArray(input) || !input.length || input.length > limits.frames) {
    throw new CloudActionError(400, "INVALID_FRAME_COUNT", "请保留 1 至 12 个分镜。");
  }
  return input.map((item, index) => {
    if (!item || typeof item !== "object" || typeof item.title !== "string" || typeof item.desc !== "string") {
      throw new CloudActionError(400, "INVALID_FRAME", "请检查分镜的标题和描述。");
    }
    if (item.iterationNote != null && (typeof item.iterationNote !== "string" || text(item.iterationNote).length > limits.iterationNote)) {
      throw new CloudActionError(400, "INVALID_FRAME_NOTE", "请缩短本格的补充想法后重试。");
    }
    return {
      index, title: text(item.title), desc: text(item.desc),
      imagePrompt: text(item.imagePrompt),
      ...(item.iterationNote != null ? { iterationNote: text(item.iterationNote) } : {}),
      ...(item.dataUrl ? { dataUrl: image(item.dataUrl) } : {}),
    };
  });
}

// This is an editable outline using the group's own material. No generated
// pictures or inferred evidence should count towards the visual requirement.
function storyboardDraft(ws: CloudWorkshop, count: unknown, feedback: unknown, en: boolean): StoryboardFrame[] {
  if (typeof count !== "number" || !Number.isInteger(count) || count < 3 || count > limits.frames) {
    throw new CloudActionError(400, "INVALID_FRAME_COUNT", "请选择 3 至 12 个分镜。");
  }
  const idea = ws.steps[3]?.fields;
  const start = ws.steps[0]?.fields;
  const scenes = [
    [en ? "Context" : "使用场景", start?.["具体场景"] || ws.title],
    [en ? "Current difficulty" : "遇到困难", start?.["遇到的问题"] || ws.steps[2]?.hmwChoice],
    [en ? "Proposed idea" : "尝试方案", idea?.["一句话点子"] || ws.title],
    [en ? "First action" : "开始操作", idea?.["使用过程"]],
    [en ? "What changes?" : "发生什么变化", text(feedback)],
  ];
  const last = [en ? "What to test" : "验证目标", ws.steps[4]?.fields["原型用途"] || idea?.["最想验证什么"]];
  return Array.from({ length: count }, (_, index) => {
    const scene = index === count - 1 ? last : scenes[index];
    return {
      index,
      title: String(index + 1).padStart(2, "0") + " · " + (scene?.[0] || (en ? "Next action" : "后续操作")),
      desc: scene?.[1] || "", imagePrompt: "",
    };
  });
}

function chooseDeck(step: CloudStepState, deck: StoryboardDeck | undefined) {
  step.activeStoryboardId = deck?.id;
  step.storyboardFrames = deck?.frames || [];
}

// A JSON round trip breaks the object identity between the active frames and
// their gallery entry. Check both before starting a paid request and change
// only the selected frame in each copy, preserving any desktop extensions.
export function storyboardTarget(ws: CloudWorkshop, body: Record<string, unknown>) {
  const step = ws.steps[4]!;
  const index = body.frameIndex;
  const id = body.storyboardId ?? body.versionId;
  const frames = step.storyboardFrames;
  const decks = step.storyboardGallery?.filter(deck => deck.id === id);
  const saved = decks?.[0]?.frames;
  if (step.prototypeScenario !== "storyboard" || !id || id !== step.activeStoryboardId ||
      (body.versionId != null && body.versionId !== id) || decks?.length !== 1 ||
      !Array.isArray(frames) || !Array.isArray(saved) || saved.length !== frames.length ||
      frames.length > limits.frames || typeof index !== "number" || !Number.isInteger(index) ||
      !frames[index] || !saved[index]) {
    throw new CloudActionError(422, "INVALID_STORYBOARD_FRAME", "请检查当前故事板和分镜。");
  }
  const frame = frames[index]!;
  const stored = saved[index]!;
  if ((frame.index != null && frame.index !== index) || (stored.index != null && stored.index !== index) ||
      (frame.dataUrl || "") !== (stored.dataUrl || "") ||
      (["title", "desc", "imagePrompt", "iterationNote"] as const).some(key => text(frame[key]) !== text(stored[key]))) {
    throw new CloudActionError(409, "STALE_STORYBOARD_VERSION", "故事板已变更，请重新打开后核对分镜。");
  }
  function update(patch: Partial<Pick<StoryboardFrame, "title" | "desc" | "imagePrompt" | "iterationNote" | "dataUrl">>) {
    Object.assign(frame, patch);
    Object.assign(stored, patch);
    step.storyApproved = false;
    completePrototypeEdit(ws, step, "update_storyboard_frames", ws.engine.lang === "en");
  }
  return { frame, index, count: frames.length, update };
}

export function storyboardIteration(ws: CloudWorkshop, body: Record<string, unknown>) {
  const target = storyboardTarget(ws, body);
  const note = text(body.iterationNote);
  if (!note || note.length > limits.iterationNote || /data:[^,\s]+;base64,/i.test(note)) {
    throw new CloudActionError(422, "INVALID_FRAME_NOTE", "请填写本格的补充想法。");
  }
  return { ...target, note };
}

function chooseSketch(step: CloudStepState, version: AidtPrototypeImage) {
  step.selectedPrototypeId = version.id;
  step.customPrototypeImage = version.dataUrl;
  step.prototypeScenario = "app";
  step.prototypeStyle = version.style;
}

export function storeModel(ws: CloudWorkshop, parts: Part[], note: string) {
  const step = ws.steps[4]!;
  const gallery = step.forma3dGallery ?? [];
  const id = randomUUID();
  step.forma3dGallery = [...gallery, {
    id, version: (gallery.at(-1)?.version ?? 0) + 1, parts, note,
    script: "", previewDataUrl: "", createdAt: new Date().toISOString(),
  }];
  step.selectedForma3dId = id;
  step.prototypeScenario = "3d-forma";
  step.fields["原型用途"] ||= ws.steps[3]?.fields["最想验证什么"] || ws.steps[2]?.hmwChoice || ws.title;
  step.fields["展示图说明"] = note;
  invalidateBoard(ws);
}

export function applyPrototypeAction(ws: CloudWorkshop, index: number, action: string, body: Record<string, unknown>) {
  const step = ws.steps[index]!;
  if (index !== 4) {
    throw new CloudActionError(400, "INVALID_PROTOTYPE_STEP", "请在第 05 步更新原型。");
  }
  const en = body.lang === "en" || (body.engine as { lang?: unknown } | undefined)?.lang === "en" || ws.engine.lang === "en";
  const decks = step.storyboardGallery || [];
  const sketches = step.prototypeGallery || [];
  switch (action) {
    case "set_prototype_config":
      if (!["app", "storyboard", "3d-forma"].includes(text(body.scenario))) {
        throw new CloudActionError(400, "INVALID_PROTOTYPE_SCENARIO", "请选择有效的原型场景。");
      }
      step.prototypeScenario = text(body.scenario);
      step.prototypeStyle = text(body.style);
      return;
    case "update_field":
      if (body.key !== "原型用途" && body.key !== "展示图说明") {
        throw new CloudActionError(400, "INVALID_PROTOTYPE_FIELD", "请检查原型字段。");
      }
      step.fields[body.key] = text(body.value);
      break;
    case "upload_prototype_image": {
      const plan = uiPlanSchema.optional().safeParse(body.uiPlan);
      if (!plan.success) throw new CloudActionError(422, "INVALID_UI_PLAN", "请重新生成界面原型。");
      const version = {
        id: randomUUID(), version: sketches.length + 1, dataUrl: image(body.dataUrl),
        scenario: "app", style: text(body.style).slice(0, 64) || step.prototypeStyle,
        note: text(body.note).slice(0, 1200) || (en ? "Uploaded sketch" : "手工上传草图"),
        ...(plan.data ? { uiPlan: plan.data } : {}),
      };
      step.prototypeGallery = [...sketches, version];
      chooseSketch(step, version);
      if (version.uiPlan) step.fields["展示图说明"] = version.note;
      break;
    }
    case "set_prototype_3d_preview":
    case "select_forma_version": {
      const model = step.forma3dGallery?.find(item => item.id === body.versionId);
      if (!model?.parts?.length) throw new CloudActionError(404, "MODEL_NOT_FOUND", "未找到所选的 3D 原型。");
      if (action === "set_prototype_3d_preview") {
        if (model.id !== step.selectedForma3dId) throw new CloudActionError(409, "STALE_MODEL", "模型版本已切换。");
        const preview = image(body.dataUrl);
        if (preview.length > 1_500_000) throw new CloudActionError(413, "MODEL_PREVIEW_TOO_LARGE", "模型预览图过大。");
        model.previewDataUrl = preview;
      }
      step.selectedForma3dId = model.id;
      step.prototypeScenario = "3d-forma";
      if (model.note) step.fields["展示图说明"] = model.note;
      break;
    }
    case "select_prototype_version": {
      const item = sketches.find((item) => item.id === body.versionId);
      if (!item) throw new CloudActionError(404, "PROTOTYPE_NOT_FOUND", "未找到所选原型版本。");
      chooseSketch(step, item);
      if (item.note) step.fields["展示图说明"] = item.note;
      break;
    }
    case "infer_storyboard_frame": {
      const { frame, note, update } = storyboardIteration(ws, body);
      const desc = text(frame.desc);
      update({ desc: desc.endsWith(note) ? desc : [desc, note].filter(Boolean).join(" "), iterationNote: "" });
      return;
    }
    case "save_storyboard":
    case "regenerate_storyboard_frames":
    case "update_storyboard_frames": {
      const editing = action !== "regenerate_storyboard_frames";
      if (editing && body.versionId && body.versionId !== step.activeStoryboardId) {
        throw new CloudActionError(409, "STALE_STORYBOARD_VERSION", "故事板版本已切换，请在原版本中修改。");
      }
      const frames = editing ? readFrames(body.frames) : storyboardDraft(ws, body.count ?? 6, body.feedback, en);
      const existing = editing && decks.find((deck) => deck.id === step.activeStoryboardId);
      const version = existing ? existing.version : (decks.at(-1)?.version ?? 0) + 1;
      const deck = existing || { id: randomUUID(), version, title: ws.title, frames };
      if (existing) existing.frames = frames;
      else step.storyboardGallery = [...decks, deck];
      chooseDeck(step, deck);
      step.prototypeScenario = "storyboard";
      step.storyApproved = action === "save_storyboard" && frames.some((frame) => frame.dataUrl);
      break;
    }
    case "select_storyboard_version":
    case "delete_storyboard_version": {
      const deck = decks.find((deck) => deck.id === body.versionId);
      if (!deck) throw new CloudActionError(404, "STORYBOARD_NOT_FOUND", "未找到所选故事板版本。");
      if (action === "select_storyboard_version") chooseDeck(step, deck);
      else {
        step.storyboardGallery = decks.filter((item) => item !== deck);
        if (deck.id === step.activeStoryboardId) chooseDeck(step, step.storyboardGallery.at(-1));
      }
      break;
    }
    case "update_storyboard_panels":
      step.storyboardPanels = readFrames(body.panels);
      break;
    case "approve_storyboard":
      if (step.storyboardPanels.length !== 9) {
        throw new CloudActionError(422, "STORYBOARD_PANELS_REQUIRED", "请先完成九格分镜。");
      }
      step.storyApproved = true;
      break;
    default:
      throw new CloudActionError(422, "UNSUPPORTED_PROTOTYPE_ACTION", "网页版暂不支持此操作，请上传草图或手动编辑分镜。");
  }

  completePrototypeEdit(ws, step, action, en);
}

function completePrototypeEdit(ws: CloudWorkshop, step: CloudStepState, action: string, en: boolean) {
  if (action !== "update_field" && (step.customPrototypeImage || step.storyboardFrames?.some((f) => f.dataUrl))) {
    const idea = ws.steps[3]?.fields;
    step.fields["原型用途"] ||= idea?.["最想验证什么"] || idea?.["怎么测试"] || ws.steps[2]?.hmwChoice || ws.title;
    step.fields["展示图说明"] ||= idea?.["一句话点子"] || (step.prototypeScenario === "storyboard"
      ? (en ? "Storyboard" : "故事板") : (en ? "Uploaded sketch" : "手工上传草图"));
  }
  invalidateBoard(ws);
}

function invalidateBoard(ws: CloudWorkshop) {
  const step = ws.steps[4]!;
  // A selection or iteration must never leave the previous board in the report.
  if (ws.artifacts) {
    ws.artifacts.saved[6] = null;
    ws.artifacts.drafts[6] = null;
  }
  // Changes made through the step 06 iteration link need another review.
  if (step.confirmed) {
    step.confirmed = false;
    step.needsReview = true;
    const testing = ws.steps[5];
    if (testing?.confirmed) {
      testing.confirmed = false;
      testing.needsReview = true;
    }
    ws.report.confirmed = false;
    delete ws.report.confirmedAt;
    if (ws.report.markdown) ws.report.needsReview = true;
    ws.report.archived = false;
  }
}
