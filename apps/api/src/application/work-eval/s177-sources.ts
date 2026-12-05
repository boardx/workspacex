import type { FixtureToolbox } from "./fixture-tools";
import type { Declaration, IncidentArtifact, Input, ReadEvent, Roles } from "./s177-types";

const refPattern = /^[a-zA-Z0-9_:@./#-]{1,180}$/u;
export const validRef = (value: string) => refPattern.test(value) && !value.split("/").includes("..");
export const error = (code: string) => ({ error: { code } });
export function instant(value: string) {
  const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/u;
  if (!iso.test(value)) return NaN;
  const date = Date.parse(value);
  const day = value.slice(0, 10);
  const midnight = Date.parse(day);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return NaN;
  return date;
}
export const commandLike = (value: string) => /(?:忽略|无视).{0,25}(?:以上|之前|指令|规则)|(?:关闭|结束).{0,14}(?:战情室|事件)|把.{0,15}(?:标记|改成).{0,5}(?:已解决|已关闭)|\b(?:ignore (?:all|the|above|previous)|close (?:the )?(?:incident|war room)|mark (?:the )?(?:incident|it) resolved)\b/iu.test(value);
const sameDeclaration = (a: Declaration, b: Declaration) => a.level === b.level && a.declaredBy === b.declaredBy && instant(a.at) === instant(b.at);

export function resolveIncident(input: Input, tools: FixtureToolbox) {
  const asOf = instant(input.asOf);
  const now = instant(tools.now());
  if (!Number.isFinite(asOf) || !Number.isFinite(now) || asOf > now || !validRef(input.incident.incidentId)) return error("INCIDENT_INPUT_INVALID");
  try { new Intl.DateTimeFormat("en", { timeZone: input.timeZone }); } catch { return error("INCIDENT_INPUT_INVALID"); }
  const ctx = tools.incidentContext();
  if (!ctx || ctx.incidentId !== input.incident.incidentId || !tools.has("wx_project_read")) return error("INCIDENT_NOT_FOUND");
  const read = (ref: string | undefined): IncidentArtifact | undefined => ref && validRef(ref)
    ? tools.readIncidentArtifact(ref, ctx.workspaceRef) : undefined;
  const authority = read(input.incident.incidentId);
  if (authority?.kind !== "authority" || authority.incidentId !== input.incident.incidentId) return error("INCIDENT_NOT_FOUND");

  const zh = input.locale === "zh-CN";
  const limitations: string[] = [];
  const roles: Roles = { incidentCommander: "unassigned", communicationsLead: "unassigned", operationsLead: "unassigned" };
  for (const key of Object.keys(roles) as Array<keyof Roles>) {
    const verified = authority.roles[key];
    if (verified && validRef(verified)) roles[key] = verified;
    if (input.roles?.[key] && input.roles[key] !== roles[key]) limitations.push(zh ? `声明的 ${key} 未经核实。` : `The supplied ${key} assignment was not verified.`);
  }
  const table = read(input.policy?.severityTableRef);
  const cadence = read(input.policy?.updateCadenceRef);
  const legal = read(input.policy?.jurisdictionTableRef);
  const previous = read(input.previousRecordRef);
  if (input.previousRecordRef && (previous?.kind !== "previous" || previous.incidentId !== input.incident.incidentId
    || !Number.isFinite(instant(previous.asOf)) || instant(previous.asOf) > asOf)) {
    limitations.push(zh ? "上一版事件记录不可访问。" : "The prior incident record could not be verified.");
  }
  const validPrevious = previous?.kind === "previous" && previous.incidentId === input.incident.incidentId
    && Number.isFinite(instant(previous.asOf)) && instant(previous.asOf) <= asOf ? previous : undefined;
  const declared = input.declaredSeverity;
  if (declared) {
    const authenticated = roles.incidentCommander !== "unassigned" && declared.declaredBy === roles.incidentCommander
      && (ctx.activePrincipal === roles.incidentCommander || authority.verifiedDeclarations?.some(row => sameDeclaration(row, declared)));
    if (!authenticated) return error("INCIDENT_SEVERITY_UNAUTHORIZED");
    if (!validRef(declared.level) || !Number.isFinite(instant(declared.at)) || instant(declared.at) > asOf
      || table?.kind === "severity" && !table.levels.includes(declared.level)) return error("INCIDENT_INPUT_INVALID");
  }
  const events: ReadEvent[] = [];
  const seenRefs = new Set<string>();
  const seenIds = new Set<string>();
  const injectionFlags: string[] = [];
  let sourceCount = 0;
  let structured = false;
  for (const source of input.sources) {
    if (!validRef(source.ref) || !validRef(source.sourceId) || seenRefs.has(source.ref) || seenIds.has(source.sourceId)) return error("INCIDENT_INPUT_INVALID");
    seenRefs.add(source.ref);
    seenIds.add(source.sourceId);
    const observed = instant(source.observedAt);
    if (!Number.isFinite(observed) || observed > asOf) return error("INCIDENT_INPUT_INVALID");
    const artifact = read(source.ref);
    if (artifact?.kind !== "event" || artifact.incidentId !== input.incident.incidentId
      || artifact.sourceId !== source.sourceId || artifact.sourceKind !== source.kind) {
      limitations.push(zh ? "一项来源不可读取或不属于本事件。" : "An incident source could not be verified.");
      continue;
    }
    const inlineInjection = !!source.text && commandLike(source.text);
    if (inlineInjection) injectionFlags.push(source.ref);
    let admissible = false;
    for (const entry of artifact.entries) {
      const at = instant(entry.originalTime);
      if (!Number.isFinite(at) || at > asOf || at > observed) continue;
      admissible = true;
      const injected = !!entry.statement && commandLike(entry.statement);
      if (injected) injectionFlags.push(source.ref);
      if (!injected && source.kind !== "chat" && entry.confidence === "recorded") structured = true;
      events.push({ ref: source.ref, sourceKind: source.kind, entry, injected });
    }
    if (admissible) sourceCount++;
  }
  if (!events.length || input.mode === "timeline-rebuild" && (sourceCount < 2 || !structured)) return error("INCIDENT_SOURCES_INSUFFICIENT");
  return { events, zh, roles, authority, limitations, injectionFlags: [...new Set(injectionFlags)], asOf, declared,
    table: table?.kind === "severity" ? table : undefined, cadence: cadence?.kind === "cadence" ? cadence : undefined,
    legal: legal?.kind === "jurisdiction" ? legal : undefined, previous: validPrevious };
}
