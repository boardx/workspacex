import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import { error, instant, validRef } from "./source-values";
import type { Input } from "./s194-types";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, field]) => [key, canonical(field)]));
  }
  return value;
}
export const exportDigest = (tickets: Input["tickets"]) => {
  const sorted = [...tickets].sort((a, b) => a.ticketId < b.ticketId ? -1 : a.ticketId > b.ticketId ? 1 : 0);
  return createHash("sha256").update(JSON.stringify(canonical(sorted))).digest("hex");
};
const invalid = () => error("SUPPORT_OPS_INPUT_INVALID");
const forbidden = () => error("SUPPORT_OPS_SCOPE_FORBIDDEN");
const missing = () => error("SUPPORT_OPS_DEFINITION_MISSING");

export function resolveOps(input: Input, tools: FixtureToolbox) {
  if (input.tickets.length > 50_000) return error("SUPPORT_OPS_TOO_MANY_TICKETS");
  const start = instant(input.period.start);
  const end = instant(input.period.end);
  if (!Number.isFinite(start) || !(end > start) || !(end <= instant(tools.now())) || end - start > 366 * 86_400_000
    || new Set(input.tickets.map(ticket => ticket.ticketId)).size !== input.tickets.length
    || input.tickets.some(ticket => !validRef(ticket.ticketId) || /[@]/u.test(ticket.ticketId))) return invalid();
  try { new Intl.DateTimeFormat("en", { timeZone: input.timeZone }); } catch { return invalid(); }
  const read = (ref: string | undefined, tool: "ticket.read" | "wx_knowledge_read" = "wx_knowledge_read") =>
    ref && validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;
  const ctx = tools.supportContext();
  const authority = read("ops-scope", "ticket.read");
  if (!ctx?.actorId || authority?.kind !== "ops-scope" || authority.actor !== ctx.actorId) return forbidden();
  const listing = input.scope.teamIds?.flatMap(team => Object.hasOwn(authority.teams, team) ? authority.teams[team] ?? [] : []);
  if (input.scope.teamIds?.some(team => !Object.hasOwn(authority.teams, team))) return forbidden();
  const allowed = input.scope.selfOnly ? authority.selfQueues ?? [] : authority.managedQueues;
  const queues = [...new Set(input.scope.queueIds ?? listing ?? allowed)];
  if (!queues.length || queues.some(queue => !allowed.includes(queue) || listing && !listing.includes(queue))
    || input.tickets.some(ticket => !queues.includes(ticket.queueId))) return forbidden();

  const definitions = read(input.metricDefinitionsRef);
  if (definitions?.kind !== "ops-definitions" || !Number.isInteger(definitions.reopenWindowDays) || definitions.reopenWindowDays < 1) return missing();
  const sla = read(input.slaPolicyRef);
  if (sla?.kind !== "ops-sla" || input.timeZone !== sla.timeZone) return missing();
  const calendar = read(input.workCalendarRef);
  if (input.workCalendarRef && (calendar?.kind !== "ops-calendar" || calendar.timeZone !== input.timeZone)) return missing();
  const digest = exportDigest(input.tickets);
  const lookup = read("ops-export/" + digest, "ticket.read");
  if (lookup?.kind !== "ops-export" || lookup.actor !== ctx.actorId || lookup.ticketDigest !== digest
    || lookup.selfOnly !== !!input.scope.selfOnly || queues.some(queue => !lookup.queueIds.includes(queue))
    || !(instant(lookup.historyFrom) <= start && instant(lookup.reportedThrough) >= end)) return forbidden();

  const catalog = read(definitions.catalogRef);
  const incidents = [...new Set(input.incidentRefs ?? [])].flatMap(ref => {
    const item = read(ref);
    return item?.kind === "ops-incident" && item.queueIds.every(queue => queues.includes(queue)) ? [{ week: item.week, ref }] : [];
  });
  const staffing = (input.staffing ?? []).flatMap(row => {
    const item = read("ops-staffing/" + row.queueId + "/" + row.week);
    return item?.kind === "ops-staffing" && queues.includes(item.queueId) && item.queueId === row.queueId
      && item.week === row.week && item.fte >= 0 && Number.isFinite(item.fte) ? [item] : [];
  });
  return { start, end, staffing, historyFrom: instant(lookup.historyFrom), queues,
    definitions, sla, calendar: calendar?.kind === "ops-calendar" ? calendar : undefined,
    catalog: catalog?.kind === "ops-catalog" && queues.every(queue => catalog.queueIds.includes(queue)) ? catalog : undefined, incidents };
}
