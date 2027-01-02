import { interviewGuideRequest } from "../../../aidt-studio/web/interviewGuideRequest";
import { feedbackLabels } from "../../../aidt-studio/web/testRecords";
import { quadrantKeys } from "../../../aidt-studio/web/testProgress";
import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";
import { draftInterview } from "./cloud-interview-guide";
import { withoutSalutation } from "./topic-guide";
import { editHint, fieldAnswer, isGuidance, receipt } from "./workshop-dialogue";

interface Turn {
  guideOnly?: boolean;
  prompt?: string;
  update?: string;
  discovery?: boolean;
}
const chat = (prompt?: string): Turn => ({ guideOnly: true, prompt });
const selecting = /^(?:第?[一二三四五六七八九十\d]+[条题项个版]?|(?:请)?确认(?:提纲|问题|成果|选择)?|(?:the )?(?:first|second|third)(?: one)?|confirm)[。.!！\s]*$/iu;
const cleanLabel = (text: string) => text.toLowerCase().replace(/^[+△?✦]\s*|[。！!.]+$/gu, "");
const quadrant = new Map<string, typeof quadrantKeys[number]>([
  ["亮点", "positive"], ["问题", "negative"], ["疑问", "question"], ["新点子", "newIdea"],
  ["positive", "positive"], ["negative", "negative"], ["question", "question"], ["new idea", "newIdea"],
] as const);
for (const labels of [feedbackLabels(zh => zh), feedbackLabels((_, en) => en)]) {
  for (const key of quadrantKeys) quadrant.set(cleanLabel(labels[key]), key);
}
const unclearEdit = /^(?:不太对|不对(?!称)|不是(?:.+[，,]\s*(?:而?是|应该是)|[\s，,。！!？?]*$)|说错了|错了|改为|改成|更正为|想改一下|怎么改|怎么修改|可以改吗|能改吗|换一个|not quite|how (?:can|do) i (?:edit|change) (?:it|this))/iu;

function interviewTurn(ws: CloudWorkshop, message: string, en: boolean): Turn {
  const step = ws.steps[1]!;
  const { key, value, revision } = fieldAnswer(1, message);
  if (interviewGuideRequest(message) !== undefined) {
    const previous = step.guideDraft;
    const prompt = draftInterview(ws, message, en);
    return previous === step.guideDraft ? chat(prompt) : { prompt };
  }
  if (step.ready) {
    const row = step.interviews?.find(item => item.id === step.activeInterviewId) ??
      (!step.activeInterviewId && step.interviews?.length === 1 ? step.interviews[0] : undefined);
    if (!row || !["一句原话", "观察到的行为"].includes(key)) return chat(en
      ? "The guide is locked. Select a participant and enter “Key user quote: …” or “Observed behavior: …”."
      : "提纲已确认。请选好受访者，再输入“一句原话：……”或“观察到的行为：……”。");
    if (key === "一句原话") {
      if (row.transcript?.trim() && !row.transcript.includes(value)) return chat(en
        ? "I couldn’t find those words in this participant’s transcript. Which passage should we use?"
        : "这位受访者的记录里没有找到这句话。你想引用哪段原文？");
      row.selectedQuote = value;
    } else {
      if (!row.context || row.context === row.behavior) row.context = value;
      row.behavior = value;
    }
    return { update: receipt(key, value, en), discovery: true };
  }
  if (key === "一句原话" || key === "观察到的行为") return chat(en
    ? "Confirm the guide and select a participant before entering evidence."
    : "先确认提纲并选择受访者，再记录原话或观察。");
  const before: Record<string, string> = { ...step.fields, 学生拟题: step.studentQuestion };
  // Keep the existing multi-field parser for labelled notes and the guide's
  // own versioning logic. An explicit target must not become a new goal.
  const draft = !key && step.fields["访谈对象"] && step.fields["想了解什么"] &&
    /[?？]$/u.test(message) ? "学生拟题：" + message : message;
  draftInterview(ws, revision ? key + "：" + value : draft, en);
  const after: Record<string, string> = { ...step.fields, 学生拟题: step.studentQuestion };
  const changes = (["访谈对象", "想了解什么", "学生拟题"] as const)
    .filter(name => after[name] && before[name] !== after[name]);
  return { update: changes.map(name => receipt(name, after[name]!, en)).join(" ") };
}

function rewriteChallenge(step: CloudStepState, value: string, en: boolean) {
  const goal = value.replace(/[？?。.!！]+$/u, "");
  step.hmwOriginal = value;
  step.hmwChoice = null;
  delete step.fields["HMW问题"];
  step.hmwRewrites = en ? [
    `With one change to the current process, ${goal}?`,
    `For someone trying this for the first time, ${goal}?`,
    `Without adding another step, ${goal}?`,
  ] : [
    `如果只改动一个环节，${goal}？`,
    `从第一次尝试的人的角度看，${goal}？`,
    `在不增加额外步骤的情况下，${goal}？`,
  ];
}

// Once a persona is visible, update its active draft as well as the field
// displayed on the definition card. Do not edit other candidates or evidence.
function editPersona(step: CloudStepState, key: string, value: string) {
  step.fields[key] = value;
  const active = step.personaCandidates?.find(p => p.id === step.activePersonaId);
  if (!active) return;
  const details = active.details;
  const revise = (label: string, prior: string) => {
    const list = details[label];
    if (Array.isArray(list)) details[label] = list.map(item => item === prior ? value : item);
    else if (list === prior) details[label] = value;
  };
  if (key === "核心需求") {
    revise("目标和需求", active.coreNeed);
    active.coreNeed = value;
  }
  if (key === "核心阻碍") {
    revise("痛点和挑战", active.barrier);
    active.barrier = step.fields["核心痛点"] = value;
  }
  if (key === "具体场景") {
    revise("行为与偏好", active.scene);
    active.scene = value;
  }
  if (key === "期望结果") {
    revise("目标和需求", active.outcome);
    revise("动机", active.outcome);
    active.outcome = value;
  }
  if (key === "目标用户") details["职位"] = active.role = value;
  if (key === "画像名称") details["姓名"] = active.name = step.personaChosen = step.fields["典型用户"] = value;
  step.personaDetails = details;
}

/** Apply a contribution to the current draft only. The caller recomputes
 * readiness before asking the next question, and retains the verbatim turn. */
export function workshopTurn(ws: CloudWorkshop, index: number, input: string, en: boolean): Turn {
  const step = ws.steps[index]!;
  const text = withoutSalutation(input).trim();
  const { key, value, needsClarification } = fieldAnswer(index, text);
  const help = isGuidance(index, input);
  if (step.confirmed && (!help || unclearEdit.test(text))) return chat(en
    ? "This step is confirmed. Reopen it to change the work."
    : "本步成果已确认。要修改内容，请先重新打开这一步。");
  if (!value || needsClarification || (!key && unclearEdit.test(text))) return chat(editHint(step, index, en));
  if (!key && selecting.test(text) && (step.guideDraft || step.hmwRewrites?.length || step.top3Cards?.length)) {
    return chat(en ? "Your draft is unchanged. Use the card to select or confirm a version."
      : "已保留原稿。请在卡片上选择版本或确认成果。");
  }
  if (help) return chat();
  if (index === 1) return interviewTurn(ws, text, en);

  let field = key;
  if (index === 2) {
    if (step.personaConfirmed) {
      if (key === "HMW问题" && value === step.hmwChoice) return chat(en
        ? "That question is already selected. What would you like to change?"
        : "这就是已选的设计问题。你想调整哪个部分？");
      if ((key && key !== "HMW问题") || (!key && step.hmwChoice)) return chat(en
        ? "The persona is confirmed. To revise the question, type “Change the design question to …”."
        : "画像已确认。要重新拟题，可以说“设计问题改为……”。");
      field = "HMW问题";
      rewriteChallenge(step, value, en);
    } else {
      if (key === "HMW问题") return chat(en ? "Confirm the persona first." : "先核对并确认画像，再拟设计问题。");
      if (!key && step.personaCandidates?.length) return chat(editHint(step, index, en));
      field ||= "核心需求";
      editPersona(step, field, value);
    }
  } else if (index === 3) {
    const ideas = step.ideas;
    if (step.selectedTop3Id || step.top3Cards?.length || ideas.phase === "vote" || Object.keys(ideas.votes || {}).length) {
      return chat(en ? "Review the vote before editing an idea." : "已有投票或选定的点子。请先回到投票区核对结果。");
    }
    const variant = ideas.phase === "scamper" && ideas.variants?.at(-1);
    if (key && variant) variant.detail = value;
    else if (key && ideas.phase === "sketch" && ideas.sketches?.length) ideas.sketches[ideas.sketches.length - 1] = value;
    else if (key) return chat(en ? "There’s no idea to change yet. What is your first idea?" : "还没有可修改的点子。你的第一个想法是什么？");
    else if (ideas.phase === "scamper") {
      ideas.variants = [...(ideas.variants || []), { method: ideas.method, detail: value }];
    }
    else {
      ideas.sketches = [...(ideas.sketches || []), value];
      if (ideas.phase === "start") ideas.phase = "sketch";
    }
    field = key || "一句话点子";
  } else if (index === 4) {
    if (!key && step.fields["原型用途"]?.trim() && step.fields["展示图说明"]?.trim()) return chat(editHint(step, index, en));
    field ||= step.fields["原型用途"]?.trim() ? "展示图说明" : "原型用途";
    step.fields[field] = value;
  } else if (index === 5) {
    const hasFeedback = Object.values(step.feedbackGrid || {}).some(v => v?.trim());
    const cell = !field && quadrant.get(cleanLabel(text));
    if (cell) {
      const note = step.fields["现场反馈"]?.trim();
      if (!note || hasFeedback) return chat(en ? "Enter the observation in the corresponding quadrant."
        : "请在对应的格子里填写你观察到的情况。");
      step.feedbackGrid = { positive: "", negative: "", question: "", newIdea: "", [cell]: note };
      return { update: en ? `Added “${note}” to “${text}”.` : `已把“${note}”放进“${text}”一格。` };
    }
    field ||= !step.fields["测试目标"]?.trim() ? "测试目标" : hasFeedback && !step.canConfirm ? "本轮改进" : "现场反馈";
    if (hasFeedback && field === "现场反馈") return chat(en
      ? "You have a saved feedback grid. Edit the relevant quadrant to keep the other entries intact."
      : "反馈表已有记录。请在对应格子里补充或修改，其他格子的内容会保留。");
    step.fields[field] = value;
    if (field === "本轮改进") step.fields["优先改进项"] = value;
    if (field === "现场反馈") {
      step.fields["测试发现"] = value;
      // A note alone cannot tell us which quadrant the team would choose.
      step.feedbackGrid ??= { positive: "", negative: "", question: "", newIdea: "" };
    }
  }
  return { update: receipt(field, value, en) };
}
