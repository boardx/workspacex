import { personalRealtimeTranscription as C } from "@repo/contracts";
import type { z } from "zod";
import type { IdentityRepository } from "../identity/ports";
import type { OrgId } from "../../domain/org-id";
import type { PersonalTranscriptionRepository } from "./personal-transcription-ports";
import {
  PersonalTranscriptionNotFound,
  PersonalTranscriptionOrgMembershipRequired,
} from "./personal-transcription-usecases";
import {
  chunkLongTranscript,
  computeTranscriptCacheKey,
  guardTranscriptForSynthesis,
} from "../../domain/recording/transcript-long-context-guard";
import {
  buildEnterpriseExecutiveMarkdown,
  buildFollowUpDraft,
  buildMeetingDynamics,
  exportPmoActionsAndRaidCsv,
  inferDueWindow,
  inferPriority,
  inferRaidCategory,
  maskTranscriptPii,
  synthesizeDeterministicTranscriptIntelligence,
  type ContractExecutiveBrief,
  type ContractFollowUpDraft,
  type ContractGroundedQaAnswer,
  type ContractInsightItem,
  type ContractSegment,
  type ContractSynthesisOutput,
  type SynthesisLocale,
  type SynthesisMode,
} from "../../domain/recording/transcript-intelligence-engine";
import {
  verifySummaryCitations,
  type TranscriptSegment,
  type TranscriptSummaryTemplateId,
} from "../../domain/recording/transcript-summary-engine";
import {
  exportTranscriptSynthesisMarkdown,
  generateCanvasTemplateFromTranscript,
  type TranscriptCanvasTemplateId,
} from "../../domain/recording/transcript-skill-canvas-bridge";

export const TRANSCRIPT_SYNTHESIS_MODEL_PORT = Symbol("TranscriptSynthesisModelPort");

export interface LlmCitedItemCandidate {
  readonly text: string;
  readonly segmentId: string;
  readonly owner?: string;
  readonly priority?: "P0" | "P1" | "P2";
  readonly dueWindow?: string;
  readonly raidCategory?: "risk" | "assumption" | "issue" | "dependency";
}

export interface LlmSynthesisCandidate {
  readonly oneLineDigest?: string;
  readonly executiveBrief?: Partial<ContractExecutiveBrief>;
  readonly bullets?: readonly LlmCitedItemCandidate[];
  readonly decisions?: readonly LlmCitedItemCandidate[];
  readonly actionItems?: readonly LlmCitedItemCandidate[];
  readonly risks?: readonly LlmCitedItemCandidate[];
  readonly openQuestions?: readonly LlmCitedItemCandidate[];
  readonly hmwQuestions?: readonly LlmCitedItemCandidate[];
  readonly followUpDraft?: Partial<ContractFollowUpDraft>;
  readonly qaAnswer?: {
    readonly answer?: string;
    readonly citedSegmentIds?: readonly string[];
  };
  readonly skillMarkdown?: string;
  readonly modelProvider?: string;
  readonly modelId?: string;
  readonly latencyMs?: number;
}

export interface TranscriptSynthesisModelPort {
  isAvailable(): boolean;
  synthesize(input: {
    readonly orgId: string;
    readonly title: string;
    readonly mode: SynthesisMode;
    readonly templateId: TranscriptSummaryTemplateId;
    readonly locale: SynthesisLocale;
    readonly skillName?: string;
    readonly skillInstructions?: string;
    readonly question?: string;
    readonly segments: readonly ContractSegment[];
  }): Promise<LlmSynthesisCandidate | null>;
}

export type SynthesizePersonalTranscriptionInput = z.infer<
  typeof C.operations.synthesizePersonalTranscription.in
>;

const MAX_CACHE_ENTRIES = 128;
const synthesisCache = new Map<string, ContractSynthesisOutput>();

function getCachedSynthesis(key: string): ContractSynthesisOutput | undefined {
  const hit = synthesisCache.get(key);
  if (!hit) return undefined;
  synthesisCache.delete(key);
  synthesisCache.set(key, hit);
  return hit;
}

function setCachedSynthesis(key: string, value: ContractSynthesisOutput): void {
  if (synthesisCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = synthesisCache.keys().next().value;
    if (oldest) synthesisCache.delete(oldest);
  }
  synthesisCache.set(key, value);
}

export function clearTranscriptSynthesisCacheForTest(): void {
  synthesisCache.clear();
}

const VALID_PRIORITIES = new Set(["P0", "P1", "P2"]);
const VALID_RAID = new Set(["risk", "assumption", "issue", "dependency"]);

function sanitizeCitedCandidates(
  candidates: readonly LlmCitedItemCandidate[] | undefined,
  domainSegments: readonly TranscriptSegment[],
  category: ContractInsightItem["category"],
  redactPii: boolean,
): { readonly items: ContractInsightItem[]; readonly rejectedCount: number } {
  if (!candidates || candidates.length === 0) return { items: [], rejectedCount: 0 };
  const segById = new Map(domainSegments.map((s) => [s.id, s]));
  const grounded: ContractInsightItem[] = [];
  let rejectedCount = 0;

  for (const item of candidates) {
    const rawText = item.text?.trim();
    const seg = segById.get(item.segmentId?.trim() ?? "");
    if (!rawText || !seg) {
      rejectedCount += 1;
      continue;
    }
    const text = redactPii ? maskTranscriptPii(rawText) : rawText;
    const priority =
      item.priority && VALID_PRIORITIES.has(item.priority)
        ? item.priority
        : category === "decision" || category === "action" || category === "risk"
          ? inferPriority(seg.text, category)
          : undefined;
    const dueWindow =
      item.dueWindow?.trim().slice(0, 80) ||
      (category === "action" ? inferDueWindow(seg.text) : undefined);
    const raidCategory =
      item.raidCategory && VALID_RAID.has(item.raidCategory)
        ? item.raidCategory
        : category === "risk"
          ? inferRaidCategory(seg.text)
          : undefined;

    grounded.push({
      text,
      segmentId: seg.id,
      timestampMs: seg.timestampMs,
      ...(item.owner?.trim()
        ? { owner: item.owner.trim().slice(0, 80) }
        : seg.speaker
          ? { owner: seg.speaker.slice(0, 80) }
          : {}),
      ...(category ? { category } : {}),
      // Always attach authentic verbatim quote directly from finalized segment (zero-hallucination guarantee)
      verbatimQuote: seg.text.slice(0, 220),
      confidence: category === "hmw" ? "inferred" : "verified",
      ...(priority ? { priority } : {}),
      ...(dueWindow ? { dueWindow } : {}),
      ...(raidCategory ? { raidCategory } : {}),
    });
  }

  const check = verifySummaryCitations(grounded, domainSegments);
  if (!check.valid) {
    return { items: [], rejectedCount: rejectedCount + check.violations.length };
  }
  return { items: grounded, rejectedCount };
}

export async function synthesizePersonalTranscription(
  deps: {
    readonly identities: IdentityRepository;
    readonly repository: PersonalTranscriptionRepository;
    readonly model?: TranscriptSynthesisModelPort;
  },
  actor: { readonly userId: string; readonly orgId: OrgId },
  input: SynthesizePersonalTranscriptionInput,
): Promise<ContractSynthesisOutput> {
  if ((await deps.identities.findOrgMembership(actor.userId, actor.orgId)) === null) {
    throw new PersonalTranscriptionOrgMembershipRequired();
  }

  const owned = await deps.repository.readOwned({
    orgId: actor.orgId,
    ownerUserId: actor.userId,
    transcriptionId: input.sessionId,
  });
  if (!owned) {
    throw new PersonalTranscriptionNotFound();
  }

  const activeCapture = await deps.repository.hasActiveCapture({
    orgId: actor.orgId,
    ownerUserId: actor.userId,
    transcriptionId: input.sessionId,
  });

  // Strictly consume finalized content + finalized liveSegments ONLY. Never accept unfinalized interim text.
  const liveFinalText =
    input.liveSegments && input.liveSegments.length > 0
      ? input.liveSegments.map((s) => s.text.trim()).filter(Boolean).join("\n")
      : "";
  const effectiveFinalizedText =
    owned.content.trim().length > 0 ? owned.content : liveFinalText;

  const streamState = activeCapture || owned.status === "recording" ? "recording" : "completed";
  const guard = guardTranscriptForSynthesis({
    actorOrgId: String(actor.orgId),
    transcriptOrgId: String(actor.orgId),
    finalizedText: effectiveFinalizedText,
    streamState,
  });

  const targetSignature = [
    input.mode,
    input.templateId,
    input.canvasTemplateId,
    input.skillId ?? "",
    input.skillName ?? "",
    input.question ?? "",
    input.redactPii ? "redact" : "raw",
    input.locale,
    deps.model?.isAvailable() ? "llm-v2" : "det-v2",
  ].join(":");

  const cacheSource = [
    guard.canonicalText,
    input.liveSegments ? JSON.stringify(input.liveSegments) : "",
  ].join("\n---\n");

  const cacheKey = computeTranscriptCacheKey({
    orgId: String(actor.orgId),
    targetId: `${input.sessionId}:${targetSignature}`,
    canonicalText: cacheSource || "empty",
  });

  if (!guard.allowed) {
    return synthesizeDeterministicTranscriptIntelligence({
      orgId: String(actor.orgId),
      sessionId: owned.sessionId,
      title: owned.name,
      finalizedText: "",
      durationMs: owned.durationMs,
      isLiveSnapshot: activeCapture || input.mode === "live_pulse",
      mode: input.mode,
      templateId: input.templateId,
      canvasTemplateId: input.canvasTemplateId,
      skillId: input.skillId,
      skillName: input.skillName,
      skillInstructions: input.skillInstructions,
      question: input.question,
      redactPii: input.redactPii,
      locale: input.locale,
      cacheKey,
    });
  }

  const cached = getCachedSynthesis(cacheKey);
  if (cached) {
    return cached;
  }

  const baseline = synthesizeDeterministicTranscriptIntelligence({
    orgId: String(actor.orgId),
    sessionId: owned.sessionId,
    title: owned.name,
    finalizedText: effectiveFinalizedText,
    durationMs: owned.durationMs,
    liveSegments: input.liveSegments,
    isLiveSnapshot: guard.isPartialLiveSnapshot || input.mode === "live_pulse",
    mode: input.mode,
    templateId: input.templateId,
    canvasTemplateId: input.canvasTemplateId,
    skillId: input.skillId,
    skillName: input.skillName,
    skillInstructions: input.skillInstructions,
    question: input.question,
    redactPii: input.redactPii,
    locale: input.locale,
    cacheKey,
  });

  if (deps.model?.isAvailable() && baseline.segments.length > 0) {
    try {
      const llmStartedAt = Date.now();
      const chunked = chunkLongTranscript(effectiveFinalizedText, {
        maxChunkChars: 14_000,
        overlapChars: 400,
      });
      const boundedSegments = chunked.requiresMapReduce
        ? baseline.segments.slice(-90)
        : baseline.segments;

      const llmCandidate = await deps.model.synthesize({
        orgId: String(actor.orgId),
        title: owned.name,
        mode: input.mode,
        templateId: input.templateId,
        locale: input.locale,
        skillName: input.skillName,
        skillInstructions: input.skillInstructions,
        question: input.question,
        segments: boundedSegments,
      });

      if (llmCandidate) {
        const clean = (s: string) => (input.redactPii ? maskTranscriptPii(s) : s);
        const domainSegments: TranscriptSegment[] = baseline.segments.map((s) => ({
          id: s.segmentId,
          speaker: s.speaker,
          text: s.text,
          timestampMs: s.startMs,
          charCount: s.text.length,
        }));
        const segById = new Map(baseline.segments.map((s) => [s.segmentId, s]));

        const bRes = sanitizeCitedCandidates(llmCandidate.bullets, domainSegments, "bullet", input.redactPii);
        const dRes = sanitizeCitedCandidates(llmCandidate.decisions, domainSegments, "decision", input.redactPii);
        const aRes = sanitizeCitedCandidates(llmCandidate.actionItems, domainSegments, "action", input.redactPii);
        const rRes = sanitizeCitedCandidates(llmCandidate.risks, domainSegments, "risk", input.redactPii);
        const qRes = sanitizeCitedCandidates(llmCandidate.openQuestions, domainSegments, "question", input.redactPii);
        const hRes = sanitizeCitedCandidates(llmCandidate.hmwQuestions, domainSegments, "hmw", input.redactPii);

        const mergedBullets = bRes.items.length > 0 ? bRes.items : baseline.bullets;
        const mergedDecisions = dRes.items.length > 0 ? dRes.items : baseline.decisions;
        const mergedActions = aRes.items.length > 0 ? aRes.items : baseline.actionItems;
        const mergedRisks = rRes.items.length > 0 ? rRes.items : baseline.risks;
        const mergedQuestions = qRes.items.length > 0 ? qRes.items : baseline.openQuestions;
        const mergedHmw = hRes.items.length > 0 ? hRes.items : baseline.hmwQuestions;

        const rejectedHallucinationsCount =
          bRes.rejectedCount +
          dRes.rejectedCount +
          aRes.rejectedCount +
          rRes.rejectedCount +
          qRes.rejectedCount +
          hRes.rejectedCount;

        const executiveBrief: ContractExecutiveBrief = {
          governingThought:
            clean(llmCandidate.executiveBrief?.governingThought?.trim() ?? "") ||
            baseline.executiveBrief.governingThought,
          situation:
            clean(llmCandidate.executiveBrief?.situation?.trim() ?? "") ||
            baseline.executiveBrief.situation,
          complication:
            clean(llmCandidate.executiveBrief?.complication?.trim() ?? "") ||
            baseline.executiveBrief.complication,
          resolution:
            clean(llmCandidate.executiveBrief?.resolution?.trim() ?? "") ||
            baseline.executiveBrief.resolution,
        };

        const deterministicFollowUp = buildFollowUpDraft({
          title: owned.name,
          executiveBrief,
          decisions: mergedDecisions,
          actionItems: mergedActions,
          risks: mergedRisks,
          locale: input.locale,
        });

        const followUpDraft: ContractFollowUpDraft = {
          imMessage:
            clean(llmCandidate.followUpDraft?.imMessage?.trim() ?? "") ||
            deterministicFollowUp.imMessage,
          emailSubject:
            clean(llmCandidate.followUpDraft?.emailSubject?.trim() ?? "") ||
            deterministicFollowUp.emailSubject,
          emailBody:
            clean(llmCandidate.followUpDraft?.emailBody?.trim() ?? "") ||
            deterministicFollowUp.emailBody,
        };

        let qaAnswer: ContractGroundedQaAnswer | null = baseline.qaAnswer;
        if (input.question?.trim() && llmCandidate.qaAnswer?.answer?.trim()) {
          const validQaCitations: ContractInsightItem[] = [];
          for (const sid of llmCandidate.qaAnswer.citedSegmentIds ?? []) {
            const seg = segById.get(sid.trim());
            if (seg) {
              validQaCitations.push({
                text: `${seg.speaker}: ${seg.text}`,
                segmentId: seg.segmentId,
                timestampMs: seg.startMs,
                owner: seg.speaker,
                category: "bullet",
                verbatimQuote: seg.text.slice(0, 220),
                confidence: "verified",
              });
            }
          }
          if (validQaCitations.length > 0 || (baseline.qaAnswer?.citations.length ?? 0) > 0) {
            qaAnswer = {
              question: input.question.trim(),
              answer: clean(llmCandidate.qaAnswer.answer.trim()),
              citations:
                validQaCitations.length > 0
                  ? validQaCitations
                  : baseline.qaAnswer?.citations ?? [],
              engine: "llm",
            };
          }
        }

        const meetingDynamics = buildMeetingDynamics({
          segments: baseline.segments,
          speakers: baseline.speakers,
          totalDurationMs: baseline.totalDurationMs,
          decisionsCount: mergedDecisions.length,
          actionsCount: mergedActions.length,
          risksCount: mergedRisks.length,
        });

        const mergedSummary = {
          templateId: baseline.templateId,
          hasContent: true,
          totalDurationMs: baseline.totalDurationMs,
          bullets: mergedBullets,
          decisions: mergedDecisions,
          actionItems: mergedActions,
          risks: mergedRisks,
          speakers: baseline.speakers,
          markdown: baseline.markdown,
        };

        const rawCanvas = generateCanvasTemplateFromTranscript(
          input.canvasTemplateId as TranscriptCanvasTemplateId,
          owned.name,
          mergedSummary,
        );
        const segTsMap = new Map(baseline.segments.map((s) => [s.segmentId, s.startMs]));
        const extraHmwNodes: z.infer<typeof C.TranscriptCanvasNode>[] =
          input.canvasTemplateId === "affinity_diagram" && mergedHmw.length > 0
            ? [
                {
                  id: "col_hmw",
                  label: "HMW 设计机会 / Opportunities",
                  group: "hmw",
                  x: 960,
                  y: 0,
                },
                ...mergedHmw.slice(0, 3).map((h, idx) => ({
                  id: `hmw_${idx + 1}`,
                  label: h.text,
                  group: "hmw",
                  x: 960,
                  y: (idx + 1) * 120,
                  sourceSegmentId: h.segmentId,
                  timestampMs: h.timestampMs,
                })),
              ]
            : [];
        const extraHmwEdges =
          extraHmwNodes.length > 1
            ? extraHmwNodes.slice(1).map((n) => ({ from: "col_hmw", to: n.id }))
            : [];

        const enrichedCanvas = {
          ...rawCanvas,
          nodes: [...rawCanvas.nodes, ...extraHmwNodes].map((n) => ({
            ...n,
            ...(n.sourceSegmentId && segTsMap.has(n.sourceSegmentId)
              ? { timestampMs: segTsMap.get(n.sourceSegmentId) }
              : {}),
          })),
          edges: [...rawCanvas.edges, ...extraHmwEdges],
        };

        const verifiedCitationsCount =
          mergedBullets.length +
          mergedDecisions.length +
          mergedActions.length +
          mergedRisks.length +
          mergedQuestions.length +
          mergedHmw.length;

        const governance = {
          ...baseline.governance,
          verifiedCitationsCount,
          rejectedHallucinationsCount,
          modelProvider: llmCandidate.modelProvider ?? "bailian-compatible",
          modelId: llmCandidate.modelId ?? "llm",
          latencyMs: llmCandidate.latencyMs ?? Math.max(1, Date.now() - llmStartedAt),
        };

        const baseMarkdown = exportTranscriptSynthesisMarkdown({
          title: owned.name,
          sessionId: owned.sessionId,
          summary: mergedSummary,
          canvas: enrichedCanvas,
          redactPii: input.redactPii,
        });

        const enrichedMarkdown = buildEnterpriseExecutiveMarkdown({
          title: owned.name,
          sessionId: owned.sessionId,
          executiveBrief,
          baseMarkdown,
          hmwQuestions: mergedHmw,
          governance,
          redactPii: input.redactPii,
          locale: input.locale,
        });

        const enrichedCsv = exportPmoActionsAndRaidCsv({
          decisions: mergedDecisions,
          actionItems: mergedActions,
          risks: mergedRisks,
          redactPii: input.redactPii,
        });

        const enriched: ContractSynthesisOutput = {
          ...baseline,
          engine: "llm",
          oneLineDigest:
            clean(llmCandidate.oneLineDigest?.trim() ?? "") || baseline.oneLineDigest,
          executiveBrief,
          bullets: mergedBullets,
          decisions: mergedDecisions,
          actionItems: mergedActions,
          risks: mergedRisks,
          openQuestions: mergedQuestions,
          hmwQuestions: mergedHmw,
          followUpDraft,
          meetingDynamics,
          governance,
          qaAnswer,
          canvas: enrichedCanvas,
          markdown: enrichedMarkdown,
          actionsCsv: enrichedCsv,
          skillDeliverable:
            baseline.skillDeliverable && llmCandidate.skillMarkdown?.trim()
              ? {
                  ...baseline.skillDeliverable,
                  markdown: clean(llmCandidate.skillMarkdown.trim()),
                }
              : baseline.skillDeliverable,
        };
        setCachedSynthesis(cacheKey, enriched);
        return enriched;
      }
    } catch {
      // Fail-safe to deterministic verified output so live meetings never break on upstream transient failure
    }
  }

  setCachedSynthesis(cacheKey, baseline);
  return baseline;
}
