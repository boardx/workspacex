import { AIDT_PROTOTYPE_DISCUSSION_FIELDS } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { isAidtProblemControlText, type AidtIntakeFieldId } from "@repo/contracts/aidt-stages";

export const fieldLabels = {
  people: ["目标用户", "目标人群", "研究对象"],
  scene: ["具体场景", "使用场景", "场景"],
  initial: ["遇到的问题", "原始命题", "初始问题", "主要障碍"],
  whyWorthStudying: ["选题理由", "为什么值得研究", "研究价值"],
  sourceDetails: ["问题来源", "来源描述", "信息来源"],
  participant: ["访谈对象", "受访者", "受访对象"],
  goal: ["想了解什么", "访谈目标", "调研目标"],
  original: ["访谈问题初稿", "访谈问题", "主要问题", "问题初稿"],
  quote: ["一句原话", "受访者原话", "原话"],
  context: ["当时情境", "具体情况", "当时发生了什么"],
  priorBelief: ["原先想法", "原先判断", "原先的判断"],
  observation: ["观察到的差异", "实际看到或听到的内容", "具体发现"],
  personaName: ["画像名称", "画像角色"],
  personaSituation: ["典型情境", "典型场景", "情境"],
  personaBehavior: ["用户行为", "观察到的行为", "行为"],
  personaNeed: ["核心需求", "用户需求", "需求"],
  hmwText: ["HMW 问题", "HMW问题", "HMW"],
  sketchIdea: ["速写点子", "速写想法"],
  scamperIdea: ["改造点子", "SCAMPER 变体"],
  verificationQuestion: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationQuestion],
  beforeTestBelief: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.beforeTestBelief],
  verificationBasis: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationBasis],
  verificationLimits: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationLimits],
  type: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.type],
  situation: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.situation],
  task: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.task],
} satisfies Record<AidtIntakeFieldId, [string, ...string[]]>;

export const problemFields = ["people", "scene", "initial", "whyWorthStudying", "sourceDetails"] as const;
export type ProblemInput = Partial<Record<(typeof problemFields)[number], string>>;
export function hasValue(value: string | undefined): boolean {
  const content = value?.trim().replace(/[?？。！!]+$/u, "");
  return Boolean(content && !isAidtProblemControlText(content)
    && !/^(?:什么|什么人|谁|是谁|如何填写|怎么填|待补充|未填写|暂无|不知道|[—-]+)$/u.test(content));
}

/** Undefined means no label matched; an empty value is still a recognized field. */
export function readAidtIntakeFieldLine(line: string, field: AidtIntakeFieldId, allowCompact = true): string | undefined {
  const labels = fieldLabels[field].join("|");
  const explicit = new RegExp(String.raw`^(?:\s*[-*]\s+)?(?:我(?:们)?的)?(?:${labels})(?:(?:\s*[:：]\s*|\s*是\s*)(.*)|[？?。！!])?$`, "u");
  const compact = new RegExp(String.raw`^(?:${labels})([^\s:：是，,。？?！!].*)$`, "u");
  const text = line.trim();
  const match = explicit.exec(text) ?? (allowCompact ? compact.exec(text) : null);
  return match ? match[1] ?? "" : undefined;
}
