import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";
import { CloudActionError } from "./cloud-personas";

export interface CloudIdeaCard {
  id: string;
  rank: number;
  rawInput: string;
  title: string;
  source: string;
  description: string;
  usageScenario: string;
  hmwFit: string;
  validationGoal: string;
  photoDataUrl?: string;
  photoName?: string;
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function attachPhoto(step: CloudStepState, payload: Record<string, unknown>) {
  const dataUrl = clean(payload.dataUrl);
  if (dataUrl.length > 28_000_000 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) {
    throw new CloudActionError(400, "INVALID_IDEA_PHOTO", "请上传有效的 JPG、PNG 或 WebP 图片。");
  }
  const name = clean(payload.name) || "top3.jpg";
  if (payload.action === "upload_top3_combined_photo") {
    step.top3CombinedPhoto = { dataUrl, name };
    return;
  }
  const rank = payload.rank;
  if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 1 || rank > 3) {
    throw new CloudActionError(400, "INVALID_IDEA_RANK", "请选择第 1 至 3 名。");
  }
  step.top3Cards ??= [1, 2, 3].map(rank => ({
    id: crypto.randomUUID(), rank, rawInput: "", title: "", description: "",
    source: "", usageScenario: "", hmwFit: "", validationGoal: "",
  }));
  const card = step.top3Cards[rank - 1]!;
  card.photoDataUrl = dataUrl;
  card.photoName = name;
  if (!card.title) card.rawInput = clean(payload.rawInput);
}

// Web workshops have no image model. The group, not a heuristic, supplies the vote order.
function generateCards(ws: CloudWorkshop, payload: Record<string, unknown>, en: boolean) {
  const step = ws.steps[3]!;
  const raw = payload.rawInputs;
  const prior = step.top3Cards;
  const inputs = Array.isArray(raw) && raw.length ? raw.map(clean) : prior?.map(c => c.rawInput) || [];
  if (inputs.length !== 3 || inputs.some(text => !text) || new Set(inputs).size !== 3) {
    throw new CloudActionError(422, "IDEA_NOTES_REQUIRED", en
      ? "Enter three different ideas in vote order. Photos are saved for reference only."
      : "请按票数顺序填写 3 条不同的点子。网页版会保存照片，暂不识别图片。");
  }
  reopenConfirmedVote(ws);
  const scene = ws.steps[0]?.fields["具体场景"] || ws.title;
  const hmwFit = ws.steps[2]?.hmwChoice || "";
  step.top3Cards = inputs.map((rawInput, index) => {
    const original = prior?.[index];
    const title = rawInput.split(/[：:]/, 1)[0]?.trim() || rawInput;
    return {
      id: crypto.randomUUID(), rank: index + 1, rawInput, title, description: rawInput,
      photoDataUrl: original?.photoDataUrl, photoName: original?.photoName,
      source: en ? "Team notes" : "小组投票记录",
      usageScenario: en ? `Try “${title}” in ${scene}.` : `在「${scene}」中试用「${title}」。`,
      hmwFit,
      validationGoal: en ? `Can the user use “${title}” without help? Where do they hesitate?`
        : `用户能否独立使用「${title}」？在哪一步需要提示？`,
    };
  });
  if (step.selectedTop3Id) {
    const previous = prior?.find(c => c.id === step.selectedTop3Id);
    const prototype = ws.steps[4]!;
    if (previous && !prototype.confirmed) {
      if (prototype.fields["原型用途"] === previous.validationGoal) delete prototype.fields["原型用途"];
      if (prototype.fields["展示图说明"] === previous.description) delete prototype.fields["展示图说明"];
    }
    for (const key of ["一句话点子", "使用过程", "怎么测试", "最想验证什么", "如何回应本轮 HMW"]) delete step.fields[key];
  }
  step.selectedTop3Id = null;
  step.ideas.selected = undefined;
  step.ideas.phase = "vote";
}

export function applyIdeaAction(ws: CloudWorkshop, stepIndex: number, payload: Record<string, unknown>) {
  if (stepIndex !== 3) throw new CloudActionError(400, "INVALID_IDEA_STEP", "请在第 04 步处理候选点子。");
  const step = ws.steps[3]!;
  const en = ((payload.engine as { lang?: string } | null)?.lang || ws.engine.lang) === "en";
  const reopening = step.confirmed && payload.reopen === true &&
    (payload.action === "generate_top3_idea_cards" || payload.action === "select_top3_idea_card");
  if (step.confirmed && !reopening) throw new CloudActionError(409, "STEP_CONFIRMED", "本步成果已确认，请先返回修改。");
  applyVote(ws, payload, en);
}

// Reopen only after validating the requested edit, before updating the prototype's automatic fields.
function reopenConfirmedVote(ws: CloudWorkshop) {
  const step = ws.steps[3]!;
  if (!step.confirmed) return;
  step.confirmed = false;
  for (const later of ws.steps.slice(4)) {
    if (later.confirmed) {
      later.confirmed = false;
      later.needsReview = true;
    }
  }
  if (ws.report.markdown) {
    ws.report.confirmed = false;
    delete ws.report.confirmedAt;
    ws.report.archived = false;
    ws.report.needsReview = true;
  }
}

function applyVote(ws: CloudWorkshop, payload: Record<string, unknown>, en: boolean) {
  const step = ws.steps[3]!;
  if (payload.action === "upload_top3_combined_photo" || payload.action === "upload_top3_photo") {
    return attachPhoto(step, payload);
  }
  if (payload.action === "generate_top3_idea_cards") return generateCards(ws, payload, en);

  const card = step.top3Cards?.find(c => c.id === payload.cardId && c.title);
  if (!card) throw new CloudActionError(422, "IDEA_CARD_REQUIRED", en
    ? "Select a current idea card." : "请先生成点子卡片，再选择本轮的一张卡片。");
  reopenConfirmedVote(ws);
  const previous = step.top3Cards?.find(c => c.id === step.selectedTop3Id);
  step.selectedTop3Id = card.id;
  step.ideas.phase = "ready";
  step.ideas.selected = card.title;
  Object.assign(step.fields, {
    一句话点子: card.rawInput, 使用过程: card.usageScenario, 怎么测试: card.validationGoal,
    最想验证什么: card.validationGoal, "如何回应本轮 HMW": card.hmwFit,
  });
  const prototype = ws.steps[4]!;
  if (!prototype.confirmed) {
    if (!prototype.fields["原型用途"] || prototype.fields["原型用途"] === previous?.validationGoal) {
      prototype.fields["原型用途"] = card.validationGoal;
    }
    if (!prototype.fields["展示图说明"] || prototype.fields["展示图说明"] === previous?.description) {
      prototype.fields["展示图说明"] = card.description;
    }
  }
}
