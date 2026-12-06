import type { FixtureDocument } from "./fixture-tools";
import { fingerprint, normalized } from "./s021-company-evidence";
import { observationRef, outputSafe, type Criterion, type ProspectFact, type ProspectRef } from "./s024-prospect-evidence";

export interface ProspectIcp { criteria: Criterion[]; exclusions?: { id: string; predicate: string }[] }
export interface GroundedFact { dimension: Criterion["dimension"]; value: string; eventDate?: string; ref: ProspectRef }
type ReadSeedSource = (ref: string) => FixtureDocument | undefined;

export function groundedFact(document: FixtureDocument, fact: ProspectFact, now: string): GroundedFact | undefined {
  const ref = observationRef(document, fact, now);
  if (!ref || !outputSafe(fact.value) || !normalized(fact.quote).includes(normalized(fact.value))) return;
  return { dimension: fact.dimension, value: fact.value, ref };
}

export function deriveSeedCriteria(icp: ProspectIcp, seedRefs: string[], readSource: ReadSeedSource, now: string, specialized: boolean) {
  const scopedSources = [...new Set([...seedRefs, ...icp.criteria.flatMap(row => row.evidenceRef ? [row.evidenceRef.sourceId] : [])])];
  const sources = new Map(scopedSources.map(id => [id, readSource(id)]));
  if ([...sources.values()].some(source => !source)) return;
  const criteria = [...icp.criteria];
  const seeds = [...new Set(seedRefs)].map(id => sources.get(id)!);
  const observations = (source: FixtureDocument) => (source.prospectSeed?.facts ?? []).flatMap(row => groundedFact(source, row, now) ?? []);
  for (const criterion of criteria) {
    const ref = criterion.evidenceRef;
    if (criterion.origin === "evidence" && (!ref || !observations(sources.get(ref.sourceId)!).some(row =>
      row.ref.versionId === ref.versionId && row.ref.citationAnchor === ref.citationAnchor
      && row.dimension === criterion.dimension && normalized(row.value) === normalized(criterion.predicate)))) return;
  }
  const key = (row: Pick<GroundedFact, "dimension" | "value">) => JSON.stringify([row.dimension, normalized(row.value)]);
  const top = seeds.filter(row => row.prospectSeed?.band === "top").map(observations);
  const bottom = new Set(seeds.filter(row => row.prospectSeed?.band === "bottom").flatMap(observations).map(key));
  if (!specialized || top.length < 2 || !seeds.some(seed => seed.prospectSeed?.band === "bottom")) return criteria;
  const compared = top.slice(1).map(rows => new Set(rows.map(key)));
  const known = new Set(criteria.map(row => key({ dimension: row.dimension, value: row.predicate })));
  const ids = new Set([...criteria, ...(icp.exclusions ?? [])].map(row => row.id));
  for (const row of top[0] ?? []) {
    const factKey = key(row);
    if (criteria.length === 12) break;
    if (known.has(factKey) || bottom.has(factKey) || !compared.every(facts => facts.has(factKey))) continue;
    const id = `seed_${fingerprint(factKey).slice(0, 10)}`;
    if (ids.has(id)) continue;
    known.add(factKey);
    ids.add(id);
    criteria.push({ id, dimension: row.dimension, predicate: row.value, origin: "evidence", evidenceRef: row.ref, required: false });
  }
  return criteria;
}
