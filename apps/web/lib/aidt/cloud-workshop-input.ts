import type { CloudStepState } from "./cloud-aidt-store";
import { CloudActionError } from "./cloud-personas";

const topicFields = ["目标用户", "具体场景", "遇到的问题"] as const;

/** Studio accepts the three sticky notes separately, as labelled lines, or as a single account. */
export function captureTopic(step: CloudStepState, message: string, en: boolean) {
  const fields = step.fields;
  const custom = /^(?:自拟命题|custom topic)\s*[:：]\s*(.+)/i.exec(message)?.[1]?.trim();
  const labels = [...message.matchAll(/(?:^|[\s，,；;])(目标用户|具体场景|遇到的问题)\s*[:：]\s*/g)];
  if (labels.length) {
    for (const [i, match] of labels.entries()) {
      const value = message.slice(match.index + match[0].length, labels[i+1]?.index).trim();
      if (value) fields[match[1]!] = value;
    }
  } else if (!custom) {
    const missing = topicFields.find(key => !fields[key]);
    if (missing === "目标用户" && message.length >= 16 && /[，,。；;\n]|导致|because|\w+\s+\w+\s+\w+/i.test(message)) {
      // Free-form briefs are evidence as a whole. Do not guess a person from an arbitrary prefix.
      fields["遇到的问题"] = message;
    } else {
      fields[missing ?? "遇到的问题"] = message;
    }
  }
  const brief = topicFields.map(key => fields[key]).filter(Boolean).join(" · ");
  if (!fields["遇到的问题"] || (labels.length && !topicFields.every(key => fields[key]))) {
    const next = topicFields.find(key => !fields[key])!;
    return { prompt: en ? `Please describe the ${["target user", "scenario", "problem"][topicFields.indexOf(next)]}.`
      : `已记录「${brief}」。请补充「${next}」。`, brief: "" };
  }
  step.chosen = custom || null;
  return { prompt: "", brief };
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
