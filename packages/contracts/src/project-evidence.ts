/**
 * Project hub B3-T1 — evidence normalization (originally round 6 of the 10-round plan).
 *
 * Unifies multiple source types (chat messages, attachments, survey responses, interview segments,
 * transcript segments, research sources, whiteboard notes) into **one traceable evidence unit**:
 * who said it, where in which material, excerpt length, and whether it still exists. Project brain
 * conclusions reference only this unit rather than raw chat messages.
 *
 * ## Single source of truth
 * - `ProjectEvidenceSourceKind` is the **sole** source-kind enum — `KgEvidenceAnchor.sourceKind`
 *   in `chat-knowledge-graph.ts` references it directly; `project.ts`'s `ProjectAiSourceKind`
 *   (the coarse toggles on the settings AI permissions page) is projected via
 *   `PROJECT_EVIDENCE_TO_AI_SOURCE`, also defined once here.
 * - Read-only endpoints: evidence units are produced by each source's write path (B3-T2 ingestion);
 *   there is no create endpoint here.
 */
import { z } from "zod";

export const ProjectEvidenceSourceKind = z.enum([
  "chat_message",
  "attachment",
  "survey_response",
  "interview_segment",
  "transcript_segment",
  "research_source",
  "whiteboard_note",
]);
export type ProjectEvidenceSourceKind = z.infer<typeof ProjectEvidenceSourceKind>;

/** Maps each evidence source kind to its corresponding AI permission toggle (`project.ProjectAiSourceKind`). Single source of truth. */
export const PROJECT_EVIDENCE_TO_AI_SOURCE = {
  chat_message: "chat",
  attachment: "chat",
  survey_response: "survey",
  interview_segment: "interview",
  transcript_segment: "transcript",
  research_source: "research",
  whiteboard_note: "whiteboard",
} as const satisfies Record<ProjectEvidenceSourceKind, "chat" | "whiteboard" | "transcript" | "survey" | "interview" | "research">;

/** Independent ways to verify a claim supported by only one type of source. */
export const PROJECT_EVIDENCE_VERIFICATION_METHODS = {
  chat_message: ["interview", "survey"],
  attachment: ["interview", "survey"],
  survey_response: ["interview"],
  interview_segment: ["survey"],
  transcript_segment: ["interview", "survey"],
  research_source: ["interview", "survey"],
  whiteboard_note: ["interview", "survey"],
} as const satisfies Record<ProjectEvidenceSourceKind, readonly ("interview" | "survey")[]>;

export const PROJECT_EVIDENCE_SOURCE_LABEL_ZH: Record<ProjectEvidenceSourceKind, string> = {
  chat_message: "对话",
  attachment: "附件",
  survey_response: "问卷答卷",
  interview_segment: "访谈片段",
  transcript_segment: "转写片段",
  research_source: "深研来源",
  whiteboard_note: "白板便签",
};

/** Position within the source material: populate only meaningful fields; empty object for plain messages. */
export const ProjectEvidenceLocator = z.object({
  page: z.number().int().positive().optional(),
  startMs: z.number().int().nonnegative().optional(),
  endMs: z.number().int().nonnegative().optional(),
  /** Survey question number, interview question index, or transcript segment index. */
  ordinal: z.number().int().nonnegative().optional(),
}).strict();

export const ProjectEvidenceItem = z.object({
  /** Evidence unit ID (`ev_...`), referenced by conclusion `KgEvidenceAnchor.evidenceId`. */
  id: z.string().min(1),
  projectId: z.string(),
  sourceKind: ProjectEvidenceSourceKind,
  /** Owning resource: `chat_message` -> `threadId`; `survey_response` -> `surveyId`; `interview_segment` -> `interviewSessionId`;
   *  `transcript_segment` -> `transcriptionId`; `research_source` -> `guidedResearchSessionId`; `attachment` -> `artifactId`. */
  resourceId: z.string(),
  /** Specific reference within the source: `messageId` / `responseId` / `segmentId` / `sourceId` / `artifactVersionId`. */
  sourceRef: z.string(),
  /** Readable excerpt (<= 280 chars), not full text. */
  excerpt: z.string().max(280),
  locator: ProjectEvidenceLocator,
  /** Speaker label (interviewee / respondent / sender); `null` for anonymous survey responses. */
  speakerLabel: z.string().nullable(),
  /** Material title (thread / survey / interview title) for direct list display. */
  resourceTitle: z.string(),
  /** `true` if the source was deleted or withdrawn — excluded from listings unless `includeRevoked` is set. */
  revoked: z.boolean(),
  /** ISO 8601 timestamp when the evidence unit was created (not the underlying material timestamp). */
  createdAt: z.string(),
}).strict();
export type ProjectEvidenceItem = z.infer<typeof ProjectEvidenceItem>;

export const ProjectEvidenceReason = z.enum(["NO_PROJECT_ROLE", "AUTH_SERVICE_UNAVAILABLE", "EVIDENCE_NOT_FOUND"]);

export const operations = {
  /**
   * Project evidence library: normalized units across all source kinds, newest first, filterable
   * by source kind. Readable by any project member (including observers); non-members receive
   * `NO_PROJECT_ROLE` (indistinguishable from nonexistent project).
   */
  listProjectEvidence: {
    method: "GET",
    path: "/projects/:projectId/evidence",
    in: z.object({
      projectId: z.string(),
      sourceKind: ProjectEvidenceSourceKind.optional(),
      includeRevoked: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional(),
      cursor: z.string().optional(),
    }).strict(),
    out: z.object({
      items: z.array(ProjectEvidenceItem),
      nextCursor: z.string().nullable(),
      /** Per-source counts (including sources disabled by AI permissions so the UI can mark them disabled). */
      countsBySource: z.record(ProjectEvidenceSourceKind, z.number().int().nonnegative()),
    }).strict(),
    err: ["NO_PROJECT_ROLE", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },
  /** Single-evidence backlink: jumps from a conclusion's evidence anchor back to raw material; nonexistent or hidden items both return `EVIDENCE_NOT_FOUND`. */
  getProjectEvidence: {
    method: "GET",
    path: "/projects/:projectId/evidence/:evidenceId",
    in: z.object({ projectId: z.string(), evidenceId: z.string() }).strict(),
    out: ProjectEvidenceItem,
    err: ["NO_PROJECT_ROLE", "EVIDENCE_NOT_FOUND", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },
} as const;
