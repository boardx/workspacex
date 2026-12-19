"use client";

import * as React from "react";
import { isSurveyPageElement } from "@repo/contracts/survey-question-types";
import type { SurveyDraftInput } from "@repo/contracts/survey-runtime";
import { SurveyLibraryTemplateSchema, type SurveyLibraryTemplate } from "@repo/contracts/survey-template-library";
import { getBuiltinSurveyTemplates, type BuiltinSurveyTemplate } from "@/lib/survey/builtin-templates";
import { surveyErrorMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { surveyRequest, unwrapSurveyCollectionPayload } from "@/lib/survey/runtime-client";

export function copySurveyTemplate(source: BuiltinSurveyTemplate): Pick<SurveyDraftInput, "questions" | "template"> {
  return {
    questions: structuredClone(source.questions).map(question => ({
      ...question, provenance: { source: "template", sourceId: source.id },
    })),
    template: structuredClone(source.template),
  };
}

// A failed library request must not prevent creating from a built-in template.
export function useSurveyTemplates(active: boolean) {
  const [selected, setSelected] = React.useState("");
  const [templates, setTemplates] = React.useState<BuiltinSurveyTemplate[]>([]);
  const [loadError, setLoadError] = React.useState<SurveyDisplayMessage | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [attempt, retry] = React.useReducer(count => count + 1, 0);
  const builtins = React.useMemo(() => active ? getBuiltinSurveyTemplates("question") : [], [active]);
  React.useEffect(() => {
    if (!active) {
      setSelected("");
      setLoading(false);
      setLoadError(null);
      setTemplates([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void surveyRequest("/surveys/templates?kind=question").then(value => {
      if (cancelled) return;
      const rows = unwrapSurveyCollectionPayload(value);
      const reserved = new Set(builtins.map(entry => entry.id));
      const valid = new Map<string, SurveyLibraryTemplate>();
      for (const entry of rows ?? []) {
        const result = SurveyLibraryTemplateSchema.safeParse(entry);
        if (!result.success) continue;
        const row = result.data;
        if (row.kind !== "question" || reserved.has(row.id) || !row.questions.some(question => !isSurveyPageElement(question))) continue;
        if ((valid.get(row.id)?.version ?? 0) < row.version) valid.set(row.id, row);
      }
      if (!rows || rows.length !== valid.size) setLoadError({ key: "survey.create.invalidTemplateData" });
      setTemplates([...valid.values()]);
      // Retrying a partial response must not silently replace a chosen snapshot.
      setSelected(id => reserved.has(id) ? id : "");
    }).catch(error => {
      if (!cancelled) setLoadError(surveyErrorMessage(error, "survey.create.loadTemplatesFailed"));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [active, attempt, builtins]);
  const source = [...builtins, ...templates].find(entry => entry.id === selected);
  return { source, builtins, templates, onSelect: setSelected, loading, loadError, retry };
}
