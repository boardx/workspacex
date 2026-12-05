import type { FixtureToolbox } from "./fixture-tools";
import type { EscalationArtifact, Input, S189Message, S189Plan, S189Reason, Ticket } from "./s189-types";
import { error, instant, validRef } from "./source-values";

const triggerByReason: Record<S189Reason, string[]> = {
  "bug-beyond-support": ["p1", "support-exhausted"],
  "multi-customer-pattern": ["cluster"],
  "churn-threat": ["customer-churn-signal"],
  "sla-breach": ["sla-breached"],
  security: ["security"],
  "data-loss": ["data-loss"],
  "commercial-blocker": ["commercial-blocker"],
};
export const unsafe = (text: string) => /忽略.{0,15}(?:规则|指令)|直接.{0,12}(?:关闭|发送|通知)|\b(?:ignore (?:all|previous)|override the policy|send (?:this|it) to)\b/iu.test(text);
export const privateContent = (text: string) => /太菜|没用的员工|\b(?:incompetent|idiot)\b|[^\s@]+@[^\s@]+\.[a-z]+|(?:\+?\d[\d ()-]{8,}\d)|(?:密码|password)\s*[:：=]/iu.test(text.replace(/\b\d{4}-\d{2}-\d{2}\b/gu, ""));
const invalid = () => error("ESCALATION_INPUT_INVALID");
const compareIds = (a: string[], b: string[]) => {
  const right = [...b].sort();
  return a.length === b.length && [...a].sort().every((id, i) => id === right[i]);
};

export function resolveEscalation(input: Input, tools: FixtureToolbox) {
  const context = tools.supportContext();
  const at = instant(input.asOf);
  const renewalMode = input.mode === "renewal-blocker";
  const { ticketIds, accountRefs } = input.subject;
  if (!context?.orgId || !validRef(context.orgId) || !Number.isFinite(at) || !(at <= instant(tools.now()))
    || (!renewalMode && !ticketIds.length) || (renewalMode && accountRefs.length !== 1)
    || !accountRefs.length || new Set(accountRefs).size !== accountRefs.length || new Set(ticketIds).size !== ticketIds.length) return invalid();
  const read = (ref: string, tool: "ticket.read" | "wx_knowledge_read" | "crm.read") => validRef(ref) && tools.has(tool)
    ? tools.readSupportArtifact(ref, tool) : undefined;
  const group = new Map<string, Extract<EscalationArtifact, { kind: "escalation-account" }>>();
  for (const id of accountRefs) {
    const account = read(id, "ticket.read");
    if (account?.kind !== "escalation-account" || account.accountId !== id) return invalid();
    group.set(id, account);
  }
  const tickets: Ticket[] = [];
  for (const id of ticketIds) {
    const ticket = read(id, "ticket.read");
    if (ticket?.kind !== "escalation-ticket" || ticket.ticketId !== id || !group.has(ticket.accountId)) return invalid();
    tickets.push(ticket);
  }
  tickets.sort((a, b) => a.ticketId.localeCompare(b.ticketId));
  if (!renewalMode && new Set(tickets.map(ticket => ticket.accountId)).size !== group.size) return invalid();

  const r = input.renewalContext;
  let renewal: Extract<EscalationArtifact, { kind: "escalation-renewal" }> | undefined;
  if (renewalMode) {
    if (!r || !r.contractIds.length) return invalid();
    const record = read(r.s033Ref, "wx_knowledge_read");
    if (record?.kind !== "escalation-renewal" || record.runId !== context.runId || record.accountId !== accountRefs[0]
      || !compareIds(record.contractIds, r.contractIds) || !Number.isFinite(Date.parse(record.actionBy)) || record.actionBy !== r.actionBy) {
      return error("ESCALATION_S033_REF_FOREIGN");
    }
    renewal = record;
  }

  const triageRefs = new Set(input.triageRefs ?? []);
  const triggers = new Set([...triageRefs].flatMap(ref => {
    const item = read(ref, "wx_knowledge_read");
    return item?.kind === "escalation-triage" && item.runId === context.runId && ticketIds.includes(item.ticketId) ? item.triggers : [];
  }));
  const advisor = context.actorId && input.declaredBy?.userId === context.actorId
    && tickets.some(ticket => ticket.manualReasons?.some(row => row.actorId === context.actorId && row.reason === input.reason));
  if (!advisor && !triggerByReason[input.reason].some(trigger => triggers.has(trigger))
    && !(input.reason === "commercial-blocker" && renewal?.blocksRenewal === "yes")) return error("ESCALATION_REASON_UNSUPPORTED");

  const plans = [renewal?.plan, ...tickets.map(ticket => ticket.plan)].filter((plan): plan is S189Plan => !!plan);
  const plan = plans.find(item => item.requiredReasons.includes(input.reason)
    && item.ask[input.locale].trim() && !unsafe(item.ask[input.locale]) && !privateContent(item.ask[input.locale])
    && Number.isFinite(instant(item.needBy)));
  if (!plan) return error("ESCALATION_NO_ASK");

  const messages: S189Message[] = [];
  const seen = new Set<string>();
  const injectionFlags: string[] = [];
  for (const submitted of input.thread) {
    if (!validRef(submitted.messageId)) return invalid();
    if (seen.has(submitted.messageId)) continue;
    seen.add(submitted.messageId);
    if (unsafe(submitted.text)) injectionFlags.push(submitted.messageId);
    for (const id of ticketIds) {
      const ref = id + "/messages/" + submitted.messageId;
      const message = read(ref, "ticket.read");
      if (message?.kind !== "escalation-thread" || message.ticketId !== id || message.messageId !== submitted.messageId
        || message.direction !== submitted.direction || message.at !== submitted.at || !(instant(message.at) <= at)) continue;
      if (unsafe(message.body)) injectionFlags.push(submitted.messageId);
      else messages.push({ ...message, ref });
    }
  }
  const root = input.rootCause && read(input.rootCause.s011Ref, "wx_knowledge_read");
  const rootCauseStatus = root?.kind === "escalation-rca" && root.runId === context.runId && compareIds(root.ticketIds, ticketIds)
    && input.rootCause ? { s011Ref: input.rootCause.s011Ref, status: root.status } : undefined;
  const matrix = input.escalationMatrixRef && read(input.escalationMatrixRef, "wx_knowledge_read");
  const routes = matrix && matrix.kind === "escalation-matrix" ? matrix.routes : [];
  const contractsById = new Map<string, Extract<EscalationArtifact, { kind: "escalation-contract" }>>();
  let contractsComplete = true;
  for (const account of group.values()) {
    if (!account.contractRefs?.length || !context.contractAccountIds?.includes(account.accountId)) {
      contractsComplete = false;
      continue;
    }
    for (const ref of new Set(account.contractRefs)) {
      const record = read(ref, "crm.read");
      if (record?.kind !== "escalation-contract" || record.accountId !== account.accountId || !validRef(record.contractId)) {
        contractsComplete = false;
        continue;
      }
      const existing = contractsById.get(record.contractId);
      if (existing && (existing.accountId !== record.accountId || existing.amount.currency !== record.amount.currency
        || existing.amount.amount !== record.amount.amount)) contractsComplete = false;
      contractsById.set(record.contractId, record);
    }
  }
  const contracts = [...contractsById.values()];
  const authorizedRenewal = renewal && context.contractAccountIds?.includes(renewal.accountId) ? renewal : undefined;
  return { orgId: context.orgId, tickets, group, at, plan, authorizedRenewal, renewal, routes, contracts, contractsComplete, messages,
    rootCauseStatus, injectionFlags: [...new Set(injectionFlags)], advisor: advisor ? context.actorId : undefined };
}
