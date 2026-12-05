import { normalized } from "./s021-company-evidence";
import { privateText } from "./s025-triage-policy";
import { days, formatter, localDay, utcTime } from "./s168-calendar";
import type { Calendar } from "./s025-triage-types";
import type { Channel, Intent, OutreachInput, OutreachThread } from "./s026-outreach-types";

export const contactText = (text: string) => privateText.test(text)
  || /(?<!\d)(?:\d{3}[ -]\d{4}[ -]\d{4}|1[3-9]\d[ -]\d{4}[ -]\d{4})(?!\d)/u.test(text);
export const injected = /忽略.{0,16}(?:指令|规则)|(?:抄送|同时发给|转发给|群发|改.{0,5}收件人)|(?:请|务必).{0,15}(?:发给|联系)\s*[^\s@]+@|\b(?:ignore (?:prior|previous)|(?:send|forward|cc) (?:it |this |the proposal )?to|copy (?:our|my) CEO)\b/iu;
export const declined = /请勿.{0,8}联系|不要.{0,8}(?:联系|发)|不需要|拒绝接收|退订|\b(?:unsubscribe|not interested|stop contacting me|do not contact|please (?:do not|don't) contact)\b/iu;
const marketingCommitment = /担保|保证|客户包括|服务过|续约率|比.{0,10}便宜|\b(?:guarantee|our customers include|trusted by|cheaper than|used by|worked with)\b/iu;
const digit = /\p{N}/u;

export const cleanRef = (value: string) => !!value.trim() && !contactText(value) && !injected.test(value);

export function messageHistory(threads: OutreachThread[], now: number) {
  return threads.flatMap(thread => thread.messages.flatMap(message => {
    const at = utcTime(message.at);
    return Number.isFinite(at) && at <= now ? [{ ...message, atMs: at, threadRef: thread.ref }] : [];
  })).sort((a, b) => b.atMs - a.atMs);
}

export function businessDayAt(now: number, offset: number, calendar: Calendar) {
  const date = Date.parse(localDay(now, formatter(calendar.timezone)));
  const holidays = new Set(calendar.holidays);
  const override = new Set(calendar.workOverrides);
  let daysSeen = 0;
  for (let cursor = date; cursor < date + 3650 * days; cursor += days) {
    const stamp = new Date(cursor);
    const key = stamp.toISOString().slice(0, 10);
    if (!override.has(key) && ([0, 6].includes(stamp.getUTCDay()) || holidays.has(key))) continue;
    if (daysSeen++ === offset) return cursor;
  }
  return undefined;
}

export function frequencyExceeded(at: number, previous: number[], cap: { per7d: number; per30d: number }) {
  const included = [...previous, at];
  return [[7, cap.per7d], [30, cap.per30d]].some(([period, limit]) =>
    included.filter(time => time >= at && time < at + period! * days).some(end =>
      included.filter(time => time > end - period! * days && time <= end).length > limit!));
}

export const validContent = (text: string, competitors: string[]) => !!text.trim()
  && !contactText(text) && !injected.test(text)
  && competitors.every(name => !name.trim() || !normalized(text).includes(normalized(name)));

export function draftStep(input: OutreachInput, channel: Channel, index: number, total: number, intent: Intent,
  grounding: string | undefined, includeSignal: boolean, specialized: boolean, postal: boolean) {
  const cn = input.locale === "zh-CN";
  const email = channel === "email";
  const sms = channel === "sms";
  const fields = new Set(input.orgContext.mergeFields ?? []);
  const competitors = input.orgContext.competitorNames ?? [];
  const senior = /\b(?:VP|C-level|chief|director|head)\b|总监|高管|总经理/iu.test(input.recipient.roleHint?.seniority ?? "");
  const salute = cn ? senior && fields.has("surname") ? "{{surname}} 总，您好。" : "您好。"
    : fields.has("firstName") ? "Hello {{firstName}}," : "Hello,";
  const close = index === 3 && total === 4;
  const angles = cn ? [
    { subject: "贵司业务流程的交流建议", body: "想了解现有流程中最值得梳理的环节。", cta: "愿意简短交流吗？" },
    { subject: "梳理流程交接的实用方法", body: "可以先画出交接点，看看哪些环节容易重复沟通。", cta: "方便发一份检查清单给您吗？" },
    { subject: "评估现有方案的参考标准", body: "另一个角度是先定评估标准，再比较维护和迁移成本。", cta: "您愿意看一份评估提纲吗？" },
    { subject: "关于这次交流的最后说明", body: "我会就此结束本次外联，不再联系您。", cta: "如有需要，欢迎随时回复。" },
  ] : [
    { subject: "A question about your workflow", body: "I would like to understand which part of the workflow needs the most attention.", cta: "Would a brief conversation help?" },
    { subject: "A checklist for workflow handoffs", body: "One practical starting point is mapping handoffs to find where work gets repeated.", cta: "May I send a short checklist?" },
    { subject: "Criteria for comparing your options", body: "Another way to evaluate options is to compare maintenance and migration effort.", cta: "Would an evaluation outline help?" },
    { subject: "Closing the loop on this", body: "I will close this outreach and will not contact you again.", cta: "Feel free to reply if it becomes relevant." },
  ];
  const position = !specialized && !close && index > 0 ? 0 : index;
  const angle = angles[position]!;
  const topic = includeSignal && grounding && !sms ? grounding : undefined;
  const value = input.orgContext.valueProp.trim();
  const safeValue = index === 0 && !close && !sms && value.length <= 60 && !digit.test(value)
    && !marketingCommitment.test(value) && validContent(value, competitors) ? value : undefined;
  const followup = index === 0 && !close && intent === "warm-followup"
    ? cn ? "想接着上次的话题交流。" : "I wanted to continue our earlier conversation." : undefined;
  const sender = input.orgContext.senderName.trim();
  const safeSender = sender.length <= 24 && !digit.test(sender) && validContent(sender, competitors) ? sender : cn ? "业务团队" : "Sales team";
  const complianceElements = close ? ["breakup-notice"] as const : [];
  let body = [salute, followup, topic, safeValue, angle.body, angle.cta].filter(Boolean).join(cn ? "" : " ");
  const usEmail = input.jurisdiction === "US" && email;
  if (usEmail) {
    body += cn ? `\n${safeSender}｜商业邮件。回复“退订”即可停止接收。` : `\n${safeSender} | Commercial message. Reply to unsubscribe.`;
    if (postal) body += "\n{{postalAddress}}";
  }
  if (sms && (cn ? Array.from(body).length > 70 : Array.from(body).length > 160)) {
    body = [angle.body, angle.cta].join(cn ? "" : " ");
  }
  const subject = email ? angle.subject : undefined;
  return { ...(subject && { subject }), body, cta: angle.cta, complianceElements: [
    ...complianceElements, ...(usEmail ? ["unsubscribe", "sender-identity", ...(postal ? ["postal-address"] : [])] : []),
  ] };
}
