import { AIDT_BRAINSTORM_PREFIX, readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX } from "@repo/contracts/aidt-test-research";
import { AIDT_REPORT_CHAPTERS } from "@repo/contracts/aidt-workshop/report-chapters";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { readAidtProblemHandoffDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { aidtInterviewFindingReady, isAidtInterviewArchived, isAidtInterviewConfirmed, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { AIDT_PRIMARY_SURPRISE_ID, isAidtDefinitionHmwReady, isAidtDefinitionSurpriseReady, readAidtDefinition, readAidtDefinitionEvidenceRevision, readAidtDefinitionSelection } from "@repo/contracts/aidt-workshop/aidt-definition";
import { parseAidtSurpriseReflection } from "@repo/contracts/aidt-workshop/aidt-surprise-reflection";
import { readAidtIdeaDirectory, readAidtIdeaHandoff } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import { readAidtConfirmedPrototypeHandoff, readAidtPrototypeInputSelection, resolveAidtPrototypeInputIdeas } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { aidtTestGuideBasis, isAidtTestGroupConfirmed, readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { aidtGuideDisplayValue, readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import type { AidtSharedStage } from "./live-aidt-stages";
import { aidtAuthorizedDefinitionCards } from "./aidt-definition-current-evidence";
import { isAidtReflectionConfirmed } from "./aidt-verification-loop";
import { readAidtTestGroupRound } from "./aidt-test-group-round";

function lines(...values: (string | undefined)[]) {
  return [...new Set(values.map(value => value?.trim()).filter((value): value is string => !!value))];
}

// Old workshops approved a complete stage snapshot by digest. Its ordinary
// text fields are usable only while the exact saved document still verifies.
async function frozen(stage: AidtSharedStage) {
  const draft = stage.content.draft;
  if (!draft.fields.roundCompletion) return false;
  const hash = await aidtRoundDigest(aidtRoundPayload(stage.projectId, stage.stageId, draft, stage.sourceStageRevisions));
  return draft.fields.roundCompletion === aidtRoundConfirmation(stage.projectId, stage.stageId, hash, [4, 5].includes(stage.stageId));
}

type ReadRevision = (stageId: number, revision: number) => Promise<AidtSharedStage | null>;

export async function confirmedGuideReport(
  stages: Readonly<Record<number, AidtSharedStage>>, guide: Readonly<Record<string, string>>, readRevision?: ReadRevision,
) {
  function source(id: number) {
    const stage = stages[id];
    if (!stage || stage.stageId !== id || stage.projectId !== stages[6]?.projectId) throw new Error("请重新读取六步已确认的成果。");
    return stage;
  }
  async function pinned(stage: AidtSharedStage, revision: number | null) {
    if (!revision || revision === stage.revision) return stage;
    const historical = await readRevision?.(stage.stageId, revision);
    return historical?.projectId === stage.projectId && historical.stageId === stage.stageId && historical.revision === revision ? historical : null;
  }
  const one = source(1), two = source(2), three = source(3), four = source(4), five = source(5), six = source(6);
  const [old1, old2, old3, old4, old5, old6] = await Promise.all([one, two, three, four, five, six].map(frozen));
  const problem = readAidtProblemHandoffDraft(one.content.draft);
  const scope = one.content.draft.fields.problemHandoffEntity;
  const problemFields = problem && scope && await aidtProblemEntityHasConfirmation(one, scope) ? problem.fields :
    problem === undefined && old1 ? one.content.draft.fields : {};
  const research = two.content.draft;
  const interviews = readAidtInterviews(research.fields).filter(record =>
    !isAidtInterviewArchived(research.fields, record.id) && isAidtInterviewConfirmed(research.fields, record.id) &&
    aidtInterviewFindingReady(research, record, two.projectId));
  const interviewing = new Set(interviews.map(record => record.id));
  const cards = (research.discoveryCards ?? []).filter(card => interviewing.has(card.id));
  const findings = cards.map(card => {
    const synthetic = Object.hasOwn(research.fields, AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX + card.id);
    return lines(synthetic ? "合成录音软件验收，仍待真实访谈验证。" : undefined, card.headline, card.context).join(" ");
  });
  if (!Object.keys(research.fields).some(key => key.startsWith("interviewRecord:")) && old2) {
    findings.push(...lines(research.fields.interviewObject, research.fields.goal, research.fields.interpretation, research.fields.reflection));
    for (const card of research.discoveryCards ?? []) if (!isAidtInterviewArchived(research.fields, card.id)) findings.push(...lines(card.headline, card.context));
  }

  const definition = three.content.draft, records = readAidtDefinition(definition.fields);
  const selected = readAidtDefinitionSelection(definition.fields);
  const evidence = await pinned(two, readAidtDefinitionEvidenceRevision(definition.fields));
  const allowedCards = evidence === two ? cards : evidence ? aidtAuthorizedDefinitionCards(
    evidence.content.draft.discoveryCards ?? [], evidence.content.draft.fields, research.fields,
  ) : [];
  const allowed = new Set(allowedCards.map(card => card.id));
  const surprise = parseAidtSurpriseReflection(definition, allowedCards, evidence?.revision);
  const surprises = records.surprises.filter(item => item.confirmed && isAidtDefinitionSurpriseReady(item, allowed));
  const confirmedSurprises = new Set(surprises.map(item => item.id));
  if (surprise.confirmed && surprise.status === "found") confirmedSurprises.add(AIDT_PRIMARY_SURPRISE_ID);
  const hmw = records.hmws.find(item => selected?.id === item.id && isAidtDefinitionHmwReady(item, records.personas, allowed, confirmedSurprises));
  const personas = records.personas.filter(persona => hmw?.personaIds.includes(persona.id));
  const linkedSurprises = new Set([...(hmw?.surpriseIds ?? []), ...personas.flatMap(persona => persona.surpriseIds ?? [])]);
  const definitionLines = lines(hmw?.text, ...personas.map(persona => lines(persona.name, persona.situation, persona.behavior, persona.need).join(" ")),
    ...surprises.filter(item => linkedSurprises.has(item.id)).map(item => lines(item.priorBelief, item.observation).join(" ")));
  if (surprise.confirmed && surprise.status === "found") definitionLines.push(...lines(surprise.priorBelief, surprise.surprisingFinding));
  if (!records.invalid && !records.hmws.length && !records.personas.length && !records.surprises.length && old3) {
    definitionLines.push(...lines(definition.fields.hmw, definition.fields.personaBehavior, definition.fields.insight));
  }

  const prototype = readAidtConfirmedPrototypeHandoff(five.content.draft);
  const nativePrototype = Object.keys(five.content.draft.fields).some(key => key.startsWith("prototypeEntity:") || key === "prototypeHandoffEntity");
  const prototypeFields = prototype?.draft.fields ?? (!nativePrototype && old5 ? five.content.draft.fields : {});
  const prototypeLines = lines(prototype?.title !== prototype?.id ? prototype?.title : undefined, prototype ? undefined : prototypeFields.prototypeDesign,
    prototypeFields.type, prototypeFields.situation, prototypeFields.task, prototypeFields.operations, prototypeFields.verificationQuestion);
  const input = prototype && readAidtPrototypeInputSelection(prototype.draft);
  const ideas = four.content.draft;
  const ideaSource = input && await pinned(four, input.revision);
  const handoff = readAidtIdeaHandoff(ideas, four.projectId);
  const archived = input?.brainstormId && ideaSource && readAidtBrainstorm(ideaSource.content.draft.fields, input.brainstormId)?.archived;
  const chosen = input ? resolveAidtPrototypeInputIdeas(input, archived ? undefined : ideaSource ?? undefined) : handoff?.ideas ?? [];
  const ideaLines = chosen.map(idea => lines(idea.title, idea.description).join(" "));
  if (!ideaLines.length && !input && !handoff && old4 && !Object.keys(ideas.fields).some(key => key.startsWith(AIDT_BRAINSTORM_PREFIX))) {
    const active = readAidtIdeaDirectory(ideas).some(item => item.id === ideas.selectedIdeaId && !item.archived);
    const idea = active ? ideas.ideas.find(item => item.id === ideas.selectedIdeaId) : undefined;
    ideaLines.push(...lines(idea?.title, idea?.description, !ideas.ideas.length ? ideas.fields.chosenIdea : undefined));
  }

  const test = six.content.draft, testLines: string[] = [];
  for (const group of readAidtTestGroups(test.fields)) {
    if (group.archived || !isAidtTestGroupConfirmed(group)) continue;
    const material = readAidtGuideMaterials(six, 6, group.id);
    const basis = aidtTestGuideBasis(group);
    const field = basis === "field";
    const round = readAidtTestGroupRound(test, group.id);
    const roundFields = round?.fields.publicationRevision && isAidtReflectionConfirmed(round) ? round.fields : undefined;
    testLines.push(...lines(basis === "virtual" ? "虚拟访谈，仍待真人验证。" : basis === "synthetic-file-asr" ? "合成录音软件验收，仍待现场测试。" : undefined,
      group.task, field ? material.feedback : undefined, field ? group.said : undefined, field ? group.did : undefined,
      group.evidenceGap, group.reflection, roundFields?.afterTestBelief,
      roundFields?.understandingChangeStatus && aidtGuideDisplayValue("understandingChangeStatus", roundFields.understandingChangeStatus),
      roundFields?.returnStep && aidtGuideDisplayValue("returnStep", roundFields.returnStep), roundFields?.returnReason));
  }
  if (!Object.keys(test.fields).some(key => key.startsWith("testGroup:")) && old6) {
    testLines.push(...lines(test.fields.reflection, test.fields.afterTestBelief, test.fields.unresolvedQuestions, test.fields.nextAction));
  }

  const chapters = [
    lines(problemFields.rewrittenTheme || problemFields.initial, problemFields.whyWorthStudying),
    lines(guide.team), lines(problemFields.people, problemFields.scene, ...findings, ...definitionLines),
    lines(...ideaLines, ...prototypeLines, guide.implementation), lines(...testLines, guide.impact), lines(guide.reflection),
  ];
  // Render student text as paragraphs. A quoted heading, image, or HTML in a
  // workshop answer should not become a new chapter or an embedded resource.
  const paragraph = (text: string) => text.replace(/\s*\n\s*/gu, " ").replace(/[\\`*_{}\[\]<>#!|]/gu, "\\$&");
  return ["# 学生设计思维项目报告", ...AIDT_REPORT_CHAPTERS.map((name, index) => {
    const body = chapters[index]!;
    return "## " + name + "\n\n" + (body.length ? body.map(paragraph).join("\n\n") : "暂无已确认的内容。");
  })].join("\n\n");
}
