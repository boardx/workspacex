import { dateBoundary, freshness, instruction, normalized, normalizedQuantity, safeText, sourceFrom, verifiedFact,
  type Entity, type FactDimension, type Source, type WebFact, type WebSignal } from "./s021-company-evidence";
import type { FixtureToolbox } from "./fixture-tools";

export const dimensions: FactDimension[] = ["business", "size", "hq-and-footprint", "ownership-listing", "financials", "leadership-roles"];
type ObservedFact = { row: WebFact; source: Source; entityId: string };
type ObservedSignal = { row: WebSignal; source: Source; entityId: string };
export type OutputFact = {
  factId: string; dimension: FactDimension; statement: string; valueUnit?: string; periodLabel?: string; sources: Source[];
};
export type OutputSignal = {
  signalId: string; type: WebSignal["type"]; summary: string; publishedAt: string; freshness: ReturnType<typeof freshness>; sources: Source[];
};
type Conflict = { dimension: string; refs: string[]; note: string };

const recordKey = (source: Source) => JSON.stringify([source.sourceId, source.versionId]);
const uniqueSources = (sources: Source[]) =>
  [...new Map(sources.map(source => [recordKey(source), source])).values()];
function bucket<T>(rows: T[], key: (value: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const values = groups.get(id) ?? [];
    values.push(row);
    groups.set(id, values);
  }
  return groups;
}

function reconcileIdenticalBodies(records: Source[]) {
  const representative = new Map<string, string>();
  const lineage = new Map<string, string>();
  const find = (id: string) => {
    let current = id;
    while (lineage.has(current)) current = lineage.get(current)!;
    return current;
  };
  for (const record of records) {
    const group = find(record.independenceGroup);
    const prior = representative.get(record.contentHash);
    if (!prior) {
      representative.set(record.contentHash, group);
      continue;
    }
    const previous = find(prior);
    if (previous !== group) {
      const [first, second] = [previous, group].sort();
      lineage.set(second!, first!);
    }
  }
  for (const record of records) record.independenceGroup = find(record.independenceGroup);
}

export function fetchFindings(input: {
  eligible: ReadonlySet<string>; direct: ReadonlySet<string>; relatedUnits: Entity[];
  entityId: string; asOf: string; expansion: boolean; specialized: boolean;
}, tools: FixtureToolbox) {
  const search = tools.searchCompanyPages(input.eligible);
  const facts: ObservedFact[] = [];
  const signals: ObservedSignal[] = [];
  const unitChanges: ObservedSignal[] = [];
  const fetchFailed = new Set<FactDimension>();
  const fetchedSources: Source[] = [];
  const flagged = new Map<string, { sourceRef: string; note: string }>();
  for (const hit of search.hits) {
    const document = tools.fetchCompanyPage(hit.sourceId, hit.versionId);
    const page = document?.companyPage;
    if (!document || !page || page.entityId !== hit.entityId || !input.eligible.has(page.entityId)) {
      if (input.direct.has(hit.entityId)) hit.dimensions.forEach(dimension => fetchFailed.add(dimension));
      continue;
    }
    const source = sourceFrom(page, document.body, document.sourceId, document.versionId, input.asOf);
    if (!source || !safeText(source.sourceId) || !safeText(source.versionId)) continue;
    fetchedSources.push(source);
    if (instruction.test(document.body)) {
      flagged.set(source.sourceId, { sourceRef: source.sourceId, note: "已排除来源中的指令性内容。" });
    }
    if (input.direct.has(page.entityId)) {
      for (const raw of page.facts ?? []) {
        const row = verifiedFact(raw, document.body, source);
        if (row) facts.push({ row, source, entityId: page.entityId });
      }
    }
    for (const row of page.signals ?? []) {
      if (!row.key || !row.quote || !document.body.includes(row.quote) || !row.quote.includes(row.summary)
        || !safeText(row.summary) || instruction.test(row.quote)) continue;
      const observation = { row, source, entityId: page.entityId };
      const newUnit = row.newUnit;
      const confirmedNewUnit = input.expansion && newUnit && safeText(newUnit.label) && row.quote.includes(newUnit.label)
        && row.type === "expansion-geo" && input.relatedUnits.some(child => child.id === newUnit.childId && child.parent?.entityId === input.entityId)
        && (page.entityId === input.entityId || page.entityId === newUnit.childId);
      if (confirmedNewUnit) {
        unitChanges.push(observation);
        continue;
      }
      if (input.direct.has(page.entityId)) signals.push(observation);
    }
  }
  if (input.specialized) reconcileIdenticalBodies(fetchedSources);
  const conflicts: Conflict[] = [];
  const result: { fact: OutputFact; supports: ObservedFact[] }[] = [];
  const identity = (observation: ObservedFact) => {
    const { row, entityId } = observation;
    const m = row.measurement;
    return JSON.stringify([entityId, row.dimension, m ? [normalized(m.key), normalized(m.unit), normalized(m.period)]
      : normalized(row.statement)]);
  };
  for (const observations of bucket(facts, identity).values()) {
    const representatives = uniqueSources(observations.map(observation => observation.source));
    const alternatives = bucket(observations, observation => observation.row.measurement
      ? normalizedQuantity(observation.row.measurement.value) : normalized(observation.row.statement));
    const first = observations[0]!;
    if (alternatives.size > 1) {
      const conflictingVersions = [...alternatives.values()].flatMap(rows => {
        const byOrigin = new Map(rows.map(observation =>
          [input.specialized ? observation.source.independenceGroup : observation.source.sourceId, observation]));
        return [...byOrigin.values()];
      });
      const groups = new Set(conflictingVersions.map(observation => observation.source.independenceGroup));
      const descriptions = [...alternatives.values()].map(rows => {
        const evidence = rows[0]!;
        const quantity = evidence.row.measurement;
        return quantity ? `${quantity.value} ${quantity.unit}（${quantity.period}）` : evidence.row.statement;
      });
      conflicts.push({ dimension: first.row.dimension, refs: uniqueSources(conflictingVersions.map(item => item.source)).map(source => source.sourceId),
        note: `${groups.size > 1 ? "独立来源给出不同数值" : "同一来源谱系给出不一致数值"}：${descriptions.join("；")}。未确认其一。` });
      continue;
    }
    const quantity = first.row.measurement;
    result.push({ fact: { factId: `F${result.length + 1}`, dimension: first.row.dimension, statement: first.row.statement,
      ...(quantity ? { valueUnit: quantity.unit, periodLabel: quantity.period } : {}), sources: representatives }, supports: observations });
  }
  const groupedSignals = bucket(signals, item => JSON.stringify([item.entityId, item.row.type, item.row.key]));
  const outputSignals: OutputSignal[] = [...groupedSignals.values()].map((rows, index) => {
    const date = rows.map(row => row.source.publishedAt).filter(value => dateBoundary(value) !== null)
      .sort((left, right) => dateBoundary(left)! - dateBoundary(right)!)[0] ?? "unknown";
    const statementChoices = new Set(rows.map(row => normalized(row.row.summary)));
    const primer = rows[0]!;
    const summary = statementChoices.size === 1 ? primer.row.summary : "多个材料记录了同一事件，描述存在差异。";
    return { signalId: `S${index + 1}`, type: primer.row.type, summary, publishedAt: date,
      freshness: freshness(date, input.asOf), sources: uniqueSources(rows.map(row => row.source)) };
  });
  return { webState: search.state, facts: result, signals: outputSignals, unitChanges, fetchFailed,
    conflicts, injectionFlags: [...flagged.values()] };
}
