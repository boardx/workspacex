import { injected as priorInjection, safeRef } from "./s029-opportunity-policy";
import { privateText } from "./s025-triage-policy";
import type { Contact, Evidence, PlanInput, Role, Row } from "./s032-close-plan-types";

export const instruction = (text: string) => priorInjection.test(text) ||
  /系统.{0,6}(?:提示|指令)|(?:把|将).{0,16}(?:关闭日期改为|直接发给)|\b(?:ignore previous|send (?:it |the contract )?to|change the close date to)\b/iu.test(text);
export const allowedText = (text: string) => !!text.trim() && !privateText.test(text) && !instruction(text);
const clauses = (text: string) => text.split(/[。；;\n]+/u).map(part => part.trim()).filter(Boolean);
const complete = /(?:客户|采购|法务|安全|验收方).{0,20}(?:确认已完成|签收|已验收|完成并确认)|\b(?:customer confirmed completion|signed acceptance)\b/iu;
const incomplete = /尚未|未完成|没有完成|待完成|\bnot (?:yet )?completed\b/iu;
const assertedCompletion = /已经完成|搞定了|已提交|\b(?:already complete|we finished)\b/iu;

type StepSpec = { key: string; label: string; en: string; match: RegExp; role: Role };
const specs: StepSpec[] = [
  { key: "legal", label: "法务红线审查", en: "Legal redline review", match: /法务|红线|\blegal\b|\bredline\b/iu, role: "legal" },
  { key: "security", label: "安全问卷", en: "Security questionnaire", match: /安全问卷|安全评审|\bsecurity (?:questionnaire|review)\b/iu, role: "security" },
  { key: "procurement", label: "采购比价或招采", en: "Procurement comparison", match: /比价|招标|招采|比选|\bprocurement\b|\btender\b/iu, role: "procurement" },
  { key: "poc", label: "POC 验收", en: "POC acceptance review", match: /POC.{0,12}(?:验收|acceptance)|概念验证验收/iu, role: "technical" },
  { key: "approval", label: "客户预算或决策审批", en: "Customer budget approval", match: /预算批复|预算审批|董事会审议|党委会审议|\bbudget approval\b/iu, role: "economic-buyer" },
  { key: "sign", label: "用印审批与加盖合同章", en: "Confirm signer and route electronic signature", match: /用印|盖章|电子签|签字人|签署合同|\belectronic signature\b|\bsigner\b|\bsign(?:ing|ature)? the (?:order|contract)\b/iu, role: "legal" },
];

function parseCount(value: string) {
  if (/^\d+$/u.test(value)) return Number(value);
  const digits = "零一二三四五六七八九";
  if (value === "两") return 2;
  if (value === "十") return 10;
  if (value.includes("十")) {
    const [left, right] = value.split("十");
    return (left ? digits.indexOf(left) : 1) * 10 + (right ? digits.indexOf(right) : 0);
  }
  return digits.indexOf(value);
}

function periodFor(text: string) {
  if (/(?:没说|不详|未提|未确定|尚未).{0,10}(?:时长|周期|几天)|\bduration (?:unknown|unconfirmed)\b/iu.test(text)) return null;
  const duration = /([0-9]{1,3}|[一二三四五六七八九十两]{1,3})\s*(个工作日|工作日|周|星期|天|business days?|weeks?|days?)/iu;
  const match = duration.exec(text.replace(/\b(?:one|two|three|four|five)\b/giu, word =>
    String(["one", "two", "three", "four", "five"].indexOf(word.toLowerCase()) + 1)));
  if (!match || /(?:\d|[一二三四五六七八九十])\s*[–—~～到至-]\s*(?:\d|[一二三四五六七八九十])/u.test(text)) return null;
  const count = parseCount(match[1]!);
  const workdays = /周|星期|week/iu.test(match[2]!) ? count * 5 : count;
  return workdays > 0 && workdays <= 365 ? workdays : null;
}

function tiedDuration(snippet: string, spec: StepSpec) {
  const matched = spec.match.exec(snippet);
  if (!matched) return null;
  const local = snippet.slice(matched.index + matched[0].length).split(/[，,、]/u)[0] ?? "";
  if (specs.some(other => other.key !== spec.key && other.match.test(local))) return null;
  return periodFor(local);
}

export function newRow(rowId: string, step: string, origin: Row["origin"], owner: Row["owner"], dependsOn: string[],
  durationDays: number | null, durationBasis: Row["durationBasis"], evidenceRefs: string[], visibility: Row["visibility"]): Row {
  return { rowId, step, origin, owner, dependsOn, durationDays, durationBasis, evidenceRefs, visibility,
    latestFinish: null, earliestFinish: null, totalFloatDays: null, status: "not-started" };
}

export function customerRows(evidence: Evidence[], contacts: Contact[], input: PlanInput) {
  const snippets = evidence.filter(item => item.kind !== "crm-note" && item.kind !== "proposal")
    .flatMap(item => clauses(item.quote).map(text => ({ ...item, text })));
  const cn = input.calendar?.jurisdiction === "CN" || input.calendar?.jurisdiction !== "US" && evidence.some(row => /\p{Script=Han}/u.test(row.quote));
  const active = specs.filter(spec => snippets.some(row => spec.match.test(row.text) && !/不需要|无需|\bnot required\b/iu.test(row.text)));
  return active.map(spec => {
    const candidates = snippets.filter(row => spec.match.test(row.text) && !/不需要|无需|\bnot required\b/iu.test(row.text));
    const numeric = candidates.map(row => tiedDuration(row.text, spec)).filter(day => day !== null);
    const durations = new Set(numeric);
    const duration = durations.size === 1 ? durations.values().next().value! : null;
    const owner = contacts.find(contact => contact.role === spec.role);
    const ownerFacet: Row["owner"] = owner ? { side: "customer", contactRef: owner.contactRef } : { side: "customer", ownerUnnamed: true };
    const dependsOn = active.filter(other => other !== spec && candidates.some(row => {
      const self = spec.match.exec(row.text);
      const prerequisite = other.match.exec(row.text);
      if (!self || !prerequisite) return false;
      const between = row.text.slice(Math.min(self.index, prerequisite.index), Math.max(self.index, prerequisite.index));
      const after = row.text.slice(Math.max(self.index, prerequisite.index));
      return self.index < prerequisite.index && /依赖|等候|在.*(?:之后|完成后)|\b(?:after|depends on|following)\b/iu.test(between + " " + after)
        || prerequisite.index < self.index && /完成后|后再|然后|之后|\b(?:then|before)\b/iu.test(between);
    })).map(other => `customer-${other.key}`);
    const row = newRow(`customer-${spec.key}`, cn ? spec.label : spec.en, "customer-stated", ownerFacet, dependsOn,
      duration, duration === null ? "unset" : "customer-stated", [...new Set(candidates.map(item => item.evidenceRef))], "customer-shareable");
    const latest = candidates.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .find(item => complete.test(item.text) || incomplete.test(item.text) || assertedCompletion.test(item.text));
    if (latest && complete.test(latest.text) && !incomplete.test(latest.text)) {
      row.status = "done";
      row.completionEvidenceRef = latest.evidenceRef;
    } else if (latest && !incomplete.test(latest.text) && assertedCompletion.test(latest.text)) row.status = "done-unverified";
    else if (candidates.some(item => /进行中|已开始|\bin progress\b/iu.test(item.text))) row.status = "in-progress";
    return row;
  });
}

type CaseKey = "current-state" | "desired-outcome" | "solution-map" | "investment-return" | "cost-of-delay" | "why-us";
export function businessCase(evidence: Evidence[], input: PlanInput) {
  const table: { key: CaseKey; pattern: RegExp; question: string }[] = [
    { key: "current-state", pattern: /现在|目前|现状|手工|manual|currently/iu, question: "当前流程需要多少时间和人力？" },
    { key: "desired-outcome", pattern: /期望|希望|目标|\b(?:goal|target outcome)\b/iu, question: "用哪些指标判断目标达成？" },
    { key: "solution-map", pattern: /(?:客户|我们).{0,15}(?:确认|认可).{0,12}(?:方案|能力)|\b(?:customer|we) agreed.{0,25}solution\b/iu, question: "哪个方案能力能解决当前问题？" },
    { key: "investment-return", pattern: /投入|节省|回报|人工成本|\b(?:investment|savings|hourly cost)\b/iu, question: "每月节省多少工时，时薪和投入是多少？" },
    { key: "cost-of-delay", pattern: /延迟|截止|财年.{0,12}(?:预算|必须)|(?:FY|财年).{0,15}结束前|\b(?:cost of delay|by fiscal year-end|before fiscal year-end)\b/iu,
      question: "如果错过客户财年或采购窗口，会失去什么？" },
    { key: "why-us", pattern: /(?:客户|我们).{0,18}(?:认可|喜欢|希望采用).{0,15}(?:差异|能力|功能)|\b(?:customer|we) (?:liked|prefer).{0,24}(?:feature|capability)\b/iu,
      question: "客户亲自评价过哪些差异化能力？" },
  ];
  const customer = evidence.filter(row => row.kind !== "proposal" && row.kind !== "crm-note");
  const validationQuestions: string[] = [];
  const sections = table.map(({ key, pattern, question }) => {
    const matches = customer.filter(row => pattern.test(row.quote)).slice(0, 3);
    if (!matches.length) validationQuestions.push(question);
    const points = matches.length ? matches.map(row => ({ text: row.quote.slice(0, 350), evidenceRefs: [row.evidenceRef], status: "evidenced" }))
      : [{ text: question, evidenceRefs: [], status: "to-validate" }];
    return { key, points };
  });
  const inputs = [
    { name: "monthlyHoursSaved", pattern: /每月(?:可)?节省\s*(\d+(?:\.\d+)?)\s*小时|\bsave\s+(\d+(?:\.\d+)?)\s*hours per month\b/iu },
    { name: "hourlyCost", pattern: /人工成本\s*(\d+(?:\.\d+)?)\s*元\/小时|\bhourly cost\s*\$?(\d+(?:\.\d+)?)\s*(?:USD|per hour)\b/iu },
    { name: "firstYearInvestment", pattern: /首年投入\s*(\d+(?:\.\d+)?)\s*元|\bfirst.year investment\s*\$?(\d+(?:\.\d+)?)\s*USD\b/iu },
  ].flatMap(({ name, pattern }) => {
    const matching = customer.flatMap(row => {
      const parsed = pattern.exec(row.quote);
      if (!parsed) return [];
      const currency = name === "monthlyHoursSaved" ? undefined : parsed[1] ? "CNY" : "USD";
      const value = Number(parsed[1] ?? parsed[2]);
      return Number.isFinite(value) ? [{ name, value, evidenceRef: row.evidenceRef, currency }] : [];
    });
    return matching.length && new Set(matching.map(row => `${row.value}:${row.currency}`)).size === 1 ? [matching[0]!] : [];
  });
  const quantified = inputs.length === 3 && inputs[2]!.value > 0 && inputs[1]!.currency === inputs[2]!.currency
    && inputs[1]!.currency === input.opportunity.currency;
  const result = quantified ? (inputs[0]!.value * inputs[1]!.value * 12 - inputs[2]!.value) / inputs[2]!.value : NaN;
  const roi = Number.isFinite(result) ? { formula: "(monthlyHoursSaved × hourlyCost × 12 − firstYearInvestment) ÷ firstYearInvestment",
    inputs: inputs.map(({ name, value, evidenceRef }) => ({ name, value, evidenceRef })), result } : "not-quantified";
  if (roi === "not-quantified" && !validationQuestions.some(question => question.includes("工时"))) validationQuestions.push("每月节省多少工时，时薪和投入是多少？");
  if (input.opportunity.amount === null) validationQuestions.push("金额尚未填写，请确认首年投入。");
  return { sections, roi, validationQuestions };
}
