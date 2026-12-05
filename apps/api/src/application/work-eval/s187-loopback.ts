import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { calculateSla } from "./s187-calendar";
import { chooseRule, classify, defaultRules } from "./s187-classify";
import type { Input, SupportArtifact, Ticket } from "./s187-types";
import { error, instant, validRef } from "./source-values";

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const batch = input.mode === "batch-audit";
  const tickets = batch ? input.tickets : input.ticket ? [input.ticket] : [];
  if (batch && tickets && tickets.length > 200) return error("TRIAGE_BATCH_TOO_LARGE");
  if (!tickets?.length || (batch ? !!input.ticket : !!input.tickets) || new Set(tickets.map(ticket => ticket.ticketId)).size !== tickets.length
    || tickets.some(ticket => !validRef(ticket.ticketId) || (batch && ticket.origin === "uploaded"))) return error("TRIAGE_INPUT_INVALID");
  const now = instant(tools.now());
  const policy = input.policy;
  try { new Intl.DateTimeFormat("en", { timeZone: policy.timeZone }); } catch { return error("TRIAGE_INPUT_INVALID"); }
  const read = (ref: string | undefined, tool: "ticket.read" | "wx_knowledge_read") =>
    ref && validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;
  const loaded: { ticket: Ticket; record?: Extract<SupportArtifact, { kind: "ticket" }> }[] = [];
  for (const ticket of tickets) {
    if (ticket.origin === "uploaded") {
      loaded.push({ ticket: { ...ticket, accountRef: undefined, productAreaHint: undefined } });
      continue;
    }
    const record = read(ticket.ticketId, "ticket.read");
    if (record?.kind !== "ticket" || record.ticket.ticketId !== ticket.ticketId
      || ticket.accountRef && ticket.accountRef !== record.ticket.accountRef) return error("TRIAGE_TICKET_NOT_VISIBLE");
    loaded.push({ ticket: record.ticket, record });
  }
  if (loaded.some(({ ticket }) => !ticket.body.trim() || !(instant(ticket.receivedAt) < now))) return error("TRIAGE_INPUT_INVALID");
  const table = read(policy.priorityRuleTableRef, "wx_knowledge_read");
  if (policy.priorityRuleTableRef && (table?.kind !== "priority" || table.version !== policy.policyVersion)) return error("TRIAGE_POLICY_MISSING");
  const routingTable = read(policy.routingTableRef, "wx_knowledge_read");
  const slaPolicy = read(policy.slaPolicyRef, "wx_knowledge_read");
  const context = tools.supportContext();
  const calendar = policy.workCalendarRef && context && tools.has("calendar.read")
    ? tools.workCalendar(policy.workCalendarRef, context.projectId) : null;
  const candidates = (input.candidates ?? []).flatMap(candidate => {
    const found = read(candidate.sourceRecordRef, candidate.kind === "ticket" ? "ticket.read" : "wx_knowledge_read");
    return found?.kind === "candidate" && found.runId === context?.runId
      && found.record.kind === candidate.kind && found.record.id === candidate.id
      && found.record.sourceRecordRef === candidate.sourceRecordRef && validRef(found.record.id) ? [found] : [];
  });
  const zh = input.locale === "zh-CN";
  const results = [];
  for (const { ticket, record } of loaded) {
    const receivedAt = instant(ticket.receivedAt);
    const parsed = classify(ticket.body, zh, full);
    const area = record?.area ?? parsed.area;
    const version = ticket.productVersion;
    const relevant = candidates.filter(candidate => candidate.record.id !== ticket.ticketId);
    const isExact = (candidate: typeof candidates[number]) => !!parsed.errorCode && !!version
      && candidate.errorCode === parsed.errorCode && candidate.version === version;
    const duplicates = relevant.flatMap(candidate => candidate.record.kind !== "ticket" ? [] : isExact(candidate)
      ? [{ candidateId: candidate.record.id, matchBasis: "error-code-exact", confidence: "high" }]
      : area && candidate.area === area
        ? [{ candidateId: candidate.record.id, matchBasis: "symptom-overlap", confidence: "medium" }] : []);
    const issue = relevant.find(candidate => candidate.record.kind === "kb-article"
      && (isExact(candidate) || !!area && candidate.area === area));
    const cluster = input.clusterContext;
    let clustered = false;
    if (record && cluster && Number.isFinite(cluster.windowHours) && cluster.windowHours > 0
      && Number.isInteger(cluster.clusterThreshold) && cluster.clusterThreshold >= 2) {
      const windowStart = now - cluster.windowHours * 3_600_000;
      const accounts = new Set<string>();
      if (record.ticket.accountRef && receivedAt >= windowStart) accounts.add(record.ticket.accountRef);
      for (const candidate of relevant) {
        const openedAt = candidate.openedAt ? instant(candidate.openedAt) : NaN;
        if (candidate.record.kind === "ticket" && candidate.accountRef && isExact(candidate)
          && openedAt >= windowStart && openedAt <= now) accounts.add(candidate.accountRef);
      }
      clustered = accounts.size >= cluster.clusterThreshold;
    }
    const impact = { ...parsed.impact };
    if (clustered && impact.scope !== "all-users") impact.scope = "many-users";
    const rule = chooseRule(table?.kind === "priority" ? table.rules : defaultRules, impact, parsed.urgency);
    if (!rule) return error("TRIAGE_POLICY_MISSING");
    const clusterFloor = clustered && (rule.level === "P3" || rule.level === "P4");
    const level = clusterFloor ? "P2" : rule.level;
    const low = !table || parsed.category.evidence.length === 0;
    const security = parsed.category.primary === "Security";
    const routes = routingTable?.kind === "routing" && routingTable.version === policy.policyVersion ? routingTable.routes : [];
    const route = routes.find(row => row.category === parsed.category.primary && row.area === area)
      ?? routes.find(row => row.category === parsed.category.primary && row.area === "*");
    const routing = security ? { routeTo: "security-queue", basis: "security-rule" }
      : route && validRef(route.queue) ? { routeTo: route.queue, basis: "routing-table" }
        : { routeTo: "unrouted", basis: "unrouted" };
    const sla = calculateSla(receivedAt, record?.accountTier ?? "standard", level, policy.timeZone,
      slaPolicy?.kind === "sla" && slaPolicy.version === policy.policyVersion ? slaPolicy : undefined, calendar);
    const nextUpdateAt = instant(sla.nextUpdateDueAt);
    const firstResponseAt = record?.firstResponseAt ? instant(record.firstResponseAt) : now;
    const triggers = [
      ...(level === "P1" ? ["p1"] : []), ...(clustered ? ["cluster"] : []),
      ...(firstResponseAt > instant(sla.firstResponseDueAt) ? ["sla-breached"] : []),
      ...(parsed.complaint ? ["customer-churn-signal"] : []), ...(security ? ["security"] : []),
    ];
    results.push({ ticketId: ticket.ticketId, policyVersion: policy.policyVersion, category: parsed.category,
      priority: { level, impact, urgency: parsed.urgency, ruleId: table ? clusterFloor ? "cluster-priority-floor" : rule.id : "default-v1",
        priorityConfidence: low ? "low" : "normal", needsHumanConfirm: low || level === "P1" },
      ...(record?.accountTier ? { accountTierNote: zh ? "已核实套餐用于 SLA。" : "Verified plan used for SLA." } : {}),
      duplicates, ...(issue ? { knownIssueRef: issue.record.sourceRecordRef } : {}), routing, sla,
      escalationCandidate: { flagged: triggers.length > 0, triggers },
      ackHint: { acknowledge: true, ...(nextUpdateAt > now ? { promiseNextUpdateBy: sla.nextUpdateDueAt } : {}),
        mustNotPromise: zh ? ["解决时间", "根因", "补偿"] : ["resolution time", "root cause", "compensation"] },
      proposals: parsed.injectionFlags.length ? [] : duplicates.filter(item => item.confidence === "high").map(item => ({
        kind: "link-duplicate", payload: { candidateId: item.candidateId },
        evidenceRef: relevant.find(candidate => candidate.record.id === item.candidateId)?.record.sourceRecordRef,
        contentOriginated: false,
      })), injectionFlags: parsed.injectionFlags,
    });
  }
  return batch ? { results } : results[0] ?? error("TRIAGE_INPUT_INVALID");
}

const makeAgent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion,
  async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s187SupportTriageLoopback = makeAgent("s187-support-triage-v1", true);
export const genericSupportTriageBaseline = makeAgent("generic-support-triage-v1", false);
