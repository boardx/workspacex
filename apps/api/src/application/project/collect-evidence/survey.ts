/**
 * Survey responses → evidence units (`source_kind = survey_response`).
 *
 * Granularity: one unit per question per response (`sourceRef = <responseId>:<questionId>`),
 * excerpt formatted as "Question: Answer"; `locator.ordinal` is the question number; respondents
 * are **always anonymous** (`speakerLabel = null`) -- survey anonymity is never broken by entering
 * the project brain. Responses excluded from analysis (`analysis = excluded`) are skipped; questions
 * without answer text are skipped.
 */
import type { UpsertEvidenceCommand } from "../project-evidence-ports";
import { clipExcerpt, disclosedOrNull, EMPTY_RESULT, upsertAll, type CollectorDeps, type CollectorInput, type CollectResult } from "./shared";

/** Flatten the three answer value shapes (string / string array / field→value map) into one line. */
export function answerText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean).join("、");
  if (value !== null && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}：${answerText(v)}`)
      .filter((s) => !s.endsWith("："))
      .join("；");
  }
  return "";
}

export async function collectSurveyEvidence(deps: CollectorDeps, input: CollectorInput): Promise<CollectResult> {
  const docs = disclosedOrNull(await deps.sources.surveysOf(input.orgId, input.projectId), input.decision);
  if (docs === null) return EMPTY_RESULT;
  const commands: UpsertEvidenceCommand[] = [];
  for (const doc of docs) {
    const questions = new Map(doc.questions.map((q) => [q.id, q]));
    for (const resp of doc.responses) {
      if (resp.analysis === "excluded") continue;
      for (const a of resp.answers) {
        const q = questions.get(a.questionId);
        const text = answerText(a.value);
        commands.push({
          orgId: input.orgId,
          projectId: input.projectId,
          sourceKind: "survey_response",
          resourceId: doc.surveyId,
          sourceRef: `${resp.id}:${a.questionId}`,
          excerpt: text === "" ? "" : clipExcerpt(q?.title ? `${q.title}：${text}` : text),
          locator: q !== undefined && q.order > 0 ? { ordinal: q.order } : {},
          speakerLabel: null,
          resourceTitle: doc.title,
        });
      }
    }
  }
  return upsertAll(deps.evidence, commands);
}
