import { z } from "zod";
import { SurveyAnonymitySchema, SurveyResponseSchema } from "@repo/contracts/survey";
import { surveyCollectionAccessError } from "@repo/contracts/survey-collection-window";
import { isSurveyPageElement, SurveyWorkflowQuestionSchema } from "@repo/contracts/survey-question-types";
import { isValidSurveyResponse } from "@repo/contracts/survey-report";
import {
  activeSurveyBatchId, surveyBatchResponses, SurveyCollectionBatchSchema, SurveyDraftInputSchema,
  SurveyPublicationSchema, type SurveyRuntime,
} from "@repo/contracts/survey-runtime";
import { matchesQuery, matchesTags } from "@/lib/tag-utils";
import type { MessageKey } from "@/lib/i18n/messages";
import { surveyAuthoringStatusMessageKey } from "./status-copy";

// List responses from older gateways can omit fields required on the edit screen.
// Validate the fields used here without traversing private answers or report bodies.
const questions = SurveyWorkflowQuestionSchema.pick({ title: true, type: true }).array();
const publication = SurveyPublicationSchema.pick({ status: true, startsAt: true, expiresAt: true, token: true })
  .partial({ token: true }).extend({ questions: questions.optional() }).strip();
const libraryEntry = z.object({
  id: z.string().trim().min(1),
  title: SurveyDraftInputSchema.shape.title,
  version: z.number().int().positive(),
  tags: z.array(z.string()).nullish(),
  updatedAt: z.string().optional(),
  questions: questions.nullish(),
  anonymity: SurveyAnonymitySchema.nullish(),
  publication: publication.nullish(),
  activeCollectionBatchId: SurveyCollectionBatchSchema.shape.id.nullish(),
  collectionBatches: publication.partial().extend({ id: SurveyCollectionBatchSchema.shape.id }).array().optional(),
  responses: SurveyResponseSchema.innerType().pick({ id: true, collectionBatchId: true, quality: true, analysis: true })
    .partial({ quality: true }).array().nullish(),
});

export function readLibraryRows(entries: unknown[]) {
  const ids = new Set<string>();
  const items = entries.filter((entry): entry is SurveyRuntime => {
    const result = libraryEntry.safeParse(entry);
    if (!result.success || ids.has(result.data.id)) return false;
    ids.add(result.data.id);
    return true;
  }).map(item => ({
    ...item, updatedAt: item.updatedAt ?? "", questions: item.questions ?? [], responses: item.responses ?? [], tags: item.tags ?? [],
  }));
  return { items, skipped: entries.length - items.length };
}

export const STATUS_ORDER = [
  "survey.library.statusPublished", "survey.workspace.pending", "survey.library.statusReady",
  "survey.library.statusDraft", "survey.workspace.expired", "survey.library.statusStopped",
] as const;

function statusFor(item: SurveyRuntime, now: number): MessageKey | null {
  if (!item.publication) return surveyAuthoringStatusMessageKey(item.status);
  switch (surveyCollectionAccessError(item.publication, now)) {
    case "closed": return "survey.library.statusStopped";
    case "expired": return "survey.workspace.expired";
    case "not_started": return "survey.workspace.pending";
    default: return "survey.library.statusPublished";
  }
}

/** Only a consistent, currently open publication can provide the respondent URL. */
export function activeResponseToken(item: SurveyRuntime, now = Date.now()) {
  const current = item.publication;
  if (!current?.token?.trim() || surveyCollectionAccessError(current, now)) return null;
  const id = activeSurveyBatchId(item);
  if (id) {
    const batch = item.collectionBatches?.find(entry => entry.id === id);
    if (!batch || batch.token !== current.token || surveyCollectionAccessError(batch, now)) return null;
  }
  return current.token;
}

export function summarizeSurvey(item: SurveyRuntime) {
  const snapshot = item.publication?.questions ?? item.questions;
  const titles = snapshot.filter(question => !isSurveyPageElement(question)).map(question => question.title);
  const responses = surveyBatchResponses(item);
  return {
    item,
    titles,
    responseCount: responses.length,
    included: responses.filter(isValidSurveyResponse).length,
    review: responses.filter(response => response.quality === "review" && response.analysis !== "excluded").length,
  };
}

type Summary = ReturnType<typeof summarizeSurvey>;
export function filterLibrary(rows: Summary[], options: {
  query: string; tags: readonly string[]; privacy: string; reviewOnly: boolean;
  statusFilter: MessageKey | null; sort: string; locale: string; now: number;
}) {
  const { query, tags, privacy, reviewOnly, statusFilter, sort, locale, now } = options;
  const matches = rows.flatMap(row => {
    const { item, titles, review } = row;
    if (!matchesTags(item.tags ?? [], tags) || (privacy && item.anonymity !== privacy) || (reviewOnly && !review)) return [];
    const byMetadata = matchesQuery(query, [item.title], item.tags ?? []);
    const question = byMetadata ? titles[0] : titles.find(title => matchesQuery(query, [title]));
    if (!byMetadata && !question) return [];
    const status = statusFor(item, now);
    const deadline = item.publication && (status === "survey.library.statusPublished" || status === "survey.workspace.pending")
      ? Date.parse(item.publication.expiresAt) : Infinity;
    return [{ row, status, question, deadline }];
  });
  const visibleItems = matches
    .filter(entry => !statusFilter || entry.status === statusFilter)
    .sort((a, b) => {
      if (sort === "name") return a.row.item.title.localeCompare(b.row.item.title, locale, { numeric: true });
      if (sort === "deadline" && a.deadline !== b.deadline) return a.deadline - b.deadline;
      if (sort === "responses" && a.row.responseCount !== b.row.responseCount) return b.row.responseCount - a.row.responseCount;
      return b.row.item.updatedAt.localeCompare(a.row.item.updatedAt);
    });
  return { matches, visibleItems };
}
