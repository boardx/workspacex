/**
 * Project Hub B3-T1 (#4495) -- Read-only source ports for evidence collectors.
 *
 * Four collectors (survey / interview / transcription / deep research) read raw material from resources
 * linked to a project and write evidence units (`ProjectEvidencePort.upsert`). Raw material is tenant content,
 * so every read returns `Guarded<T>`: the collector use case calls `discloseDecided()` with the caller's
 * authorization decision (user's `read.published` on the project when linking; B3-T2's own project-subject
 * decision when ingesting into the graph) before touching content.
 *
 * All table and column names live solely in `infrastructure/project/pg-evidence-sources.ts`; this file only defines shapes.
 */
import type { OrgId } from "../../../domain/org-id";
import type { Guarded } from "../../security/permission-filter";

export const EVIDENCE_SOURCE_REPOSITORY = Symbol("ProjectEvidenceSourceRepository");

/** A survey linked to a project: title + questions (id → title/order) + responses. Respondents are always anonymous (`speakerLabel` is null). */
export interface SurveySourceDoc {
  readonly surveyId: string;
  readonly title: string;
  readonly questions: readonly { readonly id: string; readonly title: string; readonly order: number }[];
  readonly responses: readonly {
    readonly id: string;
    /** `excluded` = response excluded from analysis; skipped during collection. */
    readonly analysis: "included" | "excluded";
    readonly answers: readonly { readonly questionId: string; readonly value: unknown }[];
  }[];
}

/** A transcription segment from `recording_segments` (shared shape for personal transcriptions and interviews). */
export interface TranscriptSegmentSource {
  readonly segmentId: string;
  readonly ordinal: number;
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly speakerLabel: string | null;
  readonly text: string;
}

export interface TranscriptionSourceDoc {
  readonly transcriptionId: string;
  readonly title: string;
  readonly segments: readonly TranscriptSegmentSource[];
}

/** An interview: transcript segments (recording) + summary quotes (`interview_quotes`, with resolved interviewee name). */
export interface InterviewSourceDoc {
  readonly interviewId: string;
  readonly title: string;
  readonly segments: readonly TranscriptSegmentSource[];
  readonly quotes: readonly { readonly quoteId: string; readonly speakerLabel: string | null; readonly text: string }[];
}

/** A deep research session: accepted (`decision = accepted`) sources. */
export interface ResearchSourceDoc {
  readonly sessionId: string;
  readonly title: string;
  readonly sources: readonly {
    readonly sourceId: string;
    readonly title: string;
    readonly url: string;
    /** Prefer the model-generated one-line summary; fall back to the start of the body. */
    readonly summary: string;
  }[];
}

/**
 * #4615: Text eligible as evidence on a whiteboard linked to a project -- sticky notes (`sticky`) and text blocks (`text`).
 * Yjs snapshot decoding happens in infrastructure (using the same validator as whiteboard storage); this only defines the shape.
 * Authors are not currently on document objects, so when `authorLabel` is null the evidence speaker stays empty (no guessing).
 */
export interface WhiteboardSourceDoc {
  readonly boardId: string;
  readonly title: string;
  readonly notes: readonly {
    readonly objectId: string;
    readonly kind: "sticky" | "text";
    readonly text: string;
    /** Reading order on the whiteboard (1-based); index after sorting by `orderKey`. */
    readonly ordinal: number;
    readonly authorLabel: string | null;
  }[];
}

export interface ProjectEvidenceSourcePort {
  /** Surveys linked via `project_resource_links (kind = survey)`. Missing project ⇒ `[]` (existence is checked separately by caller). */
  surveysOf(orgId: OrgId, projectId: string): Promise<Guarded<readonly SurveySourceDoc[]>>;
  /** Personal transcriptions and their final segments linked via `project_resource_links (kind = personal_transcription)`. */
  transcriptionsOf(orgId: OrgId, projectId: string): Promise<Guarded<readonly TranscriptionSourceDoc[]>>;
  /**
   * Interviews belonging to this project (including archived) with transcript segments and quotes.
   * Ownership rule matches the resource view (#4615: link row takes precedence; fall back to `interview_sessions.project_id`).
   */
  interviewsOf(orgId: OrgId, projectId: string): Promise<Guarded<readonly InterviewSourceDoc[]>>;
  /** Deep research sessions and their accepted sources linked via `project_resource_links (kind = guided_research)`. */
  researchSessionsOf(orgId: OrgId, projectId: string): Promise<Guarded<readonly ResearchSourceDoc[]>>;
  /** #4615: Whiteboards and their sticky notes / text blocks linked via `project_resource_links (kind = whiteboard)`. */
  whiteboardsOf(orgId: OrgId, projectId: string): Promise<Guarded<readonly WhiteboardSourceDoc[]>>;
  /**
   * For chat message backfill: which project this thread belongs to (`chat_threads.project_id`) and its title. Personal thread ⇒ `null`.
   * Returns only container ownership + thread title, not message bodies -- bodies are already in the extraction batch
   * (read via the exempt path in `pg-kg-extraction.ts`).
   */
  chatThreadProject(orgId: OrgId, threadId: string): Promise<{ readonly projectId: string; readonly title: string } | null>;
}
