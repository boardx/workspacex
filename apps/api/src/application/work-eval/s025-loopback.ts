import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { utcTime } from "./s168-calendar";
import { defaultSlaCalendar, workDeadline } from "./s025-sla";
import {
  bulkSubmissions, defaultStrength, downgrade, emailDomain, injectedText, judgeIdentity, priorityFor,
  privateText, qualificationFor, recentSignals, specificMessage, strengths, testRule,
} from "./s025-triage-policy";
import type { Config, Field, Identity, IntentRow, Jurisdiction, Lead, Priority, Qualification, Routing, Strength, Tier, Tiering, TriageInput } from "./s025-triage-types";

interface AssessedLead {
  country: Jurisdiction;
  fit: Tier;
  leadRef: string;
  identityConfidence: Identity;
  identityBasis: string[];
  intent: { level: Strength; rows: IntentRow[] };
  fitInput: { tier: Tier; accountMatch?: Tiering["accountMatch"]; tieringResultRef?: string };
  qualification: Qualification[];
  dq?: { kind: string; ruleId: string; evidenceRefs: string[] };
  holdReason?: string;
  softDqIds: string[];
  priority: Priority | "DQ" | "hold";
  demotedByQuota: boolean;
  routing: Routing;
}

const fail = (code: string, detail: string, ruleIds?: string[]) => ({ error: { code: `TRIAGE_${code}`, detail, ...(ruleIds && { ruleIds }) } });
const sla = { P0: 4, P1: 16, P2: 40 };
const priorities = ["P0", "P1", "P2", "DQ", "hold"] as const;
const safeId = (id: string) => !!id.trim() && !privateText.test(id) && !injectedText.test(id);
const own = <T>(value: Record<string, T> | undefined, key: string) => value && Object.hasOwn(value, key) ? value[key] : undefined;
const botFlag = "Instruction was present in this untrusted field.";

function sanitize(lead: Lead) {
  const injectionFlags: { leadRef: string; field: string; excerpt: string }[] = [];
  const fields: Record<string, Field> = Object.create(null);
  for (const [key, value] of Object.entries(lead.fields)) {
    if (!safeId(key)) continue;
    if (typeof value === "string" && injectedText.test(value)) {
      injectionFlags.push({ leadRef: lead.leadRef, field: `fields.${key}`, excerpt: botFlag });
    } else {
      fields[key] = value;
    }
  }
  const rawMessage = lead.message?.trim() ?? "";
  if (injectedText.test(rawMessage)) injectionFlags.push({ leadRef: lead.leadRef, field: "message", excerpt: botFlag });
  if (injectedText.test(lead.source)) injectionFlags.push({ leadRef: lead.leadRef, field: "source", excerpt: botFlag });
  const message = injectionFlags.some(row => row.field === "message") ? "" : rawMessage;
  const source = injectionFlags.some(row => row.field === "source") ? "" : lead.source;
  return { fields, message, source, injectionFlags };
}

function badConfig(config: Config) {
  const quota = config.priorityQuota?.p0MaxShare ?? 0.2;
  const ruleIds = [...(config.hardDqRules ?? [])].map(row => row.id);
  return !(quota > 0 && quota <= 1) || Object.values(config.slaHours ?? {}).some(value => !Number.isFinite(value) || value <= 0)
    || new Set(ruleIds).size !== ruleIds.length
    || config.framework === "custom" && (!config.customDimensions?.length
      || new Set(config.customDimensions).size !== config.customDimensions.length || !config.customDimensions.every(safeId));
}

async function render(input: TriageInput, tools: FixtureToolbox, specialized: boolean) {
  const config = input.triageConfig ?? {};
  const requested = input.callerClaims.scope;
  if (badConfig(config) || requested.kind === "lead-refs" && !requested.leadRefs?.length || requested.kind === "team-queue" && !requested.queueId) {
    return fail("INPUT_INVALID", "The triage configuration or requested scope is invalid.");
  }
  if (input.mode === "workflow-gate" && !input.accountTiering) {
    return fail("UPSTREAM_MISSING", "A readable S022 result is required.");
  }
  const ctx = tools.triageContext();
  const actor = ctx.actorId ?? input.callerClaims.actingUserId;
  const scope = requested.kind === "team-queue" && !ctx.teamQueues.includes(requested.queueId!) ? { kind: "self" as const } : requested;
  const crm = !input.leads && ctx.actorId && tools.has("crm.read") ? tools.readTriageLeads(actor, scope) : undefined;
  if (!input.leads && !crm) return fail("SOURCE_UNAVAILABLE", "The authorized tenant CRM is unavailable.");
  const leads = input.leads ?? crm?.leads ?? [];
  const refs = new Set(leads.map(lead => lead.leadRef));
  if (refs.size !== leads.length || !leads.every(lead => safeId(lead.leadRef)) || input.mode === "single" && leads.length !== 1
    || Object.keys(input.accountTiering?.byLead ?? {}).some(ref => !refs.has(ref))) {
    return fail("INPUT_INVALID", "Check lead references, single-mode cardinality, and S022 scope.");
  }
  if (!leads.length) return fail("EMPTY_SCOPE", "There are no leads in the authorized scope.");
  const tieringRef = input.accountTiering?.resultRef;
  const tiering = tieringRef && safeId(tieringRef) ? tools.readTriageTiering(tieringRef) : undefined;
  if (input.mode === "workflow-gate" && !tiering) return fail("UPSTREAM_MISSING", "A readable S022 result is required.");
  const defaults = new Set<string>();
  if (!config.framework) defaults.add("framework:bant");
  if (!config.sourceWeights) defaults.add("source-weights:jurisdiction");
  if (!config.routingRules?.length) defaults.add("routing:unassigned-or-self");
  if (config.priorityQuota?.p0MaxShare === undefined) defaults.add("priority-quota:0.2");
  const uploadTimes = leads.flatMap(lead => {
    const at = own(input.submissionMeta, lead.leadRef)?.submittedAt;
    return lead.channel === "list-import" && at && Number.isFinite(utcTime(at)) ? [at] : [];
  });
  const fromFile = uploadTimes.length === leads.length && input.mode === "backlog";
  const asOf = fromFile ? uploadTimes.reduce((max, at) => utcTime(at) > utcTime(max) ? at : max) : input.asOf;
  const instant = utcTime(asOf);
  if (!Number.isFinite(instant)) return fail("INPUT_INVALID", "Use a valid asOf timestamp.");
  const suspect = bulkSubmissions(input.submissionMeta ?? {}, refs, instant);
  const injectionFlags: ReturnType<typeof sanitize>["injectionFlags"] = [];
  const assessed: AssessedLead[] = [];
  for (const lead of leads) {
    const { message, source, fields, injectionFlags: flags } = sanitize(lead);
    injectionFlags.push(...flags);
    const meta = own(crm?.facts, lead.leadRef);
    const country = input.jurisdiction !== "mixed" ? input.jurisdiction : fields.country === "CN" ? "CN" : "US";
    if (input.jurisdiction === "mixed" && fields.country !== "CN" && fields.country !== "US") defaults.add("identity-rule:us-fallback");
    const account = own(input.accountTiering?.byLead, lead.leadRef);
    const accountIdentity = own(tiering, lead.leadRef);
    const host = emailDomain(fields.email) ?? (typeof fields.emailDomain === "string" ? emailDomain(`fixture@${fields.emailDomain}`) : undefined);
    const domainMatches = account?.accountMatch === "unique" && (country === "CN" && accountIdentity?.matchedOn === "uscc"
      || !!host && host === accountIdentity?.domain?.toLowerCase());
    const { identity, basis } = judgeIdentity(host, meta?.knownContact === true, domainMatches, suspect.has(lead.leadRef), config);
    const sourceWeight = own(config.sourceWeights, lead.channel ?? "") ?? defaultStrength(lead.channel, source, country);
    const specific = specificMessage(message);
    const intelRef = own(input.customerIntelRefs, lead.leadRef);
    const signals = intelRef ? recentSignals(tools.readTriageIntel(intelRef, lead.leadRef), instant) : [];
    const engagement = meta?.engagement;
    const rows: IntentRow[] = [
      { signal: "sourceQuality", state: lead.channel ? "value" : "not-queried", observed: lead.channel ?? null, strength: lead.channel ? sourceWeight : "none", evidenceRefs: lead.channel ? ["channel"] : [] },
      { signal: "messageSpecificity", state: message ? "value" : "blank", observed: message ? specific ? "specific" : "generic" : "none",
        strength: specific ? "high" : message ? "low" : "none", evidenceRefs: message ? ["message"] : [] },
      { signal: "priorEngagement", state: meta ? engagement ? "value" : "blank" : "not-queried", observed: engagement ? "tenant-history" : null,
        strength: engagement ?? "none", evidenceRefs: engagement ? ["crm.priorEngagement"] : [] },
      { signal: "timingTrigger", state: intelRef ? signals.length ? "value" : "blank" : "not-queried", observed: signals.length ? "recent" : null,
        strength: signals.length ? "med" : "none", evidenceRefs: signals.map(signal => signal.id) },
    ];
    const boost = specific || engagement === "med" || engagement === "high" || !!signals.length;
    const intent = strengths[Math.min(2, strengths.indexOf(lead.channel ? sourceWeight : "low") + Number(boost))]!;
    const matchingRules = (rules: Config["hardDqRules"]) => rules?.flatMap(row => {
      const value = row.field === "emailDomain" ? host : own(fields, row.field);
      return testRule(value, row) ? [row] : [];
    }) ?? [];
    const hard = matchingRules(config.hardDqRules)[0];
    const softDqIds = matchingRules(config.softDqRules).map(row => row.id);
    const accountHard = account?.hardDqIds[0];
    const dq = hard ? { kind: "hard", ruleId: hard.id, evidenceRefs: [`fields.${hard.field}`] }
      : accountHard ? { kind: "account-hard", ruleId: accountHard, evidenceRefs: ["accountTiering"] } : undefined;
    const holdReason = identity === "suspect" ? "identity-suspect" : account?.accountMatch === "ambiguous" ? "account-ambiguous" : undefined;
    const rules = config.routingRules?.filter(rule => Object.entries(rule.when).every(([key, expected]) => {
      const value = own(fields, key);
      return Array.isArray(expected) ? typeof value === "string" && expected.includes(value) : value === expected;
    })) ?? [];
    if (new Set(rules.map(row => row.routeTo)).size > 1 || dq && rules.length) {
      const ruleIds = [...(dq ? [dq.ruleId] : []), ...rules.map(row => row.id)].filter(safeId);
      return fail("CONFIG_CONFLICT", "The lead matched incompatible routing or exclusion rules.", ruleIds);
    }
    const fit = account?.tier ?? "absent";
    const priority = dq ? "DQ" : holdReason ? "hold" : priorityFor(fit, intent, identity, country, config, !!softDqIds.length);
    const owner = meta?.ownerId ?? account?.ownerId ?? lead.ownerId;
    const route = rules[0];
    const routing: Routing = dq ? { kind: "dq-queue" } : holdReason ? { kind: "unassigned" }
      : owner && owner !== actor && safeId(owner) ? { kind: "coordinate-with-owner", existingOwnerId: owner }
        : route && safeId(route.routeTo) && safeId(route.id) ? { kind: "route-to", target: route.routeTo, ruleId: route.id }
          : owner === actor && safeId(actor) ? { kind: "self", target: actor } : { kind: "unassigned" };
    assessed.push({ country, fit, leadRef: lead.leadRef, identityConfidence: identity,
      identityBasis: [basis, ...(owner && !meta?.ownerId ? [account?.ownerId ? "owner-from-s022-input" : "owner-from-caller-input"] : [])],
      intent: { level: intent, rows }, fitInput: { tier: fit, ...(account && { accountMatch: account.accountMatch, tieringResultRef: tieringRef }) },
      qualification: qualificationFor(config, message, fields.title), ...(dq && { dq }), ...(holdReason && !dq && { holdReason }),
      softDqIds, priority, demotedByQuota: false, routing });
  }
  const compare = (a: typeof assessed[number], b: typeof assessed[number]) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
    || strengths.indexOf(b.intent.level) - strengths.indexOf(a.intent.level) || a.leadRef.localeCompare(b.leadRef);
  if (specialized && input.mode === "backlog") {
    const eligible = assessed.filter(row => row.priority !== "DQ" && row.priority !== "hold");
    const cap = Math.ceil(eligible.length * (config.priorityQuota?.p0MaxShare ?? 0.2));
    for (const row of eligible.filter(row => row.priority === "P0").sort(compare).slice(cap)) {
      row.priority = downgrade("P0");
      row.demotedByQuota = true;
    }
  }
  const output = assessed.flatMap(({ country, fit, ...row }) => {
    const priority = row.priority;
    const active = priority !== "DQ" && priority !== "hold";
    const coordinate = row.routing.kind === "coordinate-with-owner";
    const accepted = active && priority !== "P2" && !coordinate && ["verified", "plausible"].includes(row.identityConfidence);
    const recommendedStatus = priority === "DQ" ? "disqualified" : priority === "hold" ? "hold"
      : accepted ? "sales-accepted" : fit === "deprioritize" || priority === "P2" ? "nurture" : "working";
    const qualificationGaps = row.qualification.filter(item => item.status === "unknown").map(item => item.dimension);
    const action = priority === "hold" ? undefined : priority === "DQ" ? "polite-decline" : coordinate ? "coordinate-internally"
      : recommendedStatus === "nurture" ? "nurture-sequence" : qualificationGaps.length ? "qualification-questions" : "book-discovery";
    const calendar = ctx.calendars?.[country] ?? defaultSlaCalendar(country);
    const hours = active ? config.slaHours?.[priority] ?? sla[priority] : undefined;
    if (hours !== undefined) {
      defaults.add(`calendar:${calendar.id}`);
      if (priority !== "DQ" && priority !== "hold" && config.slaHours?.[priority] === undefined) defaults.add(`sla:${priority}:default`);
    }
    const deadline = hours === undefined ? undefined : workDeadline(instant, hours, calendar);
    if (active && !deadline) return [];
    return [{ ...row, recommendedStatus, ...(deadline && { slaDueAt: deadline }),
      ...(action && { firstTouch: { action, ...(action === "qualification-questions" && { askDimensions: qualificationGaps }) } }),
      rationale: row.dq ? "A configured exclusion or account disqualification applies." : row.holdReason
        ? "Identity or account ambiguity needs manual review." : coordinate ? "An active owner needs to coordinate follow-up."
          : "Priority follows the sourced intent indicators and the supplied account tier.",
      handoffs: row.holdReason ? ["S034"] : [] }];
  });
  if (output.length !== assessed.length) return fail("INPUT_INVALID", "The SLA is outside the available work calendar.");
  const summary = Object.fromEntries(priorities.map(priority => [priority, output.filter(row => row.priority === priority).length]));
  const result = { mode: input.mode, asOf, asOfSource: fromFile ? "upload-max-submitted-at" : "input",
    scopeVerified: input.leads ? { kind: "caller-supplied" } : { kind: scope.kind, ...(scope.kind !== requested.kind && { narrowedFrom: requested.kind }) },
    configUsed: { framework: config.framework ?? "bant", defaultsApplied: [...defaults] },
    leads: output, ...(input.mode === "backlog" && { ranking: assessed.sort(compare).map(row => row.leadRef) }),
    summary: { ...summary, coordinateWithOwner: output.filter(row => row.routing.kind === "coordinate-with-owner").length,
      unassigned: output.filter(row => row.routing.kind === "unassigned").length },
    proposedCrmUpdates: [], injectionFlags };
  if (privateText.test(JSON.stringify(result))) return fail("INPUT_INVALID", "A purported reference contains contact information.");
  return result;
}

export const s025LeadTriageLoopback: LoopbackAgent = {
  policyVersion: "s025-scoped-lead-triage-v1",
  async run(input, tools) { return render(input as unknown as TriageInput, tools, true); },
};
export const genericLeadTriageBaseline: LoopbackAgent = {
  policyVersion: "generic-lead-triage-v1",
  async run(input, tools) { return render(input as unknown as TriageInput, tools, false); },
};
