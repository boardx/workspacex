import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const instant = z.string().datetime({ offset: true });
const layer = z.enum(["personal", "project"]);

export const KnowledgeCaptureCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  captureContext: z.literal("sweep"),
  domainProfile: z.literal("general"),
  locale: z.enum(["zh-CN", "en-US"]),
  generatedAt: instant,
  maxRecords: z.number().int().min(1).max(50),
  source: z.object({
    sourceId: id, sourceVersionId: id, sourceKind: z.enum(["chat-thread", "meeting-record", "document", "project-evidence"]),
    observedAt: instant, sourceLayer: layer, content: z.string().min(1).max(12000),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
}).strict();

const provenance = z.object({
  recordId: z.string().length(64), sourceId: id, sourceVersionId: id, observedAt: instant,
  entityRefs: z.tuple([]), statement: z.string().min(1).max(280),
  evidence: z.array(z.object({
    quote: z.string().min(1).max(280), anchor: z.string().regex(/^L[1-9][0-9]*$/), stance: z.literal("supporting"),
  }).strict()).length(1),
  validFrom: instant, reviewTriggers: z.tuple([]), proposedLayer: layer, intent: z.literal("new"),
});
const record = z.union([
  provenance.extend({ captureKind: z.enum(["open-question", "commitment-pointer"]) }).strict(),
  provenance.extend({
    captureKind: z.enum(["decision", "fact", "definition", "procedure"]),
    writePath: z.literal("proposed-unwired"),
  }).strict(),
]);

export const KnowledgeCaptureCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), proposalId: z.string().length(64), captureContext: z.literal("sweep"), maxLayer: layer,
    records: z.array(record).max(50),
    dropped: z.array(z.object({
      unitRef: z.string(), reason: z.enum(["no-verbatim-support", "not-durable", "opinion-only"]),
    }).strict()),
    gaps: z.array(z.object({
      question: z.string().max(280), askedIn: z.object({ sourceId: id, anchor: z.string() }).strict(),
      reason: z.literal("no-authoritative-answer"),
    }).strict()),
    blockers: z.array(z.object({
      recordId: z.string().length(64), code: z.literal("CAPTURE_WRITE_PATH_UNWIRED"), detail: z.string(),
    }).strict()),
    generatedAt: instant,
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({
    code: z.enum(["CAPTURE_INPUT_INVALID", "CAPTURE_SOURCE_VERSION_GONE"]), detail: z.string(),
  }).strict() }).strict(),
]);

export const KnowledgeCaptureSourceRequest = z.object({
  compatibility: z.literal("S016-project-capture-v1"),
  syntheticOnly: z.literal(true),
  source: z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  locale: KnowledgeCaptureCandidateInput.shape.locale,
  maxRecords: KnowledgeCaptureCandidateInput.shape.maxRecords,
}).strict();

// Express empty lists using the Draft-07 array vocabulary, preserving the closed contract.
const emptyLists = { entityRefs: z.array(z.never()).max(0), reviewTriggers: z.array(z.never()).max(0) };
export const KnowledgeCaptureMachineCandidateOutput = z.discriminatedUnion("ok", [
  KnowledgeCaptureCandidateOutput.options[0].extend({
    records: z.array(z.union([record.options[0].extend(emptyLists), record.options[1].extend(emptyLists)])).max(50),
  }),
  KnowledgeCaptureCandidateOutput.options[1],
]);
