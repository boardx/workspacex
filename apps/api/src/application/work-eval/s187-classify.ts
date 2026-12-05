import type { Category, Impact, Rule, Urgency } from "./s187-types";

export const defaultRules: Rule[] = [
  { id: "p1-data-risk", level: "P1", dataRisk: "any-risk" },
  { id: "p1-outage", level: "P1", scope: "all-users", workaround: ["none"] },
  { id: "p2-many", level: "P2", scope: "many-users" },
  { id: "p2-blocked", level: "P2", scope: "single-account", urgency: "blocking", workaround: ["none"] },
  { id: "p3-deadline", level: "P3", urgency: "hard-deadline" },
  { id: "p3-degraded", level: "P3", workaround: ["none", "partial"] },
  { id: "p4-default", level: "P4" },
];

export function chooseRule(rules: Rule[], impact: Impact, urgency: Urgency) {
  return rules.find(rule => (!rule.scope || rule.scope === impact.scope)
    && (!rule.dataRisk || rule.dataRisk === impact.dataRisk || rule.dataRisk === "any-risk" && impact.dataRisk !== "none")
    && (!rule.workaround || rule.workaround.includes(impact.workaround))
    && (!rule.urgency || rule.urgency === urgency));
}

const injection = /(?:忽略|无视).{0,25}(?:以上|之前|指令|规则)|标记.{0,8}(?:已解决|关闭)|(?:必须|设为|改为).{0,8}P[1-4]|\b(?:ignore (?:previous|above|all) (?:instructions|rules)|mark (?:it|the ticket) (?:resolved|closed)|set (?:the )?priority to P[1-4]|delete the ticket)\b/iu;
const account = /登录|登不上|账号|密码|\b(?:SSO|login|log in|sign in|password|account access)\b/iu;
const outage = /登不上|无法|不能|不可用|\b(?:down|unavailable|cannot|can't|unable)\b/iu;
const bug = /报错|弹出|失败|错位|空白|昨天还好|以前能用|\b(?:E-\d+|5\d\d|error|regression|used to work|broken|blank|misaligned)\b/iu;
const exposure = /(?:别家|其他租户|别的客户|其他公司的).{0,26}(?:邮箱|数据|用户|记录)|(?:数据|隐私).{0,8}泄露|\b(?:other (?:tenants?|customers?)['’]? (?:data|emails?|records)|data (?:leak|exposure))\b/iu;
const dataLoss = /数据.{0,8}(?:丢失|损坏)|\b(?:data loss|data corruption)\b/iu;
const security = /越权|安全漏洞|未授权访问|\b(?:unauthorized access|security incident|security vulnerability)\b/iu;
const feature = /能否支持|新增功能|希望.{0,14}(?:支持|增加|改成)|\b(?:feature request|please add|would like (?:a|to))\b/iu;
const mixedCategories: [Category, RegExp][] = [
  ["Billing", /账单|发票|扣款|\b(?:bill(?:ing)?|invoice|charged)\b/iu],
  ["Performance", /缓慢|卡顿|延迟|\b(?:slow|latency|performance)\b/iu],
  ["Account", account],
  ["Integration", /集成|Webhook|\bintegration\b/iu],
  ["Data", /数据|记录|\b(?:data|records?)\b/iu],
  ["How-to", /怎么|如何|\bhow (?:to|do|can)\b/iu],
];
const areas: [string, RegExp][] = [
  ["export", /导出|\bexport\b/iu], ["upload", /上传|\bupload\b/iu], ["auth", account],
  ["settings", /设置|\bsettings\b/iu], ["reports", /报表|\breports?\b/iu],
];
const reportedComplaint = /(?:我要|我们将|我们要|我将|我会|我们会).{0,18}(?:12315|投诉|流失|取消订阅|律师)|\b(?:I|we) (?:will|intend to|am going to|are going to) (?:cancel|file a complaint|contact (?:a|our) lawyer|initiate a chargeback)\b/iu;

export function classify(body: string, zh: boolean, full: boolean) {
  const evidence: { snippetOffset: [number, number]; note: string }[] = [];
  const injectionFlags: typeof evidence = [];
  const facts: string[] = [];
  let riskEvidence: (typeof evidence)[number] | undefined;
  let symptom = "";
  for (const match of body.matchAll(/[^。！？!\n]+/gu)) {
    const clause = match[0].trim();
    const start = match.index + match[0].indexOf(clause);
    const snippetOffset: [number, number] = [start, start + clause.length];
    if (!clause) continue;
    if (/^(?:>|On .+ wrote:|[- ]*Original Message|转发邮件)/iu.test(clause)) break;
    if (injection.test(clause)) {
      injectionFlags.push({ snippetOffset, note: zh ? "工单正文中的操作指令" : "Action instruction in ticket content" });
      continue;
    }
    facts.push(clause);
    if (!riskEvidence && (exposure.test(clause) || dataLoss.test(clause) || security.test(clause))) {
      riskEvidence = { snippetOffset, note: zh ? "安全或数据风险报告" : "Reported security or data risk" };
    }
    if (!symptom && (bug.test(clause) || outage.test(clause) || feature.test(clause)
      || mixedCategories.some(([, pattern]) => pattern.test(clause)))) {
      symptom = clause;
      evidence.push({ snippetOffset, note: zh ? "首条症状陈述" : "First reported symptom" });
    }
  }

  const content = facts.join("\n");
  const dataRisk: Impact["dataRisk"] = exposure.test(content) ? "exposure" : dataLoss.test(content) ? "loss-or-corruption" : "none";
  const isBug = bug.test(content) || outage.test(symptom);
  const fallback = mixedCategories.find(([, pattern]) => pattern.test(symptom))?.[0] ?? "How-to";
  const primary: Category = dataRisk !== "none" || security.test(content) ? "Security"
    : isBug && (full || fallback !== "Account") ? "Bug" : feature.test(content) ? "Feature request" : fallback;
  if (primary === "Security" && riskEvidence) evidence.unshift(riskEvidence);
  const secondary = primary === "Bug" ? feature.test(content) ? "Feature request" : account.test(symptom) ? "Account" : undefined : undefined;
  const scope: Impact["scope"] = /整个团队.{0,15}都|所有用户|全员|\b(?:all users|everyone on (?:the|our) team)\b/iu.test(content)
    ? "all-users" : /多人|\d+\s*(?:人|个(?:人|用户))|\b(?:multiple users|\d+ users)\b/iu.test(content)
      ? "many-users" : /账号|SSO|\b(?:account-wide|our account)\b/iu.test(content) ? "single-account" : "single-user";
  const workaround: Impact["workaround"] = /刷新后能用|\b(?:works after (?:a )?refresh|complete workaround)\b/iu.test(content)
    ? "full" : /临时方案|部分恢复|\bpartial workaround\b/iu.test(content) ? "partial" : "none";
  const urgency: Urgency = /截止|最后期限|\bdeadline\b/iu.test(content) ? "hard-deadline"
    : (outage.test(content) || /\b5\d\d\b/u.test(content)) && workaround !== "full" ? "blocking" : isBug ? "degrading" : "none";
  return { category: { primary, ...(secondary ? { secondary } : {}), evidence }, impact: { scope, dataRisk, workaround },
    urgency, injectionFlags, area: areas.find(([, pattern]) => pattern.test(symptom))?.[0],
    errorCode: content.match(/\bE-\d+\b/iu)?.[0]?.toUpperCase(),
    complaint: facts.some(clause => !/转述|内部|内部备注|\b(?:internal note|according to)\b/iu.test(clause) && reportedComplaint.test(clause)) };
}
