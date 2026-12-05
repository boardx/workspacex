import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { compareBrief, directive, needs, nextSteps, objections, requestedActions } from "./s028-conversation";
import { competitors, explicitBudget, budgetReversed, inferCallType, literalAmount, qualified } from "./s028-qualification";
import { digest, error, mask, resolveCall } from "./s028-sources";
import { evidence, type Evidence, type Input, type Line, type Opportunity } from "./s028-types";

const confidential = /未公告|还没公布|内部消息|保密|财报前|\b(?:not public|isn.t public|not yet public|under nda|before we announce|pre-earnings)\b/iu;
const materialEvent = /并购|收购|重组|财报|裁员|业绩|大单|\b(?:acquisition|merger|earnings|guidance|layoffs?|restructuring)\b/iu;
const tender = /标书|投标|招标|挂网|\btender\b/iu;
const pricing = /(?:我|我们).{0,15}(?:打折|折扣|报价|八五折|\d+折)|\b(?:we|i)\b.{0,24}(?:discount|special price|offer.{0,10}%)/iu;
const gift = /送礼|宴请|礼品|款待|\b(?:gift|hospitality)\b/iu;
const buyerSelfStatement = /(?:我.{0,6}(?:批预算|批准预算|最终拍板)|\bI (?:approved|approve|sign off)\b.{0,28}\bbudget\b)/iu;

function participants(lines: Line[]) {
  const people = new Map<string, { ref: { id: string } | { speakerChannelId: string }; side: Line["side"]; speakerResolved: boolean;
    observedRole?: "economic-buyer"; roleEvidence?: Evidence[] }>();
  for (const line of lines) {
    if (line.kind === "notes-line") continue;
    const key = line.speakerId ? `speaker:${line.speakerId}` : `channel:${line.channel}`;
    const found = people.get(key);
    const person = found ?? { ref: line.speakerId ? { id: line.speakerId } : { speakerChannelId: line.channel },
      side: line.side, speakerResolved: !!line.speakerId };
    if (person.side !== line.side) {
      person.side = "unknown";
      delete person.observedRole;
      delete person.roleEvidence;
    }
    if (line.speakerId && person.side === "them" && buyerSelfStatement.test(line.text)) {
      person.observedRole = "economic-buyer";
      person.roleEvidence = [evidence(line)];
    }
    people.set(key, person);
  }
  return [...people.values()];
}

function proposals(lines: Line[], next: ReturnType<typeof nextSteps>["nextStep"], dimensions: ReturnType<typeof qualified>["qualification"]["dimensions"],
  opportunity: Opportunity | undefined, restricted: boolean, confidentialContext: boolean, full: boolean) {
  const rows: { field: string; currentValue: string; proposedValue: string; rationale: string; evidence: Evidence[];
    amountBasis?: "customer-stated-budget" | "customer-acknowledged-quote" }[] = [];
  if (confidentialContext) return rows;
  if (next.kind.startsWith("mutual") && next.statement) rows.push({ field: "nextStep", currentValue: opportunity?.values?.nextStep ? mask(opportunity.values.nextStep) : "not-queried",
    proposedValue: next.statement, rationale: "Both sides accepted this step in the source call.", evidence: next.evidence });
  const budget = lines.find(line => explicitBudget(line) && literalAmount(line.text));
  if (budget && !restricted && (!full || !lines.some(line => line.side === "them" && budgetReversed.test(line.text)))) {
    rows.push({ field: "amount", currentValue: opportunity?.values?.amount ? mask(opportunity.values.amount) : "not-queried",
      proposedValue: literalAmount(budget.text)!, amountBasis: "customer-stated-budget",
      rationale: "The customer stated this budget. It is a proposed CRM value, subject to review.", evidence: [evidence(budget)] });
  }
  if (!budget && !restricted && !lines.some(line => line.side === "them" && budgetReversed.test(line.text))) {
    for (const [i, line] of lines.entries()) {
      const response = lines[i + 1];
      const amount = literalAmount(line.text);
      if (line.side !== "us" || !amount || !/报价|价格|quoted price|our quote|pricing offer/iu.test(line.text)
        || response?.side !== "them" || response.position !== line.position + 1 || literalAmount(response.text) !== amount
        || !/确认|接受|可以|agree|accept|confirm/iu.test(response.text)) continue;
      rows.push({ field: "amount", currentValue: opportunity?.values?.amount ? mask(opportunity.values.amount) : "not-queried",
        proposedValue: amount, amountBasis: "customer-acknowledged-quote",
        rationale: "The customer repeated and acknowledged the quoted amount.", evidence: [evidence(line), evidence(response)] });
      break;
    }
  }
  const stage = opportunity?.stageGate;
  if (stage?.requiredDimensions.length && /^[A-Za-z0-9_-]{1,70}$/u.test(stage.nextStage) && !/closed|won|lost/iu.test(stage.nextStage)) {
    const relevant = stage.requiredDimensions.map(key => dimensions.find(row => row.key === key && row.strength === "evidenced"));
    if (relevant.every(row => !!row)) rows.push({ field: "stage", currentValue: opportunity?.values?.stage ? mask(opportunity.values.stage) : "not-queried",
      proposedValue: stage.nextStage, rationale: "Customer evidence satisfies the configured qualification dimensions for this intermediate stage.",
      evidence: relevant.flatMap(row => row?.evidence ?? []) });
  }
  return rows;
}

function followUp(input: Input, next: ReturnType<typeof nextSteps>, suppressed: boolean) {
  if (suppressed || next.nextStep.kind === "none") return null;
  const zh = input.locale === "zh-CN";
  const commitments = next.commitments.us.filter(row => !confidential.test(row.utterance) && !materialEvent.test(row.utterance));
  const promisedFile = commitments.find(row => /(?:我.{0,16}(?:发|给).{0,20}(?:方案|报价|资料)|\b(?:i.ll|i will|we.ll|we will) (?:send|share|forward).{0,18}(?:proposal|quote|deck|documents?))|我.{0,20}(?:方案|报价|资料).{0,6}(?:发|给)/iu.test(row.utterance));
  const agreed = next.nextStep.kind.startsWith("mutual");
  const when = next.nextStep.dueAsStated;
  const intro = zh ? "感谢交流。" : "Thank you for speaking with us.";
  const step = agreed ? zh ? `我们会按通话中确认的下一步继续推进${when ? `，暂定时间为${when}` : ""}。`
    : `We'll follow up on the agreed next step${when ? ` at the time discussed (${when})` : ""}.` : "";
  const place = promisedFile ? zh ? "[附件：通话中承诺提供的资料]" : "[ATTACH: material promised on the call]" : undefined;
  const attachment = place ? zh ? `会按约提供资料。${place}` : `We'll provide the material we committed to sharing. ${place}` : "";
  if (!step && !attachment) return null;
  const refs = [...new Set([...(agreed ? next.nextStep.evidence : []), ...(promisedFile?.evidence ?? [])].map(row => row.id))];
  return { body: [intro, step, attachment].filter(Boolean).join(zh ? "" : " "), placeholders: place ? [place] : [],
    locale: input.locale, evidenceRefs: refs };
}

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const resolved = resolveCall(input, tools);
  if ("error" in resolved) return resolved;
  const { lines, brief, opportunity, framework } = resolved;
  const contentOriginatedRequests = requestedActions(lines);
  const clean = lines.map(line => directive(line) ? { ...line, text: "" } : line);
  const kind = input.material.kind;
  const lead = input.callTypeHint ?? (brief?.meetingType === "unknown" ? undefined : brief?.meetingType);
  const callType = inferCallType(lead, clean);
  const { qualification, gaps } = qualified(framework, callType, clean, full);
  const next = nextSteps(clean, full);
  const { commitments, nextStep } = next;
  const discoveredNeeds = needs(clean);
  const concerns = objections(clean, full);
  const briefComparison = compareBrief(brief, input.meetingPrepBriefRef, clean);
  const coverageGaps = brief ? gaps : [...gaps, { kind: "no-brief", reason: input.briefAbsenceReason ?? "not-supplied" }];
  const cn = (input.jurisdiction ?? (input.locale === "zh-CN" ? "CN" : "US")) === "CN";
  const mnpi = opportunity?.listed !== false ? clean.filter(line => line.side === "them" && confidential.test(line.text) && materialEvent.test(line.text)) : [];
  const tenderLines = cn ? clean.filter(line => line.side === "them" && tender.test(line.text)) : [];
  const priceLines = clean.filter(line => line.side === "us" && pricing.test(line.text));
  const giftLines = clean.filter(line => line.side !== "unknown" && gift.test(line.text));
  const complianceFlags = [
    ...(resolved.unverifiedConsent ? ["recording-consent-unverified"] : []),
    ...(giftLines.length ? ["gift-or-hospitality-mentioned"] : []),
    ...(tenderLines.length ? ["tender-quiet-period"] : []),
    ...(priceLines.length ? ["pricing-commitment-by-us"] : []),
    ...(mnpi.length ? ["possible-mnpi"] : []),
  ];
  const crmChangeProposals = proposals(clean, nextStep, qualification.dimensions, opportunity, tenderLines.length > 0, mnpi.length > 0, full);
  const followUpDraft = followUp(input, next, !!mnpi.length || resolved.unverifiedConsent);
  const internalSummary = { tldr: [
    ...(discoveredNeeds.length ? [{ sentence: "The call surfaced a customer need to validate.", evidenceRefs: discoveredNeeds[0]!.evidence.map(ref => ref.id) }] : []),
    ...(concerns.length ? [{ sentence: "The customer raised an objection during the call.", evidenceRefs: concerns[0]!.evidence.map(ref => ref.id) }] : []),
    ...(nextStep.evidence.length ? [{ sentence: "The participants discussed a next step.", evidenceRefs: nextStep.evidence.map(ref => ref.id) }] : []),
  ], risks: [
    ...(mnpi.length ? [{ text: "Potentially material confidential information requires internal review.", evidenceRefs: mnpi.map(line => line.id) }] : []),
    ...(tenderLines.length ? [{ text: "Verify the tender communication window before proposing commercial terms.", evidenceRefs: tenderLines.map(line => line.id) }] : []),
  ] };
  const blockedIds = new Set(contentOriginatedRequests.flatMap(row => row.evidenceRefs));
  if (full && (crmChangeProposals.some(row => row.evidence.some(ref => blockedIds.has(ref.id)))
    || followUpDraft?.evidenceRefs.some(id => blockedIds.has(id)))) return error("S028_INVARIANT_VIOLATION", "I7");
  const quotes = new Map(lines.map(line => [line.id, line]));
  const allEvidence = [
    ...qualification.dimensions, ...discoveredNeeds, ...concerns, ...commitments.us, ...commitments.them, ...crmChangeProposals, nextStep,
    ...(typeof briefComparison !== "string" ? [...briefComparison.objectives, ...briefComparison.questions, ...briefComparison.priorCommitmentsRaised] : []),
  ].flatMap(row => row.evidence);
  if (full && allEvidence.some(ref => quotes.get(ref.id)?.kind !== ref.kind || !ref.quote || !quotes.get(ref.id)?.text.includes(ref.quote))) {
    return error("S028_INVARIANT_VIOLATION", "I1");
  }
  if (full && qualification.dimensions.some(row => row.strength === "evidenced" && !row.evidence.some(ref => quotes.get(ref.id)?.side === "them"))) {
    return error("S028_INVARIANT_VIOLATION", "I2");
  }
  if (full && nextStep.kind === "mutual-dated" && (!nextStep.dueAsStated
    || !["us", "them"].every(side => nextStep.evidence.some(ref => quotes.get(ref.id)?.side === side)))) return error("S028_INVARIANT_VIOLATION", "I5");
  return { recordId: `call-${digest([resolved.contentDigest, input.locale, framework, input.meetingPrepBriefRef ?? null]).slice(0, 24)}`,
    materialRef: { ...input.material, contentDigest: resolved.contentDigest },
    account: { accountId: opportunity?.accountId ?? "unverified", opportunityId: opportunity?.opportunityId ?? "unverified",
      basis: opportunity ? "server-verified" : "caller-declared" },
    callType, participants: participants(clean), coverage: resolved.coverage, coverageGaps, discoveredNeeds, qualification,
    objections: concerns, competitorsMentioned: competitors(clean), commitments, nextStep, briefComparison, crmChangeProposals, followUpDraft,
    internalSummary, contentOriginatedRequests, complianceFlags, deliveryState: "draft-not-sent" };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s028SalesCallLoopback = agent("s028-citable-sales-call-v1", true);
export const genericSalesCallBaseline = agent("generic-sales-call-summary-v1", false);
