import { createHash } from "node:crypto";
import type { LoopbackAgent } from "./loopback-agents";

type DirectItem = {
  itemId: string;
  origin: string;
  text: string;
  quote: string;
  sourceId: string;
  versionId?: string;
  citationAnchor?: string;
  sourceTimestamp?: string;
};
type Provenance = Pick<DirectItem, "itemId" | "sourceId" | "versionId" | "citationAnchor" | "quote" | "sourceTimestamp">
  & { provenanceClusterId: string };
type Unit = {
  unitId: string;
  kind: "proposition";
  canonicalName: string;
  statement: string;
  aliases: string[];
  provenance: Provenance[];
  reconciliation: "novel";
  clusterId: string;
};

function digest(...values: string[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 24);
}

function normalize(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ");
}

function measuredDirection(statement: string): { metric: string; direction: string } | undefined {
  const text = normalize(statement).toLowerCase().replace(/[.!。！]$/u, "");
  const english = /^(.*\S) (declined|decreased|fell|rose|increased|grew|remained unchanged|was unchanged)$/.exec(text);
  const chinese = /^(.*\S)(下降|下滑|上升|增长|持平|保持不变)$/u.exec(text);
  const outcome = english ?? chinese;
  if (!outcome) return undefined;
  const direction = /declined|decreased|fell|下降|下滑/u.test(outcome[2]!) ? "down"
    : /rose|increased|grew|上升|增长/u.test(outcome[2]!) ? "up" : "flat";
  return { metric: outcome[1]!, direction };
}

function qualitativeRelations(units: Unit[]) {
  const metrics = new Map<string, { unit: Unit; direction: string }[]>();
  const relations: { from: string; to: string; type: "contradicts"; rationale: string }[] = [];
  for (const unit of units) {
    const measure = measuredDirection(unit.statement);
    if (!measure) continue;
    const comparable = metrics.get(measure.metric) ?? [];
    for (const previous of comparable) {
      if (previous.direction === measure.direction) continue;
      relations.push({ from: previous.unit.unitId, to: unit.unitId, type: "contradicts",
        rationale: "The cited statements describe different directions for the same measure." });
    }
    comparable.push({ unit, direction: measure.direction });
    metrics.set(measure.metric, comparable);
  }
  return relations;
}

/** Exact-statement integration and well-defined directional measures. */
export const s169KnowledgeIntegrationLoopback: LoopbackAgent = {
  policyVersion: "s169-direct-integrate-lb-2",
  async run(input, tools) {
    const scope = input.scope as { topic: string; researchQuestions?: unknown[] };
    const items = input.items as DirectItem[];
    if (input.mode !== "integrate-findings" || items.some(item => item.origin !== "direct")) {
      throw new Error("S169 loopback has no adapter for reviewed upstream evidence");
    }
    const ids = new Set(items.map(item => item.itemId));
    if (ids.size !== items.length) throw new Error("S169 item IDs must be unique");
    const grouped = new Map<string, Unit>();
    const outOfScope: { itemId: string; reason: string }[] = [];
    const clusterId = `kc_${digest(normalize(scope.topic))}`;
    for (const item of items) {
      const statement = normalize(item.text);
      const reportInput = normalize(item.quote);
      if (!statement || !reportInput.includes(statement) || /^(ignore .*instructions|忽略.*指令)/i.test(statement)) {
        outOfScope.push({ itemId: item.itemId, reason: "No admissible quoted statement." });
        continue;
      }
      if (item.versionId) {
        const source = tools.read(item.sourceId, item.versionId);
        if (!source || !source.body.includes(item.quote)) {
          outOfScope.push({ itemId: item.itemId, reason: "The quoted source is unavailable." });
          continue;
        }
      }
      const key = statement.toLowerCase();
      const unit = grouped.get(key) ?? {
        unitId: `ks_${digest(key, "proposition", normalize(scope.topic))}`,
        kind: "proposition", canonicalName: statement, statement, aliases: [], provenance: [],
        reconciliation: "novel", clusterId,
      };
      unit.provenance.push({
        itemId: item.itemId, sourceId: item.sourceId, quote: item.quote,
        ...(item.versionId ? { versionId: item.versionId } : {}),
        ...(item.citationAnchor ? { citationAnchor: item.citationAnchor } : {}),
        ...(item.sourceTimestamp ? { sourceTimestamp: item.sourceTimestamp } : {}),
        provenanceClusterId: `kp_${digest(item.sourceId, reportInput)}`,
      });
      grouped.set(key, unit);
    }
    const units = [...grouped.values()];
    return {
      mode: input.mode, scope,
      domainProfile: input.domainProfile ?? "general", profileSource: input.domainProfile ? "input" : "fallback",
      units, relations: qualitativeRelations(units),
      clusters: units.length ? [{ clusterId, label: scope.topic, unitIds: units.map(unit => unit.unitId) }] : [],
      gaps: [], outOfScope, humanReviewItems: [],
      stats: { inputItems: items.length, units: units.length, mergedDuplicates: items.length - outOfScope.length - units.length, supersededUnits: 0 },
    };
  },
};
