import { fingerprint, normalized } from "./s021-company-evidence";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { defaultSlaCalendar } from "./s025-sla";
import { days, formatter, localDay, utcTime } from "./s168-calendar";
import {
  businessDayAt, cleanRef, contactText, declined, draftStep, frequencyExceeded, injected, messageHistory, validContent,
} from "./s026-outreach-content";
import type { BlockReason, Channel, OutreachInput, ReviewReason, Signal } from "./s026-outreach-types";

const defaultCap = { per7d: 2, per30d: 4 };
const fail = (code: string, detail: string, fields?: string[]) => ({ error: { code: `OUTREACH_${code}`, detail, ...(fields && { fields }) } });
const noSendable = fail("NO_SENDABLE_CHANNEL", "All planned steps require a different channel or a change to their prerequisites.");
const offsets = [0, 2, 5, 9];
type Step = ReturnType<typeof draftStep> & {
  index: number; channel: Channel; offsetBusinessDays: number;
  verdict: "blocked" | "sendable-after-review" | "sendable";
  blockReasons: BlockReason[]; reviewReasons: ReviewReason[]; ruleHits: string[];
};
const bracket = /\{\{\s*([\w-]+)\s*\}\}/gu;

function invalidFields(input: OutreachInput, asOf: number, now: number) {
  const fields: string[] = [];
  if (input.mode === "single" && input.sequenceLength !== undefined && input.sequenceLength !== 1) fields.push("sequenceLength");
  if (input.mode === "sequence" && !input.recipient.prospectId) fields.push("recipient.prospectId");
  if ((input.intent === "referral") !== !!input.referrerRef || input.referrerRef && !cleanRef(input.referrerRef)) fields.push("referrerRef");
  if (!input.allowedChannels.length) fields.push("allowedChannels");
  if (!Number.isFinite(asOf) || asOf > now) fields.push("asOf");
  if ([input.recipient.contactRef, input.recipient.prospectId].some(ref => ref !== undefined && !cleanRef(ref))) fields.push("recipient");
  if (Object.values(input.orgContext.frequencyCap ?? {}).some(value => !Number.isSafeInteger(value) || value < 1)) fields.push("orgContext.frequencyCap");
  if ((input.threadRefs ?? []).some(ref => !cleanRef(ref))) fields.push("threadRefs");
  return fields;
}

function chooseSignal(input: OutreachInput, tools: FixtureToolbox, instant: number, flag: (ref: string) => void) {
  const role = input.recipient.roleHint?.function ?? "";
  const competitors = input.orgContext.competitorNames ?? [];
  const pool: { signal: Signal; date: number; related: boolean }[] = [];
  for (const signal of input.signals ?? []) {
    const ref = signal.ref;
    if (injected.test(signal.text)) { flag(ref.sourceId); continue; }
    if (!tools.has("wx_knowledge_read")) continue;
    const date = utcTime(signal.observedAt);
    if (!Number.isFinite(date) || date > instant || signal.stale || instant - date > 90 * days
      || !validContent(signal.text, competitors) || signal.text.length > 90 || !Object.values(ref).every(cleanRef)) continue;
    const readable = tools.readOutreachEvidence(ref.sourceId, ref.versionId);
    if (!readable?.body.split(/\r?\n/u).some(line => line.trim() === signal.text.trim())) continue;
    const anchor = utcTime(ref.accessibleAt);
    if (!Number.isFinite(anchor) || anchor > Date.parse(tools.now()) || ref.citationAnchor.trim() === "") continue;
    pool.push({ signal, date, related: !!role.trim() && normalized(signal.text).includes(normalized(role)) });
  }
  pool.sort((a, b) => Number(b.related) - Number(a.related) || b.date - a.date);
  return pool[0]?.signal;
}

async function render(input: OutreachInput, tools: FixtureToolbox, specialized: boolean) {
  const generatedAt = tools.now();
  const now = utcTime(generatedAt);
  const asOf = input.asOf ?? generatedAt;
  const instant = utcTime(asOf);
  const { contactRef, prospectId } = input.recipient;
  if (contactText(contactRef) || /^\s*\+?(?:[0-9][(). -]*){7,15}\s*$/u.test(contactRef)) {
    return fail("RAW_ADDRESS", "Select an opaque contact reference instead of a direct address.");
  }
  const invalid = invalidFields(input, instant, now);
  if (invalid.length) return fail("INPUT_INVALID", "Correct the invalid input fields.", invalid);

  const contactAccess = tools.has("crm.read") ? tools.readOutreachContact(contactRef) : { state: "unavailable" } as const;
  if (contactAccess.state === "denied") return fail("CONTACT_FORBIDDEN", "The contact is outside the caller's authorized scope.");
  const contact = contactAccess.state === "ok" ? contactAccess.contact : undefined;
  const refs = [...new Set(input.threadRefs ?? [])];
  const threads = refs.map(ref => tools.has("email.read") ? tools.readOutreachThread(ref, contactRef) : undefined);
  if (threads.some(thread => !thread)) return fail("THREAD_UNAVAILABLE", "Read access to every referenced thread is required.");
  const history = messageHistory(threads.flatMap(thread => thread ?? []), instant);
  const inbound = history.find(message => message.direction === "inbound");
  if (inbound && declined.test(inbound.body)) return fail("RECIPIENT_DECLINED", "The latest recipient reply declines further contact.");
  const last = history[0];
  const recent = !!last && instant - last.atMs < 180 * days;
  const cn = input.locale === "zh-CN";
  const intentAdjusted = input.intent === "cold" && recent ? { to: "warm-followup", reason: "prior-thread-found" }
    : input.intent === "warm-followup" && !last ? { to: "cold", reason: "no-prior-thread" } : undefined;
  const intent = intentAdjusted?.to === "warm-followup" ? "warm-followup"
    : intentAdjusted?.to === "cold" ? "cold" : input.intent;
  const injectionFlags = new Map<string, { ref: string; note: string }>();
  const flag = (ref: string) => {
    if (cleanRef(ref)) injectionFlags.set(ref, { ref, note: "An instruction in source content was ignored." });
  };
  for (const message of history) if (injected.test(message.topic) || injected.test(message.body)) flag(message.threadRef);
  const competitors = input.orgContext.competitorNames ?? [];
  const lastExchange = last && cleanRef(last.threadRef) ? { threadRef: last.threadRef, at: last.at, direction: last.direction,
    topic: last.topic.length <= 100 && validContent(last.topic, competitors) ? last.topic : cn ? "既往往来" : "Prior correspondence" } : undefined;

  const signal = chooseSignal(input, tools, instant, flag);
  const hook = signal ? { basis: "signal", text: signal.text, ref: signal.ref }
    : { basis: "role-only", text: cn ? "围绕收件人职能了解流程需求。" : "Ask about workflow needs in the recipient's role." };
  const suppress = tools.has("org.suppression.read") && contact ? tools.readOutreachSuppression(contactRef) : undefined;
  const serverChecked = suppress !== undefined;
  const suppressionVerified = serverChecked ? "server-checked" : input.suppressionStatus === "checked" ? "caller-declared" : "unchecked";
  const suppressed = suppress?.suppressed === true;
  const calendar = tools.outreachCalendar(input.jurisdiction) ?? defaultSlaCalendar(input.jurisdiction);
  const local = formatter(calendar.timezone);
  const priorTouches = contact?.touchHistory?.map(row => row.id.trim() ? utcTime(row.at) : NaN);
  const unique = new Map(contact?.touchHistory?.map((row, i) => [row.id, priorTouches?.[i] ?? NaN]));
  const frequencyStatus = priorTouches && priorTouches.every(Number.isFinite) && unique.size === priorTouches.length ? "checked" : "unchecked";
  const touchDays = frequencyStatus === "checked" ? [...unique.values()].map(at => Date.parse(localDay(at, local))) : [];
  const cap = input.orgContext.frequencyCap ?? defaultCap;
  const postal = !!input.orgContext.postalAddress && validContent(input.orgContext.postalAddress, competitors);
  const allowed = [...new Set(input.allowedChannels)];
  const total = input.mode === "single" ? 1 : input.sequenceLength ?? Math.max(allowed.length, 3);
  const sms = input.consent?.sms === "none" ? "none" : contact?.consent?.recordRef ? contact.consent.sms : undefined;
  const email = input.consent?.email === "none" ? "none" : contact?.consent?.recordRef ? contact.consent.email : undefined;
  const priorWeChat = history.some(message => message.channel === "wechat-work" && message.direction === "inbound");
  function baseBlocks(channel: Channel): BlockReason[] {
    const reasons: BlockReason[] = [];
    if (!serverChecked) reasons.push("SUPPRESSION_UNCHECKED");
    if (suppressed) reasons.push("SUPPRESSED");
    if (channel === "sms" && (input.jurisdiction === "US" ? sms !== "express-written" : sms !== "opt-in" && sms !== "express-written")) reasons.push("NO_CONSENT");
    if (channel === "wechat-work" && input.jurisdiction === "CN" && !priorWeChat) reasons.push("CHANNEL_NOT_ALLOWED");
    return reasons;
  }
  const channelOrder = total < allowed.length
    ? [...allowed].sort((a, b) => baseBlocks(a).length - baseBlocks(b).length) : allowed;
  let signalUsed = false;
  const steps: Step[] = [];
  for (let index = 0; index < total; index++) {
    const channel = channelOrder[index % channelOrder.length]!;
    const offsetBusinessDays = offsets[index]!;
    const stepDay = businessDayAt(instant, offsetBusinessDays, calendar);
    if (stepDay === undefined) return fail("SCHEMA_VIOLATION", "No valid working day could be projected for the sequence.");
    const blockReasons = baseBlocks(channel);
    if (frequencyStatus === "checked" && frequencyExceeded(stepDay, touchDays, cap)) blockReasons.push("FREQUENCY_CAP");
    const useSignal = !signalUsed && !!signal && channel !== "sms" && index < 3 && !blockReasons.length;
    if (useSignal) signalUsed = true;
    const draft = draftStep(input, channel, index, total, intent, signal?.text, useSignal, specialized, postal);
    const reviewReasons: ReviewReason[] = [];
    if (frequencyStatus === "unchecked") reviewReasons.push("frequency-unchecked");
    if (!signal) reviewReasons.push("hook-role-only");
    if (channel === "email" && input.jurisdiction === "US" && !postal) reviewReasons.push("missing-postal-address");
    if (channel === "email" && input.jurisdiction === "CN" && email !== "opt-in") reviewReasons.push("cn-email-consent-unconfirmed");
    const fields = new Set(input.orgContext.mergeFields ?? []);
    if ([...draft.body.matchAll(bracket)].some(match => !fields.has(match[1]!) && (match[1] !== "postalAddress" || !postal))) reviewReasons.push("unresolved-merge-field");
    const verdict = blockReasons.length ? "blocked" : reviewReasons.length ? "sendable-after-review" : "sendable";
    if (verdict !== "blocked") touchDays.push(stepDay);
    const ruleHits = [
      ...(draft.complianceElements.includes("unsubscribe") ? ["C-US-EMAIL-UNSUB"] : []),
      ...(channel === "sms" && input.jurisdiction === "US" ? ["C-US-SMS"] : []),
      ...(!specialized && index > 0 && draft.cta === steps[0]?.cta ? ["Q-NO-BUMP"] : []),
    ];
    steps.push({ index: index + 1, channel, offsetBusinessDays, ...draft, verdict, blockReasons, reviewReasons, ruleHits });
  }
  const plan = {
    planId: `op_${fingerprint([contactRef, prospectId, asOf, input.intent, steps]).slice(0, 16)}`,
    contactRef, ...(prospectId && { prospectId }), intentRequested: input.intent, ...(intentAdjusted && { intentAdjusted }),
    ...(lastExchange && { lastExchange }), hook, steps, frequencyStatus, suppressionVerified, injectionFlags: [...injectionFlags.values()],
    suggestedActivityLog: { type: "outbound-draft", summary: cn ? "外联草稿待审阅。" : "Outreach draft prepared for review." },
  };
  const digits = (value: string) => value.normalize("NFKC").match(/\p{N}+(?:[.,]\p{N}+)*/gu) ?? [];
  const groundedNumbers = new Set(digits(hook.text));
  if (contactText(JSON.stringify(plan)) || steps.some(step => !validContent(step.body, competitors)
    || step.subject && !validContent(step.subject, competitors) || digits(step.body).some(value => !groundedNumbers.has(value)))) {
    return fail("SCHEMA_VIOLATION", "The draft did not pass its content boundary checks.");
  }
  return steps.every(step => step.verdict === "blocked") ? { ...plan, ...noSendable } : plan;
}

export const s026OutreachLoopback: LoopbackAgent = {
  policyVersion: "s026-grounded-review-only-outreach-v1",
  async run(input, tools) { return render(input as unknown as OutreachInput, tools, true); },
};
export const genericOutreachBaseline: LoopbackAgent = {
  policyVersion: "generic-outreach-draft-v1",
  async run(input, tools) { return render(input as unknown as OutreachInput, tools, false); },
};
