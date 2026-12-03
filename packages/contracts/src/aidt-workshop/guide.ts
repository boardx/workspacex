import { requestedInterviewGroupSize } from "./interview-outline";
import { AIDT_SAVED_FIELD_MAX_LENGTH } from "./types";
import { z } from "zod";
import { operations as chat } from "../chat";
import { AIDT_RETURN_STEPS } from "../aidt-return-reflection";

const surpriseChoices = { found: "有意外发现", none: "暂无意外发现" };
const understandingChoices = { changed: "有变化", unchanged: "暂未改变", insufficient: "证据不足，尚不能判断" };
const returnChoices = Object.fromEntries([...AIDT_RETURN_STEPS.map(step => [step.id, "第" + step.id + "步 · " + step.label]), ["undecided", "暂未决定，待支持"]]);
const choices: Record<string, Record<string, string> | undefined> = { surpriseStatus: surpriseChoices, understandingChangeStatus: understandingChoices, returnStep: returnChoices };
export function aidtGuideDisplayValue(fieldId: string, value: string): string {
  const options = choices[fieldId];
  return options && Object.hasOwn(options, value) ? options[value]! : value;
}


export const AidtGuideStage = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]);
export type AidtGuideStage = z.infer<typeof AidtGuideStage>;
const field = (id: string, label: string, prompt: string, maxLength = 400) => ({ id, label, prompt, maxLength });

/** Questions about student-authored material. The native artifact controls own source selection,
 * consent, timed activities, image generation, model candidates, voting and final publication. */
export const AIDT_GUIDE_FIELDS = {
  1: [
    field("people", "目标用户", "你们想研究哪一类人？", 650),
    field("scene", "具体场景", "他们在什么地点、时刻或任务中遇到问题？", 650),
    field("initial", "遇到的问题", "他们在这个场景里遇到了什么具体阻碍？", 650),
    field("whyWorthStudying", "选题理由", "为什么这个问题值得小组继续研究？", 650),
    field("problemSources", "问题来源", "是亲自观察、听到抱怨还是你们的猜测？多个来源可以用顿号分开。", 120),
    field("sourceDetails", "来源描述", "请记录在哪里看到、听到或怎样想到这个问题。", 650),
  ],
  2: [
    field("participant", "访谈对象", "你们要访问什么角色？", 80),
    field("goal", "访谈目标", "围绕已选定的命题，你们最想了解什么？", 250),
    field("interviewQuestions", "访谈提纲", "准备怎样问受访者？直接发来想问的问题，或让我根据目标拟一份提纲。", 1000),
    field("observationFinding", "观察发现", "根据已校对的观察记录，你实际看到了什么动作或变化？", 400),
    field("quote", "受访者原话", "请从已核对的访谈摘录中选一句受访者原话，原样发在这里。", 400),
    field("context", "当时情境", "说这句话时，受访者正在做什么？", 400),
  ],
  3: [
    field("personaName", "画像名称", "你们怎样称呼这类典型用户？", 220),
    field("personaNeed", "核心需求", "根据已确认的发现卡，他们最需要什么？"),
    field("personaBehavior", "实际行为", "在选中的发现卡里，这类用户当时具体做了什么？"),
    field("personaFocus", "画像侧重点", "这张画像要突出角色、需求还是场景？"),
    field("targetUser", "目标用户", "哪些角色符合这张画像？"),
    field("scene", "具体场景", "这个需求出现在哪个关键时刻？"),
    field("obstacle", "核心阻碍", "有什么因素使用户难以行动？"),
    field("outcome", "期望结果", "用户希望看到什么变化？"),
    field("hmwText", "HMW 原稿", "请先用自己的话写下「我们如何能够……」的问题。", 220),
    field("priorBelief", "原先判断", "访谈前你们怎样理解这个问题？"),
    { ...field("surpriseStatus", "是否有意外发现", "对照你们原先的判断，这次有出乎意料的发现吗？没有也可以如实告诉我。"), choices: surpriseChoices },
    field("observation", "意外发现", "哪些观察或原话改变了这个判断？"),
  ],
  4: [
    field("sketchIdea", "速写点子", "分享一个速写点子，它帮助谁解决什么问题？"),
    field("seedIdea", "改造起点", "哪一个原始点子值得改造？"),
    field("dimension", "SCAMPER 维度", "这次改造想尝试哪一个 SCAMPER 维度？"),
    field("scamperIdea", "改造点子", "应用这个维度后，点子有什么具体变化？"),
    field("selectedIdea", "入选方案", "经过小组投票，最后选定了哪个方案？"),
    field("usage", "使用过程", "请描述用户实际使用这个点子的过程。", 1000),
    field("verificationGoal", "验证目标", "制作原型时，你们最想验证什么？"),
  ],
  5: [
    field("purpose", "原型用途", "准备给谁看？你们希望对方理解什么？"),
    field("visualBrief", "展示图说明", "请描述主图的画面内容和风格。"),
    field("prototypeType", "原型形式", "想制作界面、设施示意，还是九宫格故事板？"),
    field("verificationQuestion", "本轮验证问题", "通过这次原型，你们最想弄清楚哪一个问题？先写下问题，核对后再由你明确确认。", 3000),
    field("beforeTestBelief", "测试前看法", "测试前你们怎么理解这个问题？还不能判断时可以明确写不确定。", 2000),
    field("verificationBasis", "已有依据", "这个看法依据什么观察或材料？没有证据时可以如实说明尚无证据。", 2000),
    field("verificationLimits", "验证范围", "这个原型能了解什么、还不能证实什么？例如静态图只能了解理解，不能证明实际行为。", 2000),
    field("task", "可观察的任务", "请用户尝试完成哪项具体任务，你们准备观察什么？", 2000),
    field("storyboard", "九格分镜", "请从左到右、从上到下写出九格情节，每行一格；如有编号，请按 1 至 9 排列。", 1000),
  ],
  6: [
    field("testGoal", "测试目标", "请用户完成哪项任务，你们要观察什么？", 300),
    field("testTask", "测试任务", "这轮测试请参与者具体尝试完成什么任务？", 600),
    field("testQuestions", "测试问题清单", "你们准备向参与者提哪些开放问题？请逐行写出问题。", 600),
    field("testObservation", "观察与记录计划", "测试时准备观察哪些动作、怎样记录？这里只记录计划，不当作已发生的事实。", 600),
    field("feedback", "现场反馈", "测试时收到了什么反馈？可按「有效的地方」「不顺的地方」「疑问」「新点子」逐行记录，区分原话、观察和解释。", 400),
    field("evidenceGap", "真实用户证据缺口", "这轮测试还没验证哪项真实用户行为或需求？请说明缺口和需要补做的测试。", 400),
    field("improvement", "优先改进项", "依据本轮反馈，最先改哪一项？", 350),
    { ...field("understandingChangeStatus", "认识变化", "这次测试改变了你们的看法吗？也可以明确说目前证据还不够。"), choices: understandingChoices },
    field("afterTestBelief", "测试后看法", "现在你们怎样理解原先的问题？", 1200),
    { ...field("returnStep", "优先返回的步骤", "接下来最想返回前五步中的哪一步？也可以说尚未决定。"), choices: returnChoices },
    field("returnReason", "返回理由或所需支持", "你们为什么选这一步？如果还没决定，做决定前还需要什么支持？"),
  ],
  7: [
    field("team", "团队分工", "团队成员各自负责了什么？未知的事实可以写明待补。", 1000),
    field("implementation", "实施进展", "哪些工作已经实际实施？哪些仍是计划？", 1000),
    field("impact", "成效证据", "目前有哪些成效证据？没有数据时，请写明尚待验证。", 1000),
    field("reflection", "团队反思", "这次研究中最重要的转折或下一步改进是什么？", 1000),
  ],
} as const;
export const AIDT_GUIDE_HANDOFF: Record<AidtGuideStage, string> = {
  1: "请比较三个候选命题，选定或修改一个，然后确认问题方向卡。",
  2: "请在发现卡中核对本次获准使用的材料、情境和配图，确认后交给下一步。",
  3: "请核对画像与访谈证据，比较 HMW 原稿和改写，确认本轮采用的问题。",
  4: "请核对投票入选的点子、使用过程和验证目标，然后确认点子描述单。",
  5: "请生成或选用本轮实际原型图，核对图片版本后确认展示板。",
  6: "请核对测试记录、反馈证据和本轮改进项，然后确认迭代记录。",
  7: "请从前六步已确认的成果生成六章报告，审阅 Markdown 正文后确认。",
};
export const AidtGuideField = z.object({ id: z.string(), label: z.string(), prompt: z.string(), maxLength: z.number().int().positive(), choices: z.record(z.string()).optional() });
export type AidtGuideField = z.infer<typeof AidtGuideField>;
export function aidtObservationGuideField(f: AidtGuideField): AidtGuideField {
  if (f.id === "participant") return { ...f, label: "观察对象或场景", prompt: "这次准备观察谁，或观察哪个场景？" };
  if (f.id === "goal") return { ...f, label: "观察目标", prompt: "你们希望通过这次观察了解什么？" };
  if (f.id === "interviewQuestions") return { ...f, label: "观察计划", prompt: "你们准备观察哪些动作、顺序或变化？可以直接发来关注点，或让我拟一份观察计划。" };
  if (f.id === "context") return { ...f, prompt: "看到这个动作或变化时，现场是什么情况？" };
  return f;
}

const rev = z.number().int().min(0).max(2147483646);
const fieldId = z.string().regex(/^[a-z][a-zA-Z]{0,63}$/);
export const AIDT_GUIDE_MESSAGE_LIMIT = 2000;
const value = z.string().trim().min(1).max(AIDT_GUIDE_MESSAGE_LIMIT);
// Imported native answers can be longer than a new chat message.
const savedAnswer = z.string().max(AIDT_SAVED_FIELD_MAX_LENGTH).refine(text => Boolean(text.trim()));
function validStoredAnswers(stage: number, answers: Record<string, string>) {
  return Object.entries(answers).every(([key, text]) => text.length <= AIDT_GUIDE_MESSAGE_LIMIT
    || (stage === 1 && AIDT_GUIDE_FIELDS[1].some(field => field.id === key)));
}
const cmd = z.object({ operationId: z.string().uuid(), expectedRevision: rev, fieldId });
const roundCmd = cmd.omit({fieldId:true}).extend({expectedArtifactRevision:rev});
const guideAnswer = z.object({fieldId, value});
const nativeGuideAnswer = z.union([
  guideAnswer,
  z.object({ fieldId: z.literal("returnReason"), value: z.literal("") }),
]);
export const AidtGuideRound = z.object({
  phase: z.enum(["choosing", "review", "closed"]),
  mode: z.enum(["direct", "infer"]).optional(),
  missing: z.array(fieldId), blockers: z.array(z.string()), suggestions: z.array(guideAnswer),
});
export const AidtNativeGuideTurn = roundCmd.extend({
  message: chat.createMessage.in.shape.text, chatMessageId: z.string().min(1).max(256), runId: z.string().min(1).max(256),
  interpreted: z.object({
    intent: z.enum(["clarify","answer","correct"]), answers: z.array(nativeGuideAnswer).max(16), reply: value,
    roundAction: z.enum(["requestEnd","endDirect","inferMissing","resumeRound"]).optional(),
    suggestions: z.array(guideAnswer).max(16).optional(),
  }).strict(),
}).strict();
export type AidtNativeGuideTurn = z.infer<typeof AidtNativeGuideTurn>;
export const AidtGuideCommand = z.discriminatedUnion("action", [
  roundCmd.extend({action:z.literal("requestEnd")}).strict(),
  roundCmd.extend({action:z.literal("endDirect")}).strict(),
  roundCmd.extend({action:z.literal("confirmRound")}).strict(),
  roundCmd.extend({action:z.literal("resumeRound")}).strict(),
  cmd.extend({ action: z.literal("propose"), value }).strict(),
  cmd.extend({ action: z.literal("confirm") }).strict(),
  cmd.omit({ fieldId: true }).extend({ action: z.literal("message"), value, expectedArtifactRevision: rev.optional() }).strict(),
]);
export type AidtGuideCommand = z.infer<typeof AidtGuideCommand>;
export const AidtGuideExchange = z.object({ student: value, assistant: value });
export const AidtGuideState = z.object({
  stageId: AidtGuideStage,
  revision: rev,
  phase: z.enum(["collecting", "reviewing", "ready"]),
  round: AidtGuideRound.optional(),
  currentField: AidtGuideField.nullable(),
  proposal: z.object({ fieldId, value }).nullable(),
  confirmed: z.record(savedAnswer),
  artifactRevision: rev,
  waitingFor: z.string().nullable(),
  suggestedValue: z.string().optional(),
  exchanges: z.array(AidtGuideExchange).optional(),
}).refine(state => validStoredAnswers(state.stageId, state.confirmed));
export type AidtGuideState = z.infer<typeof AidtGuideState>;
export const AIDT_GUIDE_PATH = "/projects/:projectId/aidt/stages/:stageId/guide";

export const stageGuideStateSchema = AidtGuideState;
export const stageGuideCommandSchema = AidtGuideCommand;
export const AidtGuideMaterials = z.record(z.record(fieldId, savedAnswer)).refine(scopes => Object.entries(scopes).every(
  ([scope, answers]) => validStoredAnswers(scope.startsWith("[1,") ? 1 : 0, answers),
));
export function aidtGuideScopeKey(stageId: AidtGuideStage, entityId?: string | null) {
  return JSON.stringify([stageId, entityId || (stageId === 7 ? "group-report" : null)]);
}
export function readAidtGuideMaterials(
  stage: import("../aidt-stages").SharedStageValue | null | undefined, stageId: AidtGuideStage, entityId?: string | null,
): Readonly<Record<string, string>> {
  return stage?.content.guideMaterials?.[aidtGuideScopeKey(stageId, entityId)] ?? {};
}

export function isAidtStoryboardType(value?: string) {
  return /九[宫格]|故事板|storyboard/iu.test(value ?? "");
}

/** The same reading order drives field approval, the single image request and the board overlay. */
export function parseAidtStoryboard(value?: string): readonly string[] | null {
  const lines = value?.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (lines?.length !== 9) return null;
  const captions: string[] = [];
  for (const [index, line] of lines.entries()) {
    const prefix = /^(?:第\s*([0-9０-９一二三四五六七八九十]+)\s*格\s*[：:、.．)）]?|([0-9０-９一二三四五六七八九]+)(?:\s*[：:、.．)）]|\s+|$))/u.exec(line);
    if (prefix) {
      const label = (prefix[1] ?? prefix[2]!).normalize("NFKC");
      if (label !== String(index + 1) && label !== "一二三四五六七八九"[index]) return null;
    }
    const caption = line.slice(prefix?.[0].length ?? 0).trim();
    if (!caption) return null;
    captions.push(caption);
  }
  return captions;
}


// Preparation edits can be requested while fieldwork evidence is awaiting review.
export function isAidtInterviewOutlineEdit(message: string) {
  if (/^\s*(?:原文|摘录|定位)[：:]/u.test(message)) return false;
  if (requestedInterviewGroupSize(message)) return true;
  return /(?:回退|回到|返回|重新).*(?:提纲|拟题|问题|上一步)|(?:加|增加|追加|补充|扩展|删除|删掉|去掉|修改|改写|调整|替换|重拟|重写).*(?:问题|题|提纲)|(?:帮我|帮我们).*(?:拟|想|推理|生成).*(?:问题|题|提纲)/u.test(message);
}
