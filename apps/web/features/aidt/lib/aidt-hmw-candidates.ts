import { AIDT_CANDIDATE_ACTIONS } from "@repo/contracts/aidt-candidate-request";
import {
  addAidtDefinitionEntity, confirmedAidtDefinitionSurprises, readAidtDefinition,
  readAidtDefinitionEvidenceRevision, saveAidtDefinitionHmw, type AidtDefinitionPersona,
} from "./aidt-definition";
import { parseAidtDefinitionProposal, type AidtDefinitionProposal, type AidtDefinitionTurn } from "./aidt-definition-chat";
import type { AidtPersonaSource } from "./aidt-persona-candidates";
import { isAidtSurpriseConfirmed } from "./aidt-surprise-reflection";
import type { AidtDiscoveryCardDraft, AidtUiStageDraft } from "./aidt-ui-drafts";

export type AidtHmwCandidate = {
  id: string; threadId: string; messageId: string; source: AidtPersonaSource;
  personaIds: readonly string[]; proposal: Extract<AidtDefinitionProposal, { kind: "hmw" }>;
};
export const aidtHmwCandidateSourceKey = (id: string) => "definitionHmwCandidate:" + id;

export function aidtHmwGenerationPrompt(cards: readonly AidtDiscoveryCardDraft[], personas: readonly AidtDefinitionPersona[], requested: number, original = "") {
  return [AIDT_CANDIDATE_ACTIONS.hmw,
    `请基于以下获准访谈发现、本组研讨与已确认画像，提出最多${Number.isFinite(requested) ? Math.max(1, Math.floor(requested)) : 1}个有差异的“我们如何……”（HMW）候选。证据只支持一个就只输出一个。`,
    ...(original.trim() ? ["学生提供的 HMW 原稿仅作为改写材料，由学生决定保留原稿或采用候选。", JSON.stringify(original.trim())] : []),
    "明确帮助谁、改善什么体验，保留不同解决路径，不提前锁定App或某个方案。不把AI建议写成小组已确认结论。",
    "每个候选输出一个独立aidt-definition JSON围栏，kind为hmw，字段沿用text、rationale、cardIds、personaIds、surpriseIds。无需画布。学生会预览、选择和修改，再明确加入；本轮不要保存、发布或确认产物。",
    "已确认画像：", ...personas.map(persona => JSON.stringify(persona)),
    "已保存访谈发现：", ...cards.map(card => JSON.stringify({ id: card.id, participantCode: card.participantCode,
      headline: card.headline, headlineKind: card.headlineKind, context: card.context, quote: card.quote, sourceRef: card.sourceRef })),
  ].join("\n");
}

export async function collectAidtHmwCandidates(input: {
  source: AidtPersonaSource; personaIds: readonly string[]; threadId: string; messages: readonly AidtDefinitionTurn[];
}): Promise<AidtHmwCandidate[]> {
  if (!input.threadId) return [];
  const candidates: AidtHmwCandidate[] = [];
  const seen = new Set<string>();
  for (const message of input.messages) {
    if (message.role !== "assistant" || !message.id || typeof message.content !== "string") continue;
    let ordinal = 0;
    for (const block of message.content.matchAll(/(?:^|\n)```aidt-definition[ \t]*\n([\s\S]*?)\n```(?=\n|$)/gu)) {
      try {
        const proposal = parseAidtDefinitionProposal(JSON.parse(block[1]!));
        if (proposal?.kind !== "hmw" || !proposal.text.trim()) continue;
        const signature = proposal.text.trim().replace(/\s+/gu, " ");
        if (seen.has(signature)) continue;
        seen.add(signature);
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([
          input.source.orgId, input.source.projectId, input.source.revision, input.source.definitionRevision, [...input.source.cardIds].sort(),
          [...input.personaIds].sort(), input.threadId, message.id, ordinal++, proposal,
        ])));
        const id = "ai-hmw-" + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
        candidates.push({ id, threadId: input.threadId, messageId: message.id, source: input.source, personaIds: input.personaIds, proposal });
      } catch { /* Other prose stays in the native conversation. */ }
    }
  }
  return candidates;
}

export function addAidtStudentHmwDraft(draft: AidtUiStageDraft, input: {
  id: string; text: string; rationale?: string; surpriseIds?: readonly string[];
  revision: number; cardIds: readonly string[]; personaIds: readonly string[];
}, cards: readonly AidtDiscoveryCardDraft[]) {
  const text = input.text.trim();
  const available = new Set(cards.map(card => card.id));
  const pinned = readAidtDefinitionEvidenceRevision(draft.fields);
  if (!text || text.length > 220 || !input.cardIds.length || !input.personaIds.length
    || (pinned !== null && pinned !== input.revision)
    || !isAidtSurpriseConfirmed(draft, cards, input.revision)) return draft;
  const next = addAidtDefinitionEntity(draft, "hmw", input.id, { name: text.slice(0, 80),
    personaIds: input.personaIds, source: { revision: input.revision, cardIds: input.cardIds, available } });
  if (next === draft) return draft;
  const entity = readAidtDefinition(next.fields).hmws.find(item => item.id === input.id);
  if (!entity) return draft;
  const surprises = new Set(confirmedAidtDefinitionSurprises(draft.fields).map(item => item.id));
  const saved = saveAidtDefinitionHmw(next, { ...entity, text, rationale: input.rationale ?? "",
    surpriseIds: input.surpriseIds?.filter(id => surprises.has(id)) ?? [], confirmed: false }, input.revision);
  return saved === next ? draft : saved;
}

export function addAidtHmwCandidate(draft: AidtUiStageDraft, candidate: AidtHmwCandidate, cards: readonly AidtDiscoveryCardDraft[], revision?: number): AidtUiStageDraft {
  if (parseAidtDefinitionProposal(candidate.proposal)?.kind !== "hmw" || !revision || revision !== candidate.source.revision
    || draft.fields[aidtHmwCandidateSourceKey(candidate.id)]) return draft;
  const selectedCards = [...new Set(candidate.source.cardIds)];
  const selectedPersonas = [...new Set(candidate.personaIds)];
  const next = addAidtStudentHmwDraft(draft, { id: candidate.id, text: candidate.proposal.text, rationale: candidate.proposal.rationale,
    surpriseIds: candidate.proposal.surpriseIds, revision, cardIds: selectedCards, personaIds: selectedPersonas }, cards);
  if (next === draft) return draft;
  const fields = { ...next.fields, [aidtHmwCandidateSourceKey(candidate.id)]: JSON.stringify({
    orgId: candidate.source.orgId, projectId: candidate.source.projectId, sourceRevision: revision, definitionRevision: candidate.source.definitionRevision, cardIds: selectedCards, syntheticCardIds: candidate.source.syntheticCardIds,
    personaIds: selectedPersonas, threadId: candidate.threadId, messageId: candidate.messageId,
  }) };
  return Object.keys(fields).length <= 95 && Object.values(fields).every(value => value.length <= 6000) ? { ...next, fields } : draft;
}
