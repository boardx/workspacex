import { aidtObservationGuideField, AIDT_GUIDE_FIELDS, isAidtStoryboardType, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { aidtScamperPrompt, AIDT_SCAMPER_DIMENSIONS, readAidtBrainstorm, readAidtBrainstormSelection } from "@repo/contracts/aidt-brainstorm";
import { type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtDefinitionEntityKind } from "@repo/contracts/aidt-workshop/aidt-definition-chat";
import { AIDT_PRIMARY_SURPRISE_ID, readAidtDefinition, saveAidtDefinitionPersona, saveAidtDefinitionHmw, saveAidtDefinitionSurprise, invalidateAidtDefinitionSurpriseLinks } from "@repo/contracts/aidt-workshop/aidt-definition";
import { isAidtInterviewConfirmed, readAidtInterviews, writeAidtInterview, writeAidtInterviewFinding } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { PROBLEM_SOURCE_OPTIONS, readProblemSources } from "@repo/contracts/aidt-workshop/aidt-problem-reflection";
import { readAidtProblemEntityDraft, updateAidtProblemEntity } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { readAidtIdeaDirectory } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import { AIDT_VERIFICATION_FIELDS, isVerificationQuestionConfirmed, updateAidtVerificationField } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { applyGuideBrainstorm } from "./guide-brainstorm";
import { readAidtBrainstormSelectionForSession } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { aidtPrototypePreparationError, readAidtPrototypeEntityDraft, updateAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { aidtTestGuideBasis, readAidtTestGroups, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { aidtTestMaterialsKey, readAidtTestMaterials, hasAidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { studentQuestionList } from "./guide-interview";
import { isAidtInterviewBackgroundOnly } from "./intake";
import { interviewSyntheticAsrContext } from "./interview-skill-draft";
import type { GuideConfig } from "./guide-workflow";
import { AidtStageError } from "../../domain/aidt-stages/errors";

export const testReviewFields = ["understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"];
export const emptyGuideDraft = (): AidtUiStageDraft => ({ fields: {}, ideas: [], selectedIdeaId: "" });
export function hasNativeDirectory(stage: SharedStageValue | null) {
  return !!stage && (Object.keys(stage.content.draft.fields).some(key =>
    /^(?:problemEntity|interviewRecord|definitionPersona|definitionHmw|definitionSurprise|ideaBrainstorm|prototypeEntity|testGroup):/u.test(key)
    || key === "definitionPrimaryEntity") || (stage.stageId === 4 && stage.content.draft.ideas.length > 0));
}
export function guideConfig(stageId: AidtGuideStage, stage: SharedStageValue | null, entityId: string | undefined,
  confirmed: Record<string, string>, dialogue = false, observationGuide = false): GuideConfig {
  const draft = stage?.content.draft ?? emptyGuideDraft(), fields = draft.fields;
  let questions: GuideConfig["fields"] = AIDT_GUIDE_FIELDS[stageId];
  const kind = entityId ? aidtDefinitionEntityKind(draft, entityId) : null;
  const session = entityId ? readAidtBrainstorm(fields, entityId) : null;
  const interview = readAidtInterviews(fields).find(item => item.id === entityId);
  const synthetic = interview && stage && interviewSyntheticAsrContext(fields, interview.id, stage.projectId);
  const group = readAidtTestGroups(fields).find(item => item.id === entityId);
  const testMaterials = group && readAidtTestMaterials(draft, group);
  const testMaterialsMatch = !!group && hasAidtTestMaterials(draft, group, confirmed.testGoal ?? "")
    && (!confirmed.testTask || confirmed.testTask === testMaterials?.task)
    && (!confirmed.testQuestions || confirmed.testQuestions === testMaterials?.questions)
    && (!confirmed.testObservation || confirmed.testObservation === testMaterials?.observation);
  if (stageId === 6) {
    if (group && hasAidtTestMaterials(draft, group, confirmed.testGoal ?? group.task)) {
      questions = questions.filter(f => !["testTask", "testQuestions", "testObservation"].includes(f.id) || confirmed[f.id]);
    }
    questions = questions.filter(f => !testReviewFields.includes(f.id) || (dialogue &&
      (f.id !== "afterTestBelief" || confirmed.understandingChangeStatus !== "insufficient")));
    const basis = aidtTestGuideBasis(group);
    questions = questions.filter(f => f.id !== (basis === "field" ? "evidenceGap" : "feedback")).map(f => {
      if (f.id === "understandingChangeStatus" && basis !== "field" && f.choices) return { ...f,
        prompt: "这次还缺真实用户证据。你们能判断对用户的认识是否改变了吗？",
        choices: { insufficient: f.choices.insufficient! } };
      if (f.id === "evidenceGap" && basis === "virtual") return {...f,prompt:"虚拟用户研究留下了哪些需要真人验证的问题？请记录证据缺口。"};
      if (f.id === "evidenceGap" && basis === "synthetic-file-asr") return {...f,prompt:"合成录音测试了转写流程。哪些用户行为或需求仍缺少真实测试？"};
      if (f.id === "improvement" && basis !== "field") return {...f,prompt:"为了补上这项证据缺口，你们最先准备改进或验证什么？"};
      return f;
    });
  }
  if (stageId === 2) {
    const observation = interview?.kind === "observation";
    const legacyFinding = observation && isAidtInterviewConfirmed(fields, interview.id) && !observationGuide;
    questions = questions.filter(f => {
      if (f.id === "interviewQuestions") return interview && !synthetic && (!interview.guideConfirmed || confirmed.interviewQuestions);
      if (f.id === "observationFinding") return !!interview && !synthetic && !legacyFinding && (observation || dialogue);
      if (f.id === "quote") return !observation && !synthetic;
      if (f.id === "context") return !synthetic && !legacyFinding;
      return true;
    });
    if (observation) questions = questions.map(aidtObservationGuideField);
    else if (interview && dialogue) {
      const finding = questions.find(field => field.id === "observationFinding");
      if (finding) questions = [...questions.filter(field => field.id !== finding.id), {
        ...finding, prompt: "结合刚才的原话和情境，你自己注意到了什么？",
      }];
    }
  }
  if (stageId === 3) {
    const persona = kind === "persona" && readAidtDefinition(fields).personas.find(item => item.id === entityId);
    // Preexisting native personas already carry a student-authored behavior.
    const behavior = persona && (!persona.behavior.trim() || confirmed.personaBehavior) ? ["personaBehavior"] : [];
    const primary = entityId === AIDT_PRIMARY_SURPRISE_ID;
    const nativeStatus = fields.surpriseStatus;
    const status = primary && (confirmed.surpriseStatus || nativeStatus);
    const askStatus = primary && Boolean(dialogue || confirmed.surpriseStatus || (!nativeStatus && !confirmed.observation));
    const surpriseFields = status === "none" ? [] : ["priorBelief", "observation"];
    if (askStatus) surpriseFields.push("surpriseStatus");
    const ids = kind === "surprise" ? surpriseFields
      : kind === "hmw" ? ["targetUser", "scene", "obstacle", "outcome", "hmwText"]
      : kind === "persona" ? ["personaName", "personaNeed", ...behavior, "personaFocus", "targetUser", "scene", "obstacle", "outcome"]
      : ["personaName", "personaNeed", "personaFocus", "targetUser", "scene", "obstacle", "outcome", "hmwText"];
    questions = questions.filter(f => ids.includes(f.id));
  }
  if (stageId === 4 && entityId && !session) questions = questions.filter(f => ["usage", "verificationGoal"].includes(f.id));
  if (stageId === 4 && session && !session.guided) questions = questions.filter(f => ["sketchIdea", "selectedIdea", "usage", "verificationGoal"].includes(f.id));
  if (stageId === 5 && entityId) {
    const prototype = readAidtPrototypeEntityDraft(draft, entityId);
    if (prototype) {
      const signed = isVerificationQuestionConfirmed(prototype);
      const ready = aidtPrototypePreparationError(prototype) === null;
      questions = questions.filter(f => confirmed[f.id] || !prototype.fields[f.id]?.trim()
        || !(AIDT_VERIFICATION_FIELDS.some(field => field === f.id) ? signed : f.id === "task" && ready));
    }
  }
  if (stageId === 5 && !isAidtStoryboardType(confirmed.prototypeType)) questions = questions.filter(f => f.id !== "storyboard");
  if (stageId === 4 && session?.guided) {
    const guided = session.guided;
    const active = new Set(readAidtIdeaDirectory(draft).filter(idea => !idea.archived).map(idea => idea.id));
    const candidates = draft.ideas.filter(idea => session.candidates.includes(idea.id) && active.has(idea.id));
    const variants = new Set(guided.variants.map(variant => variant.ideaId));
    const sketches = candidates.filter(idea => !variants.has(idea.id));
    const seed = sketches.find(idea => idea.id === guided.seedIdeaId);
    const titles = sketches.map(idea => idea.title);
    questions = questions.map(f => f.id === "seedIdea" && titles.length ? { ...f, prompt: "请从已分享点子中选一个改造起点：" + titles.join("、") }
      : f.id === "dimension" ? { ...f, prompt: "选择一个 SCAMPER 维度：" + Object.values(AIDT_SCAMPER_DIMENSIONS).map(d => d.label).join("、") }
      : f.id === "scamperIdea" && guided.dimension ? { ...f, prompt: aidtScamperPrompt(guided.dimension, seed?.title) } : f);
    const selected = readAidtBrainstormSelectionForSession(draft, session.id)?.selectedIds ?? [];
    const titleChoices = (ideas: typeof candidates) => Object.fromEntries(ideas.map(idea => [idea.title, idea.title]));
    questions = questions.map(f => {
      if (f.id === "seedIdea") return { ...f, choices: titleChoices(sketches) };
      if (f.id === "sketchIdea" && guided.phase !== "sharing") return { ...f, choices: titleChoices(sketches) };
      if (f.id === "scamperIdea" && guided.phase !== "scamper") return { ...f, choices: titleChoices(candidates.filter(idea => variants.has(idea.id))) };
      if (f.id === "selectedIdea" && selected.length) return { ...f, choices: titleChoices(candidates.filter(idea => selected.includes(idea.id))) };
      if (f.id === "dimension") return { ...f, choices: Object.fromEntries(Object.entries(AIDT_SCAMPER_DIMENSIONS)
        .filter(([key]) => guided.phase !== "selecting" || key === guided.dimension).map(([key, value]) => [key, value.label])) };
      return f;
    });
  }
  const optionalFields = stageId === 2 && interview && !synthetic && interview.kind !== "observation"
    ? (studentQuestionList(interview.goal) ? ["participant"] : ["participant", "goal"]) : undefined;
  if (optionalFields) questions = [
    ...questions.filter(field => !optionalFields.includes(field.id)),
    ...questions.filter(field => optionalFields.includes(field.id)),
  ];
  return { fields: questions, optionalFields, waiting(field) {
    if (interview && ["quote", "context", "observationFinding"].includes(field.id)) {
      if (!interview.guideConfirmed && interview.kind === "observation") return "请核对本轮关注点，回复“确认观察计划”。";
      if (!interview.guideConfirmed) return "请把本轮想问的问题发在这里，核对后回复“确认提纲”。";
      if (!interview.consent?.notes && interview.kind === "observation") return "请记录现场文字笔记的实际共享授权，随后提供观察原件、标明位置并核对摘录。";
      if (!interview.consent?.notes) return "请先询问受访者是否同意做笔记，并在这里记录对方的选择。获得许可后，上传访谈材料。录音转写完成后即可整理发现卡。";
    }
    if (group && stageId === 6 && ["feedback", "evidenceGap", "improvement"].includes(field.id) && !testMaterialsMatch) {
      return ["testTask", "testQuestions", "testObservation"].every(id => confirmed[id])
        ? "请核对本轮测试目标、任务、问题清单和观察计划，在输入框回复「确认测试材料」。确认后再记录实际反馈；尚未测试可以如实说明证据缺口。"
        : "请先在对话中补齐本轮测试任务、问题清单和观察计划，再明确确认测试材料。";
    }
    if (stageId === 4 && session?.guided && field.id === "selectedIdea" && !readAidtBrainstormSelectionForSession(draft, session.id)) {
      return "请打开「工具与历史对话」中的本轮小组活动，完成改造后点击「结束改造，进入筛选」，比较方案并记录小组的投票选择，再回来核对入选方案。";
    }
    if (stageId === 4 && session?.guided && field.id === "sketchIdea" && session.guided.phase === "sketching") {
      return "请打开「工具与历史对话」中的本轮 Crazy 8s 活动，完成计时速写后点击「进入分享」，再回来介绍一个点子。";
    }
    return null;
  } };
}

export function applyGuideField(stageId: AidtGuideStage, draft: AidtUiStageDraft, id: string | undefined,
  field: string, value: string, sources: Record<number, SharedStageValue>, originalQuestions?: string): AidtUiStageDraft {
  const change = (old: AidtUiStageDraft, key: string, resets: string[] = []) => ({ ...old, fields: { ...old.fields, [key]: value,
    ...Object.fromEntries(resets.map(reset => [reset, ""])) } });
  if (stageId === 7) return draft;
  if (stageId === 1) {
    let answer = value;
    if (field === "problemSources") {
      const labels = value.split(/[、,，;；／/\n]+/u).map(s => s.trim()).filter(Boolean);
      const sources = labels.map(label => PROBLEM_SOURCE_OPTIONS.find(o => label === o.label || label === o.value)?.value);
      if (!sources.length || sources.some(source => !source)) throw new AidtStageError("AIDT_STAGE_INVALID");
      answer = JSON.stringify([...new Set(sources)]);
    }
    const apply = (old: AidtUiStageDraft) => {
      if (field === "whyWorthStudying" || field === "sourceUncertainty") return change(old, field);
      const changedProblem = field === "initial" && old.fields.initial && old.fields.initial !== answer;
      return { ...old, fields: { ...old.fields, [field]: answer, problemReflectionConfirmed: "", roundCompletion: "",
        ...(changedProblem && { rewrittenTheme: "", problemDirectionId: "" }) } };
    };
    return id ? updateAidtProblemEntity(draft, id, apply) : apply(draft);
  }
  if (!id) {
    const legacy: Record<string, string> = { participant: "participant", goal: "goal", quote: "quote", context: "context",
      personaName: "personaName", personaNeed: "personaNeed", scene: "scene", hmwText: "hmw",
      usage: "usage", verificationGoal: "verificationGoal", purpose: "situation", visualBrief: "requirements",
      prototypeType: "type", testGoal: "questions", feedback: "inference", improvement: "reflection" };
    return legacy[field] ? change(draft, legacy[field], ["roundCompletion"]) : draft;
  }
  if (stageId === 2) {
    const interview = readAidtInterviews(draft.fields).find(item => item.id === id);
    if (!interview) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
    if (field === "participant" || field === "goal") return writeAidtInterview(draft, { ...interview,
      [field === "participant" ? interview.kind === "observation" ? "displayName" : "participantRole" : "goal"]: value, guideConfirmed: false });
    if (field === "interviewQuestions") {
      const original = interview.original.trim() && !isAidtInterviewBackgroundOnly(interview.original) ? interview.original : originalQuestions ?? value;
      const saved = writeAidtInterview(draft, { ...interview, original, adopted: value, guideConfirmed: true });
      if (!readAidtInterviews(saved.fields).some(item => item.id === id && item.guideConfirmed && item.adopted === value)) {
        throw new AidtStageError("AIDT_STAGE_INVALID");
      }
      return saved;
    }
    if (!interview.guideConfirmed || !interview.consent?.notes) throw new AidtStageError("AIDT_STAGE_INVALID");
    if (field === "observationFinding") {
      return writeAidtInterviewFinding(draft, interview, { headline: value, headlineKind: "student-summary" });
    }
    return writeAidtInterviewFinding(draft, interview, { [field]: value });
  }
  if (stageId === 3) {
    const records = readAidtDefinition(draft.fields), revision = sources[2]?.revision ?? null;
    const hmw = records.hmws.find(item => item.id === id);
    if (hmw) return saveAidtDefinitionHmw(draft, { ...hmw, ...(field === "hmwText" && { text: value }), confirmed: false }, revision);
    const persona = records.personas.find(item => item.id === id);
    const target: Record<string,string> = { personaName: "name", personaNeed: "need", personaBehavior: "behavior", scene: "situation", obstacle: "limits" };
    if (persona) return saveAidtDefinitionPersona(draft, { ...persona, ...(target[field] && { [target[field]]: value }), confirmed: false }, revision);
    const surprise = records.surprises.find(item => item.id === id);
    if (surprise) return saveAidtDefinitionSurprise(draft, { ...surprise, [field]: value, confirmed: false }, revision);
    if (id === AIDT_PRIMARY_SURPRISE_ID) return invalidateAidtDefinitionSurpriseLinks(
      change(draft, field === "observation" ? "surprisingFinding" : field, ["surpriseConfirmed"]), id);
  }
  if (stageId === 4) return applyGuideBrainstorm(draft, id, field, value);
  if (stageId === 5) {
    const verificationField = AIDT_VERIFICATION_FIELDS.find(candidate => candidate === field);
    if (verificationField) return updateAidtPrototypeEntityDraft(draft, id,
      old => updateAidtVerificationField(old, verificationField, value));
    const keys: Record<string, string> = { purpose: "situation", visualBrief: "requirements", prototypeType: "type", task: "task" };
    const native = keys[field];
    return updateAidtPrototypeEntityDraft(draft, id, old => native ? change(old, native,
      ["aidtPrototypeConfirmedHandoff", "prototypeTextConfirmation"]) : { ...old, fields: { ...old.fields, aidtPrototypeConfirmedHandoff: "", prototypeTextConfirmation: "" } });
  }
  if (stageId === 6) {
    const group = readAidtTestGroups(draft.fields).find(item => item.id === id);
    if (!group) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
    if (["testGoal", "testTask", "testQuestions", "testObservation"].includes(field)) {
      const materials = readAidtTestMaterials(draft, group);
      const previous = field === "testGoal" ? group.task : field === "testTask" ? materials?.task
        : field === "testQuestions" ? materials?.questions : materials?.observation;
      if (previous === value) return draft;
      const next = updateAidtTestGroup(draft, { ...group, ...(field === "testGoal" && { task: value }), confirmedFromMessageId: undefined });
      const fields = { ...next.fields };
      delete fields[aidtTestMaterialsKey(id)];
      return { ...next, fields };
    }
    // Feedback can contain quoted research. Keep its body in the source-gated
    // worksheet projection; the ordinary interpretation field also feeds general exports.
    if (testReviewFields.includes(field)) return updateAidtTestGroup(draft, { ...group, confirmedFromMessageId: undefined });
    if (field === "evidenceGap") {
      return updateAidtTestGroup(draft,{...group,evidenceGap:value,understandingChange:"insufficient",confirmedFromMessageId:undefined});
    }
    if (field === "feedback") {
      const revised = { ...group };
      delete revised.confirmedFromMessageId;
      const next = updateAidtTestGroup(draft, revised);
      return { ...next, fields: { ...next.fields, reflectionConfirmed: "" } };
    }
    return updateAidtTestGroup(draft, { ...group, [field === "testGoal" ? "task" : "decisionReason"]: value });
  }
  return draft;
}

/** Existing native input is an editable starting point. Review always uses an explicitly proposed value. */
export function guideSuggestion(stage: SharedStageValue | null, stageId: AidtGuideStage, entityId: string | undefined, field: string) {
  const draft = stage?.content.draft;
  if (!draft) return;
  if (stageId === 1) {
    const raw = entityId ? readAidtProblemEntityDraft(draft, entityId).fields[field] : draft.fields[field];
    if (field !== "problemSources") return raw;
    const sources = readProblemSources(raw).selected;
    return PROBLEM_SOURCE_OPTIONS.filter(option => sources.includes(option.value)).map(option => option.label).join("、");
  }
  if (!entityId) return draft.fields[field];
  const fields = draft.fields;
  switch (stageId) {
    case 2: {
      const interview = readAidtInterviews(fields).find(item => item.id === entityId);
      if (field === "participant") return interview?.kind === "observation" ? interview.displayName : interview?.participantRole;
      if (field === "goal" && interview) return studentQuestionList(interview.goal) ? undefined : interview.goal;
      if (field === "interviewQuestions") return interview?.adopted || interview?.original;
      if (!interview?.guideConfirmed || !interview.consent?.notes) return;
      const card = draft.discoveryCards?.find(c => c.id === entityId);
      return field === "observationFinding" ? card?.headline : field === "quote" ? card?.quote : card?.context;
    }
    case 3: {
      const { personas, hmws } = readAidtDefinition(fields), persona = personas.find(p => p.id === entityId);
      const hmw = hmws.find(item => item.id === entityId && !item.archived);
      // Offer existing student-authored material only; accepting it remains an explicit dialogue turn.
      if (hmw?.personaIds.length === 1) {
        const linked = personas.find(item => item.id === hmw.personaIds[0] && item.confirmed && !item.archived);
        if (linked) {
          if (field === "targetUser") return linked.name;
          if (field === "scene") return linked.situation;
          if (field === "obstacle") return linked.limits;
          if (field === "outcome") return linked.need;
        }
      }
      if (field === "hmwText") return hmws.find(h => h.id === entityId)?.text;
      if (field === "personaName") return persona?.name;
      if (field === "personaNeed") return persona?.need;
      if (field === "personaBehavior") return persona?.behavior;
      if (field === "scene") return persona?.situation;
      if (field === "obstacle") return persona?.limits;
      return;
    }
    case 4: {
      const session = readAidtBrainstorm(fields, entityId), guided = session?.guided;
      if (field === "dimension" && guided?.dimension) return AIDT_SCAMPER_DIMENSIONS[guided.dimension].label;
      const ideaId = field === "usage" ? entityId : field === "seedIdea" ? guided?.seedIdeaId
        : field === "selectedIdea" ? readAidtBrainstormSelection(draft)?.selectedIds[0]
        : field === "scamperIdea" ? guided?.variants.at(-1)?.ideaId : field === "sketchIdea" ? session?.candidates[0] : undefined;
      const idea = draft.ideas.find(i => i.id === ideaId && (!session || session.candidates.includes(i.id)));
      return field === "usage" ? idea?.description : idea?.title;
    }
    case 5: {
      const prototype = readAidtPrototypeEntityDraft(draft, entityId)?.fields;
      return field === "purpose" ? prototype?.situation : field === "visualBrief" ? prototype?.requirements
        : field === "prototypeType" ? prototype?.type : AIDT_VERIFICATION_FIELDS.some(candidate => candidate === field) || field === "task" ? prototype?.[field] : undefined;
    }
    case 6: {
      const group = readAidtTestGroups(fields).find(g => g.id === entityId);
      const material = group && readAidtTestMaterials(draft, group);
      if (field === "testTask") return material?.task;
      if (field === "testQuestions") return material?.questions;
      if (field === "testObservation") return material?.observation;
      return field === "evidenceGap" ? group?.evidenceGap : field === "testGoal" ? group?.task : field === "feedback" ? group?.interpretation : field === "improvement" ? group?.decisionReason : undefined;
    }
  }
}
