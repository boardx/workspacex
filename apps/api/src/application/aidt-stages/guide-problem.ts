import { z } from "zod";
import { PROBLEM_SOURCE_OPTIONS } from "@repo/contracts/aidt-workshop/aidt-problem-reflection";
import type { GuideDialogueContext, GuideDialogueResult } from "./guide-dialogue";
import { hasValue } from "./intake-fields";

// Match complete instructions. A quoted example, a question or a negated instruction
// remains ordinary dialogue and cannot grant permission to fill in the other answers.
const skip = /^(?:请)?(?:先|暂时)?(?:跳过|略过)(?:这[个一]?|这道)?(?:问题|题|项)?(?:吧)?$/u;
const draft = /^(?:请)?直接(?:确认|进入下一步)(?:吧)?$/u;
const fill = /^(?:不够|缺)的信息直接推理$/u;
export function problemGuideInstruction(message: string): "skip" | "draft" | undefined {
  const clauses = message.trim().replace(/[。！!]+$/u, "").split(/[，,；;。\n]+/u).map(clause => clause.trim());
  if (clauses.length === 1 && skip.test(clauses[0]!)) return "skip";
  if (clauses.every(clause => draft.test(clause) || fill.test(clause))) return "draft";
}

export const problemAction = z.object({
  kind: z.enum(["skip", "draft"]),
  studentWords: z.string().trim().min(1).max(2000),
});

/** The interpreter recognizes paraphrases. Bind its decision to a current-turn
 * instruction and keep questions, quoted speech and explicit refusals in dialogue. */
export function authorizedProblemAction(message: string, action: z.infer<typeof problemAction>): boolean {
  if (!message.includes(action.studentWords) || /[？?“”「」『』"]|(?:吗|么)[。！!]?$/u.test(message)) return false;
  // A refusal to answer the question can coexist with a request to draft.
  // Only a negation directed at the requested action vetoes that action.
  const actionVerb = action.kind === "skip" ? "跳过|略过|换题" : "推理|推断|推测|猜|补齐|补全|补充|代填|拟定|确认|进入下一步";
  const refusal = new RegExp(`(?:不要|不用|别|不想|不许|不能|不必|不准|不允许|禁止|拒绝|暂不|不)(?:你|您|我|让|再|直接|自行|擅自|替我|帮我|自动|来|去)*(?:${actionVerb})`, "u");
  if (refusal.test(message)) return false;
  if (/(?:比如|例如|假设我说|如果我说|有人说|用户说|同学说|他说|她说|他建议|她建议|举例)/u.test(message)) return false;
  const actionWords = action.kind === "skip" ? /跳过|略过|放一放|换一|先不答|先不谈/u : /推|猜|补|拟|下一步|你来|确认/u;
  if (!actionWords.test(action.studentWords)) return false;
  // Require a whole clause, so an isolated verb in an unrelated sentence is insufficient.
  return message.split(/[，,；;。！!\n]+/u).map(clause => clause.trim()).includes(action.studentWords) || action.studentWords === message.trim();
}

export function skippedProblemQuestion(context: GuideDialogueContext): GuideDialogueResult {
  return { intent: "clarify", answers: [], ...(context.currentField && { skipProblemField: context.currentField.id }),
    reply: context.currentField ? `已跳过「${context.currentField.label}」，之后还可以补充。` : "当前没有待提问的项目。" };
}

const assumption = "待验证假设：";
const guess = PROBLEM_SOURCE_OPTIONS.find(option => option.value === "guess")!.label;

/** Only the open research questions go to the model. Source categories and
 * provenance of generated material are assigned by the server. */
export async function draftProblemAnswers(context: GuideDialogueContext,
  generate: (schema: z.ZodObject<Record<string, z.ZodString>>, system: string, user: string) => Promise<unknown>,
): Promise<GuideDialogueResult> {
  const known = context.problemCard?.values ?? context.confirmed;
  // A teammate may have edited a native field after the last chat turn.
  const missing = context.fields.filter(field => !context.confirmed[field.id] || known[field.id] !== context.confirmed[field.id]);
  const needsInference = missing.filter(field => !hasValue(known[field.id]) && !["problemSources", "sourceDetails"].includes(field.id));
  let inferred: Record<string, string> = {};
  if (needsInference.length) {
    const schema = z.object(Object.fromEntries(needsInference.map(field => [field.id, z.string().trim().min(1).max(Math.min(250, field.maxLength - assumption.length))])));
    const system = [
      "AIDT_PROBLEM_ASSUMPTIONS。你是设计思维工作坊引导师。学生要求用推理补齐问题方向卡。一次性拟出所有指定字段，只返回指定键的 JSON 对象，每项一两句。",
      "围绕已有目标人群、卡片名称中的研究主题、已经记录的回答和对话来拟定同一个可以通过访谈核实的具体研究方向；忽略 test 等无实际意义的卡名。",
      "known 是当前保存的材料。历史对话中的旧值可能已被修改或清空，应以当前材料为准，不要把旧值重新当作已知事实。",
      "把建议写成待验证的可能性：场景提出一个具体活动，问题提出一个该情境中可能遇到的阻碍，理由说明核实这项问题的价值。",
      "不得编造访谈、观察、统计数据或他人原话，不宣称已证实、已确认或已生成成果。不要向学生追问。系统会在各项前标注假设。",
    ].join("\n");
    inferred = schema.parse(await generate(schema, system, JSON.stringify({ title: context.problemCard?.title,
      known, message: context.message, exchanges: context.exchanges, fields: needsInference })));
  }
  const answers = missing.map(field => {
    if (hasValue(known[field.id])) return { fieldId: field.id, value: known[field.id]! };
    if (field.id === "problemSources") return { fieldId: field.id, value: guess };
    if (field.id === "sourceDetails") return { fieldId: field.id,
      value: "来源细节待补充。AI 补写的部分是基于本轮讨论提出的假设，尚待访谈或观察核实。" };
    return { fieldId: field.id, value: assumption + inferred[field.id] };
  });
  return { intent: answers.length ? "answer" : "clarify", answers, reviewProblem: true,
    reply: "请核对下方的问题方向卡草稿。可以继续修改，也可以点击确认按钮生成方向卡。" };
}
