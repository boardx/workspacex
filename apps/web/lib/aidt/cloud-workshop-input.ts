import type { CloudStepState } from "./cloud-aidt-store";
import { nextPrompt, topicFields, topicOptions } from "./topic-guide";
import { clarifyChange, topicChange, topicUpdateReply } from "./topic-corrections";
import { CloudActionError } from "./cloud-personas";

// A bare 时 can start the next clause without a comma (排队时找不到窗口).
// Keep it inside time expressions such as 午休时间, 高峰时段 and 半小时.
const timeBoundary = /(?:的?时候|(?<!小)时(?![间段期刻长区限候])|期间)/u;
const eventPattern = new RegExp(String.raw`^(.{1,60}?)(?:${timeBoundary.source}|过程中)[，,\s]*([^，,\s].*)$`, "u");
const painPattern = new RegExp(String.raw`^([^，,。\s]{1,16}?)在([^，,。]{1,50}?)(?:${timeBoundary.source}|中(?=[，,\s]))[，,\s]*([^，,\s].*)$`, "u");

/** Parse only explicit relationships. Otherwise ask for the missing sticky note. */
function spokenBrief(message: string, knownUser?: string) {
  const text = message.trim().replace(/[。！？?]+$/u, "");
  const goal = /^在(.{1,50}?)(?:的?场景(?:中|下)?|中|时)[，,\s]*(?:我们)?(?:如何|怎样|怎么)(?:能|才能)?(?:帮助|让|帮)([^，,。；;\s]{1,32}?)(?:[，,\s]+|(?=设计|制定|解决|找到|改善|实现|学习|建立|提升|降低|完成))(.+)$/u.exec(text);
  if (goal) return { 目标用户: goal[2]!, 具体场景: goal[1]!, 遇到的问题: goal[3]! };
  const event = eventPattern.exec(text);
  if (event && knownUser && !event[1]!.startsWith(knownUser)) {
    return { 目标用户: knownUser, 具体场景: event[1]!, 遇到的问题: event[2]! };
  }
  const pain = painPattern.exec(text);
  if (pain) return { 目标用户: pain[1]!, 具体场景: pain[2]!, 遇到的问题: pain[3]! };
  const parts = text.split(/[，,；;\n]+/u).map(s => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const context = /^(.{1,20}?)(周末|工作日|早高峰|晚高峰|午休|凌晨|早上|晚上|放学后|上课前|在)(.+)$/u.exec(parts[0]!);
    if (context) return { 目标用户: knownUser || context[1]!, 具体场景: parts[0]!.slice(knownUser && !parts[0]!.startsWith(knownUser) ? 0 : context[1]!.length), 遇到的问题: parts.slice(1).join("，") };
    if (knownUser) return { 目标用户: knownUser, 具体场景: parts[0]!, 遇到的问题: parts.slice(1).join("，") };
    if (parts.length >= 3 && parts[0]!.length <= 16 && !/[。？！]/u.test(parts[0]!)) {
      return { 目标用户: parts[0]!, 具体场景: parts[1]!, 遇到的问题: parts.slice(2).join("，") };
    }
  }
  return null;
}

const englishTopicLabels = new Map([["target user", topicFields[0]], ["specific context", topicFields[1]], ["core problem", topicFields[2]]]);

function labelledBrief(message: string) {
  const fields: Record<string, string> = {};
  // Leave the newline for the next label, even when this field is empty.
  const labels = [...message.matchAll(/(?:^|[\s，,；;])(目标用户|具体场景|遇到的问题|target user|specific context|core problem)[ \t]*[:：]/gi)];
  for (const [i, match] of labels.entries()) {
    const value = message.slice(match.index + match[0].length, labels[i+1]?.index).trim();
    const label = match[1]!;
    if (value) fields[englishTopicLabels.get(label.toLowerCase()) ?? label] = value;
  }
  return labels.length ? fields : null;
}

export function captureTopic(step: CloudStepState, message: string, en: boolean) {
  const fields = step.fields;
  if (step.confirmed) return { prompt: nextPrompt(step, en), brief: "", unchanged: true };
  const custom = /^(?:自拟命题|custom (?:topic|proposition))\s*[:：]\s*(.+)/i.exec(message)?.[1]?.trim();
  if (custom) {
    step.chosen = custom;
    return { prompt: "", brief: "" };
  }
  if (step.chosen) return { prompt: nextPrompt(step, en), brief: "", unchanged: true };
  const labels = labelledBrief(message) ?? topicChange(step, message);
  if (labels && Object.keys(labels).length === 0) return { prompt: nextPrompt(step, en), brief: "", unchanged: true };
  if (labels && step.candidates?.length && Object.keys(labels).every(key => labels[key] === fields[key])) {
    const summary = topicFields.map(key => fields[key]).join(" · ");
    return { prompt: en ? `The current brief is “${summary}”. Which part still needs work?`
      : `目前的研究方向是“${summary}”。还有哪一处需要调整？`, brief: "", retained: true };
  }
  if (!labels && (step.candidates?.length || /^(?:不是|不太对|错了|改成|改为)/u.test(message))) {
    return { prompt: clarifyChange(en), brief: "", unchanged: true };
  }
  const acknowledgment = labels && (step.candidates?.length || Object.keys(labels).some(key => fields[key]) ||
    /(?:改成|改为|换成|用户是|是.+的用户|^不是)/u.test(message)) ? topicUpdateReply(labels, en) : "";
  const spoken = /^(?:我们|我)(?:想|希望)(?:先)?(?:帮助|了解|研究|关注|观察|服务)(?:一下)?(.+)$/u.exec(message)?.[1];
  const description = (spoken || message.replace(/^(?:我们|我)?的?(?:目标)?用户是(?=.)/u, "")).replace(/[。！]+$/u, "").trim();
  const described = labels ?? (!fields["具体场景"] ? spokenBrief(description, fields["目标用户"]) : null);
  if (described) Object.assign(fields, described);
  else {
    const missing = topicFields.find(key => !fields[key]);
    if (!missing) return { prompt: clarifyChange(en), brief: "", unchanged: true };
    const narrative = missing === "目标用户" && message.length >= 16 && /[，,。；;\n]|导致|because|\w+\s+\w+\s+\w+/i.test(message);
    const problemFirst = missing === "目标用户" && /排队太久|等太久|等很久|找不到|看不清|不方便|经常错过|总是|无法|很困难|难以|不容易/u.test(description);
    // A topic or observed obstacle is not the person experiencing it.
    fields[narrative || problemFirst ? "遇到的问题" : missing] = description;
  }
  step.chosen = null;
  const brief = topicFields.map(key => fields[key]).filter(Boolean).join(" · ");
  const next = topicFields.find(key => !fields[key]);
  // English free-form topic titles are also accepted by the standalone workshop API.
  if (next && !(fields["遇到的问题"] === message && /^[\x20-\x7e]+$/.test(message) && /\b(?:design|improv\w*|optimi[sz]\w*|redesign)\b/i.test(message))) {
    const prompt = nextPrompt(step, en, topicFields.indexOf(next));
    const issue = fields["遇到的问题"];
    if (acknowledgment) return { prompt: acknowledgment + "\n\n" + prompt, brief: "" };
    if (issue && next === "目标用户") return {
      prompt: (en ? `You mentioned “${issue}”. ` : `你提到了“${issue}”。`) + prompt, brief: "",
    };
    return { prompt, brief: "" };
  }
  return { prompt: acknowledgment, brief };
}

/** Keep revision instructions out of the propositions read to participants. */
export function buildTailoredCandidates(step: CloudStepState, feedback = "", revise = false, en = false): string[] {
  const fields = step.fields;
  // A saved workshop may contain the original unsplit question in the problem field.
  const existing = spokenBrief(fields["遇到的问题"] || "");
  if (existing && !fields["目标用户"] && !fields["具体场景"]) Object.assign(fields, existing);
  const edit = labelledBrief(feedback) ?? topicChange(step, feedback) ??
    (painPattern.test(feedback) && !/结构|错误|重写|不对|不正确|不是/.test(feedback) ? spokenBrief(feedback) : null);
  if (edit) Object.assign(fields, edit);
  const focus = /(?:聚焦|侧重|重点关注|只关注|限定在|改为研究)\s*([^，。；！?？]{2,36})/u.exec(feedback)?.[1];
  const user = fields["目标用户"] || "受访者";
  const scene = fields["具体场景"];
  const context = scene ? `在${scene.replace(/^在/, "")}这一场景中，` : "";
  const problem = fields["遇到的问题"]?.replace(/[。？?]+$/, "") || "";
  const subject = focus ? `${problem}（聚焦${focus}）` : problem;
  if (/商业模式/.test(problem) && /增长飞轮/.test(problem)) {
    const lead = context + user + (focus ? `围绕${focus}` : "");
    return revise ? [
      `${lead}上次调整商业模式时，哪条客户反馈改变了定价决定？`,
      `${lead}尝试建立增长飞轮时，用户在哪个环节流失，团队如何发现？`,
      `${lead}如何用一次小规模实验检验商业模式能否支撑增长飞轮持续运转？`,
    ] : [
      `${lead}如何验证商业模式中的付费假设，哪些行为能说明客户愿意付费？`,
      `${lead}怎样识别从首次使用到主动推荐之间阻碍增长飞轮运转的环节？`,
      `${lead}如何判断商业模式的调整对增长飞轮中的复购和推荐产生了什么影响？`,
    ];
  }
  if (/^[\x20-\x7e]+$/.test(problem) && !scene) {
    return revise ? [
      `Who last tried to address “${problem}”, and what happened?`,
      `What evidence would change a decision about “${problem}”?`,
      `How would participants measure an improvement in “${problem}”?`,
    ] : [
      `Where do participants encounter friction with “${problem}”?`,
      `How do participants currently make decisions about “${problem}”?`,
      `Which workarounds do people use for “${problem}”, and what do they cost?`,
    ];
  }
  if (!revise && scene) return topicOptions(user, scene, subject, en);
  if (revise && en && scene) return [
    `In “${scene}”, what did ${user} last try in relation to “${subject}”, and what happened?`,
    `When do ${user} need help with “${subject}”, and why?`,
    `How do ${user} know whether a change to “${subject}” helped?`,
  ];
  const anchor = `${context}${user}围绕「${subject}」`;
  return revise ? [
    `${anchor}最近做了哪些尝试，结果怎样？`,
    `${anchor}通常在哪一步需要他人协助，为什么？`,
    `${anchor}如何判断一次改进是否有效，能观察到哪些变化？`,
  ] : [
    `${anchor}最常遇到的障碍是什么，在什么条件下出现？`,
    `${anchor}如何比较现有做法，哪些取舍影响最终决定？`,
    `${anchor}已经采用哪些替代办法，这些办法带来了什么额外成本？`,
  ];
}

export function quoteHint(transcript: unknown) {
  const lines = typeof transcript === "string" ? transcript.split(/(?<=[。！？!?])|\n/)
    .map(s => s.trim().replace(/^(?:答|受访者|用户)[:：]\s*/, "")).filter(Boolean) : [];
  const answers = lines.filter(s => !/^(?:问|访谈员|采访者)[:：]|[?？]$/.test(s));
  const quote = answers.find(s => /希望|要是|想知道/.test(s))
    ?? answers.find(s => /只能|只好|担心|害怕|等了|没法|不知道|不敢/.test(s))
    ?? answers[0] ?? lines[0];
  if (!quote) throw new CloudActionError(422, "NO_TRANSCRIPT", "请先录入访谈内容。");
  return { quote, reason: "摘自访谈记录，请核对说话人和原话后再采用。", aiPowered: false };
}

export function saveGrid(step: CloudStepState, input: Record<string, unknown>) {
  const source = input.feedbackGrid && typeof input.feedbackGrid === "object"
    ? input.feedbackGrid as Record<string, unknown> : input;
  const value = (key: string) => typeof source[key] === "string" ? source[key].trim() : "";
  const grid = {positive: value("positive"), negative: value("negative"), question: value("question"), newIdea: value("newIdea")};
  const feedback = Object.values(grid).filter(Boolean).join("\n");
  if (!feedback) throw new CloudActionError(422, "EMPTY_GRID", "请至少填写一项测试反馈。");
  step.feedbackGrid = grid;
  step.fields["测试发现"] = grid.negative || grid.positive || feedback;
  step.fields["现场反馈"] = feedback;
  if (typeof input.improvements === "string") {
    step.fields["本轮改进"] = step.fields["优先改进项"] = input.improvements.trim();
  }
}
