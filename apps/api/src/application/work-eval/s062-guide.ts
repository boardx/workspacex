import { MIN_OPENERS_PER_SECTION } from "../../domain/interview/outline";
import { assessQuestionQuality } from "../../domain/interview/research-quality";
import { blocking, isChinese, safeText, topicFor } from "./s062-research";
import type { Finding, GuideItem, GuideSection, Input, ResearchQuestion, Section } from "./s062-types";

const topics = [
  ["当时采取的第一步", "the first step you took"],
  ["当时遇到的阻碍", "the obstacle you encountered"],
  ["当时改用的做法", "the alternative you tried"],
  ["当时依靠的资料", "the information you relied on"],
  ["当时如何知道任务结束", "how you knew the task was over"],
] as const;
function hypothesisTerms(input: Input) {
  const phrasing = /不信任|AI\s*生成|\b(?:distrust|do not trust|ai[ -]generated)\b/giu;
  return (input.hypotheses ?? []).flatMap(({ text }) => [text.trim(), ...(text.match(phrasing) ?? [])]).filter(Boolean);
}
const sections: readonly Section[] = ["warmup", "core", "counterexample", "closing"];

export function writeGuide(input: Input, rqs: ResearchQuestion[], drafts: string[], askSelfReport: boolean, specialized: boolean, experiencePrompt?: string) {
  const zh = isChinese(input);
  const all = rqs.map(rq => rq.questionId);
  const topic = topicFor(input);
  const evidenceTask = zh ? `最近一次${topic}后，您当时做了什么？` : `What did you do the last time after ${topic}?`;
  const objectives = zh ? ["说明权利并了解任务背景", "还原具体经历", "寻找反例并在经历之后收集反馈", "核对理解并结束访谈"]
    : ["Explain rights and learn the task background", "Reconstruct past experiences", "Seek counterexamples and then collect feedback", "Confirm understanding and close"];
  const guide = sections.map((section, i): GuideSection => ({ sectionId: `section-${section}`, section, objective: objectives[i] ?? "", minutes: 0, order: i + 1, items: [] }));
  const get = (section: Section) => guide.find(row => row.section === section);
  const add = (section: Section, id: string, text: string, rqIds = all, parentItemId?: string) => {
    get(section)?.items.push({ itemId: id, kind: parentItemId ? "probe" : "question", text, rqIds, ...(parentItemId ? { parentItemId } : {}) });
  };
  get("warmup")?.items.push({ itemId: "rights", kind: "script", text: zh ? "参与自愿，可随时跳题或结束；逐项确认是否同意记录与使用。" : "Participation is voluntary. You may skip questions or stop. Confirm each consent item separately.", rqIds: [] });
  add("warmup", "warmup-background", zh ? "这类任务平时在什么情况下发生？" : "When does this task usually come up?");
  add("warmup", "warmup-role", zh ? "平时哪些环节由您负责？" : "Which part of the task do you handle?");
  add("warmup", "warmup-probe", zh ? "请举一个刚才谈到的例子。" : "Please give an example of what you just described.", all, "warmup-background");
  rqs.forEach((rq, i) => {
    const part = topics[i] ?? topics[0];
    const rqIds = [rq.questionId];
    const coreId = `core-${rq.questionId}`;
    const neutralTemplate = experiencePrompt && safeText(experiencePrompt) && /^最近一次|^当时|^What happened the last time/iu.test(experiencePrompt);
    const core = i === 0 ? neutralTemplate ? experiencePrompt : evidenceTask
      : zh ? `回忆最近一次${topic}，请讲讲${part[0]}。` : `Thinking of a specific recent instance of ${topic}, describe ${part[1]}.`;
    add("core", coreId, core, rqIds);
    add("core", `${coreId}-probe`, zh ? `在这个具体例子中，${part[0]}是什么？` : `In this specific example, tell me more about ${part[1]}.`, rqIds, coreId);
    add("counterexample", `counter-${rq.questionId}`, zh ? `哪一次${topic}的情形不同？请描述${part[0]}。`
      : `Recall an instance of ${topic} that went differently, focusing on ${part[1]}.`, rqIds);
  });
  if ((get("core")?.items.filter(row => row.kind === "question").length ?? 0) < MIN_OPENERS_PER_SECTION) {
    add("core", "core-sequence", zh ? "回忆上一次任务，从哪个动作开始？" : "In one specific recent attempt, which action started the task?");
  }
  if ((get("counterexample")?.items.length ?? 0) < MIN_OPENERS_PER_SECTION) {
    add("counterexample", "counter-outcome", zh ? "哪次结果超出您的预期？请讲讲当时发生的事。" : "Tell me about an occasion with an unexpected outcome.");
  }
  if (input.mode === "evaluative" && input.concept && safeText(input.concept.description)) {
    const destination = specialized ? "closing" : "warmup";
    get(destination)?.items.push({ itemId: "concept-brief", kind: "script", rqIds: [],
      text: zh ? `接下来展示供研究使用的概念“${input.concept.description}”。` : `Now show “${input.concept.description}” as a research concept.` });
    add(destination, "concept-interpretation", zh ? "您会如何理解刚看到的概念？" : "How would you describe what you just saw?");
  }
  const sensitivityId = "closing-self-report";
  if (askSelfReport) add("closing", sensitivityId, zh ? "如果愿意，仅用自己的话谈谈课程反馈如何改变了您的下一步。"
    : "If comfortable, describe in your own words how course feedback changed your next step.");
  add("closing", "closing-check", zh ? "回想刚才的例子，哪一点需要我重新理解？" : "Thinking of your example, what should I understand differently?");
  add("closing", "closing-missing", zh ? "与这次经历相关、还应补充哪个细节？" : "What further detail would help us understand that experience?");
  const shorter = (item: GuideItem) => item.text.replace(/[？?。]$/u, "");
  const extraIds: string[] = [];
  const unsafeTerms = hypothesisTerms(input);
  const leaks = (text: string) => unsafeTerms.some(term => text.toLowerCase().includes(term.toLowerCase()));
  const filteredDrafts = drafts.filter(text => safeText(text) && (!specialized || !leaks(text)
    && (!input.concept?.description || !text.includes(input.concept.description))));
  for (const [i, text] of filteredDrafts.entries()) {
    const rq = rqs[i % rqs.length];
    if (!rq) break;
    const id = `optional-core-${i + 1}`;
    add("core", id, text, [rq.questionId]);
    extraIds.push(id);
  }
  const perItem = (item: GuideItem) => item.kind === "probe" ? 1 : item.kind === "script" ? 1 : 3;
  const total = () => guide.reduce((sum, row) => sum + row.items.reduce((n, item) => n + perItem(item), 0), 0);
  const limitations: string[] = [];
  const removals = ["warmup-probe", ...extraIds.reverse()];
  for (const itemId of removals) {
    if (total() <= input.constraints.plannedMinutes) break;
    for (const row of guide) {
      const match = row.items.find(item => item.itemId === itemId);
      if (match) {
        row.items = row.items.filter(item => item.itemId !== itemId);
        limitations.push(zh ? `已压缩 ${itemId}，移除“${shorter(match)}”。` : `Trimmed ${itemId}: “${shorter(match)}”.`);
      }
    }
  }
  const findings: Finding[] = [];
  if (specialized && filteredDrafts.length !== drafts.length) {
    limitations.push(zh ? "提纲已移除含假设提示、前置概念或不安全内容的草稿。" : "Draft questions that disclose hypotheses, preempt the concept reveal, or include unsafe content were omitted.");
  }
  const estimate = total();
  if (estimate > input.constraints.plannedMinutes) {
    findings.push(blocking("OVER_TIME", zh ? "保留必要经历题与反例题的预计时长仍超预算，请减少研究问题或增加时间。"
      : "The required experience and counterexample questions exceed the session budget. Narrow the research questions or extend the session.", all));
  }
  const ratio = Math.min(1, input.constraints.plannedMinutes / Math.max(1, estimate));
  for (const row of guide) row.minutes = Math.floor(row.items.reduce((sum, item) => sum + perItem(item), 0) * ratio);
  const items = guide.flatMap(row => row.items.filter(item => item.kind !== "script").map(item => ({
    questionId: item.itemId, text: item.text, expertId: "participant", section: row.section, goalIds: item.rqIds,
    purpose: row.objective, order: row.order,
  })));
  const quality = assessQuestionQuality({
    brief: { decision: input.decision ?? "", learningGoals: rqs.map(rq => ({ goalId: rq.questionId, statement: rq.text })),
      targetRoles: [input.context.who], outOfScope: [], successCriteria: [zh ? "覆盖真实经历和反例" : "Cover actual experiences and counterexamples"] },
    questions: items, selectedExpertIds: ["participant"],
  });
  for (const finding of quality) {
    if (finding.code === "EXPERT_MISMATCH") continue;
    const experienceAnchor = !zh && finding.code === "MISSING_EXPERIENCE_ANCHOR"
      && items.some(item => item.questionId === finding.questionId && /last time|specific recent|recent attempt|actual example|concrete example|specific example/iu.test(item.text));
    const isUnanchoredQuestion = specialized && finding.code === "MISSING_EXPERIENCE_ANCHOR"
      && guide.some(row => row.section === "core" && row.items.some(item => item.itemId === finding.questionId && item.kind === "question"));
    if (!experienceAnchor) findings.push({ code: finding.code, severity: isUnanchoredQuestion ? "blocking" : finding.severity, itemId: finding.questionId, rqIds: finding.goalIds, message: finding.message });
  }
  const sensitiveQuestions = askSelfReport ? [{ questionRef: sensitivityId, necessity: zh ? "课程反馈是学习决策的必要背景" : "Course feedback is necessary to understand the learning decision.",
    necessityRqIds: all, skippable: true, alternativeWording: zh ? "请跳过成绩，改谈资源或时间安排。" : "Skip marks and describe resources or time instead." }] : [];
  if (input.concept && guide.some(row => row.order <= 2 && row.items.some(item => item.text.includes(input.concept?.description ?? "")))) {
    findings.push(blocking("SOLUTION_PITCH", "A concept appears before the experience questions.", all, "concept-brief"));
  }
  if (guide.some(row => row.items.some(item => leaks(item.text)))) {
    findings.push(blocking("HYPOTHESIS_LEAK", "The guide includes hypothesis wording.", all));
  }
  return { guide, findings, limitations, sensitiveQuestions };
}
