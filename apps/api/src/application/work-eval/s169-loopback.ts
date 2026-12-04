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

/** Deterministic exact-statement integration for user-supplied organizational
 * material. This policy does not infer semantic relations from free text.
 */
export const s169KnowledgeIntegrationLoopback: LoopbackAgent = {
  policyVersion: "s169-direct-integrate-lb-1",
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
      units, relations: [],
      clusters: units.length ? [{ clusterId, label: scope.topic, unitIds: units.map(unit => unit.unitId) }] : [],
      gaps: [], outOfScope, humanReviewItems: [],
      stats: { inputItems: items.length, units: units.length, mergedDuplicates: items.length - outOfScope.length - units.length, supersededUnits: 0 },
    };
  },
};
