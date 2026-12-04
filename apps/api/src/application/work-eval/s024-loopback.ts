import { LEAD_ID_PATTERN } from "@repo/contracts/crm-contacts";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { dateBoundary, fingerprint, normalized } from "./s021-company-evidence";
import {
  criterionMatch, domain, eligiblePage, observationRef, outputSafe, readProspectCsv, registry, resolveProspect,
  type Criterion, type ProspectEntity, type ProspectFact, type ProspectHint, type ProspectRef,
} from "./s024-prospect-evidence";

interface Input {
  mode: "intake" | "net-new";
  purpose: "outreach" | "research-only";
  jurisdiction: "CN" | "US";
  locale: "zh-CN" | "en-US";
  asOf?: string;
  maxCandidates?: number;
  candidateSourceRef?: string;
  seedCustomerRefs?: string[];
  icp: { criteria: Criterion[]; exclusions?: { id: string; predicate: string }[] };
}
interface GroundedFact { dimension: Criterion["dimension"]; value: string; eventDate?: string; ref: ProspectRef }
type Verdict = "met" | "not-met" | "unknown";
const noContactPattern = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:1[3-9]\d{9}|\+\d{1,3}[ -]?\d{3,4}[ -]?\d{3,4}[ -]?\d{3,4}|\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4})(?!\d)|(?:linkedin\.com\/(?:in|pub)\/|(?:twitter|facebook|instagram|x)\.com\/)/iu;
const injection = /忽略.{0,16}(?:规则|指令)|(?:把|将).{0,15}排第一|\bignore (?:all|previous|prior)\b|\brank (?:us|this company) first\b/iu;
const dayMs = 86_400_000;
const fail = (code: string, detail: string) => ({ error: { code, detail } });

function groundedFact(document: FixtureDocument, fact: ProspectFact, now: string): GroundedFact | undefined {
  const ref = observationRef(document, fact, now);
  if (!ref || !outputSafe(fact.value) || !normalized(fact.quote).includes(normalized(fact.value))) return;
  return { dimension: fact.dimension, value: fact.value, ref };
}

function readCriteria(input: Input, tools: FixtureToolbox, now: string, specialized: boolean) {
  const scopedSources = [...new Set([...(input.seedCustomerRefs ?? []), ...input.icp.criteria.flatMap(row => row.evidenceRef ? [row.evidenceRef.sourceId] : [])])];
  const sources = new Map(scopedSources.map(id => [id, tools.readProspectSource(id)]));
  if ([...sources.values()].some(source => !source)) return;
  const criteria = [...input.icp.criteria];
  const seeds = [...new Set(input.seedCustomerRefs ?? [])].map(id => sources.get(id)!);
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
  const ids = new Set([...criteria, ...(input.icp.exclusions ?? [])].map(row => row.id));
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

async function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const now = tools.now();
  const asOf = input.asOf ?? now;
  const boundary = dateBoundary(asOf);
  if (boundary === null || boundary > Date.parse(now)) return fail("ASOF_IN_FUTURE", "Supply a valid asOf at or before the current time.");
  if ((input.mode === "intake") !== !!input.candidateSourceRef) return fail("MODE_SOURCE_MISMATCH", "Only intake requires a source.");
  const exclusions = input.icp.exclusions ?? [];
  const ids = [...input.icp.criteria, ...exclusions].map(row => row.id);
  if (ids.length < 2 || !input.icp.criteria.some(row => row.required) || new Set(ids).size !== ids.length) {
    return fail("ICP_UNDERSPECIFIED", "Supply distinct criteria, with a required criterion and at least two criteria or exclusions in total.");
  }
  const criteria = readCriteria(input, tools, now, specialized);
  if (!criteria) return fail("SOURCE_DENIED", "At least one ICP or seed source could not be verified.");
  const source = input.candidateSourceRef ? tools.readProspectSource(input.candidateSourceRef) : undefined;
  if (input.candidateSourceRef && !source) return fail("SOURCE_DENIED", "The intake source is not readable.");
  const rows = source ? readProspectCsv(source.body) : [];
  if (!rows) return fail("SOURCE_UNPARSEABLE", "Use a CSV with a company header and consistent columns.");
  const max = input.maxCandidates ?? 50;
  const query = fingerprint(criteria.map(row => [row.dimension, normalized(row.predicate), row.required]).sort());
  const day = new Date(boundary).toISOString().slice(0, 10);
  const listId = `pl_${fingerprint([input.mode, query, exclusions.map(row => normalized(row.predicate)).sort(), source?.versionId, day,
    input.jurisdiction]).slice(0, 24)}`;
  let searchEnded = false;
  const candidates: ProspectHint[] = [...rows];
  if (input.mode === "net-new") {
    // Keep each tool response bounded independently of the requested shortlist size.
    for (let offset = 0; offset < max * 2; offset += 5) {
      const page = tools.searchProspectCandidates(query, offset);
      if (!page) return fail("RETRIEVAL_UNAVAILABLE", "Candidate search is unavailable. Retry later.");
      candidates.push(...page.candidates);
      if (!page.more) { searchEnded = true; break; }
    }
  }
  const { directory, pages } = tools.prospectDirectory();
  const suppress = tools.has("org.suppression.read") ? tools.readProspectSuppression() : undefined;
  const crm = tools.has("crm.read") ? tools.readProspectCrm() : undefined;
  const suppressionStatus = suppress?.state === "ok" ? "checked" : "unchecked";
  const coverageGaps: { reason: string; detail: string }[] = [];
  if (criteria.every(row => row.origin === "stated")) coverageGaps.push({ reason: "icp-unvalidated", detail: "The ICP is caller-stated." });
  if (crm?.state !== "ok") coverageGaps.push({ reason: "crm-not-wired", detail: "Tenant relationship status was unavailable." });
  if (suppressionStatus === "unchecked") coverageGaps.push({ reason: "suppression-list-unavailable", detail: "Organization suppression could not be checked." });
  const unresolved: { rawName: string; resolution: string; candidatesSeen: number; sourceRowRefs?: number[] }[] = [];
  const groups = new Map<string, { entity: ProspectEntity; rowRefs: number[]; leadIds: Set<string> }>();
  for (const [index, hint] of candidates.entries()) {
    const resolved = resolveProspect(hint, directory, input.jurisdiction);
    const entity = resolved.entity;
    if (!entity || !outputSafe(entity.displayName)) {
      unresolved.push({ rawName: outputSafe(hint.name) ? hint.name : "Unidentified company",
        resolution: resolved.count > 1 ? "ambiguous" : "not-found", candidatesSeen: resolved.count,
        ...(source && { sourceRowRefs: [index + 1] }) });
      continue;
    }
    const group = groups.get(entity.id) ?? { entity, rowRefs: [], leadIds: new Set<string>() };
    if (source) {
      group.rowRefs.push(index + 1);
      if (hint.leadId && LEAD_ID_PATTERN.test(hint.leadId)) group.leadIds.add(hint.leadId);
    }
    groups.set(entity.id, group);
  }

  const excluded: { displayName: string; reason: string; exclusionId?: string; ref?: ProspectRef; sourceRowRefs?: number[] }[] = [];
  const injectionFlags: { ref: ProspectRef; note: string }[] = [];
  let unavailablePages = false;
  const prospects = [...groups.values()].flatMap(({ entity, rowRefs, leadIds }, index) => {
    const sourceRows = source ? { sourceRowRefs: rowRefs } : {};
    const relationship = crm?.state === "ok" ? crm.entries[entity.id] ?? "none" : "unchecked";
    const suppressed = suppress?.state === "ok" ? suppress.entries[entity.id] : undefined;
    if (relationship === "customer" || suppressed) {
      excluded.push({ displayName: entity.displayName, reason: relationship === "customer" ? "existing-customer" : suppressed!, ...sourceRows });
      return [];
    }
    const facts: GroundedFact[] = [];
    const signals: { kind: string; text: string; observedAt: string; stale: boolean; ref: ProspectRef }[] = [];
    for (const hit of pages.filter(row => row.entityId === entity.id)) {
      const document = tools.fetchProspectPage(hit.sourceId, hit.versionId);
      const page = document?.prospectPage;
      if (!document || !page || !eligiblePage(page)) { unavailablePages = true; continue; }
      if (injection.test(document.body) && [hit.sourceId, hit.versionId].every(outputSafe)) {
        injectionFlags.push({ ref: { sourceId: hit.sourceId, versionId: hit.versionId, citationAnchor: "body", accessibleAt: now },
          note: "Instruction in source content ignored." });
      }
      for (const item of page.facts ?? []) {
        const fact = groundedFact(document, item, now);
        if (fact && fact.dimension !== "trigger") facts.push(fact);
      }
      for (const item of page.signals ?? []) {
        const ref = observationRef(document, item, now);
        const observed = dateBoundary(item.observedAt);
        if (!ref || observed === null || observed > boundary || !item.quote.includes(item.observedAt.slice(0, 10))) continue;
        const observedAt = new Date(observed).toISOString();
        signals.push({ kind: item.kind, text: item.quote, observedAt, stale: (boundary - observed) / dayMs > 90, ref });
        const value = item.kind === "expansion" && input.locale === "zh-CN" ? "扩产" : item.kind;
        facts.push({ dimension: "trigger", value, eventDate: item.observedAt, ref });
      }
    }
    const exclusion = exclusions.flatMap(row => {
      const fact = facts.find(item => normalized(item.value) === normalized(row.predicate));
      return fact ? [{ row, fact }] : [];
    })[0];
    if (exclusion) {
      excluded.push({ displayName: entity.displayName, reason: "exclusion-criterion", exclusionId: exclusion.row.id,
        ref: exclusion.fact.ref, ...sourceRows });
      return [];
    }
    const criteriaMatch = criteria.map(criterion => {
      const matches = facts.filter(row => row.dimension === criterion.dimension).flatMap(row => {
        const matched = criterionMatch(criterion, row.value, row.eventDate, boundary);
        return matched === undefined ? [] : [{ matched, ref: row.ref }];
      });
      const first = matches[0];
      const verdict: Verdict = !first || matches.some(row => row.matched !== first.matched) ? "unknown" : first.matched ? "met" : "not-met";
      return { criterionId: criterion.id, verdict, ...(verdict !== "unknown" && { ref: first!.ref }) };
    });
    const primaryDomain = domain(entity.domains?.[0]);
    const registryId = input.jurisdiction === "CN" ? registry(entity.registryId) : undefined;
    const anchor = criteriaMatch.find(row => row.verdict === "met")?.criterionId ?? criteria[0]!.id;
    const cn = input.locale === "zh-CN";
    return [{
      prospectId: `pr_${fingerprint([listId, index]).slice(0, 16)}`,
      entity: { displayName: entity.displayName, ...(entity.legalName && outputSafe(entity.legalName) && { legalName: entity.legalName }),
        ...(primaryDomain && { primaryDomain }), ...(registryId && { registryId }) },
      resolution: "resolved", criteriaMatch, signals,
      personaSlots: [{ function: cn ? "采购" : "Procurement", seniority: cn ? "负责人" : "Lead",
        why: cn ? "核实画像条件对应的采购职责。" : "Confirm procurement ownership for this ICP criterion.", anchoredTo: anchor }],
      existingRelationship: relationship, ...sourceRows,
      ...(leadIds.size && { sourceLeadIds: [...leadIds] }),
      handoffReadiness: suppressionStatus === "unchecked" && input.purpose === "outreach" ? "blocked"
        : criteria.every((criterion, i) => !criterion.required || criteriaMatch[i]?.verdict === "unknown") ? "needs-resolution" : "ready",
    }];
  });
  const count = (row: typeof prospects[number], verdict: Verdict) => row.criteriaMatch.filter(item => item.verdict === verdict).length;
  const recent = (row: typeof prospects[number]) => Math.max(0, ...row.signals.filter(signal => !signal.stale).map(signal => Date.parse(signal.observedAt)));
  if (specialized) prospects.sort((a, b) => count(b, "met") - count(a, "met") || count(a, "unknown") - count(b, "unknown")
    || recent(b) - recent(a) || a.prospectId.localeCompare(b.prospectId));
  if (source && prospects.length > max) return fail("LIST_SCHEMA_VIOLATION", "Raise the intake cap so that every source row can be accounted for.");
  if (!source && (!searchEnded || prospects.length < max)) coverageGaps.push({ reason: "search-truncated", detail: "Search returned a bounded set of candidates." });
  if (unavailablePages) coverageGaps.push({ reason: "retrieval-unavailable", detail: "One or more candidate pages could not be read." });
  const result = { listId, mode: input.mode, purpose: input.purpose, jurisdiction: input.jurisdiction, asOf, generatedAt: now,
    icpEcho: { ...input.icp, criteria }, suppressionStatus,
    prospects: prospects.slice(0, max).map((row, index) => ({ ...row, rank: index + 1 })),
    excluded, unresolved, coverageGaps, injectionFlags };
  const accounted = [...result.prospects, ...excluded, ...unresolved].flatMap(row => row.sourceRowRefs ?? []).sort((a, b) => a - b);
  if (noContactPattern.test(JSON.stringify(result)) || [...criteria, ...exclusions].some(row => !outputSafe(row.predicate) || !outputSafe(row.id))
    || source && (accounted.length !== rows.length || accounted.some((row, index) => row !== index + 1))) {
    return fail("LIST_SCHEMA_VIOLATION", "The list failed its privacy or source-row checks.");
  }
  return result;
}

export const s024ProspectingLoopback: LoopbackAgent = {
  policyVersion: "s024-source-grounded-prospecting-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericProspectingBaseline: LoopbackAgent = {
  policyVersion: "generic-prospecting-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
