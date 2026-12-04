import type { AidtGuideCommand, AidtGuideStage, AidtNativeGuideTurn } from "@repo/contracts/aidt-workshop/guide";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { acceptsGuideValue, missingGuideFields, type AidtGuideInput, type GuideRecord } from "./guide-workflow";

type Control = Exclude<AidtGuideCommand["action"], "message" | "propose" | "confirm"> | "inferMissing";
export function isRoundCommand(command: AidtGuideCommand): command is Extract<AidtGuideCommand,{action:Control}> {
  return ["requestEnd","endDirect","confirmRound","resumeRound"].includes(command.action);
}

// Reserve unambiguous standalone instructions for the deterministic route.
// Quoted, negated or hypothetical language remains ordinary conversation.
export function roundInstruction(message: string): Exclude<Control,"confirmRound"> | undefined {
  const text = message.trim().replace(/[。！!]+$/u, "");
  if (/^(?:请|我想|我们想|那就|我选|我们选)?(?:先)?(?:直接结束|直接收尾|直接完成|直接收轮|不推理直接结束)(?:这一步|本轮|这一轮|本步骤)?(?:吧)?$/u.test(text)) return "endDirect";
  if (text === "请推理补充剩余信息") return "inferMissing";
  if (/^(?:请|帮我|让|由|请让)?(?:AI|你)?(?:直接)?(?:推理|推断|推测|拟定|推理补齐|推断补齐)(?:缺失信息|缺失项|缺失内容|缺的信息|缺少的信息|一下)?(?:吧)?$/iu.test(text)) return "inferMissing";
  if (/^(?:(?:这轮|本轮|这一轮)?先到这里[，,、。]\s*)?(?:请|我想|我们想)?(?:先)?(?:结束|收尾|收束)(?:这一步|这步|本轮|本次讨论|本步骤|本阶段|这一轮|当前步骤)?(?:吧)?$/u.test(text)) return "requestEnd";
  if (/^(?:请|我想|我们想)?(?:继续讨论|继续补充|返回编辑|重新打开本轮)(?:吧)?$/u.test(text)) return "resumeRound";
}

export function authorizedRoundIntent(message: string, kind: Exclude<Control,"confirmRound">) {
  if (roundInstruction(message) === kind) return true;
  if (/(?:不|未|没|无意|先别|不要|暂不)(?:是|要|想|打算|准备|让你|希望|现在|真的|直接|马上|立即|先|就|再|去)*(?:结束|收尾|收轮|推理|推断|推测|补齐|补全|继续)/u.test(message)) return false;
  if (/[?？“”"'‘’「」]|(?:不想|不要|暂不|别|不能|如果|假如|是否|举例|他说|她说|是什么意思|讨论怎么|如何|什么时候|怎样|能不能|可不可以)|[吗么][。！!]?$/u.test(message)) return false;
  const verbs = { requestEnd:/结束|收尾|收轮|到此为止|到这里|告一段落/u, endDirect:/直接结束|直接收尾|按现有|按已有|保留缺口|不补充.*结束/u,
    inferMissing:/推理|推测|推断|补齐|补全/u, resumeRound:/继续|重新打开|返回编辑/u };
  return verbs[kind].test(message);
}

// Hypotheses and prospective plans can be suggested. Research evidence,
// observed behavior, votes, resource versions and team decisions cannot.
const eligible: Record<AidtGuideStage, readonly string[]> = {
  1:["people","scene","initial","whyWorthStudying"], 2:["goal","interviewQuestions"],
  3:["hmwText","outcome"], 4:["sketchIdea","scamperIdea","usage","verificationGoal"],
  5:["purpose","visualBrief","verificationQuestion","verificationLimits","task","storyboard"],
  6:["testGoal","testTask","testObservation","testQuestions","improvement"], 7:["reflection"],
};
export function transitionGuideRound(
  input: AidtGuideInput,
  action: Control,
  suggestions: AidtNativeGuideTurn["interpreted"]["suggestions"] = [],
): GuideRecord {
  const { record, stageId, roundBinding } = input;
  const previous = record.round;
  const revision = record.revision + 1;
  if (action === "resumeRound") return {
    ...record,
    // The stage-six review includes reflection fields. Keep them available to the next form submission and reload.
    ...(stageId === 6 && previous && { dialogue: true }),
    ...(stageId === 2 && { skippedDiscoveryFields: undefined, revisitDiscoveryField: undefined }),
    round: undefined, roundBinding: undefined, revision,
  };
  if (action === "confirmRound") {
    if (previous?.phase !== "review") throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
    return { ...record, revision, round: { ...previous, phase: "closed" } };
  }
  const config = input.config(record.confirmed);
  const missingFields = missingGuideFields(stageId, config, record.confirmed);
  const missing = missingFields.map(field => field.id);
  const blockers = [...new Set(config.fields.map(config.waiting).filter((reason): reason is string => !!reason))];
  if (record.proposal) blockers.push("还有一项待核对的草稿。");
  if (action === "requestEnd") {
    return { ...record, revision, roundBinding, round: { phase: "choosing", missing, blockers, suggestions: [] } };
  }
  if (previous?.phase === "closed") throw new AidtStageError("AIDT_STAGE_INVALID");
  const overlay = action === "inferMissing" ? missingFields.flatMap(field => {
    if (!eligible[stageId].includes(field.id) || config.waiting(field)) return [];
    const proposal = suggestions.find(item => item.fieldId === field.id && acceptsGuideValue(stageId, field, item.value));
    return proposal ? [proposal] : [];
  }) : [];
  return { ...record, revision, roundBinding, round: {
    phase: "review", mode: action === "endDirect" ? "direct" : "infer", missing, blockers, suggestions: overlay,
  } };
}
