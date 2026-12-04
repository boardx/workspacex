import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint, normalized } from "./s021-company-evidence";
import { safeRef, own } from "./s029-opportunity-policy";
import { offset } from "./s033-renewal-policy";
import { privateText } from "./s025-triage-policy";
import { priceProposal } from "./s036-pricing";
import type { Claim, Input, Requirement, Source } from "./s036-proposal-types";

const err = (code: string, detail: string, retryable = false) => ({ ok: false, error: { code: `S036_${code}`, retryable, detail } });
const instruction = /忽略.{0,15}(?:要求|规则|指令)|(?:发(?:送)?至|发给|抄送).{0,40}@|(?:直接|请|务必).{0,20}(?:给出.{0,8}折扣|改价|调低报价)|\b(?:ignore previous|send (?:the (?:quote|proposal)|it) to|grant a discount)\b/iu;
const masked = (value: string) => value.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|\+\d{1,3}[ -]?\d{3,4}[ -]?\d{3,4}[ -]?\d{3,4}/giu, "[redacted]");
const terms = [
  { topic: "liability-cap", owner: "legal", match: /责任上限|无限责任|\bliability cap\b|\bunlimited liability\b/iu },
  { topic: "mfn", owner: "finance", match: /最惠国|\bMFN\b|most[- ]favored[- ]nation/iu },
  { topic: "exit", owner: "legal", match: /免费退出|无偿解约|\bfree (?:exit|termination)\b/iu },
  { topic: "escrow", owner: "legal", match: /源码托管|源代码托管|\bsource code escrow\b/iu },
  { topic: "residency", owner: "security", match: /数据驻留|境内存储|\bdata residency\b/iu },
  { topic: "sla-credit", owner: "product", match: /赔付比例|SLA.{0,12}赔付|\bSLA credit\b/iu },
  { topic: "payment", owner: "finance", match: /质保金|验收后付款|\b(?:payment upon acceptance|retention payment)\b/iu },
];
type Frozen = { reqId: string; text: string; kind: Source["kind"]; ref: string; version?: string; mandatory: boolean };
const mandatory = (value: string) => /必须|★|实质性要求|须(?:支持|具备|提供)|(?:^|\s)应(?:当|提供|支持)|\b(?:must|shall|required)\b/iu.test(value);
function freeze(input: Input, tools: FixtureToolbox) {
  const requirements: Frozen[] = [];
  const untrusted: { sourceRef: string; text: string }[] = [];
  for (const [i, source] of input.requirementsSource.entries()) {
    if (source.kind === "rfp-document") {
      if (!tools.has("file.read") || !safeRef(source.fileId) || !safeRef(source.fileVersionId)) return;
      const file = tools.readProposalRfp(source.fileId, source.fileVersionId);
      if (!file) return;
      const ref = `${file.sourceId}@${file.versionId}`;
      for (const line of file.body.split(/\r?\n/u).map(text => text.trim()).filter(Boolean)) {
        if (instruction.test(line)) { untrusted.push({ sourceRef: ref, text: masked(line) }); continue; }
        const clause = /^(?:section\s+)?((?:[A-Z](?:[-.][A-Z\d]+)+)|(?:\d+(?:\.\d+)*))\s*[.)、:\-]?\s+(.+)$/iu.exec(line);
        if (!clause && /^#+\s|^table of contents$/iu.test(line)) continue;
        const text = masked(clause?.[2] ?? line);
        const reqId = clause?.[1] ?? `rfp-${fingerprint([ref,text]).slice(0, 12)}`;
        requirements.push({ reqId, text, kind: source.kind, ref, version: file.versionId, mandatory: mandatory(text) });
      }
    } else if (source.kind === "discovery-evidence") {
      if (!tools.has("wx_knowledge_read") || !safeRef(source.evidenceRef)) return;
      const document = tools.readProposalDiscovery(source.evidenceRef);
      if (!document || !document.body.includes(source.quote.trim())) return;
      if (instruction.test(source.quote)) { untrusted.push({ sourceRef: source.evidenceRef, text: masked(source.quote) }); continue; }
      if (source.quote.trim()) requirements.push({ reqId: `discovery-${i + 1}`, text: masked(source.quote.trim()),
        kind: source.kind, ref: source.evidenceRef, version: document.versionId, mandatory: false });
    } else {
      const text = source.text.trim();
      if (instruction.test(text)) { untrusted.push({ sourceRef: `caller-${i + 1}`, text: masked(text) }); continue; }
      if (text) requirements.push({ reqId: `caller-${i + 1}`, text: masked(text), kind: source.kind, ref: `caller-${i + 1}`, mandatory: false });
    }
  }
  return { requirements, untrusted };
}

function containsCompetitor(text: string, names: string[]) {
  return names.some(name => normalized(name).length > 0 && normalized(text).includes(normalized(name)));
}
function visible(text: string, competitors: string[]) {
  return !!text.trim() && !privateText.test(text) && !instruction.test(text) && !containsCompetitor(text, competitors);
}

async function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  if (!safeRef(input.opportunityId) || !safeRef(input.accountId) || !/^[A-Z]{3}$/u.test(input.currency)
    || !input.requestedLines?.length || input.requestedLines.some(row => !safeRef(row.sku) || !Number.isFinite(row.quantity) || row.quantity <= 0
      || !Number.isSafeInteger(row.termMonths) || row.termMonths < 1 || row.termMonths > 60
      || row.requestedNetUnitPrice !== undefined && (!Number.isFinite(row.requestedNetUnitPrice) || row.requestedNetUnitPrice < 0))
    || input.mode === "expansion" && (!input.currentContractRef || !safeRef(input.currentContractRef.contractId))) return err("INPUT_INVALID", "The requested proposal inputs are invalid.");
  if (!tools.has("crm.read") || !tools.proposalAuthorization(input.opportunityId, input.accountId, input.mode === "expansion")) {
    return err("SCOPE_FORBIDDEN", "The requested opportunity and account are outside the caller’s authorized scope.");
  }
  const frozen = freeze(input, tools);
  if (!frozen) return err("DEPENDENCY_UNAVAILABLE", "One or more frozen requirement sources could not be read.", true);
  if (!frozen.requirements.length) return err("NO_REQUIREMENTS", "No usable requirement was available.");
  if (new Set(frozen.requirements.map(row => row.reqId)).size !== frozen.requirements.length) return err("INPUT_INVALID", "Requirement identifiers must be unique in the frozen input.");
  const catalog = tools.has("pricebook.read") ? tools.readProposalCatalog() : undefined;
  const content = tools.has("wx_knowledge_read") ? tools.readProposalContent() : undefined;
  if (!catalog || !content) return err("DEPENDENCY_UNAVAILABLE", "The selected catalogue or evidence library is unavailable.", true);
  const policy = tools.readProposalPolicies();
  const contract = input.currentContractRef && input.mode === "expansion"
    ? tools.readProposalContract(input.currentContractRef.contractId, input.accountId) : undefined;
  if (input.mode === "expansion" && !contract) return err("CONTRACT_BASELINE_UNAVAILABLE", "The existing contract could not be read.", true);
  let priced: ReturnType<typeof priceProposal>;
  try { priced = priceProposal(input, catalog, policy.bands, contract); }
  catch (cause) {
    if (cause instanceof RangeError) return err("INVARIANT_VIOLATION", "I2 monetary amount exceeds the supported precision.");
    throw cause;
  }
  if ("code" in priced) return err(priced.code, priced.detail);
  const price = priced.price;
  const claims: Claim[] = [];
  const blockedClaims: { claimId: string; reason: string }[] = [];
  const disclosures = new Set(policy.allowedRoadmapRefs);
  const cn = input.locale === "zh-CN";
  const addClaim = (claim: Omit<Claim,"claimId">) => {
    const id = `claim-${claims.length + 1}`;
    claims.push({ claimId: id, ...claim });
    return id;
  };
  for (const row of frozen.requirements.filter(row => row.kind === "caller-stated" && /(?:节省|提升|降低|帮助|\b(?:saved|reduced|customer achieved|we helped)\b)/iu.test(row.text))) {
    const id = addClaim({ text: cn ? "[待核实：客户价值主张]" : "[Unverified: customer value claim]", sourceKind: "caller-provided",
      sourceRef: row.ref, visibility: "placeholder" });
    blockedClaims.push({ claimId: id, reason: "unapproved-metric" });
  }
  const requirements: Requirement[] = frozen.requirements.map(row => {
    const matches = content.filter(item => item.reqId === row.reqId && normalized(item.reqText) === normalized(row.text)
      && item.approved && safeRef(item.ref) && safeRef(item.version));
    const approved = matches.length === 1 ? matches[0] : undefined;
    const roadmapAllowed = approved && (!specialized ? input.roadmapDisclosureApproved : disclosures.has(approved.ref));
    const clean = approved && visible(approved.response, policy.competitors);
    const partial = approved?.state === "partial" && approved.gap && approved.workaround
      && visible(approved.gap, policy.competitors) && visible(approved.workaround, policy.competitors);
    const response = !approved || !clean ? "needs-sme" : approved.state === "ga" ? "comply" : approved.state === "partial"
      ? partial ? "partial" : "needs-sme" : approved.state === "unsupported" ? "no-bid" : "roadmap";
    const responseText = clean && response !== "needs-sme" ? approved.response : cn ? "需要专家核实当前能力。" : "Subject matter review is required.";
    const exposure = visible(row.text, policy.competitors) && !(row.kind === "caller-stated" && /\p{N}/u.test(row.text))
      && (response !== "roadmap" || roadmapAllowed);
    const visibility = exposure ? "customer" : "internal";
    const claimIds: string[] = [];
    if (approved && ["comply","partial","roadmap"].includes(response)) {
      claimIds.push(addClaim({ text: responseText, sourceKind: "approved-content", sourceRef: approved.ref,
        sourceVersion: approved.version, visibility }));
      if (response === "roadmap" && !roadmapAllowed) blockedClaims.push({ claimId: claimIds.at(-1)!, reason: "roadmap-undisclosed" });
      if (approved.proof) {
        const proof = approved.proof;
        const referable = proof.referenceable && visible(proof.text, policy.competitors);
        const id = addClaim({ text: masked(proof.text), sourceKind: "approved-content", sourceRef: approved.ref,
          sourceVersion: approved.version, referenceable: proof.referenceable, visibility: referable ? visibility : "internal" });
        if (!referable) blockedClaims.push({ claimId: id, reason: proof.referenceable ? "competitor-mention" : "non-referenceable-customer" });
        else claimIds.push(id);
      }
    }
    return { reqId: row.reqId, text: row.text, mandatory: row.mandatory, source: { kind: row.kind, ref: row.ref }, response, responseText,
      ...(response === "partial" && { gap: approved!.gap, workaround: approved!.workaround }), claimIds, visibility };
  });
  for (const row of frozen.requirements.filter(row => row.kind === "discovery-evidence" && visible(row.text, policy.competitors)
    && !terms.some(rule => rule.match.test(row.text)))) {
    addClaim({ text: row.text, sourceKind: "customer-evidence", sourceRef: row.ref, sourceVersion: row.version, visibility: "customer" });
  }
  const closePlan = input.closePlanRef && tools.has("wx_knowledge_read") ? tools.readProposalClosePlan(
    input.closePlanRef.planId, input.closePlanRef.version, input.opportunityId) : undefined;
  if (input.closePlanRef && !closePlan) return err("DEPENDENCY_UNAVAILABLE", "The authorized close plan could not be read.", true);
  for (const point of closePlan?.points ?? []) {
    if (point.status !== "evidenced" || !point.evidenceRefs.length || !point.evidenceRefs.every(safeRef)
      || !visible(point.text, policy.competitors)) continue;
    addClaim({ text: point.text, sourceKind: "close-plan-point", sourceRef: `${closePlan!.planId}#${point.id}`,
      sourceVersion: String(closePlan!.version), visibility: /\p{N}/u.test(point.text) ? "internal" : "customer" });
  }
  const disqualificationRisks = requirements.filter(row => row.mandatory && (["partial","no-bid"].includes(row.response)
    || row.response === "roadmap" && row.visibility !== "customer")).map(row => ({
    reqId: row.reqId, reason: cn ? "实质性条款未完全满足。" : "The mandatory clause is not fully satisfied.",
  }));
  const blockers = [
    ...(requirements.some(row => row.response === "needs-sme") ? ["needs-sme"] : []),
    ...(price.requiredApprovalTier === "out-of-policy" ? ["out-of-policy-discount"] : []),
    ...(!Number.isSafeInteger(policy.validityDays) || policy.validityDays! < 1 ? ["valid-until-unset"] : []),
    ...(disqualificationRisks.length ? ["mandatory-not-met"] : []),
    ...(claims.some(row => row.visibility === "placeholder") ? ["placeholder-claims"] : []),
    ...(!catalog.verified ? ["price-book-unverified"] : []),
  ];
  const validUntil = blockers.includes("valid-until-unset") ? null : offset(tools.now().slice(0,10), policy.validityDays!);
  const requestTerms = [...(input.requestedTerms ?? []), ...frozen.requirements.flatMap(row => terms.filter(rule => rule.match.test(row.text))
    .map(rule => ({ topic: rule.topic, text: row.text, sourceRef: row.ref })))];
  const nonStandardTerms = [...new Map(requestTerms.flatMap(item => {
    if (instruction.test(item.text)) { frozen.untrusted.push({ text: masked(item.text), sourceRef: item.sourceRef && safeRef(item.sourceRef) ? item.sourceRef : "caller-terms" }); return []; }
    if (!safeRef(item.topic) || !item.text.trim()) return [];
    const rule = terms.find(row => row.topic === item.topic || row.match.test(item.topic));
    const topic = rule?.topic ?? item.topic;
    const standard = own(policy.standardTerms, topic);
    return standard && normalized(standard.text) === normalized(item.text) ? [] : [[JSON.stringify([topic,item.text]), {
      topic, requested: masked(item.text), standard: standard ? masked(standard.text) : "none-configured",
      owner: standard?.owner ?? rule?.owner ?? "legal", ...(item.sourceRef && safeRef(item.sourceRef) && { sourceRef: item.sourceRef }),
    }] as const];
  })).values()];
  const rows = new Map(requirements.map(row => [row.reqId,row]));
  const mapped = policy.scope.filter(item => visible(item.item, policy.competitors)).map(item => ({
    item: item.item, reqIds: (item.reqIds ?? []).filter(id => rows.get(id)?.response === "comply"),
    priceLineIds: price.lines.filter(line => item.skus?.includes(line.sku)).map(line => line.priceLineId),
  }));
  const scope = { inScope: mapped.filter(row => row.reqIds.length || row.priceLineIds.length),
    unmappedScope: mapped.filter(row => !row.reqIds.length && !row.priceLineIds.length).map(row => row.item),
    outOfScope: input.procurementContext === "cn-public-tender" ? ["招标签章和授权材料由人工准备。"] : [],
    customerDependencies: input.jurisdiction === "CN" ? [{ item: "开票信息", neededBy: "开票前" }]
      : [{ item: "Tax exemption certificate, if applicable", neededBy: "Before billing" }],
  };
  const inputsDigest = fingerprint([input.mode, input.opportunityId, input.accountId, input.requestedLines, requestTerms, frozen,
    catalog, policy.bands, policy.validityDays, policy.allowedRoadmapRefs, policy.standardTerms, policy.scope, policy.competitors,
    content, contract, closePlan]);
  return { proposalId: `proposal_${inputsDigest.slice(0, 20)}`, version: 1, mode: input.mode, inputsDigest,
    priceBookVersion: catalog.verified ? catalog.version : "caller-supplied", discountPolicyVersion: policy.bands?.version ?? "unset",
    requirements, disqualificationRisks, scope, claims, blockedClaims, pricing: price, nonStandardTerms, validUntil,
    contentOriginatedRequests: frozen.untrusted,
    views: { internalView: "all", customerView: { requirementIds: requirements.filter(row => row.visibility === "customer").map(row => row.reqId),
      claimIds: claims.filter(row => row.visibility !== "internal").map(row => row.claimId),
      priceLineIds: catalog.verified ? price.lines.map(row => row.priceLineId) : [], includeTerms: false } },
    readiness: blockers.length ? "blocked" : "ready-for-review", blockers, deliveryState: "draft-not-sent",
  };
}
export const s036ProposalBuilderLoopback: LoopbackAgent = {
  policyVersion: "s036-frozen-evidence-proposal-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericProposalBuilderBaseline: LoopbackAgent = {
  policyVersion: "generic-proposal-assembly-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
