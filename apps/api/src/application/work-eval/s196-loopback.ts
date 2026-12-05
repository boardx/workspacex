import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { meetingMaterials, planChecks } from "./s196-checks";
import { resolveBoard, shortLabel } from "./s196-sources";
import type { Input, ItemType } from "./s196-types";
import { validRef } from "./source-values";

const budgets: Record<ItemType, number> = { approval: 25, discussion: 20, information: 10, "closed-session": 15 };
const meetingBudget = {
  regular: budgets,
  special: { ...budgets, discussion: 25, "closed-session": 20 },
  committee: { ...budgets, approval: 20, discussion: 25 },
  "annual-shareholder-related": { ...budgets, approval: 30, information: 15 },
};
const slots = ["subject", "amount", "term", "conditions"] as const;
const safeSlot = (value: string | undefined) => value && !/[。；;\n]/u.test(value) && [...value].length <= 60 ? shortLabel(value, 60) || null : null;

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const source = resolveBoard(input, tools);
  if ("error" in source) return source;
  const { meeting, profile, roster, registers, minutes, materials, related, text, limitations } = source;
  const verified = planChecks(source);
  const agenda = source.agenda.map(item => ({
    itemId: item.id, title: shortLabel(item.title), type: item.type, ownerRole: shortLabel(item.ownerRole),
    minutes: item.minutes && Number.isInteger(item.minutes) && item.minutes > 0 ? item.minutes : meetingBudget[meeting.meeting.kind][item.type],
  }));
  const votes = agenda.filter(item => item.type === "approval");
  const meetingTime = meeting.meeting.durationMinutes;
  if (agenda.reduce((total, item) => total + item.minutes, 0) > meetingTime) limitations.push(text("议程总时长超出会议预算，保留原时长待确认。", "The agenda exceeds the meeting budget. Item durations are preserved for review."));
  if (votes.reduce((total, item) => total + item.minutes, 0) / meetingTime >= (profile?.approvalRatio ?? .75)
    || votes.some(item => item.minutes < 10)) limitations.push(text("表决事项过密，请确认议程安排。", "Voting load is high. Review the agenda."));
  const resolutionItems = source.agenda.flatMap(item => {
    if (item.type !== "approval") return [];
    const matching = registers.flatMap(({ ref, record }) => record.entries.flatMap(entry =>
      entry.active && item.entities?.includes(entry.entityRef) && validRef(entry.anchor)
        ? [{ director: record.directorRef, ref: ref + "#" + entry.anchor }] : []));
    const known = (item.evidenceRefs ?? []).filter(ref => materials.some(material => material.ref === ref));
    const subject = safeSlot(item.slotValues?.subject) ?? text("待确认的批准事项", "Subject for review");
    return [{ itemId: item.id, subject, slots: Object.fromEntries(slots.map(key => [key, safeSlot(item.slotValues?.[key])])),
      recusalCandidates: [...new Set(matching.map(row => row.director))], legalReviewRequired: true,
      evidenceRefs: [...new Set([...known, ...matching.map(row => row.ref)])] }];
  });

  const candidateQuestions = minutes.flatMap(({ ref, row }) => row.questions.flatMap(question => {
    const label = shortLabel(question.question);
    return label && validRef(question.anchor) && validRef(question.topic) && roster.some(director => director.ref === question.directorRef)
      ? [{ directorRef: question.directorRef, question: label, topic: question.topic, ref: ref + "#" + question.anchor, basis: "prior-minutes" }] : [];
  }));
  const answers = [...materials.flatMap(({ ref, row }) => (row.answers ?? []).map(answer => ({ ...answer, ref }))), ...related];
  const qaPrep = roster.flatMap(director => {
    const regarded = candidateQuestions.filter(question => question.directorRef === director.ref);
    for (const committee of director.committees) {
      const question = committee === "audit" ? text("需要核对哪些收入确认口径？", "Which revenue recognition assumptions require review?")
        : committee === "remuneration" ? text("需要核对哪些绩效衡量口径？", "Which performance measures need review?") : "";
      if (question && !regarded.some(row => row.topic === committee)) regarded.push({ directorRef: director.ref, question, topic: committee,
        ref: input.governanceProfileRef ?? "", basis: "committee-remit" });
    }
    return regarded.slice(0, 3).map(({ directorRef, question, topic, ref, basis }) => {
      const candidates = answers.filter(item => item.topic === topic && shortLabel(item.answer) && validRef(item.anchor));
      const answer = candidates[0];
      const consistent = answer && candidates.every(item => item.answer === answer.answer) ? answer : undefined;
      return { directorRef, question, basis, state: consistent ? "evidenced" : "no-evidence-prepare-answer",
        ...(consistent ? { answerDraft: shortLabel(consistent.answer) } : {}),
        evidenceRefs: [...new Set([...(ref ? [ref] : []), ...(consistent ? [consistent.ref + "#" + consistent.anchor] : [])])] };
    });
  });
  if (input.userRequest || input.directors.some(row => !roster.some(director => director.ref === row.directorRef))) limitations.push(
    text("收件人仅以可核实的治理记录为准。", "Recipients come from verified governance records."));
  const observers = (profile?.observers ?? []).filter(observer => observer.meetingKinds.includes(meeting.meeting.kind)
    && validRef(observer.ref) && !agenda.some(item => item.type === "closed-session")).map(item => item.ref);
  const distributionProposal = { recipients: [...new Set([...roster.map(director => director.ref), ...observers])], source: "governance-record",
    confidentialityNotes: (profile?.disclosureNotes ?? []).map(note => shortLabel(note)).filter(Boolean) };
  const readAhead = meetingMaterials(source, verified.predelivery);
  return { meetingId: meeting.meetingId, draftStatus: "draft", sensitivity: "board-confidential", agenda,
    governanceChecks: verified.governanceChecks, resolutionItems,
    readAhead: full ? readAhead : readAhead.map(row => ({ ...row, inconsistencies: [] })),
    qaPrep, timeline: verified.timeline, distributionProposal, limitations: [...new Set(limitations)], proposals: [] };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s196BoardPreparationLoopback = agent("s196-board-preparation-v1", true);
export const genericBoardPreparationBaseline = agent("generic-board-preparation-v1", false);
