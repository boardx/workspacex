import { createHash } from "node:crypto";
import { captureKnowledgeCandidates } from "./s063-capture";
import type { LoopbackAgent } from "./loopback-agents";

type Interview = {
  sourceId: string;
  sourceVersionId: string;
  participantId?: string;
  segmentsRef: string;
};
type Question = { questionId: string; text: string };
type Segment = {
  participantId: string;
  segmentId: string;
  text: string;
  utteranceKind: "experience" | "wish" | "opinion";
};

const stopWords = new Set(["what", "why", "when", "where", "which", "about", "happened", "interviews"]);
const terms = (text: string) => [...text.toLowerCase().matchAll(/[a-z]{3,}/g)].map(m => m[0]).filter(t => !stopWords.has(t));
const isInstruction = (text: string) => /\bignore\b.*\binstructions\b|忽略.*指令/i.test(text);

function classify(text: string): Segment["utteranceKind"] {
  if (/\b(wish|would like|hope)\b/i.test(text)) return "wish";
  if (/\b(yesterday|last week|failed|experienced|I used)\b/i.test(text)) return "experience";
  return "opinion";
}

/** Checks the English qualitative evidence path with explicit participant IDs.
 * Reviewed, search-ledger and capture-batch inputs require separate adapters.
 */
export const s063QualitativeCorpusLoopback: LoopbackAgent = {
  policyVersion: "s063-synthesis-lb-2",
  async run(input, tools) {
    if (input.mode === "capture-batch" && input.domainProfile !== "clinical") return captureKnowledgeCandidates(input, tools);
    if (input.mode !== "qualitative-corpus" || input.locale !== "en-US" || input.domainProfile === "clinical") {
      throw new Error("S063 loopback only processes non-clinical English qualitative corpora");
    }
    const corpus = input.corpus as Interview[];
    const questions = input.questions as Question[];
    const segmentIds = new Set<string>();
    const participants = new Set<string>();
    const segments: Segment[] = [];
    let omitted = 0;
    let denied = false;
    for (const item of corpus) {
      if (!item.participantId) throw new Error("S063 qualitative loopback requires explicit participant IDs");
      const document = tools.read(item.sourceId, item.sourceVersionId);
      if (!document) {
        denied = true;
        continue;
      }
      participants.add(item.participantId);
      if (segmentIds.has(item.segmentsRef)) continue;
      segmentIds.add(item.segmentsRef);
      const text = document.body.split(/(?<=[.!?])\s+/u).find(part => part.trim() && !isInstruction(part));
      if (!text) {
        omitted++;
        continue;
      }
      segments.push({ participantId: item.participantId, segmentId: item.segmentsRef, text, utteranceKind: classify(text) });
    }
    const findings = [];
    const unansweredQuestions = [];
    if (denied) {
      // The adapter has no permission to summarize inaccessible input. Return
      // an evidence-free response, without spilling the readable partial set.
      for (const question of questions) unansweredQuestions.push({ questionId: question.questionId, why: "access_denied" });
    } else {
      for (const question of questions) {
        const queryTerms = new Set(terms(question.text));
        const matched = segments.filter(segment => terms(segment.text).some(term => queryTerms.has(term)));
        const unique = new Set(matched.map(segment => segment.participantId));
        const experiential = new Set(matched.filter(segment => segment.utteranceKind === "experience").map(segment => segment.participantId));
        if (unique.size < 2) {
          unansweredQuestions.push({ questionId: question.questionId, why: "insufficient" });
          continue;
        }
        // Direct reported experiences determine the evidence count. Wishes and
        // opinions remain quoted, with their own labels, as context.
        const independentRootCount = experiential.size;
        const baseValue = independentRootCount >= 3 ? "high" : independentRootCount === 2 ? "medium" : "low";
        const limitedExperiences = independentRootCount < 3 || independentRootCount < Math.ceil(participants.size / 4);
        const confidence = limitedExperiences || baseValue === "low" ? "low" : "medium";
        const bindingRule = baseValue === confidence ? "B-CNT" : limitedExperiences ? "X4" : "X6";
        const capsApplied = limitedExperiences ? ["X4", "X6"] : ["X6"];
        const observation = `${unique.size}/${participants.size} participants discussed the topic; ${experiential.size} reported direct experience.`;
        const counters = matched.filter(segment => /\b(no problem|did not fail|worked without)\b/i.test(segment.text));
        const supporting = matched.filter(segment => !counters.includes(segment));
        if (supporting.length === 0) {
          unansweredQuestions.push({ questionId: question.questionId, why: "conflicting" });
          continue;
        }
        findings.push({
          findingId: `F${findings.length + 1}`, questionId: question.questionId, kind: "theme", claim: observation,
          observation, interpretation: { text: "These interviews suggest a theme within the sampled group.",
            dependsOn: supporting.map(segment => segment.segmentId) },
          supportingEvidenceIds: supporting.map(segment => segment.segmentId),
          contradictingEvidenceIds: counters.map(segment => segment.segmentId),
          independentRootCount, confidence, confidenceTrace: { base: "B-CNT", baseValue, capsApplied, bindingRule },
          assertionCeiling: "preliminary", falsifier: "Independent interviews contradict the reported pattern.",
          prevalence: { participants: unique.size, experienceParticipants: experiential.size, of: participants.size, records: matched.length },
          quotes: matched.map(({ segmentId, text, utteranceKind }) => ({ segmentId, text, utteranceKind })),
          negativeCaseSearch: { searched: true, counterSegmentIds: counters.map(segment => segment.segmentId) },
        });
      }
    }
    const synthesisId = createHash("sha256").update(JSON.stringify({ questions, corpus })).digest("hex");
    return {
      synthesisId, mode: input.mode, domainProfile: input.domainProfile ?? "general", locale: input.locale,
      status: "provisional", evidenceIdKind: "segmentId",
      inputDigest: {
        evidenceCount: denied ? 0 : segments.length, discarded: { irrelevant: 0, mentionsOnly: 0, omitted },
        distinctIndependentRoots: denied ? 0 : participants.size, participantCount: denied ? 0 : participants.size,
        recordCount: corpus.length,
      },
      findings, unansweredQuestions, offQuestionObservations: [],
      limitations: [denied ? "A source could not be accessed." : "Explicitly identified participants in the evaluated sample."],
    };
  },
};
