import { evidence, type CallType, type Framework, type Line } from "./s028-types";

const dimensions = {
  BANT: ["budget", "authority", "need", "timeline"],
  MEDDICC: ["metrics", "economic-buyer", "decision-criteria", "decision-process", "paper-process", "identify-pain", "champion", "competition"],
  none: ["need", "decision-process", "timeline", "competition"],
} as const;
type Key = typeof dimensions[Framework][number];
type Strength = "evidenced" | "mentioned" | "contradicted" | "not-covered" | "rep-reported";
const expectations: Record<Exclude<CallType, "unknown">, Record<Framework, readonly Key[]>> = {
  discovery: { MEDDICC: ["identify-pain", "metrics", "decision-process"], BANT: ["need", "authority", "timeline"], none: ["need", "decision-process"] },
  demo: { MEDDICC: ["decision-criteria", "competition"], BANT: ["need"], none: ["need", "competition"] },
  negotiation: { MEDDICC: ["economic-buyer", "paper-process", "decision-process"], BANT: ["budget", "authority", "timeline"], none: ["decision-process", "timeline"] },
  "follow-up": { MEDDICC: ["champion", "decision-process"], BANT: ["timeline"], none: ["timeline"] },
};
const amountPattern = /(?:[$€£¥￥]\s*\d[\d,.]*(?:\s*[km]\b)?|\b\d[\d,.]*(?:\s*[km])?\s*(?:USD|CNY|EUR|GBP)\b|\d[\d,.]*\s*(?:万|亿|千)(?:元|人民币)?|\d[\d,.]*\s*元)/iu;
export const literalAmount = (text: string) => text.match(amountPattern)?.[0];
const budgetTopic = /预算|\bbudget\b|allocated funding/iu;
const authorizedBudget = /预算.{0,15}(?:已批|批复了|已通过|确定|已列入)|(?:已批|已批准).{0,12}预算|\b(?:approved|allocated|earmarked)\b.{0,25}\b(?:budget|funding|for this)\b|\bbudget\b.{0,30}\b(?:approved|allocated|signed off)\b/iu;
export const budgetReversed = /重新立项|预算.{0,14}(?:取消|未批|没批)|\b(?:budget|approval|funding)\b.{0,25}\b(?:withdrawn|not approved|start over|reapprove)\b/iu;
export const explicitBudget = (line: Line) => line.side === "them" && (authorizedBudget.test(line.text) || budgetTopic.test(line.text) && !!literalAmount(line.text));
const namedAuthority = /(?:CFO|CEO|CTO|COO|董事会|财务总监|采购委员会).{0,16}(?:拍板|审批|批准|签|批预算|approv|sign)|(?:审批人(?:是|为)|由.{1,12}(?:审批|拍板)|拍板的是|signed off by (?:our )?|approved by (?:our )?|requires board approval)/iu;
const timeline = /(?:\bQ[1-4]\b|下周[一二三四五六日天]|\d{1,2}月\d{1,2}[日号]|\b(?:next|this)\s+(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b|\b\d{4}-\d\d-\d\d\b|\bby\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}\b)/iu;
export const pain = /(?:太慢|手工|耗时|需要解决|无法|很难|出错|痛点|失去|每月.{0,10}\d|\b(?:struggle|cannot|can't|manual|takes? \d|too slow|bottleneck|problem|pain|errors?)\b)/iu;
const metric = /(?:\d+(?:\.\d+)?\s*(?:%|人|小时|天|分钟|hours?|minutes?|days?|users?|errors?\b)|\b(?:reduce|increase|save|target)\b.{0,22}\d)/iu;
const competitor = /(?:竞品|替代方案|自研|维持现状|\b(?:competitor|in-house|status quo|alternative|incumbent)\b|相比\s*[\p{Script=Han}\w-]+\s*厂)/iu;
const approval = /审批|采购流程|决策流程|先.{1,14}再.{1,14}(?:批|审|采购)|\b(?:procurement process|approval process|review first|decision stage|sign-off process)\b/iu;
const paperwork = /法务|合同审批|招标|挂网|入围|\b(?:legal review|tender|contract review|vendor onboarding|procurement paperwork)\b/iu;
export const accept = /^(?:(?:好的|对的|对|是的|同意|明白了|可以|没问题|行|确认)[。！!,，\s]*|(?:yes|agreed|okay|ok|sounds good|that works|confirmed|understood)[.!\s]*)$/iu;
export const deflection = /^(?:嗯|再说|稍后再说|以后再聊|(?:maybe|later|not sure))[,，。.!\s]*(?:再说吧?)?$/iu;

const topics: Record<Key, RegExp> = {
  budget: /预算|\bbudget\b|funding|approved.{0,12}\$/iu,
  authority: /审批|拍板|领导|CFO|CEO|approve|sign.off/iu,
  need: pain,
  timeline: /下周|尽快|时间|上线|季度|deadline|timeline|quarter|\bQ[1-4]\b|\bnext\b/iu,
  metrics: /效率|成本|转化|指标|每月|\b(?:metric|efficien|latency|conversion|reduce|time|manual)\w*/iu,
  "economic-buyer": /审批|拍板|领导|CFO|CEO|approve|sign.off/iu,
  "decision-criteria": /标准|必须支持|验收条件|criteria|must support|requires integration/iu,
  "decision-process": approval,
  "paper-process": paperwork,
  "identify-pain": pain,
  champion: /内部推动|我去跟|帮.{0,6}约|\b(?:internal champion|i.ll introduce|i.ll arrange|i will advocate)\b/iu,
  competition: competitor,
};
function meets(key: Key, text: string) {
  switch (key) {
    case "budget": return authorizedBudget.test(text) || budgetTopic.test(text) && !!literalAmount(text);
    case "authority":
    case "economic-buyer": return namedAuthority.test(text);
    case "timeline": return timeline.test(text) && /上线|采购|审批|决定|预算|预算批复|签约|启动|\b(?:go live|launch|purchase|decid\w*|approved|sign|rollout|procurement)\b/iu.test(text);
    case "metrics": return !budgetTopic.test(text) && !literalAmount(text) && metric.test(text);
    case "decision-process": return approval.test(text) && (timeline.test(text) || /先|之后|由|first|then|followed|team/iu.test(text));
    case "paper-process": return paperwork.test(text) && (timeline.test(text) || /先|之后|由|review|挂网|提交/iu.test(text));
    case "identify-pain": return pain.test(text) && (metric.test(text) || /导致|因此|错过|损失|因为|\b(?:causes?|missed|because|lost|delays?)\b/iu.test(text));
    default: return topics[key].test(text);
  }
}

export function qualified(framework: Framework, callType: CallType, lines: Line[], full: boolean) {
  const assessed = dimensions[framework].map(key => {
    const relevant = lines.filter(line => topics[key].test(line.text) || meets(key, line.text));
    const stated = relevant.filter(line => meets(key, line.text) && line.side === "them");
    const reversed = key === "budget" ? lines.find(line => line.side === "them" && budgetReversed.test(line.text)) : undefined;
    const positive = stated.find(line => reversed && lines.indexOf(line) < lines.indexOf(reversed));
    const notes = relevant.filter(line => line.kind === "notes-line");
    let strength: Strength = "not-covered";
    let refs: Line[] = [];
    if (full && reversed && positive) { strength = "contradicted"; refs = [positive, reversed]; }
    else if (stated.length) { strength = "evidenced"; refs = stated.slice(0, 3); }
    else if (notes.length) { strength = "rep-reported"; refs = notes.slice(0, 3); }
    else if (relevant.length || reversed) { strength = "mentioned"; refs = relevant.length ? relevant.slice(0, 3) : [reversed!]; }
    return { key, strength, evidence: refs.map(evidence) };
  });
  const expected = callType === "unknown" ? [] : expectations[callType][framework];
  return { qualification: { framework, dimensions: assessed }, gaps: assessed.filter(row => row.strength === "not-covered" && expected.includes(row.key))
    .map(row => ({ kind: "expected-dimension-missing", framework, dimensionKey: row.key })) };
}

export function inferCallType(hint: Exclude<CallType, "unknown"> | undefined, lines: Line[]): CallType {
  if (hint) return hint;
  const text = lines.map(row => row.text).join("\n");
  if (/折扣|合同条款|采购谈判|\b(?:contract terms|negotiat|discount)\w*/iu.test(text)) return "negotiation";
  if (/产品演示|演示环境|\b(?:demo environment|product demo|walkthrough)\b/iu.test(text)) return "demo";
  if (/上次承诺|跟进上次|\b(?:following up|last meeting)\b/iu.test(text)) return "follow-up";
  return pain.test(text) ? "discovery" : "unknown";
}

export function competitors(lines: Line[]) {
  return lines.flatMap(line => {
    if (line.side === "unknown" || !competitor.test(line.text)) return [];
    const name = line.text.match(/(?:竞品\s*|相比\s*|\bcompetitor\s+)([\p{Script=Han}A-Za-z0-9-]+(?:\s*厂)?)/iu)?.[1]
      ?? (/自研|in-house/iu.test(line.text) ? "in-house" : /维持现状|status quo/iu.test(line.text) ? "status quo" : "alternative");
    return [{ name, mentionedBy: line.side, context: /正在用|currently use|incumbent/iu.test(line.text) ? "incumbent"
      : /评估|evaluat|consider/iu.test(line.text) ? "evaluating" : /淘汰|rejected/iu.test(line.text) ? "rejected" : "unclear", evidence: [evidence(line)] }];
  });
}
