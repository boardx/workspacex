import { interviewQuestionColumns, requestedInterviewGroupSize, requestsInterviewOutline } from "@repo/contracts/aidt-workshop/interview-outline";
import type { AidtInterview } from "@repo/contracts/aidt-workshop/aidt-interviews";
import type { GuideDialogueContext, GuideDialogueResult } from "./guide-dialogue";
import type { GuideRecord } from "./guide-workflow";
import { isAidtInterviewBackgroundOnly } from "./intake";

const fieldId = "interviewQuestions";
const simpleAssent = /^(?:好(?:的)?|可以|没问题)[。！!]*$/u;
function explicitlyApprovesOutline(message: string, observation?: boolean) {
  const text = message.trim().replace(/[。！!]+$/u, "").replace(/^(?:好(?:的)?|可以|没问题)[，,]\s*/u, "");
  if (observation ? text.includes("访谈") : text.includes("观察")) return false;
  const action = /^(?:我(?:们)?(?:决定|同意)?|请)?(?:(?:已(?:经)?)?确认(?:好|采用|使用)?|采纳|采用|同意|就用|使用|就按)/u.exec(text);
  if (!action) return false;
  const target = text.slice(action[0].length).replace(/(?:来问|进行|来|吧|了)$/u, "");
  return /^(?:(?:这|该|上述|以上|刚才的)(?:个|份|些|组|一|两|三|几|[0-9]+)?(?:道|个)?)?(?:访谈|观察)?(?:问题清单|问题|提纲|清单|计划|关注点|题)?$/u.test(target);
}

export function studentQuestionList(message: string, observation = false) {
  const lines = message.trim().split(/\r?\n/u);
  return lines.every(line => /^\s*(?:[0-9０-９]+[、.．)）]|[-*]\s+)\s*\S.+/u.test(line) && (observation || /[？?]\s*$/u.test(line)));
}

/** Older guides could record a student's list as a goal and then repeatedly ask for confirmation.
 * Walk backwards past confirmations and next-step questions only. Any other intervening input
 * could be a correction, a rejection or a replacement; leave the proposal empty in that case. */
export function recoverInterviewOutline(record: GuideRecord, interview: AidtInterview): string | undefined {
  if (interview.kind === "observation" || interview.guideConfirmed || record.proposal || record.confirmed.interviewQuestions
    || !record.confirmed.participant || !record.confirmed.goal || record.evidenceKey || record.transcriptEvidenceKey) return;
  const turns = record.exchanges ?? [];
  for (let index = turns.length - 1; index >= 0; index--) {
    const text = turns[index]!.student.trim();
    if (studentQuestionList(text)) {
      const original = isAidtInterviewBackgroundOnly(interview.original) ? "" : interview.original.trim();
      if (text.length > 1000 || (original && original !== text) || (interview.adopted.trim() && interview.adopted.trim() !== text)) return;
      const questions = new Set(text.split(/\r?\n/u).map(line => line.trim()));
      const alternativeWasOffered = turns.slice(index).some(({ assistant }) => assistant.split(/\r?\n/u)
        .some(line => studentQuestionList(line) && !questions.has(line.trim())));
      if (alternativeWasOffered) return;
      return text;
    }
    if (!explicitlyApprovesOutline(text) && !simpleAssent.test(text)
      && !/^(?:请问)?(?:下一步(?:呢|怎么做|是什么)?|接下来(?:呢|怎么办|怎么做)|然后呢|怎么确认(?:这份)?(?:访谈)?提纲)[？?。！!]*$/u.test(text)) return;
  }
}

/** Both reads and messages follow the native interview after an edit in another tab. */
export function resumeInterviewGuide(record: GuideRecord, interview: AidtInterview): GuideRecord {
  const confirmed = { ...record.confirmed };
  for (const [id, value] of Object.entries({ participant: interview.kind === "observation" ? interview.displayName || interview.participantRole : interview.participantRole,
    goal: !interview.guideConfirmed && studentQuestionList(interview.goal) ? "" : interview.goal,
    interviewQuestions: interview.guideConfirmed ? interview.adopted : "" })) {
    if (value?.trim()) confirmed[id] = value;
    else delete confirmed[id];
  }
  if (!interview.guideConfirmed) {
    delete confirmed.observationFinding;
    delete confirmed.quote;
    delete confirmed.context;
  }
  const adoptedElsewhere = interview.guideConfirmed && interview.adopted !== record.confirmed.interviewQuestions;
  const proposal = adoptedElsewhere && record.proposal?.fieldId === fieldId ? null : record.proposal;
  return { ...record, confirmed, proposal };
}

/** Apply an explicit edit to the named section without depending on model output. */
export function explicitInterviewSectionEdit(context: Pick<GuideDialogueContext, "observation" | "message" | "proposal" | "confirmed">): GuideDialogueResult | undefined {
  const value = context.message.trim();
  const outline = context.proposal?.fieldId === fieldId ? context.proposal.value : context.confirmed.interviewQuestions;
  const sectionEdit = !context.observation && /^(?:请)?(修改|增加|追加|补充)(主要问题|扩展问题)[：:]\s*([\s\S]+)$/u.exec(value);
  if (sectionEdit && outline) {
    const [, operation, target, supplied] = sectionEdit;
    // Parse student-supplied questions as text, never as headings that can
    // replace a second section. Reject compound edits for the interpreter.
    const suppliedColumns = interviewQuestionColumns(supplied!);
    const questions = suppliedColumns[0]!.items;
    if (questions.length && !suppliedColumns[1]!.items.length && !/^\s*(?:【|\[|#{1,6}\s+)?(?:主要问题|扩展问题)(?:】|\])?(?:[：:]|\s*$)/mu.test(supplied!)) {
      const revised = interviewQuestionColumns(outline).map(({ label, items }) => {
        const edited = label === target ? (operation === "修改" ? questions : [...new Set([...items, ...questions])]) : items;
        return [label, ...edited.map((question, index) => `${index + 1}、${question}`)].join("\n");
      }).join("\n");
      if (revised.length > 1000) return { intent: "clarify", answers: [], reply: "修改后的提纲超过 1000 字，请缩短这次提交的问题，其余问题已保留。" };
      return { intent: "correct", answers: [{ fieldId, value: revised }], reply: reviewInterviewQuestions(revised) };
    }
  }
}

/** Only an unambiguous response to a displayed proposal adopts it. Ordinary questions and
 * corrections go through the dialogue interpreter, whose outline output is always provisional. */
export function explicitInterviewTurn(context: GuideDialogueContext): GuideDialogueResult | undefined {
  if (context.stageId !== 2 || !context.fields.some(field => field.id === fieldId)) return;
  const value = context.message.trim();
  const count = !context.observation && requestedInterviewGroupSize(value);
  const outline = context.proposal?.fieldId === fieldId ? context.proposal.value : context.confirmed.interviewQuestions;
  const edited = explicitInterviewSectionEdit(context);
  if (edited) return edited;
  if (count && outline) {
    const goal = context.confirmed.goal || context.interviewTopic;
    const additions = [
      [`围绕「${goal}」，您最近一次作决定时考虑了哪些因素？`, "您当时希望得到什么结果？", "您实际采取了哪些步骤？", "哪些环节最费时间？", "结果与预期有哪些差别？"],
      ["能举一个与刚才经历不同的例子吗？", "当时有哪些限制影响了您的选择？", "您怎样判断最后的做法是否合适？", "您试过哪些其他做法？", "如果再遇到类似情况，您会怎样处理？"],
    ];
    // Older replies sometimes displayed grouped questions without saving them as a proposal.
    const lastReply = context.exchanges?.at(-1)?.assistant ?? "";
    const displayed = interviewQuestionColumns(lastReply, "reply");
    const previous = !context.proposal && displayed[1]?.items.length ? displayed : [];
    const groups = interviewQuestionColumns(outline).map(({ label, items }, index) => {
      const questions = [...new Set([...items, ...previous[index]?.items ?? [], ...additions[index]!])].slice(0, count);
      return [label, ...questions.map((q, i) => `${i + 1}、${q}`)].join("\n");
    });
    const revised = groups.join("\n");
    if (goal && revised.length <= 1000) return { intent: "correct", answers: [{ fieldId, value: revised }], reply: reviewInterviewQuestions(revised) };
  }
  const confirms = explicitlyApprovesOutline(value, context.observation);
  const acceptsShownText = simpleAssent.test(value) && context.proposal && context.exchanges?.at(-1)?.assistant.includes(context.proposal.value);
  if (context.proposal?.fieldId === fieldId && (confirms || acceptsShownText)) {
    return { intent: "answer", answers: [{ fieldId, value: context.proposal.value }], reply: context.observation ? "已确认这份观察计划。" : "已保存这份访谈提纲。现在可以开始真实访谈，结束后带回记录或原话。", approveInterviewQuestions: true };
  }
  if (context.proposal?.fieldId === fieldId && simpleAssent.test(value)) {
    return { intent: "clarify", answers: [], reply: reviewInterviewQuestions(context.proposal.value, context.observation) };
  }
  if (/^(?:请)?(?:回退|回到|返回)(?:到)?(?:上一步|访谈提纲|提纲|拟题)(?:阶段)?[。！!]?$/u.test(value)) {
    const questions = context.proposal?.value || context.confirmed.interviewQuestions;
    if (questions) return { intent: "correct", answers: [{ fieldId, value: questions }], reply: reviewInterviewQuestions(questions, context.observation) };
  }
  if (!context.observation && context.currentField?.id === fieldId && !context.proposal && !context.confirmed.interviewQuestions) {
    if (requestsInterviewOutline(value)) {
      const draft = suggestInterviewQuestions(context.confirmed.goal || context.interviewTopic || "本次访谈");
      return { intent: "answer", answers: [{ fieldId, value: draft }], reply: reviewInterviewQuestions(draft) };
    }
    if (confirms && !context.suggestedValue) return { intent: "clarify", answers: [],
      reply: "你们想问受访者哪些问题？可以写下自己的问题，也可以让我帮你拟题。" };
  }
  if (context.currentField?.id === fieldId && !context.proposal && confirms) {
    const questions = context.suggestedValue || suggestInterviewQuestions(context.confirmed.goal || context.interviewTopic || "本次访谈", context.observation);
    return { intent: "answer", answers: [{ fieldId, value: questions }], reply: "请先核对清单。" };
  }
  if ((context.currentField?.id === fieldId || context.confirmed.interviewQuestions) && studentQuestionList(value, context.observation)) {
    return { intent: "answer", answers: [{ fieldId, value }], reply: context.observation ? "收到你们的观察关注点。" : "收到你们拟的问题。" };
  }
}

export function suggestInterviewQuestions(goal: string, observation = false, original = "") {
  if (observation) return `1、围绕「${goal}」记录现场人员先做什么、接着做什么。\n2、留意哪一步出现停顿、重复或求助，并记下当时的情境。`;
  const columns = interviewQuestionColumns(original);
  const topic = Array.from(goal.replace(/\s+/gu, " ").trim()).slice(0, 100).join("");
  const defaults = [
    [`关于「${topic}」，您能回忆一下最近一次遇到的具体情况吗？`, "当时您是怎样处理的？", "最后的结果怎样？"],
    ["能举个具体例子吗？", "有哪些因素影响了您的选择？", "如果再遇到类似情况，您希望哪里有所不同？"],
  ];
  return columns.map(({ label, items }, i) => {
    const overflow = i === 1 ? columns[0]!.items.slice(3) : [];
    const questions = [...new Set([...items, ...overflow, ...defaults[i]!])].slice(0, 3);
    return [label, ...questions.map((q, n) => `${n + 1}、${q}`)].join("\n");
  }).join("\n");
}

export function reviewInterviewQuestions(questions: string, observation = false) {
  if (observation) return `请核对这份观察计划：\n${questions}\n\n可以告诉我哪些关注点要改，或回复“确认观察计划”采用它。`;
  return `请核对这份访谈提纲：\n${questions}\n\n可以告诉我哪一题要改，也可以发送“修改主要问题：…”或“追加扩展问题：…”。满意后回复“确认提纲”。`;
}
