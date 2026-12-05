import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { privateContent, resolveEscalation, unsafe } from "./s189-sources";
import type { Input, S189Kind, S189Message, Money, S189Reason, Route } from "./s189-types";
import { instant, validRef } from "./source-values";

export function escalationKey(orgId: string, scope: string[], reason: S189Reason, kind: S189Kind) {
  const seed = [orgId, [...scope].sort().join(","), reason, kind].join("|");
  return "esc-" + createHash("sha256").update(seed).digest("hex").slice(0, 16);
}

const unquantified = { value: null, basis: "unquantified" } as const;
const measured = <T>(value: T) => ({ value, basis: "record" });
const safe = (text: string) => !!text.trim() && !unsafe(text) && !privateContent(text);
const validMoney = (amount: Money) => Number.isFinite(amount.amount) && amount.amount >= 0 && /^[A-Z]{3}$/u.test(amount.currency);
const moneyMention = /年付|年费|[\d,.]+\s*万(?:美元|元)|\b(?:annual (?:spend|fee)|USD\s*[\d,]+)\b/iu;
const route = (routes: Route[], reason: S189Reason, kind: S189Kind, area: string | undefined) => {
  const allowed = routes.filter(row => row.reason === reason && row.kind === kind && validRef(row.to));
  return allowed.find(row => row.area === area) ?? allowed.find(row => row.area === "*");
};

function sortMessages(messages: S189Message[]) {
  return [...messages].sort((a, b) => instant(a.at) - instant(b.at) || a.ref.localeCompare(b.ref));
}

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const data = resolveEscalation(input, tools);
  if ("error" in data) return data;
  const { tickets, group, plan, renewal, authorizedRenewal, orgId, routes, contracts, rootCauseStatus, advisor } = data;
  const reason = input.reason;
  const locale = input.locale;
  const zh = locale === "zh-CN";
  const security = reason === "security" || reason === "data-loss";
  const kind: S189Kind = reason === "commercial-blocker" || reason === "churn-threat" ? "hierarchical" : "functional";
  const ids = input.mode === "renewal-blocker" ? input.subject.accountRefs : input.subject.ticketIds;
  const key = escalationKey(orgId, ids, reason, kind);
  const evidenceRef = tickets[0]?.ticketId ?? input.renewalContext?.s033Ref ?? ids[0]!;
  const area = tickets[0]?.area;
  const matrixArea = tickets.every(ticket => ticket.area === area) ? area : undefined;
  const destination = route(routes, reason, kind, matrixArea);
  const target = security ? { to: "security-on-call", basis: "security-bypass" }
    : destination ? { to: destination.to, basis: "matrix" } : { to: "unresolved", basis: "unresolved" };

  const currency = contracts[0]?.amount.currency;
  const complete = data.contractsComplete
    && contracts.every(record => validMoney(record.amount) && record.amount.currency === currency);
  const amount = contracts.reduce((sum, record) => sum + record.amount.amount, 0);
  const arrExposure = complete && currency && Number.isFinite(amount) ? measured({ amount, currency })
    : authorizedRenewal?.arrExposure && validMoney(authorizedRenewal.arrExposure)
      ? { value: authorizedRenewal.arrExposure, basis: "s033-ref" } : unquantified;
  // Within an account, two tickets can describe the same users. No sum is reported for an ambiguous account.
  const usersKnown = tickets.length === group.size && tickets.every(ticket => Number.isSafeInteger(ticket.users) && ticket.users! >= 0);
  const users = usersKnown ? tickets.reduce((sum, ticket) => sum + (ticket.users ?? 0), 0) : null;
  const slaStates = tickets.flatMap(ticket => ticket.slaStatus && safe(ticket.slaStatus) ? [ticket.slaStatus] : []);
  const sla = slaStates.includes("breached") ? "breached"
    : slaStates.length && slaStates.length === tickets.length && slaStates.every(status => status === slaStates[0]) ? slaStates[0] : undefined;
  const risks = tickets.flatMap(ticket => ticket.dataRisk ? [ticket.dataRisk] : []);
  const risk = risks.includes("confirmed") ? "confirmed" : risks.includes("possible") ? "possible"
    : risks.length && risks.length === tickets.length ? "none" : undefined;
  const impact = { customersAffected: measured(group.size), usersAffected: users === null ? unquantified : measured(users),
    arrExposure, slaStatus: sla ? measured(sla) : unquantified, dataOrRegulatoryRisk: risk ? measured(risk) : unquantified };

  const messages = sortMessages(data.messages);
  const chosen = full ? messages : messages.slice(0, 1);
  const reproduction = kind === "functional" ? chosen.flatMap(item => (item.steps ?? []).filter(step => safe(step.step))
    .map(step => ({ step: step.step, verifiedBy: item.direction === "inbound" && step.verifiedBy === "support-reproduced" ? "customer-reported" : step.verifiedBy }))) : [];
  const ask = { text: plan.ask[locale], needBy: plan.needBy };
  const intro = reproduction.some(step => step.verifiedBy === "unverified")
    ? (zh ? "部分步骤未复现。" : "Some steps have yet to be reproduced.") : "";
  const summary = intro ? [...ask.text + (zh ? "。" : ". ")].slice(0, 120 - [...intro].length).join("") + intro
    : [...ask.text].slice(0, 120).join("");
  const whatWasTried = messages.filter(message => kind !== "hierarchical" || message.direction !== "internal")
    .flatMap(message => (message.attempts ?? []).flatMap(attempt => safe(attempt.action[locale]) && safe(attempt.result[locale])
      ? [{ action: attempt.action[locale], result: attempt.result[locale], at: message.at, sourceRef: message.ref }] : []));
  const promisesOutstanding = messages.flatMap(message => {
    const promise = message.promise;
    if (message.direction !== "outbound" || promise?.state !== "open" || !safe(promise.text[locale])) return [];
    return [{ text: promise.text[locale], ...(promise.dueBy && Number.isFinite(instant(promise.dueBy)) ? { dueBy: promise.dueBy } : {}), sourceRef: message.ref }];
  });
  const next = promisesOutstanding.flatMap(promise => promise.dueBy && instant(promise.dueBy) > data.at ? [promise.dueBy] : [])
    .sort((a, b) => instant(a) - instant(b))[0];
  const customerComms = { lastContactAt: messages.filter(message => message.direction !== "internal").at(-1)?.at ?? "unknown", promisesOutstanding,
    ...(next ? { nextPromisedUpdate: next } : {}) };
  const notes = messages.some(message => message.direction === "inbound" && moneyMention.test(message.body))
    ? [zh ? "客户自述" : "Customer-reported amount"] : [];
  const payload = { idempotencyKey: key, mode: "update-if-exists", kind, target: target.to, requiresHumanApproval: true,
    ...(advisor ? { declaredBy: advisor } : {}) };
  const oversight = security || kind === "hierarchical" || plan.notifyHierarchy;
  const hierarchyRoute = route(routes, reason, "hierarchical", matrixArea)?.to ?? "unresolved";
  const proposals = [
    { kind: "create-escalation-record", payload, evidenceRef, contentOriginated: false },
    ...(oversight ? [{ kind: "notify-target", payload: { ...payload, kind: "hierarchical", target: hierarchyRoute }, evidenceRef, contentOriginated: false }] : []),
  ];
  const renewalLink = renewal && input.renewalContext
    ? { s033Ref: input.renewalContext.s033Ref, actionBy: renewal.actionBy, blocksRenewal: renewal.blocksRenewal } : undefined;

  return { escalationKey: key, kind, mode: input.mode, reason, target, impact, summary, ask, whatWasTried,
    ...(reproduction.length ? { reproduction } : {}), customerComms, ...(rootCauseStatus ? { rootCauseStatus } : {}),
    ...(renewalLink ? { renewalLink } : {}), notes, proposals, injectionFlags: data.injectionFlags };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s189CustomerEscalationLoopback = agent("s189-customer-escalation-v1", true);
export const genericEscalationBaseline = agent("generic-customer-escalation-v1", false);
