import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { dateBoundary, validDomain } from "./s021-company-evidence";
import { buildRows, comparable, compatibleWeights, evaluateAxis, fieldMap, hasField, holdTier, instruction,
  motions, normal, rank, tierFor, unsafe, weightsFor } from "./s022-tiering-scores";
import type { Axis, Flag, Gap, Icp, Lead, Scope, S022Snapshot, Tier, TieringFixture, TieringInput } from "./s022-tiering-types";

type TieringSources = Pick<FixtureToolbox, "tieringContext" | "has" | "readTieringAccounts">;
type Mapping = ReturnType<typeof fieldMap>;
type Match = { leadRef: string; status: "unique" | "ambiguous" | "none"; candidates?: string[]; matchedOn?: "uscc" | "emailDomain" | "normalizedName" };
type Ranked = {
  sourceAccountRef: string; ownerId: string | null; fit: Axis; engagement: Axis; tier: Tier; motion: string;
  hardDqIds: string[]; softDqIds: string[]; accountMatch?: Match; fitEvidence?: Record<string, string[]>;
  nextAction?: { text: string; citesFields: string[] }; change?: { previousTier: Tier; heldByHysteresis: boolean };
};
type ScopeVerified = { kind: Scope["kind"] | "caller-supplied"; narrowedFrom?: Scope["kind"] };
const freeEmail = new Set(["gmail.com", "qq.com", "163.com", "126.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"]);
const validRef = (value: string) => !!value.trim() && !unsafe(value);
const asUscc = (value: string) => /^[0-9ABCDEFGHJKLMNPQRTUWXY]{18}$/u.test(value);

const failure = (code: string, detail: string, missingFields?: string[]) => ({
  error: { code: `TIERING_${code}`, detail, ...(missingFields ? { missingFields } : {}) },
});
const invalid = (detail: string) => failure("INPUT_INVALID", detail);
const unique = <T>(items: T[], id: (item: T) => string) => new Set(items.map(id)).size === items.length;
const readyList = (input: string[] | undefined) => Array.isArray(input) && input.length > 0 && input.every(validRef);

function loadScope(input: TieringInput, tools: TieringSources, context: Omit<TieringFixture, "accounts">) {
  const scope = input.scope;
  let scopeVerified: ScopeVerified = { kind: input.accounts ? "caller-supplied" : scope.kind };
  let selector = (_account: S022Snapshot) => true;
  const byRefs = (refs: string[]) => {
    const set = new Set(refs);
    return (account: S022Snapshot) => set.has(account.sourceAccountRef);
  };
  if (scope.kind === "account-refs" || scope.kind === "named-list" && scope.accountRefs?.length) {
    selector = byRefs(scope.accountRefs ?? []);
  }
  if (scope.kind === "saved-view") {
    const list = context.views?.[scope.savedViewRef!];
    if (!list && !input.accounts) return { error: failure("SCOPE_FORBIDDEN", "保存视图不在调用者的已授权范围内。") };
    if (list) selector = byRefs(list);
  }
  if (scope.kind === "self" && context.actorId) selector = account => account.ownerId === context.actorId;
  if (scope.kind === "team" && !input.accounts) {
    if (context.role !== "manager" && context.role !== "revops") {
      if (!context.actorId) return { error: failure("SCOPE_FORBIDDEN", "无法确认有权读取的团队或个人范围。") };
      selector = account => account.ownerId === context.actorId;
      scopeVerified = { kind: "self", narrowedFrom: "team" };
    } else {
      const members = context.teams?.[scope.teamId ?? ""];
      if (!members) return { error: failure("SCOPE_FORBIDDEN", "请求的团队不在调用者的授权范围内。") };
      const owners = new Set(members);
      selector = account => owners.has(account.ownerId);
    }
  }
  if (input.accounts) return { scopeVerified, accounts: input.accounts.filter(selector) };
  if (scope.kind === "named-list" && !scope.accountRefs?.length) {
    return { error: failure("SCOPE_FORBIDDEN", "未提供有权读取的账户清单。") };
  }
  if (context.role === "rep" && (scope.kind === "account-refs" || scope.kind === "named-list")) {
    if (!context.actorId) return { error: failure("SCOPE_FORBIDDEN", "未核实个人账户范围。") };
    const selected = selector;
    selector = account => account.ownerId === context.actorId && selected(account);
  }
  if (!tools.has("crm.read")) return { error: failure("SOURCE_UNAVAILABLE", "没有可读的账户输入或租户 CRM 连接。") };
  const book = tools.readTieringAccounts(selector);
  if (book.state === "denied") return { error: failure("SCOPE_FORBIDDEN", "账户数据的授权读取被拒绝。") };
  if (book.state !== "ok") return { error: failure("SOURCE_UNAVAILABLE", "租户 CRM 读取失败。") };
  return { scopeVerified, accounts: book.accounts };
}

function domainOf(value?: string | number | null) {
  const domain = typeof value === "string" && !unsafe(value) && value.trim().replace(/^@/u, "").toLowerCase();
  return domain && validDomain(domain) && !freeEmail.has(domain) ? domain : "";
}
function companySlug(value: string) {
  return normal(value).replace(/[,.]/gu, "").replace(/(?:股份有限公司|有限责任公司|有限公司|\s+(?:inc|incorporated|llc|corp|corporation|ltd))$/iu, "")
    .replace(/\s+/gu, "");
}

function matchLead(lead: Lead, accounts: S022Snapshot[], keys: Mapping) {
  const byUscc = lead.uscc ? accounts.filter(account => account.fields[keys.uscc] === lead.uscc) : [];
  if (byUscc.length) return { matches: byUscc, matchedOn: "uscc" as const };
  const domain = domainOf(lead.emailDomain);
  const byDomain = domain ? accounts.filter(account => domainOf(account.fields[keys.emailDomain]) === domain) : [];
  if (byDomain.length) return { matches: byDomain, matchedOn: "emailDomain" as const };
  const id = lead.companyName && !unsafe(lead.companyName) ? companySlug(lead.companyName) : "";
  if (!id) return { matches: [] };
  const accountNames = accounts.map(account => ({ account, name: typeof account.fields[keys.companyName] === "string"
    && !unsafe(String(account.fields[keys.companyName])) ? companySlug(String(account.fields[keys.companyName])) : "" }));
  const exact = accountNames.filter(row => row.name === id);
  // A bare group name can be ambiguous with a local branch. Only add branches
  // as ambiguity candidates when an exact parent name is also present.
  const related = exact.length && !/分公司|\(|\)/u.test(id)
    ? accountNames.filter(row => row.name.startsWith(id) && /^\([^)]{1,30}\)分公司$/u.test(row.name.slice(id.length))) : [];
  return { matches: [...exact, ...related].map(row => row.account), matchedOn: "normalizedName" as const };
}

function inputProblems(input: TieringInput, keys: Mapping, icp: Icp) {
  const leads = input.leadCompanyKeys ?? [];
  if (dateBoundary(input.asOf) === null || input.mode === "account-check" && !leads.length
    || input.mode === "book-tiering" && input.leadCompanyKeys !== undefined
    || input.scope.kind === "account-refs" && !readyList(input.scope.accountRefs)
    || input.scope.kind === "saved-view" && !validRef(input.scope.savedViewRef ?? "")
    || icp.sizeRange.min < 0 || icp.sizeRange.min > icp.sizeRange.max
    || !Number.isFinite(icp.sizeRange.min) || !Number.isFinite(icp.sizeRange.max)
    || !unique(input.previousTiering?.tiers ?? [], tier => tier.sourceAccountRef)
    || !unique(input.accounts ?? [], account => account.sourceAccountRef)
    || !unique(leads, lead => lead.leadRef)) return "输入日期、评分区间、范围或唯一标识不符合契约。";
  const ruleList = [...(icp.hardDisqualifiers ?? []), ...(icp.softDisqualifiers ?? [])];
  if (!unique(ruleList, rule => rule.id) || ruleList.some(rule => !validRef(rule.id) || !validRef(rule.field)
    || (rule.op === "eq" ? typeof rule.value !== "string" || !validRef(rule.value) : !Array.isArray(rule.value) || !readyList(rule.value)))) {
    return "不合格条件缺少有效字段、值或唯一标识。";
  }
  const advisoryFields = new Set([keys.industry, keys.employeeCount, keys.annualRevenue, keys.revenueCurrency,
    "targetRole", ...ruleList.map(rule => rule.field), ...(input.signalOverrides ?? []).filter(rule => rule.axis === "fit").map(rule => rule.field)]);
  if (leads.some(lead => !validRef(lead.leadRef) || lead.uscc && !asUscc(lead.uscc)
    || lead.firmographics && Object.keys(lead.firmographics.fields).some(field =>
      !advisoryFields.has(field) || !readyList(lead.firmographics!.s021FactIds[field])))) {
    return "线索标识或结构化公司事实缺少有效 S021 证据。";
  }
  if ((input.accounts ?? []).some(account => !validRef(account.sourceAccountRef) || account.ownerId && !validRef(account.ownerId)
    || input.mode === "account-check" && (/^(?:ci|lead):/u.test(account.sourceAccountRef) || !account.ownerId))) {
    return "账户标识无效，或将线索/简报冒充成了 CRM 账户。";
  }
  return null;
}

function summarize(accounts: Ranked[]) {
  const summary = { A: 0, B: 0, C: 0, deprioritize: 0, unscorable: 0, fitOnly: 0, movedUp: 0, movedDown: 0, held: 0 };
  for (const account of accounts) {
    summary[account.tier === "fit-only" ? "fitOnly" : account.tier]++;
    const previous = account.change?.previousTier;
    if (account.change?.heldByHysteresis) summary.held++;
    else if (previous && comparable(previous) && comparable(account.tier)) {
      if (rank[account.tier] > rank[previous]) summary.movedUp++;
      if (rank[account.tier] < rank[previous]) summary.movedDown++;
    }
  }
  return summary;
}

function run(input: TieringInput, tools: TieringSources, specialized: boolean) {
  const context = tools.tieringContext();
  const keys = fieldMap(context.fieldMap);
  const icp = input.icpDefinition;
  const missingIcp = [
    ...(!icp?.icpVersion?.trim() ? ["icpVersion"] : []), ...(!readyList(icp?.industries) ? ["industry"] : []),
    ...(!icp?.sizeRange || !icp.sizeBasis ? ["size"] : []), ...(!readyList(icp?.targetTitles) ? ["targetRole"] : []),
  ];
  if (!icp || missingIcp.length) return failure("ICP_UNDEFINED", "明确给出 ICP 版本、行业、规模范围和目标角色。", missingIcp);
  const problem = inputProblems(input, keys, icp);
  if (problem) return invalid(problem);
  const cutoff = input.cutoff ?? 6, minAxisCoverage = input.minAxisCoverage ?? 6;
  const fitCapOnHardDq = input.fitCapOnHardDq ?? 2, hysteresisBand = input.hysteresisBand ?? 0.5;
  const overrides = input.signalOverrides ?? [];
  const weights = weightsFor(input.weights, overrides);
  if (!weights || ![cutoff, minAxisCoverage, fitCapOnHardDq, hysteresisBand].every(Number.isFinite)
    || cutoff <= 0 || cutoff >= 10 || minAxisCoverage <= 0 || minAxisCoverage > 10
    || fitCapOnHardDq < 0 || fitCapOnHardDq >= cutoff || hysteresisBand < 0 || hysteresisBand > 2) {
    return invalid("评分权重、覆盖率下限、阈值或封顶规则无效。");
  }
  const scoped = loadScope(input, tools, context);
  if (scoped.error) return scoped.error;
  const book = scoped.accounts!;
  if (input.mode === "book-tiering" && !book.length) return failure("EMPTY_SCOPE", "授权范围内没有可评分账户。");
  if (!unique(book, account => account.sourceAccountRef) || book.some(account => !validRef(account.sourceAccountRef)
    || !validRef(account.ownerId) || /^(?:ci|lead):/u.test(account.sourceAccountRef))) return invalid("账户来源的身份无效或不唯一。");
  const mappedSize = icp.sizeBasis === "employees" ? keys.employeeCount : keys.annualRevenue;
  const columns = context.upload?.columns ?? book.flatMap(account => Object.keys(account.fields));
  const missingColumns = [...(!columns.includes(keys.industry) ? ["industry"] : []), ...(!columns.includes(mappedSize) ? ["size"] : [])];
  if (input.mode === "book-tiering" && missingColumns.length) {
    return failure("FIELD_UNMAPPED", "行业或规模字段无法映射到输入数据。", missingColumns);
  }
  const upload = input.accounts ? context.upload : undefined;
  const uploadedMax = upload?.maxActivityAt ?? (upload ? book.flatMap(account => account.lastActivityAt
    && dateBoundary(account.lastActivityAt) !== null ? [account.lastActivityAt] : [])
    .sort((a, b) => dateBoundary(b)! - dateBoundary(a)!)[0] : undefined);
  const uploadedMin = upload?.minActivityAt;
  const inputDay = dateBoundary(input.asOf)!;
  const maxDay = uploadedMax ? dateBoundary(uploadedMax) : null;
  const minDay = uploadedMin ? dateBoundary(uploadedMin) : null;
  const fromUpload = maxDay !== null && (inputDay > maxDay || minDay !== null && inputDay < minDay);
  const asOf = fromUpload ? uploadedMax! : input.asOf;
  const previous = input.previousTiering;
  const compatible = !!previous && previous.icpVersion === icp.icpVersion && compatibleWeights(weights, previous.weights);
  const warnings = previous && !compatible ? [{ code: "TIERING_PREVIOUS_INCOMPATIBLE", detail: "ICP 或权重已变，本次是新基线。", previousIcpVersion: previous.icpVersion }] : [];
  const prior = new Map(compatible ? previous!.tiers.map(tier => [tier.sourceAccountRef, tier.tier]) : []);

  const coverageGaps: Gap[] = [];
  const injectionFlags: Flag[] = [];
  const recordInjection = (account: S022Snapshot) => {
    const candidates = [...Object.entries(account.fields),
      ...(account.contacts ?? []).map(row => ["contacts.title", row.title] as const),
      ...(account.openOpportunities ?? []).map(row => ["openOpportunities.stage", row.stage] as const),
      ["lastActivityAt", account.lastActivityAt] as const];
    for (const field of new Set(candidates.flatMap(([field, value]) => typeof value === "string" && instruction.test(value) ? [field] : []))) {
      injectionFlags.push({ sourceRef: account.sourceAccountRef, field: unsafe(field) ? "untrusted-field" : field, excerpt: "来源含指令式文字，已忽略。" });
    }
  };

  const score = (account: S022Snapshot, match?: Match, sourceLead?: Lead): Ranked => {
    const isLead = !!sourceLead;
    recordInjection(account);
    const raw = buildRows(account, { ...icp, hardDisqualifiers: icp.hardDisqualifiers ?? [] }, keys, weights, overrides, asOf, isLead);
    const fit = evaluateAxis(raw.fit, minAxisCoverage, raw.hardDqIds.length ? fitCapOnHardDq : 10, specialized);
    const engagement = evaluateAxis(raw.engagement, minAxisCoverage, 10, specialized);
    const proposed = isLead ? fit.score === null || match?.status === "ambiguous" ? "unscorable" : "fit-only"
      : tierFor(fit, engagement, cutoff);
    const previousTier = isLead ? undefined : prior.get(account.sourceAccountRef);
    const held = !!previousTier && !raw.hardDqIds.length
      && holdTier(previousTier, proposed, fit, engagement, cutoff, hysteresisBand);
    const tier = held ? previousTier! : proposed;
    const sourceAccountRef = account.sourceAccountRef;
    if (isLead) coverageGaps.push({ sourceAccountRef, kind: match?.status === "ambiguous" ? "ambiguous-match" : "no-account-record",
      detail: match?.status === "ambiguous" ? "多条可见账户匹配，未使用任何候选的互动历史。" : "未匹配到可读账户，互动轴保持未知。" });
    if (tier === "unscorable") {
      const signalFields: Record<string, string[]> = {
        industry: [keys.industry], size: [mappedSize], targetRole: [isLead ? "targetRole" : "contacts"],
        disqualification: [...(icp.hardDisqualifiers ?? []), ...(icp.softDisqualifiers ?? [])].map(rule => rule.field),
        openOpportunity: ["openOpportunities"], recency: ["lastActivityAt"],
        inboundThread: ["inboundThreadRefs90d"], engagedContacts: ["contacts"],
        ...Object.fromEntries(overrides.map(rule => [rule.signalId, [rule.field]])),
      };
      const relevantRows = [...(fit.score === null ? fit.rows : []), ...(engagement.score === null ? engagement.rows : [])];
      const missingFields = [...new Set(relevantRows.filter(row => row.state === "not-queried" && row.weight > 0)
        .flatMap(row => signalFields[row.signalId] ?? []))];
      coverageGaps.push({ sourceAccountRef, kind: "unscorable", detail: "可用信号权重不足，需复核缺失来源。",
        missingFields, handoff: "S034" });
    }
    if ((tier === "A" || tier === "B") && raw.days !== null && raw.days > 30) {
      coverageGaps.push({ sourceAccountRef, kind: "stale-high-tier", detail: "高匹配账户超过 30 天无已记录活动。" });
    }

    const evidence = sourceLead?.firmographics?.s021FactIds;
    const evidencePairs = isLead && tier === "fit-only"
      ? Object.keys(account.fields).flatMap(field => {
        const refs = evidence?.[field];
        return refs?.length ? [[field, refs] as const] : [];
      }) : [];
    const fitEvidence = evidencePairs.length ? Object.fromEntries(evidencePairs) : undefined;
    const hasOpen = account.openOpportunities !== undefined && !!engagement.rows.find(row => row.signalId === "openOpportunity" && row.points > 0);
    const nextAction = !isLead && (tier === "A" || tier === "B" || tier === "C" || tier === "deprioritize")
      ? hasOpen ? { text: "在现有商机中核对参与角色与下一阶段。", citesFields: ["openOpportunities"] }
        : raw.days !== null ? { text: "以最近一次已记录活动为基础复核进展。", citesFields: ["lastActivityAt"] } : undefined
      : undefined;
    return { sourceAccountRef, ownerId: isLead ? null : account.ownerId, fit, engagement, tier,
      hardDqIds: raw.hardDqIds, softDqIds: raw.softDqIds, motion: motions[tier],
      ...(match ? { accountMatch: match } : {}), ...(fitEvidence ? { fitEvidence } : {}),
      ...(nextAction ? { nextAction } : {}),
      ...(previousTier && previousTier !== proposed ? { change: { previousTier, heldByHysteresis: held } } : {}) };
  };

  const accounts: Ranked[] = input.mode === "book-tiering" ? book.map(account => score(account))
    : (input.leadCompanyKeys ?? []).map(lead => {
      const result = matchLead(lead, book, keys);
      const status = result.matches.length === 1 ? "unique" : result.matches.length > 1 ? "ambiguous" : "none";
      const match: Match = { leadRef: lead.leadRef, status, ...(result.matches.length && result.matchedOn ? { matchedOn: result.matchedOn } : {}),
        ...(status === "ambiguous" ? { candidates: result.matches.map(account => account.sourceAccountRef).sort() } : {}) };
      if (status === "unique") return score(result.matches[0]!, match);
      return score({ sourceAccountRef: `lead:${lead.leadRef}`, ownerId: "", fields: status === "none" ? lead.firmographics?.fields ?? {} : {} }, match, lead);
    });
  return {
    mode: input.mode, asOf, asOfSource: fromUpload ? "upload-max-date" : "input", icpVersion: icp.icpVersion,
    parameters: { cutoff, minAxisCoverage, fitCapOnHardDq, hysteresisBand, weights },
    scopeVerified: scoped.scopeVerified, accounts, coverageGaps, summary: summarize(accounts), injectionFlags, warnings,
  };
}

export function scoreSuppliedTiering(input: TieringInput) {
  return run(input, {
    tieringContext: () => ({}),
    has: () => false,
    readTieringAccounts: () => { throw new Error("Account sources must be supplied as input."); },
  }, true);
}

export const s022AccountTieringLoopback: LoopbackAgent = {
  policyVersion: "s022-coverage-bounded-account-tiering-v1",
  async run(input, tools) { return run(input as unknown as TieringInput, tools, true); },
};
export const genericAccountTieringBaseline: LoopbackAgent = {
  policyVersion: "generic-account-score-average-v1",
  async run(input, tools) { return run(input as unknown as TieringInput, tools, false); },
};
