import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { dateBoundary, fingerprint, freshness, normalized, safeText, validDomain, validRegistry,
  type Entity, type Icp, type LookupState, type RegistryId } from "./s021-company-evidence";
import { dimensions, fetchFindings } from "./s021-company-findings";

type CompanyInput = {
  subject: { name?: string; domain?: string; registryId?: RegistryId };
  mode: "prospect" | "expansion"; asOf?: string; scope?: "subject-only" | "subject-and-subsidiaries";
  icpDimensions?: Icp[]; jurisdictionHint?: "CN" | "US" | "other";
  claimedAccountRef?: string; claimedOwnerUserId?: string; workflowRunRef?: string;
};
type Basis = "registry-id" | "domain" | "legal-name" | "brand-name";
type Coverage = {
  dimension: string; status: "covered" | "none-found" | "not-queried" | "blocked";
  reason?: "capability-not-wired" | "capability-denied" | "fetch-failed" | "no-icp-config" | "out-of-scope-by-policy";
};
type OperationState = "found" | "none-in-scope" | "not-queried" | "blocked";
const err = (code: string, detail: string, candidates?: { legalName: string; domain?: string; basis: Basis }[]) => ({
  error: { code, detail, ...(candidates ? { candidates } : {}) },
});
const validId = (id: string) => /^[a-zA-Z0-9:_./-]{1,160}$/u.test(id) && safeText(id);
const eligibleEntity = (entity: Entity) => entity.active !== false && validId(entity.id) && safeText(entity.legalName)
  && (!entity.domain || validDomain(entity.domain)) && (!entity.registryId || validRegistry(entity.registryId));

function resolveEntity(seed: CompanyInput["subject"], all: Entity[]) {
  const legal = (candidate: Entity) => seed.name && normalized(candidate.legalName) === normalized(seed.name);
  const nameMatch = (candidate: Entity) => legal(candidate) || candidate.aliases.some(alias => seed.name && normalized(alias) === normalized(seed.name));
  const fromRegistry = seed.registryId;
  const fromDomain = seed.domain;
  const basis: Basis = fromRegistry ? "registry-id" : fromDomain ? "domain" : all.some(legal) ? "legal-name" : "brand-name";
  const candidates = all.filter(candidate => {
    if (basis === "registry-id") return candidate.registryId?.scheme === fromRegistry!.scheme && candidate.registryId.value === fromRegistry!.value;
    if (basis === "domain") return candidate.domain === fromDomain;
    return basis === "legal-name" ? legal(candidate) : nameMatch(candidate);
  });
  const consistent = candidates.filter(candidate => (!fromDomain || candidate.domain === fromDomain)
    && (!seed.name || nameMatch(candidate)));
  return { basis, candidates: consistent };
}

function statusFor(state: LookupState, found: boolean): OperationState {
  return state === "ok" ? found ? "found" : "none-in-scope" : state === "not-configured" ? "not-queried" : "blocked";
}
function channelCoverage(dimension: string, state: LookupState, found: boolean): Coverage {
  if (state === "ok") return { dimension, status: found ? "covered" : "none-found" };
  return { dimension, status: state === "not-configured" ? "not-queried" : "blocked", reason: state === "not-configured"
    ? "capability-not-wired" : state === "denied" ? "capability-denied" : "fetch-failed" };
}

function run(input: CompanyInput, tools: FixtureToolbox, specialized: boolean) {
  const config = tools.companyIntelConfig();
  if (!config.authorized) return err("CALLER_NOT_AUTHORIZED", "调用者没有使用此组织客户情报的权限。");
  const seed = input.subject;
  const asOf = input.asOf ?? tools.now();
  const registryId = seed.registryId ? { scheme: seed.registryId.scheme, value: seed.registryId.value.trim().toUpperCase() } : undefined;
  if ((!seed.name?.trim() && !seed.domain && !registryId) || seed.name && !safeText(seed.name)
    || seed.domain && !validDomain(seed.domain) || registryId && !validRegistry(registryId) || dateBoundary(asOf) === null
    || (input.icpDimensions ?? []).some(dimension => !safeText(dimension.expected))) {
    return err("INPUT_INVALID", "主体标识、时间或匹配维度格式无效。");
  }

  const directory = tools.resolveCompanyDirectory();
  if (directory.state !== "ok") return err("ALL_SOURCES_UNAVAILABLE", "主体解析来源暂不可用。");
  const byId = new Map<string, Entity>();
  const ambiguousIds = new Set<string>();
  for (const candidate of directory.entities.filter(eligibleEntity)) {
    const existing = byId.get(candidate.id);
    if (existing && fingerprint(existing) !== fingerprint(candidate)) ambiguousIds.add(candidate.id);
    byId.set(candidate.id, candidate);
  }
  const entities = [...byId.values()].filter(candidate => !ambiguousIds.has(candidate.id));
  const { basis, candidates } = resolveEntity({ ...seed, registryId }, entities);
  if (!candidates.length) return err("ENTITY_NOT_FOUND", "没有可读来源能确认指定主体。");
  if (candidates.length > 1) return err("ENTITY_AMBIGUOUS", "多个主体符合输入，请用域名或登记标识区分。",
    candidates.slice().sort((left, right) => left.id.localeCompare(right.id)).slice(0, 5)
      .map(entity => ({ legalName: entity.legalName, ...(entity.domain ? { domain: entity.domain } : {}), basis })));
  const entity = candidates[0]!;
  const scope = input.scope ?? "subject-only";
  const related = entities.filter(item => item.parent?.entityId === entity.id && item.id !== entity.id);
  const direct = new Set([entity.id, ...(scope === "subject-and-subsidiaries" ? related.map(child => child.id) : [])]);

  const internal = tools.searchCompanyRelationships(entity.id);
  const tenant = config.hasTenantCrm ? tools.readTenantCompanyAccount(entity.id) : { state: "not-configured" as const, account: undefined };
  const account = tenant.state === "ok" && tenant.account && validId(tenant.account.accountId)
    && (!input.claimedAccountRef || input.claimedAccountRef === tenant.account.accountId) ? tenant.account : undefined;
  const owner = account?.ownerUserId && validId(account.ownerUserId) ? account.ownerUserId : undefined;
  const opportunities = account?.openCount;
  const hasOpportunityCount = Number.isInteger(opportunities) && opportunities! >= 0;
  const validInternal = internal.items.filter(record => [record.sourceId, record.versionId, record.projectId].every(validId)
    && dateBoundary(record.lastRecordedAt) !== null);
  const knowledgeStatus = statusFor(internal.state, validInternal.length > 0);
  const crmOwnerStatus = statusFor(tenant.state, !!account);
  const opportunityState = tenant.state === "ok" && account && !hasOpportunityCount ? "not-configured" : tenant.state;
  const openStatus = statusFor(opportunityState, hasOpportunityCount && opportunities! > 0);
  const internalRelationship = {
    knowledgeRecords: { status: knowledgeStatus, ...(internal.state === "ok" ? { items: validInternal } : {}) },
    crmOwner: { status: crmOwnerStatus, ...(account ? { accountId: account.accountId, ...(owner ? { ownerUserId: owner } : {}) } : {}) },
    openOpportunities: { status: openStatus, ...(hasOpportunityCount ? { count: opportunities } : {}) },
  };
  const expansion = input.mode === "expansion";
  const customerRecords = expansion ? validInternal.flatMap(record => {
    const loaded = tools.readCompanyFootprint(record.sourceId, record.versionId, entity.id);
    return loaded ? [{ record, footprint: loaded.footprint }] : [];
  }) : [];
  if (expansion && !account?.customer && !customerRecords.length) {
    return err("EXPANSION_REQUIRES_EXISTING_ACCOUNT", "未核实到可读的既有客户关系。");
  }

  const web = fetchFindings({
    eligible: new Set([...direct, ...(expansion ? related.map(child => child.id) : [])]),
    direct, relatedUnits: related, entityId: entity.id, asOf, expansion, specialized,
  }, tools);
  if (web.webState !== "ok" && internal.state !== "ok" && tenant.state !== "ok") {
    return err("ALL_SOURCES_UNAVAILABLE", "公开和内部资料通道均不可用。");
  }
  const facts = web.facts.map(entry => entry.fact);
  const signals = web.signals;
  const usable = signals.filter(signal => signal.freshness === "fresh" || signal.freshness === "aging");
  const recent = [...usable].sort((a, b) => specialized
    ? dateBoundary(b.publishedAt)! - dateBoundary(a.publishedAt)! : 0);
  const relevanceHooks = expansion ? [] : recent.slice(0, 3).map((signal, index) => ({
    hookId: `H${index + 1}`, text: `围绕已记录的变化核实当前组织需求：${signal.summary}`, basedOn: [signal.signalId],
  }));
  const inferences = recent.filter(signal => signal.type === "leadership-change" && signal.freshness === "fresh").slice(0, 2)
    .map((signal, index) => ({
      inferenceId: `I${index + 1}`, claim: "管理职责变化可能带来重新核对部门目标的需要。",
      basedOn: [signal.signalId], rule: "新近任命作为待验证信号；没有采购意向证据。",
    }));

  const fitDimensions = input.icpDimensions ?? config.icp ?? [];
  const fitEvidence = fitDimensions.filter(dimension => safeText(dimension.expected)).map(dimension => {
    const expected = normalized(dimension.expected);
    const refs = new Map<string, { matches: boolean; conflicts: boolean }>();
    for (const entry of web.facts) {
      // A subsidiary's attributes cannot satisfy the parent's own ICP criteria.
      const observations = entry.supports.filter(row => row.entityId === entity.id).flatMap(row =>
        (row.row.fit ?? []).filter(value => value.key === dimension.key && safeText(value.value)
          && normalized(row.row.statement).includes(normalized(value.value))));
      if (!observations.length) continue;
      if (dimension.key === "exclusion") {
        const exclusions = observations.filter(observation => normalized(observation.value) === expected);
        if (exclusions.length) refs.set(entry.fact.factId, { matches: exclusions.some(row => row.explicitlyExcluded === false),
          conflicts: exclusions.some(row => row.explicitlyExcluded === true) });
      } else refs.set(entry.fact.factId, { matches: observations.some(item => normalized(item.value) === expected),
        conflicts: observations.every(item => normalized(item.value) !== expected) });
    }
    const matching = [...refs.values()].some(result => result.matches);
    const contrary = [...refs.values()].some(result => result.conflicts);
    return { key: dimension.key, expected: dimension.expected, verdict: matching === contrary ? "unknown" : matching ? "matches" : "conflicts",
      evidenceRefs: [...refs.keys()] };
  });

  const footprintEntries = [
    ...customerRecords.flatMap(({ record, footprint }) => footprint.map(item => ({ ...item, sourceRef: record.sourceId }))),
    ...(account?.customer ? (account.footprint ?? []).map(item => ({ ...item, sourceRef: account.accountId })) : []),
  ].filter(item => safeText(item.product) && (!item.unit || safeText(item.unit)));
  const uniqueFootprint = [...new Map(footprintEntries.map(entry => [JSON.stringify(entry), entry])).values()];
  const newUnits = new Map<string, { label: string; sources: string[] }>();
  if (expansion && uniqueFootprint.length > 0) {
    for (const { row, source } of web.unitChanges) {
      const unit = row.newUnit!;
      if (!["fresh", "aging"].includes(freshness(source.publishedAt, asOf))
        || uniqueFootprint.some(item => item.unit && normalized(item.unit).includes(normalized(unit.label)))) continue;
      const found = newUnits.get(unit.childId);
      if (found) found.sources.push(source.sourceId);
      else newUnits.set(unit.childId, { label: unit.label, sources: [source.sourceId] });
    }
  }
  const newBuyingUnitSignals = [...newUnits.values()].map((unit, index) => ({
    id: `B${index + 1}`, change: `已核实新设业务单元：${unit.label}`,
    footprintGap: `可读采购记录未覆盖${unit.label}，需人工核实职责及购买范围。`, basedOn: [...new Set(unit.sources)],
  }));
  const parentRef = entity.parent;
  const parent = parentRef ? byId.get(parentRef.entityId) : undefined;
  const parentEntity = parent && parentRef && !ambiguousIds.has(parent.id) && validId(parentRef.sourceRef)
    ? { legalName: parent.legalName, sourceRef: parentRef.sourceRef } : undefined;
  const coverage: Coverage[] = [
    ...dimensions.map(dimension => {
      const area = channelCoverage(dimension, web.webState, facts.some(fact => fact.dimension === dimension));
      return area.status === "none-found" && web.fetchFailed.has(dimension) ? { ...area, reason: "fetch-failed" as const } : area;
    }),
    channelCoverage("signals", web.webState, signals.length > 0 || newBuyingUnitSignals.length > 0),
    channelCoverage("knowledgeRecords", internal.state, validInternal.length > 0),
    channelCoverage("crmOwner", tenant.state, !!account), channelCoverage("openOpportunities", opportunityState, hasOpportunityCount),
    channelCoverage("third-party-enrichment", "not-configured", false), channelCoverage("registry.cn.read", "not-configured", false),
    ...(fitDimensions.length > 0 ? [{ dimension: "fit", status: fitEvidence.some(row => row.evidenceRefs.length) ? "covered" as const : "none-found" as const }]
      : [{ dimension: "fit", status: "not-queried" as const, reason: "no-icp-config" as const }]),
  ];
  return {
    dossierId: `ci_${fingerprint([entity.id, asOf, input.mode, scope, facts, signals, internalRelationship, fitEvidence, newBuyingUnitSignals]).slice(0, 16)}`,
    mode: input.mode, asOf, resolvedEntity: { legalName: entity.legalName, aliases: [...new Set(entity.aliases.filter(safeText))],
      ...(entity.domain ? { domain: entity.domain } : {}), ...(entity.registryId ? { registryId: entity.registryId } : {}),
      ...(parentEntity ? { parentEntity } : {}), resolutionBasis: basis, scope },
    internalRelationship, facts, signals, inferences, fitEvidence, relevanceHooks, conflicts: web.conflicts,
    ...(expansion ? { internalFootprint: { status: uniqueFootprint.length ? "found" : internal.state === "denied" ? "blocked" : "not-queried",
      items: uniqueFootprint }, newBuyingUnitSignals } : {}), coverage, injectionFlags: web.injectionFlags,
  };
}

export const s021CustomerIntelligenceLoopback: LoopbackAgent = {
  policyVersion: "s021-resolved-company-evidence-v1",
  async run(input, tools) { return run(input as unknown as CompanyInput, tools, true); },
};
export const genericCustomerIntelligenceBaseline: LoopbackAgent = {
  policyVersion: "generic-company-research-v1",
  async run(input, tools) { return run(input as unknown as CompanyInput, tools, false); },
};
