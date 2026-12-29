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
  synthesizeDeterministicTranscriptIntelligence,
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
  exportTranscriptActionsCsv,
  exportTranscriptSynthesisMarkdown,
  generateCanvasTemplateFromTranscript,
  type TranscriptCanvasTemplateId,
} from "../../domain/recording/transcript-skill-canvas-bridge";

export const TRANSCRIPT_SYNTHESIS_MODEL_PORT = Symbol("TranscriptSynthesisModelPort");

export interface LlmCitedItemCandidate {
  readonly text: string;
  readonly segmentId: string;
  readonly owner?: string;
}

export interface LlmSynthesisCandidate {
  readonly oneLineDigest?: string;
  readonly bullets?: readonly LlmCitedItemCandidate[];
  readonly decisions?: readonly LlmCitedItemCandidate[];
  readonly actionItems?: readonly LlmCitedItemCandidate[];
  readonly risks?: readonly LlmCitedItemCandidate[];
  readonly openQuestions?: readonly LlmCitedItemCandidate[];
  readonly skillMarkdown?: string;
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
  // Refresh LRU order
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

function sanitizeCitedCandidates(
  candidates: readonly LlmCitedItemCandidate[] | undefined,
  domainSegments: readonly TranscriptSegment[],
  category: ContractInsightItem["category"],
): ContractInsightItem[] {
  if (!candidates || candidates.length === 0) return [];
  const segById = new Map(domainSegments.map((s) => [s.id, s]));
  const grounded: ContractInsightItem[] = [];
  for (const item of candidates) {
    const text = item.text?.trim();
    const seg = segById.get(item.segmentId?.trim() ?? "");
    if (!text || !seg) continue;
    grounded.push({
      text,
      segmentId: seg.id,
      timestampMs: seg.timestampMs,
      ...(item.owner?.trim() ? { owner: item.owner.trim().slice(0, 80) } : {}),
      ...(category ? { category } : {}),
    });
  }
  const check = verifySummaryCitations(grounded, domainSegments);
  return check.valid ? grounded : [];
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
    input.redactPii ? "redact" : "raw",
    input.locale,
    deps.model?.isAvailable() ? "llm" : "det",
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
      redactPii: input.redactPii,
      locale: input.locale,
      cacheKey,
    });
  }

  const cached = getCachedSynthesis(cacheKey);
  if (cached) {
    return cached;
  }

  // Deterministic baseline guarantees 100% grounded citations and rich structure immediately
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
    redactPii: input.redactPii,
    locale: input.locale,
    cacheKey,
  });

  // Optional LLM semantic enrichment over bounded chunks with strict citation verification
  if (deps.model?.isAvailable() && baseline.segments.length > 0) {
    try {
      const chunked = chunkLongTranscript(effectiveFinalizedText, {
        maxChunkChars: 12_000,
        overlapChars: 400,
      });
      const boundedSegments = chunked.requiresMapReduce
        ? baseline.segments.slice(-80)
        : baseline.segments;

      const llmCandidate = await deps.model.synthesize({
        orgId: String(actor.orgId),
        title: owned.name,
        mode: input.mode,
        templateId: input.templateId,
        locale: input.locale,
        skillName: input.skillName,
        skillInstructions: input.skillInstructions,
        segments: boundedSegments,
      });

      if (llmCandidate) {
        const domainSegments: TranscriptSegment[] = baseline.segments.map((s) => ({
          id: s.segmentId,
          speaker: s.speaker,
          text: s.text,
          timestampMs: s.startMs,
          charCount: s.text.length,
        }));

        const llmBullets = sanitizeCitedCandidates(llmCandidate.bullets, domainSegments, "bullet");
        const llmDecisions = sanitizeCitedCandidates(llmCandidate.decisions, domainSegments, "decision");
        const llmActions = sanitizeCitedCandidates(llmCandidate.actionItems, domainSegments, "action");
        const llmRisks = sanitizeCitedCandidates(llmCandidate.risks, domainSegments, "risk");
        const llmQuestions = sanitizeCitedCandidates(llmCandidate.openQuestions, domainSegments, "question");

        const mergedBullets = llmBullets.length > 0 ? llmBullets : baseline.bullets;
        const mergedDecisions = llmDecisions.length > 0 ? llmDecisions : baseline.decisions;
        const mergedActions = llmActions.length > 0 ? llmActions : baseline.actionItems;
        const mergedRisks = llmRisks.length > 0 ? llmRisks : baseline.risks;
        const mergedQuestions = llmQuestions.length > 0 ? llmQuestions : baseline.openQuestions;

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
        const enrichedCanvas = {
          ...rawCanvas,
          nodes: rawCanvas.nodes.map((n) => ({
            ...n,
            ...(n.sourceSegmentId && segTsMap.has(n.sourceSegmentId)
              ? { timestampMs: segTsMap.get(n.sourceSegmentId) }
              : {}),
          })),
        };

        const enrichedMarkdown = exportTranscriptSynthesisMarkdown({
          title: owned.name,
          sessionId: owned.sessionId,
          summary: mergedSummary,
          canvas: enrichedCanvas,
          redactPii: input.redactPii,
        });
        const enrichedCsv = exportTranscriptActionsCsv(mergedSummary, {
          redactPii: input.redactPii,
        });

        const enriched: ContractSynthesisOutput = {
          ...baseline,
          engine: "llm",
          oneLineDigest: llmCandidate.oneLineDigest?.trim() || baseline.oneLineDigest,
          bullets: mergedBullets,
          decisions: mergedDecisions,
          actionItems: mergedActions,
          risks: mergedRisks,
          openQuestions: mergedQuestions,
          canvas: enrichedCanvas,
          markdown: enrichedMarkdown,
          actionsCsv: enrichedCsv,
          skillDeliverable:
            baseline.skillDeliverable && llmCandidate.skillMarkdown?.trim()
              ? {
                  ...baseline.skillDeliverable,
                  markdown: llmCandidate.skillMarkdown.trim(),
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
