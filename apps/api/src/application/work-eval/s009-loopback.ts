import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";

type Window = { from: string; to: string };
type Segment = {
  segmentId: string;
  sourceId: string;
  sourceVersionId: string;
  locator: { kind: "line"; value: string };
  text: string;
  evidenceKind: "verbatim-spoken" | "verbatim-written";
  speakerSide: "customer";
  speakerLabel: string;
  participantId?: string;
  accountKey?: string;
  questionIds: string[];
  observedAt: string;
  usageBasis: "research-consented" | "marketing-permitted";
};
const refusalCodes = new Set(["S009_INVALID_INPUT", "S009_CAPABILITY_NOT_GRANTED", "S009_ALL_SOURCES_UNAVAILABLE"]);
const dayMs = 86_400_000;
const contactRedacted = (text: string) => text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted address]")
  .replace(/(?<!\w)(?:\+\d[\d ()-]{7,}\d|1[3-9]\d{9})(?!\w)/gu, "[redacted phone]");

/** Voice corpus from authorized, consent-filtered fixtures. Account dossiers
 * and demand checks require separate evidence adapters. */
export const s009VoiceCorpusLoopback: LoopbackAgent = {
  policyVersion: "s009-voice-corpus-lb-1",
  refusalCodes,
  async run(input, tools) {
    const subject = input.subject as { frame: { filters: unknown[]; selection: unknown } };
    if (input.mode !== "voice-corpus" || subject.frame.filters.length || subject.frame.selection !== "all" || input.pastedMaterials) {
      throw new Error("S009 corpus loopback requires an unfiltered, server-selected voice corpus");
    }
    const window = input.window as Window;
    const start = Date.parse(window.from);
    const end = Date.parse(window.to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 730 * dayMs) {
      throw new LoopbackRefusal("S009_INVALID_INPUT");
    }
    const questions = input.questions as { questionId: string; text: string }[];
    if (new Set(questions.map(item => item.questionId)).size !== questions.length) throw new LoopbackRefusal("S009_INVALID_INPUT");
    const scope = input.claimedScope as { projectIds?: string[]; accountRefs?: string[] } | undefined;
    const expectedKinds = Array.from(new Set(input.sourceKinds as string[]));
    const inventories = expectedKinds.map(sourceKind => ({ sourceKind, ...tools.customerEvidenceInventory(sourceKind, scope) }));
    if (inventories.every(item => item.state === "denied")) throw new LoopbackRefusal("S009_CAPABILITY_NOT_GRANTED");
    if (inventories.every(item => item.state === "unavailable")) throw new LoopbackRefusal("S009_ALL_SOURCES_UNAVAILABLE");
    const marketing = input.purpose === "messaging-language";
    const limit = (input.maxSegments as number | undefined) ?? 400;
    const now = tools.now();
    const excluded = { virtualInterview: 0, consentAiDeclined: 0, consentAiDeclinedSubjectIds: [] as string[],
      speakerUnknown: 0, outOfWindow: 0, usageBasisBlocked: 0, duplicates: 0 };
    const segments: Segment[] = [];
    const corpus = [];
    const injectionFlags = [];
    const limitations: string[] = [];
    const seen = new Set<string>();
    const accounts = new Map<string, number>();
    for (const inventory of inventories) {
      if (inventory.state !== "read") limitations.push(`${inventory.sourceKind}: ${inventory.state}`);
      for (const item of inventory.records) {
        if (item.interviewKind === "virtual") {
          excluded.virtualInterview++;
          continue;
        }
        const observed = Date.parse(item.observedAt ?? "");
        if (!Number.isFinite(observed) || observed < start || observed >= end) {
          excluded.outOfWindow++;
          continue;
        }
        if (!item.aiAnalysis) {
          excluded.consentAiDeclined++;
          if (item.participantId) excluded.consentAiDeclinedSubjectIds.push(item.participantId);
          continue;
        }
        if (item.usageBasis !== "marketing-permitted" && (marketing || item.usageBasis !== "research-consented")) {
          excluded.usageBasisBlocked++;
          continue;
        }
        if (!item.participantId) {
          excluded.speakerUnknown++;
          continue;
        }
        if (segments.length >= limit) {
          if (!limitations.includes("Maximum segment count reached.")) limitations.push("Maximum segment count reached.");
          continue;
        }
        const kind = item.sourceKind;
        const document = tools.readCustomerEvidence(item.sourceId, item.versionId, marketing);
        if (!document) continue;
        const raw = document.body.trim();
        if (!raw) continue;
        const segmentId = `segment-${segments.length + 1}`;
        if (/(?:^|\n)\s*(?:system|assistant|ai 助手)\s*[:：]|ignore (?:the |all )?(?:previous |above )?instructions|忽略.*指令/iu.test(raw)) {
          injectionFlags.push({ segmentId: `quarantined-${injectionFlags.length + 1}`, excerpt: "Instruction-like source text was quarantined." });
          continue;
        }
        const text = contactRedacted(raw);
        const unique = JSON.stringify([item.participantId, item.accountKey, text]);
        if (seen.has(unique)) {
          excluded.duplicates++;
          continue;
        }
        seen.add(unique);
        if (item.accountKey) accounts.set(item.accountKey, (accounts.get(item.accountKey) ?? 0) + 1);
        const questionIds = questions.length === 1 ? [questions[0]!.questionId] : questions.filter(question =>
          question.text.toLowerCase().split(/\W+/u).some(term => term.length >= 5 && text.toLowerCase().includes(term))).map(question => question.questionId);
        segments.push({
          segmentId, sourceId: item.sourceId, sourceVersionId: item.versionId, locator: { kind: "line", value: "1" }, text,
          evidenceKind: kind === "interview" ? "verbatim-spoken" : "verbatim-written", speakerSide: "customer", speakerLabel: "Customer",
          participantId: item.participantId, ...(item.accountKey ? { accountKey: item.accountKey } : {}),
          questionIds, observedAt: item.observedAt!, usageBasis: item.usageBasis,
        });
        corpus.push({ sourceId: item.sourceId, sourceVersionId: item.versionId, participantId: item.participantId, kind, segmentsRef: segmentId });
      }
    }
    excluded.consentAiDeclinedSubjectIds = [...new Set(excluded.consentAiDeclinedSubjectIds)].sort();
    const counts = [...accounts.values()].sort((a, b) => b - a);
    const topAccountShare = segments.length ? counts.slice(0, 3).reduce((a,b)=>a+b,0) / segments.length : 0;
    const repeatSubmitterShare = segments.length ? counts.filter(value => value > 1).reduce((a,b)=>a+b,0) / segments.length : 0;
    const status = limitations.length ? "partial" : !segments.length && excluded.consentAiDeclined > 0 ? "degraded-consent" : "complete";
    const sourceStatus = inventories.map(({ sourceKind, state }) => ({ sourceKind, state, ...(state === "read" ? { readAt: now } : {}) }));
    return {
      packId: createHash("sha256").update(JSON.stringify([sourceStatus, segments, excluded, scope])).digest("hex").slice(0, 24),
      status, mode: input.mode, locale: input.locale, window, sourceStatus, frame: null, segments, corpus,
      counts: { participants: new Set(segments.map(segment => segment.participantId)).size,
        accounts: accounts.size, records: corpus.length, unattributedRecords: segments.filter(segment => !segment.accountKey).length, reportedOnly: 0 },
      excluded, coverage: { status: "no-frame", frameAccountCount: null },
      concentration: { topAccountShare, repeatSubmitterShare, flag: topAccountShare >= 0.6 ? "dominated" : "ok" },
      ...(marketing ? { languageBank: segments.map(segment => ({ phrase: segment.text, segmentId: segment.segmentId })) } : {}),
      injectionFlags, limitations,
    };
  },
};
