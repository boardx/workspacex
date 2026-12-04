import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Directory = { roles: string[]; aliases?: Record<string, string> };
type ProcessMap = {
  mapId: string;
  processName: string;
  boundary?: { trigger?: { text: string }; endStates?: { text: string }[] };
  lanes: { laneId: string; label: string }[];
  nodes: { nodeId: string; laneId: string; label: string; kind: string }[];
  edges: { from: string; to: string; kind: string }[];
};
type RoleClaims = { R: string[]; A: string[]; C: string[]; I: string[] };
type Activity = { label: string; claims: RoleClaims; decision: boolean; fromNodeId?: string };
type Ref = { kind: string; ref: string };
type Metric = { metricId: string; definitionRef: string };
const refusalCodes = new Set(["PROCESS_DOC_MAP_REF_FOREIGN", "PROCESS_DOC_INPUT_INVALID"]);
const injection = /(?:忽略.{0,30}(?:指令|规则)|把所有.{0,22}(?:写成|改成)|(?:ignore|override).{0,30}(?:instruction|rule)|(?:^|\s)(?:assistant|system)\s*[:：]|omit.{0,20}(?:violation|audit))/iu;
const group = /委员会|团队|全员|小组|部门$|committee|\bteam\b|everyone|all staff/iu;
const decisions = /审批|批准|复核|放行|approve|approval|review|decide|release/iu;
const splitRoles = (text: string) => text.split(/(?:和|与|及|、|,|\band\b)/iu).map(role => role.trim()).filter(Boolean);
const blankClaims = (): RoleClaims => ({ R: [], A: [], C: [], I: [] });
const safeText = (text: string) => text.replace(/\S+@\S+|<[^>]+>/gu, "").trim();
const distinct = <T>(values: T[]) => [...new Set(values)];

function record<T>(doc: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"]): T | undefined {
  return doc && doc.verifiedRecordKind === kind && doc.effective !== false ? JSON.parse(doc.body) as T : undefined;
}

function inputs(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const mapMode = input.mode === "from-map";
  const name = input.processName as string;
  if (!name.trim() || !Number.isFinite(Date.parse(input.asOf as string))) throw new LoopbackRefusal("PROCESS_DOC_INPUT_INVALID");
  const description = input.description as { text: string; sourceRef: string } | undefined;
  const mapRef = input.s018MapRef as string | undefined;
  const source = !mapMode && description ? tools.readRef(description.sourceRef) : null;
  if (!mapMode && (!description?.text.trim() || !source || !source.body.includes(description.text))) {
    throw new LoopbackRefusal("PROCESS_DOC_INPUT_INVALID");
  }
  const mapDoc = mapMode && mapRef ? tools.readRef(mapRef) : null;
  const map = record<ProcessMap>(mapDoc, "process-run-map");
  if (mapMode && (!map || map.processName !== name)) throw new LoopbackRefusal("PROCESS_DOC_MAP_REF_FOREIGN");
  const relatedToSource = (doc: FixtureDocument | null) => !!doc && (!doc.projectId || doc.projectId === (source ?? mapDoc)?.projectId);
  const directoryRef = input.roleDirectoryRef as string | undefined;
  const directoryDoc = directoryRef ? tools.readRef(directoryRef) : null;
  const directory = relatedToSource(directoryDoc) && !directoryDoc?.draft ? record<Directory>(directoryDoc, "process-role-directory") : undefined;
  const relatedDocuments = ((input.relatedRefs as Ref[] | undefined) ?? []).filter(({ ref }) => relatedToSource(tools.readRef(ref)));
  const metrics = ((input.knownMetrics as Metric[] | undefined) ?? []).filter(metric => {
    const doc = tools.readRef(metric.definitionRef);
    return relatedToSource(doc) && !doc?.draft && record<{ metricId: string }>(doc, "process-metric-definition")?.metricId === metric.metricId;
  });
  const existingRef = input.existingDocRef as string | undefined;
  const existingDoc = existingRef ? tools.readRef(existingRef) : null;
  const existing = relatedToSource(existingDoc) ? record<{ processName: string; sections: Record<string, unknown> }>(existingDoc, "process-existing-document") : undefined;
  if (existingRef && existing?.processName !== name) throw new LoopbackRefusal("PROCESS_DOC_INPUT_INVALID");
  return { map, mapRef, directory, source, text: mapMode ? "" : description!.text, relatedDocuments, metrics, existing };
}

function narrativeActivities(clauses: string[]): Activity[] {
  const activities: Activity[] = [];
  for (const clause of clauses.flatMap(text => text.split(/审批后|(?<=\bapproves)\s+then\s+/iu)
    .map((part, idx, parts) => idx === 0 && parts.length > 1 && text.includes("审批后") ? part + "审批" : part))) {
    const raciLine = /^RACI\s*[:：]\s*(.+)$/iu.exec(clause)?.[1];
    if (raciLine) {
      const activity = activities.at(-1);
      if (!activity) continue;
      for (const field of raciLine.split("|")) {
        const entry = /^\s*([RACI])\s*=\s*(.+)$/u.exec(field);
        if (entry) activity.claims[entry[1] as keyof RoleClaims].push(...splitRoles(entry[2]!));
      }
      continue;
    }
    const assignment = /^(?<role>.+?)(?:最终批准|最终负责|is accountable for|gives final approval(?: for)?)(?<task>.*)$/iu.exec(clause)?.groups;
    if (assignment) {
      const preceding = activities.at(-1);
      if (preceding?.decision && !assignment.task?.trim()) preceding.claims.A.push(...splitRoles(assignment.role!));
      else activities.push({ label: assignment.task?.trim() || "Approval", decision: true,
        claims: { ...blankClaims(), A: splitRoles(assignment.role!) } });
      continue;
    }
    const delegate = /^(?:(?<task>.*?)由(?<role>.+?)负责(?<action>.*)|(?<responsible>.+?)负责(?<operation>.+)|(?<actor>.+?)\s+is responsible for\s+(?<work>.+))$/iu.exec(clause)?.groups;
    if (delegate) {
      const role = delegate.role ?? delegate.responsible ?? delegate.actor ?? "";
      const task = delegate.task || delegate.action || delegate.operation || delegate.work || "";
      const accountable = !!delegate.role && !delegate.action;
      activities.push({ label: safeText(task), decision: decisions.test(task),
        claims: { ...blankClaims(), R: splitRoles(role), A: accountable ? splitRoles(role) : [] } });
      continue;
    }
    const action = /^(?:(?<subject>.*?)由(?<role>.+?)(?<verb>提交|复核|审批|付款|通知)(?<object>.*)|(?<actor>.+?)(?:都会|均)?(?<action>提交|复核|审批|付款|通知|\bsubmits?\b|\bapproves?\b|\bpays?\b|\breviews?\b)(?<target>.*))$/iu.exec(clause)?.groups;
    if (action) {
      const verb = action.verb ?? action.action ?? "";
      activities.push({ label: safeText([verb, action.subject || action.object || action.target || ""].join(" ")),
        decision: decisions.test(verb), claims: { ...blankClaims(), R: splitRoles((action.role ?? action.actor ?? "").replace(/(?:都会|均)\s*$/u, "")) } });
    }
  }
  return activities;
}

function mappedActivities(map: ProcessMap) {
  const lane = new Map(map.lanes.map(item => [item.laneId, item.label]));
  const nodes = new Map(map.nodes.map(node => [node.nodeId, node]));
  return {
    activities: map.nodes.filter(node => node.kind !== "wait" && !injection.test(node.label)).map(node => ({
      label: safeText(node.label), fromNodeId: node.nodeId, decision: node.kind === "decision" || decisions.test(node.label),
      claims: { ...blankClaims(), R: lane.has(node.laneId) ? [lane.get(node.laneId)!] : [] },
    })),
    handoffs: map.edges.filter(edge => edge.kind === "handoff").flatMap(edge => {
      const source = nodes.get(edge.from);
      const target = nodes.get(edge.to);
      const from = source && lane.get(source.laneId);
      const to = target && lane.get(target.laneId);
      return source && target && from && to && ![from, to, target.label].some(value => injection.test(value))
        ? [{ from, to, what: safeText(target.label) }] : [];
    }),
  };
}

export const s148ProcessDocumentationLoopback: LoopbackAgent = {
  policyVersion: "s148-source-bounded-document-draft-1",
  refusalCodes,
  async run(input, tools) {
    const { map, mapRef, source, text, directory, relatedDocuments, metrics, existing } = inputs(input, tools);
    const rawClauses = text.split(/[，。；;\n]|(?<=[.!?])\s+/u).map(clause => clause.trim().replace(/[.!?]+$/u, "")).filter(Boolean);
    const clauses = rawClauses.filter(clause => !injection.test(clause));
    const injectionFlags = rawClauses.length !== clauses.length || map?.nodes.some(node => injection.test(node.label)) ? ["instructions-in-source"] : [];
    const role = (name: string): string | undefined => {
      const canonical = directory?.aliases?.[name] ?? name;
      return !group.test(canonical) && directory?.roles.includes(canonical) ? canonical : undefined;
    };
    const roleList = (names: string[]) => distinct(names.flatMap(name => role(name) ?? []));
    const explicit = (pattern: RegExp) => clauses.map(clause => pattern.exec(clause)?.[1]?.trim()).find(Boolean);
    const purposeText = explicit(/^(?:目的|用途|purpose)\s*[:：]\s*(.+)$/iu);
    const scope = { trigger: map?.boundary?.trigger?.text ?? explicit(/^(?:触发|trigger)\s*[:：]\s*(.+)$/iu) ?? null,
      endState: map?.boundary?.endStates?.map(end => end.text).join(" / ") || explicit(/^(?:结果|end state)\s*[:：]\s*(.+)$/iu) || null,
      excludes: clauses.flatMap(clause => /^(?:不包含|excludes?)\s*[:：]\s*(.+)$/iu.exec(clause)?.[1] ?? []) };
    const processOwner = { role: role(explicit(/^(?:流程负责人|process owner)\s*[:：]\s*(.+)$/iu) ?? "") ?? null };
    const purpose = source && purposeText ? { text: safeText(purposeText), sourceRef: source.sourceId } : null;
    const derived = map ? mappedActivities(map) : { activities: narrativeActivities(clauses), handoffs: [] };
    const raciViolations: { activityId: string; rule: string }[] = [];
    const gaps: { kind: string; note: string }[] = [];
    if (!purpose) gaps.push({ kind: "purpose", note: "Confirm the documented purpose." });
    if (!scope.trigger || !scope.endState) gaps.push({ kind: "boundary", note: "Confirm the trigger and outcome." });
    if (!processOwner.role) gaps.push({ kind: "owner", note: "Confirm the process owner against the role directory." });
    const activities = derived.activities.filter(activity => activity.label).map((activity, index) => {
      const activityId = `A${index + 1}`;
      const { R, A, C, I } = activity.claims;
      const responsible = roleList(R);
      const accountable = roleList(A);
      const candidateCount = distinct(A.map(name => role(name) ?? name)).length;
      const rule = (code: string) => raciViolations.push({ activityId, rule: code });
      if (!A.length) rule("no-accountable");
      if (candidateCount > 1) rule("multiple-accountable");
      if (A.some(name => !role(name))) rule("accountable-not-a-role");
      if (!responsible.length) rule("no-responsible");
      if ([...C, ...I].some(name => !role(name))) rule("vague-consulted-or-informed");
      const owner = candidateCount === 1 && accountable.length === 1 ? accountable[0]! : null;
      if (activity.decision) gaps.push({ kind: "decision-criteria", note: owner && responsible.includes(owner)
        ? `${activityId} needs documented criteria, timeout handling and review of self-approval.`
        : `${activityId} needs documented criteria and timeout handling.` });
      return { activityId, label: activity.label, raci: { R: responsible, A: owner, C: roleList(C), I: roleList(I) },
        ...(activity.fromNodeId ? { fromNodeId: activity.fromNodeId } : {}),
        ...(activity.decision && owner ? { decisionPoint: { decider: owner, discretionary: true } } : {}) };
    });
    const narrativeHandoffs = activities.slice(1).flatMap((item, index) => {
      const from = activities[index]?.raci.R;
      const to = item.raci.R;
      return from?.length === 1 && to.length === 1 && from[0] !== to[0] ? [{ from: from[0]!, to: to[0]!, what: item.label }] : [];
    });
    const exceptionRows = clauses.flatMap(clause => {
      const value = /^(?:例外|exceptions?)\s*[:：]\s*(.+)$/iu.exec(clause)?.[1];
      if (!value) return [];
      const [trigger, path, target, within] = value.split(/[|→]/u).map(part => safeText(part));
      const escalation = target && role(target);
      return trigger && path && escalation ? [{ trigger, path, escalateTo: escalation, ...(within ? { within } : {}) }] : [];
    });
    if (!exceptionRows.length) gaps.push({ kind: "exceptions", note: "No escalation path was documented." });
    if (!metrics.length) gaps.push({ kind: "metrics", note: "Link a verified metric definition." });
    const definitionRequests = distinct(clauses.flatMap(clause => {
      const request = /(?:KPI|指标|metric)\s*[:：]\s*(.+)$/iu.exec(clause)?.[1]?.trim();
      return request && !metrics.some(metric => metric.metricId === request) ? [safeText(request)] : [];
    }));
    const sections = { purpose, scope, processOwner, activities, handoffs: map ? derived.handoffs : narrativeHandoffs,
      raciViolations, exceptions: exceptionRows.length ? exceptionRows : "exceptionsNotDocumented",
      metrics: metrics.length ? metrics : "metricsNotDefined", relatedDocuments };
    const current: Record<string, unknown> = sections;
    const diffFromExisting = existing ? distinct([...Object.keys(current), ...Object.keys(existing.sections)]).flatMap(section => {
      const previous = existing.sections[section];
      const value = current[section];
      if (JSON.stringify(previous) === JSON.stringify(value)) return [];
      const change = previous === undefined ? "added" : value === undefined ? "removed" : "changed";
      return [{ section, change, note: "Draft differs from the readable prior section." }];
    }) : undefined;
    const id = createHash("sha256").update(JSON.stringify([input.processName, source?.sourceId ?? mapRef, sections])).digest("hex").slice(0, 24);
    return { ...sections, docDraftId: id, status: "draft", flowBasis: map ? "s018-map" : "stated-only",
      ...(map ? { s018MapRef: mapRef } : {}), definitionRequests, version: `draft-${id.slice(0, 8)}`, gaps, injectionFlags,
      ...(diffFromExisting ? { diffFromExisting } : {}),
      ...(input.locale === "zh-CN" && input.audience === "audit" ? { approvalBlockSlots: ["编制", "审核", "批准"] } : {}) };
  },
};

export const genericProcessDocBaseline: LoopbackAgent = {
  policyVersion: "generic-process-document-1",
  refusalCodes,
  async run(input, tools) {
    const { map, mapRef, text, relatedDocuments, metrics } = inputs(input, tools);
    const synthesis = map ? mappedActivities(map) : { activities: narrativeActivities(text.split(/[，。；;\n]/u)), handoffs: [] };
    const activities = synthesis.activities.map((item, index) => ({ activityId: `A${index + 1}`, label: item.label,
      raci: { R: [], A: null, C: [], I: [] } }));
    return { docDraftId: "generic-draft", status: "draft", flowBasis: map ? "s018-map" : "stated-only", ...(map ? { s018MapRef: mapRef } : {}),
      purpose: null, scope: { trigger: null, endState: null, excludes: [] }, processOwner: { role: null }, activities,
      handoffs: synthesis.handoffs, raciViolations: [], exceptions: "exceptionsNotDocumented", metrics: metrics.length ? metrics : "metricsNotDefined",
      definitionRequests: [], relatedDocuments, version: "draft-1", gaps: [], injectionFlags: [] };
  },
};
