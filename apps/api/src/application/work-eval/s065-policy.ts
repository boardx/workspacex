import { isSolutionWording, safeText, stripNoise } from "./s064-context";
import { assertionCeilings } from "./s064-types";
import type { Assessment, Input, Level, LocatedFinding, MapFrame, Root } from "./s065-types";

export const localized = (input: Input) => input.locale === "zh-CN";
export const clean = (text: string) => safeText(text) ? stripNoise(text)
  .replace(/\d+(?:[.,]\d+)?\s*[%％]|百分之[零一二三四五六七八九十百千点\d]+|\b\d+(?:[.,]\d+)?\s*percent\b/giu, "")
  .replace(/大多数(?:用户)?|绝大部分|普遍|\b(?:most users|most|majority|widespread)\b/giu, "")
  .replace(/%|％|百分之/gu, "").trim() : "";
export const canonical = (text: string) => text.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
export const weakest = (rows: LocatedFinding[]) => assertionCeilings.find(ceiling => rows.some(row => row.finding.assertionCeiling === ceiling)) ?? "hypothesis-only";
const platform = /(?:在|通过|用)(?:企业微信|钉钉|飞书|Slack|Teams)(?:里|内|中)?(?:直接)?|\b(?:in|via|through|inside) (?:Slack|Teams)\b/giu;
const needTerms = /需要|想要|希望|想在|难以|无法|不知道|找不到|不清楚|担心|重复|遗漏|等.{0,4}(?:天|小时)|\b(?:need|want|struggle|cannot|can.t|unclear|unable|miss|repeat|delay|fear)\b/iu;

export function normalizeNeed(raw: string, zh: boolean) {
  let text = clean(raw);
  if (!text) return undefined;
  text = text.replace(platform, zh ? "在日常沟通流程中" : "while staying in their everyday communication workflow");
  if (zh) text = text.replace(/要求统一审批模板/gu, "需要一致的审批标准").replace(/希望自己定义流程/gu, "希望自行调整工作流程");
  if (isSolutionWording(text)) return undefined;
  return needTerms.test(text) ? text : zh ? `在相关情境中需要解决：${text}` : `A need in this situation is to address: ${text}`;
}

export function qualify(text: string, findings: LocatedFinding[], zh: boolean) {
  const ceiling = weakest(findings);
  const prefix = !findings.length || ceiling === "hypothesis-only" ? (zh ? "待验证：" : "Hypothesis: ")
    : ceiling === "preliminary" ? (zh ? "初步证据提示：" : "Preliminary evidence suggests: ")
    : ceiling === "likely" ? (zh ? "现有证据提示可能：" : "Evidence suggests: ") : "";
  return `${prefix}${text}`.slice(0, 120);
}
export const keyForStatement = (text: string) => canonical(text.replace(/^(?:待验证：|初步证据提示：|现有证据提示可能：|Hypothesis: |Preliminary evidence suggests: |Evidence suggests: )/iu, ""));

const concepts = [
  /找.{0,8}(?:负责人|文档|联系人)|发现|搜索|查找|文档|入职|新人|谁|\b(?:find|locate|search|owner|documents|onboarding|newcomers?)\b/iu,
  /权限|管控|统一|访问|批准|审批|待办|\b(?:permission|control|access|approve|approval|reviews?)\b/iu,
  /沟通|协作|交接|进度|流程|同步|反馈|\b(?:communicat|collaborat|handoff|progress|workflow|feedback)\w*/iu,
  /看板|查看|阅读|报表|\b(?:dashboard|reports?|read|view)\b/iu,
  /完成|使用|写入|执行|提交|\b(?:finish|use|operate|submit|start|complete)\b/iu,
];
export function relevant(a: string, b: string) {
  const na = canonical(a);
  const nb = canonical(b);
  if (na && nb && Math.min(na.length, nb.length) >= 3 && (na.includes(nb) || nb.includes(na))) return true;
  if (concepts.some(pattern => pattern.test(a) && pattern.test(b))) return true;
  const words = a.toLowerCase().match(/[a-z]{4,}/gu)?.filter(word => !["need", "would", "when", "that", "this", "with", "their", "during"].includes(word)) ?? [];
  return words.some(word => b.toLowerCase().split(/\W/u).includes(word));
}
const actionStages = [
  { zh: "进入或准备任务", en: "Start or prepare the task", match: /进入|开通|准备|首次|\b(?:enter|prepare|start|began)\b/iu },
  { zh: "查找人或资料", en: "Find people or information", match: concepts[0]! },
  { zh: "执行和协作", en: "Act and collaborate", match: /执行|审批|管控|使用|流程|沟通|协作|\b(?:act|approve|approval|work|collaborate|access)\b/iu },
  { zh: "核对结果", en: "Verify the result", match: /核对|确认|反馈|校验|跟踪|看板|\b(?:check|verify|review|track|dashboard)\b/iu },
];

export function journeyFor(input: Input, texts: string[]) {
  if (input.journeySteps) return { steps: input.journeySteps.map(clean), source: "caller" as const };
  const zh = localized(input);
  const detected = actionStages.filter(stage => texts.some(text => stage.match.test(text)));
  const chosen = [...new Set([...detected, ...actionStages])].slice(0, Math.max(3, detected.length));
  return { steps: actionStages.filter(stage => chosen.includes(stage)).map(stage => zh ? stage.zh : stage.en), source: "inferred" as const };
}

export function stepFor(text: string, steps: string[]) {
  return steps.find(step => relevant(step, text)) ?? steps.find(step => {
    const index = actionStages.findIndex(stage => stage.zh === step || stage.en === step);
    return index >= 0 && actionStages[index]?.match.test(text);
  }) ?? steps[0] ?? "";
}

export const blockedBy = (text: string, constraints: Input["constraints"]) => (constraints ?? []).some(rule => {
  if (rule.kind !== "hard") return false;
  const excluded = /^(?:本期)?(?:不覆盖|排除|不得涉及|禁止|exclude|no)\s*[:：]?\s*(.+)$/iu.exec(clean(rule.text))?.[1]?.trim();
  if (!excluded) return canonical(text) === canonical(rule.text);
  return canonical(text).includes(canonical(excluded));
});

export function dimensionValues(rows: LocatedFinding[], root: Root, frame: MapFrame | undefined, statement: string,
  anyProvisional: boolean, zh: boolean, specialized: boolean): Assessment {
  if (!rows.length) return { evidenceStrength: "unknown", severity: "unknown",
    breadth: { level: "unknown", concentrated: false }, outcomeLink: "unproven" };
  const evidence = rows.map(({ finding }) => finding);
  const maxRoots = Math.max(...evidence.map(row => row.independentRootCount));
  const hasHigh = evidence.some(row => row.confidence === "high" && row.independentRootCount >= 3);
  const hasMedium = evidence.some(row => row.confidence === "medium" && row.independentRootCount >= 2 || row.confidence === "high");
  const evidenceStrength = hasHigh && !anyProvisional ? "high" : hasMedium ? "medium" : "low";
  const accounts = new Set(evidence.flatMap(row => row.accountIds ?? []));
  const knownAccounts = evidence.every(row => row.accountIds?.length);
  const sample = evidence.flatMap(row => {
    const p = row.prevalence;
    return p && Number.isSafeInteger(p.experienceParticipants) && Number.isSafeInteger(p.of)
      && p.experienceParticipants >= 0 && p.of > 0 && p.experienceParticipants <= p.of ? [p] : [];
  }).sort((a, b) => b.experienceParticipants - a.experienceParticipants || b.of - a.of)[0];
  const concentrated = specialized && (knownAccounts && accounts.size === 1
    || (sample ? sample.experienceParticipants === 1 && maxRoots <= 1 : maxRoots === 1));
  const breadth: Level = concentrated ? "low" : sample
    ? sample.experienceParticipants * 3 >= sample.of * 2 ? "high" : sample.experienceParticipants * 3 >= sample.of ? "medium" : "low" : "unknown";
  const impact = evidence.map(row => row.claim).join(" ");
  const frameImpact = Object.values(frame?.costOfInaction ?? {}).filter(value => value !== "unknown").join(" ");
  const clearImpact = /阻断|中断|无法完成|导致.{0,8}放弃|\b(?:blocked|cannot complete|abandons?|critical)\b/iu;
  const mediumImpact = /重复|延误|等待|影响|反复|\b(?:repeats?|delays?|waits?|rework)\b/iu;
  const slightImpact = /轻微|不影响完成|\b(?:minor|slight)\b/iu;
  const severity: Level = frame && !frameImpact ? "unknown" : clearImpact.test(impact) || clearImpact.test(frameImpact)
    ? "high" : mediumImpact.test(impact) || mediumImpact.test(frameImpact) ? "medium" : slightImpact.test(impact) ? "low" : "unknown";
  const direct = relevant(statement, root.outcome);
  const outcomeLink = direct ? "direct" : evidence.some(row => relevant(row.claim, root.outcome)) ? "indirect" : "unproven";
  const fraction = sample ? `${sample.experienceParticipants}/${sample.of} ${zh ? "名参与者" : "participants"}` : undefined;
  return { evidenceStrength, severity, breadth: { level: breadth, concentrated, ...(fraction ? { fraction } : {}) }, outcomeLink };
}

export function confidenceSummary(text: string, zh: boolean) {
  return {
    text: zh ? `需验证该方案是否能让涉及角色的实际任务更容易完成：${text}`
      : `Verify whether this option helps the affected group complete its actual task: ${text}`,
    category: "desirability" as const,
  };
}
