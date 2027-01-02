import guide from "../../../aidt-studio/public/assets/aidt-step1-guide.json";
import type { CloudStepState } from "./cloud-aidt-store";

type Stage = keyof typeof guide.follow;
const nextFields = ["user", "scene", "problem"] as const;
export const topicFields = ["目标用户", "具体场景", "遇到的问题"] as const;
export const facilitator = guide.facilitator;
export const candidateInstruction = guide.candidateInstruction;

export function nextPrompt(step: CloudStepState, en: boolean, missing?: number) {
  const fields = step.fields;
  const stage: Stage = missing !== undefined ? nextFields[missing]! :
    step.confirmed ? "confirmed" : step.chosen ? "chosen" : step.candidates?.length ? "compare" :
    !fields["目标用户"]?.trim() ? "user" : !fields["具体场景"]?.trim() ? "scene" :
    !fields["遇到的问题"]?.trim() ? "problem" : "compare";
  const key = stage === "user" && fields["具体场景"] && !fields["遇到的问题"] ? "context" : stage;
  return guide.follow[key][en ? "en" : "zh"].replace(/\{(user|scene)\}/g, (_, key) =>
    fields[key === "user" ? "目标用户" : "具体场景"]?.trim() ?? "");
}

// A greeting can also precede an actual contribution in the same utterance.
export function withoutSalutation(message: string) {
  return message.replace(/^(?:你好[啊呀]?|您好|嗨|哈喽|老师好|hello|hi|hey)[，,。！!\s]+(?=\S)/iu, "");
}

function normalize(message: string) {
  return message.trim().toLowerCase().replace(/^[，,。.!！?？～~、;；:：\s]+|[，,。.!！?？～~、;；:：\s]+$/gu, "").replace(/\s+/gu, " ");
}

function intent(message: string) {
  const normalized = normalize(message);
  const query = normalized.replace(/^(?:请问|请教一下|我想问一下|我想问|老师|说说|说一下|这里的)[，,\s]*(?=.)/u, "")
    .replace(/[啊呀嘛呢吧]$/u, "");
  return guide.rules.find(rule =>
    rule.exact.some(s => s === query || s === normalized)
    || rule.starts.some(s => query.startsWith(s) || normalized.startsWith(s))
    || rule.contains.some(s => query.includes(s))
    || rule.ends?.some(s => query.endsWith(s))
    || rule.id === "question" && (!query || /[?？][。！!.\s]*$/u.test(message)));
}

// Share greetings and requests for help, but never carry Step 01's catch-all
// question rule into interviews, HMW drafts or test goals.
export function conversationalIntent(input: string) {
  const kind = intent(withoutSalutation(input))?.id;
  return kind && ["greeting", "ack", "start", "finding", "capability", "example", "method"].includes(kind)
    ? kind : undefined;
}

export function isLabelledTopic(input: string) {
  return /(?:^|[\s，,；;])(?:目标用户|具体场景|遇到的问题|自拟命题|target user|specific context|core problem|custom (?:topic|proposition))[ \t]*[:：]/i.test(input);
}

/** Conversation-only turns never participate in extraction or invalidate a choice. */
export function topicDialogue(step: CloudStepState, message: string, en: boolean) {
  const input = withoutSalutation(message);
  if (isLabelledTopic(input)) return;
  // A design brief or a reported difficulty can itself be phrased as a question.
  const whole = input === message ? undefined : intent(message);
  const rule = whole?.id === "greeting" ? whole : intent(input);
  if (!rule) return;
  if (rule.id === "question" && (/^(?:如何|怎样|怎么)更好[的地]?.+/u.test(input) ||
    /^在.+(?:时|中|场景).*(?:如何|怎样|怎么)(?:能|才能)?(?:帮助|让|帮)/u.test(input) ||
    /^.{1,16}在.{1,50}(?:时|过程中|期间)[，,\s]*(?:不知道|找不到|无法|分不清|不清楚)/u.test(input) ||
    /^(?:不知道|看不出|不确定|不清楚|分不清)(?:还要|怎么|谁|是否|能不能|要等|去哪里|什么时候)/u.test(input))) return;
  const lang = en ? "en" : "zh";
  const opening = !step.confirmed && !step.chosen && !step.candidates?.length && !step.fields["目标用户"]?.trim();
  return {
    answer: rule[lang],
    hint: rule.id === "question" ? undefined : rule[lang],
    follow: opening && rule.opening?.[lang] || nextPrompt(step, en),
  };
}

export function topicGuidance(step: CloudStepState, message: string, en: boolean) {
  const dialogue = topicDialogue(step, message, en);
  return dialogue && dialogue.answer + "\n\n" + dialogue.follow;
}

export function comparePrompt(problem: string, en: boolean) {
  return guide.complete[en ? "en" : "zh"].replace("{problem}", () => problem);
}

export function topicOptions(user: string, scene: string, problem: string, en: boolean) {
  const values: Record<string, string> = { user, scene, problem };
  return guide.candidates[en ? "en" : "zh"].map(template =>
    template.replace(/\{(user|scene|problem)\}/g, (_, key) => values[key]!));
}

// Repair only legacy auto-filled drafts with the original synthetic reply as
// proof. A user-supplied label, a manual edit or an accepted topic wins.
export function repairGuideDraft(step: CloudStepState) {
  if (step.confirmed || step.chosen || step.ready || !step.notes?.length) return;
  for (const field of topicFields) {
    const value = step.fields[field];
    if (!value) continue;
    const note = step.notes.find(n => n.value === value && n.aiPowered === false && !n.guideOnly &&
      typeof n.reply === "string" && (
        field === "目标用户" && n.reply === `已记录「${value}」。请补充「具体场景」。` ||
        field === "具体场景" && n.reply.startsWith("已记录「") && n.reply.endsWith(` · ${value}」。请补充「遇到的问题」。`) ||
        field === "遇到的问题" && n.reply === `已收到「${value}」。请比较三个方向，选择一个能在现场观察和验证的命题。`
      ));
    if (!note) continue;
    const rule = intent(value);
    // Legacy cleanup must be stricter than live guidance. Prefix matches may
    // describe a real difficulty, e.g. "我不知道怎么填写医保表".
    const literal = normalize(value);
    if (!rule || !(rule.id === "greeting" && rule.exact.some(s => s === literal) ||
        ["capability", "user", "scene", "problem"].includes(rule.id) &&
        /[?？]|什么|怎么|谁|what |who |how /u.test(value) &&
        [...rule.exact, ...rule.starts, ...rule.contains].some(s => s === literal))) continue;
    delete step.fields[field];
    step.candidates = null;
    note.guideOnly = true;
  }
}
