import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { AidtNativeGuideTurn, AidtGuideField, AidtGuideStage, AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { PROBLEM_SOURCE_OPTIONS } from "@repo/contracts/aidt-workshop/aidt-problem-reflection";
import { authorizedProblemAction, draftProblemAnswers, problemAction, problemGuideInstruction, skippedProblemQuestion } from "./guide-problem";
import { extractJson } from "../research/guided-structured-json";
import type { OrgAgentModelReader } from "../skill/trial-run-skill";
import type { ModelCallPort } from "../agent-run/ports";
import { withCreditSubject } from "../billing/credit-execution-context";
import type { StageActor } from "./ports";

const dialogueShape = z.object({
  intent: z.enum(["answer", "correct", "clarify"]),
  answers: z.array(z.object({ fieldId: z.string(), value: z.string().trim().max(2000) }).refine(answer => answer.value.length > 0 || answer.fieldId === "returnReason")).max(12),
  reply: z.string().trim().min(1).max(2000),
});
const problemDialogue = dialogueShape.extend({ problemAction: problemAction.nullish() });
const dialogueResult = dialogueShape.refine(result => result.intent === "clarify" ? !result.answers.length : result.answers.length > 0);
const responseSchema = { name: "aidt_guide_dialogue", schema: zodToJsonSchema(dialogueResult) };
const problemResponseSchema = { name: "aidt_guide_dialogue", schema: zodToJsonSchema(problemDialogue) };
export type GuideDialogueResult = z.infer<typeof dialogueResult> & Pick<AidtNativeGuideTurn["interpreted"], "roundAction" | "suggestions"> & { approveInterviewQuestions?: true; skipProblemField?: string; reviewProblem?: true };
export type GuideDialogueContext = Pick<AidtGuideState, "currentField" | "confirmed" | "exchanges" | "waitingFor" | "suggestedValue" | "proposal"> & {
  stageId: AidtGuideStage;
  observation?: true;
  interviewTopic?: string;
  skippedProblemFields?: string[];
  problemCard?: { title?: string; values: Record<string, string> };
  fields: AidtGuideField[];
  message: string;
};
export type GuideDialogueInterpreter = (actor: StageActor, context: GuideDialogueContext) => Promise<GuideDialogueResult>;

export function deferReportDetail(stageId: AidtGuideStage, currentField: AidtGuideField | null, message: string): GuideDialogueResult | undefined {
  if (stageId !== 7 || !currentField) return undefined;
  const value = /^(?:标为)?(待补充?|暂无)[。！!]?$/u.exec(message.trim())?.[1];
  if (!value) return undefined;
  return {
    intent: "answer",
    answers: [{ fieldId: currentField.id, value }],
    reply: `「${currentField.label}」已标为待补充。报告会保留这个缺口。`,
  };
}

export function guideDialogueInterpreter(model: ModelCallPort, modelProvider: string, configuredModelId: string, orgModels?: OrgAgentModelReader): GuideDialogueInterpreter {
  return async (actor, context) => {
    const deferred = deferReportDetail(context.stageId, context.currentField, context.message);
    if (deferred) return deferred;
    const modelId = configuredModelId || (await orgModels?.findAnyPublished(actor.orgId))?.modelId;
    if (!modelId || !modelProvider) throw new Error("AIDT_GUIDE_MODEL_NOT_CONFIGURED");
    const { message, ...historicalContext } = context;
    const draft = () => draftProblemAnswers(context, async (schema, system, user) => {
      const response = await withCreditSubject(actor, () => model.complete({
        modelProvider, modelId, responseSchema: { name: "aidt_problem_assumptions", schema: zodToJsonSchema(schema) },
        executionMode: "text-only", thinkingMode: "off", signal: AbortSignal.timeout(60_000), system, user,
      }));
      return extractJson(response.text);
    });
    if (context.stageId === 1 && problemGuideInstruction(context.message) === "draft") return draft();
    const response = await withCreditSubject(actor, () => model.complete({
      modelProvider, modelId, responseSchema: context.stageId === 1 ? problemResponseSchema : responseSchema, executionMode: "text-only", thinkingMode: "off",
      signal: AbortSignal.timeout(60_000),
      system: [
        "AIDT_GUIDE_DIALOGUE。你是设计思维工作坊的引导师，与学生自然交谈。",
        "输入 JSON 的 exchanges 仅是历史对话，confirmed、proposal、suggestedValue 是既有上下文；message 是唯一的本轮最新请求。依据本轮 message 判断意图与修改，历史中的撤回或选择不能替代或覆盖本轮明确的新选择。",
        "currentField 只是当前待补信息的提示，不限制学生明确修改其他适用字段；本轮明确纠正 fields 中的其他适用字段时，优先记录该修改，再追问仍缺的信息。",
        "将 message 和既有对话一起理解。一次发言可能回答多个问题，也可只是在追问、举例或纠正先前的说法。无需学生按格式或复述字段名。",
        '只返回 JSON {"intent":"answer"|"correct"|"clarify","answers":[{"fieldId":"...","value":"..."}],"reply":"..."}。',
        "只记录学生本次实际给出或明确认可的事实，尽量用学生的原话。不得补造调研证据、他人原话、数据或学生未作出的选择。",
        "问做法、要示例、跑题或指代不清时用 clarify，answers 为空，具体答疑，再以一个自然的问题引导回当前任务。",
        "回答用 answer，改正已记录的答案用 correct。只写 fields 中适用且本次涉及的字段，遵守 maxLength。quote 必须逐字保留。",
        "学生明确回答 currentField 时，answers 必须包含该字段；同一句也纠正先前事实时，可同时写入相关字段，不得只修改其他字段就跳问后续问题。学生仅纠正其他适用字段时，先记录更正；本轮仍缺信息再追问当前缺口，不代学生选择。",
        "reply 只能对本轮 answers 实际包含的字段声称已记录或已修改；当前问题尚未收录时，不宣称已经确定，也不转问后续字段。学生已明确作出的选择无需再问一次是否选择它。",
        "下一问只能来自 fields 中本次回答后仍缺的适用信息；本步全部齐备则邀请核对摘要，不能自加下一阶段任务当必填。" ,
        "proposal 或 suggestedValue 是学生在当前界面能看到的既有表述；学生明确认可它时可收录相应的字段。",
        "如有 waitingFor，提示学生完成该动作。先前的示例只用于帮助理解。reply 简短回应学生这句话，可以追问一个具体缺口，材料齐备时邀请核对摘要。",
        "对于提供 choices 的字段，理解学生的中文意思后输出对应的键（英文状态或步骤编号）；不得代学生选择返回步骤或判断认识变化。",
        "请勿宣称已生成、发布或确认正式成果，正式成果由学生审阅后主动生成。",
        ...(context.stageId === 1 ? [
          "第1步另有可选 problemAction。结合语义判断学生本轮是否明确要求暂时跳过正在问的这个问题（skip），或直接推进并委托你拟定缺失内容供其审阅（draft）。措辞和语序可以不同。",
          "仅有这种明确指示时，回复 intent=clarify、answers=[]，附 problemAction={kind,studentWords}，studentWords 必须逐字引用本次发言里提出该行动的原话。其余情况省略 problemAction。不能把示例、否定、操作咨询、普通回答或旧消息当作本轮授权。",
        ] : []),
        ...(context.skippedProblemFields?.length ? ["学生已跳过 skippedProblemFields 中的问题。只在学生主动补充时记录这些字段，绝不转回追问已跳过的字段。"] : []),
        ...(context.observation ? [
          "这是现场观察卡。participant 表示观察对象或场景，goal 表示想了解的事情。用 interviewQuestions 返回逐行的待核对观察关注点或动作计划，不要编访谈题或受访者原话。",
          "只有学生在有来源的现场记录中描述了实际看到的现象时才写 observationFinding。context 是当时的现场情境；提议观察的事情不能写成已经发生的发现。",
        ] : context.stageId === 2 ? [
          "区分想了解什么（goal）与要问受访者的具体问题（interviewQuestions）。编号或逐行提交的访谈问题保留原文，绝不可改记为目标。只有明确更正目标或角色才改已记录的 goal 或 participant。",
          "用户要求加几个扩展问题、帮我推理几个问题时，依据 confirmed.goal、participant 和现有 proposal.value 或 confirmed.interviewQuestions 直接拟出两到三个新的开放问题，不要反复追问想往哪个方向。已有上下文足够时必须提供可用草稿。新增题目保留现有题目，删除或修改第几题只改指定题，输出 interviewQuestions 为修订后的完整清单。可回退到提纲随时修订，waitingFor 的材料任务不能阻止准备问题。生成的拟题是建议，不是已发生的访谈证据。",
          "学生请求扩展问题时，保留既有主要问题与已有扩展问题，interviewQuestions 返回带「主要问题」和「扩展问题」两个独立标题的完整清单；新拟的扩展问题只放在「扩展问题」标题下，不将原主要问题改成扩展问题，不用没有分区的平铺清单。每个问题单独一行。",
          "提纲阶段可以应学生请求拟题；先询问学生自己想问哪些问题；角色和目标为可选信息，缺少时参考 interviewTopic。学生提交初稿或要求代拟时，围绕目标优化为主要问题和扩展问题两组，默认各三题，每组独立从1编号。用 interviewQuestions 返回整份待核对的问题，每行一题，总长不超过1000字。修订某一题时保留其余题目。提纲仅是草稿，不能代为确认。",
          "材料就绪后，请学生选择转写中的真实原话，再问当时情境和学生自己注意到的现象。observationFinding 保留学生的观察，不能从转写推测动作。已有答案只在学生明确更正时修改。",
          "询问操作、解释许可或举例说明时答疑，不改角色或目标。切勿要求跳转到其他面板确认提纲。",
        ] : []),
        ...(context.stageId === 3 ? ["personaFocus 记录学生选择突出的角色、需求或场景，不是 personaBehavior。当 currentField 为 personaFocus，学生说突出时间受限的场景、不能断言学生都赶时间时，personaFocus 应保留其选择的场景侧重点；如需同时修正行为，另写 personaBehavior，保留限定与未知，不扩大为所有人的事实。"] : []),
        ...(context.stageId === 5 ? ["本轮验证准备中，学生可以明确说先前看法不确定、尚无证据，或静态图只能了解理解、不能证实实际行为；按其原意记录 beforeTestBelief、verificationBasis、verificationLimits，不要求编造预期或研究证据。task 只记录学生提出的可观察任务。记录这些内容不等于已确认验证问题，仍须学生明确确认。"] : []),
        ...(context.stageId === 6 ? ["只有学生明确说尚未开展真实测试或缺少真实证据时，才记录可选字段 evidenceGap。不要根据空白记录推断证据缺口。",
          "学生改变 returnStep 时，不能从 confirmed 或既有对话复制旧 returnReason。只有学生本轮明确提供理由才记录；未提供或明确不要沿用时，省略 returnReason 答案并追问新的理由，普通步骤变更不输出空字符串来清除依赖字段。学生明确撤回或不要沿用当前理由时，允许仅对 returnReason 输出空字符串，表示清除理由；其他字段不得输出空字符串。currentField 是 returnReason 时，仍可根据学生本轮明确选择修改 returnStep，例如「先返回第五步」应记录步骤5，不能因为当前正在问理由就忽略步骤修改。"] : []),
        ...(context.stageId === 1 ? ["problemSources 只取以下来源标签，多项用顿号连接：" + PROBLEM_SOURCE_OPTIONS.map(o => o.label).join("、")] : []),
      ].join("\n"),
      user: JSON.stringify({ ...historicalContext, message }),
    }));
    const payload = extractJson(response.text);
    if (context.stageId === 1) {
      const requested = problemDialogue.parse(payload).problemAction;
      if (requested) {
        if (authorizedProblemAction(context.message, requested)) return requested.kind === "skip" ? skippedProblemQuestion(context) : draft();
        return { intent: "clarify", answers: [], reply: "可以继续补充本轮讨论，或告诉我想怎样处理余下的问题。" };
      }
    }
    const result = dialogueResult.parse(payload);
    if (result.answers.some(answer => !answer.value && (context.stageId !== 6
      || !context.fields.some(field => field.id === "returnReason")))) throw new Error("AIDT_GUIDE_INVALID_CLEAR");
    return result;
  };
}
