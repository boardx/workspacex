"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { parseSurveyDesignMarkdown, serializeSurveyDesignMarkdown, serializeSurveyReportTemplateMarkdown } from "@repo/contracts/survey-source";
import { SurveyDraftInputSchema, SurveyRuntimeSchema } from "@repo/contracts/survey-runtime";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { linkProjectResource } from "@/lib/live-project-resources";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";
import { surveyRequest } from "@/lib/survey/runtime-client";
import { surveyPath } from "@/lib/survey/paths";
import { SurveyAiProposal } from "./ai-proposal";
import { useI18n } from "@/lib/i18n/provider";
import type { ImportProgress } from "./import-review-dialog";

const steps = [
  ["import", "survey.import.stepImport"],
  ["design", "survey.import.stepDesign"],
  ["publish", "survey.import.stepPublish"],
  ["responses", "survey.import.stepResponses"],
] as const;

interface Checkpoint { id: string; version: number; saved: boolean }

export function SurveyImportWorkspace({ draft, projectId }: { draft: SurveyCreationDraft | null; projectId: string | null }) {
  const sessionKey = draft ? `survey:ai-import:${JSON.stringify([projectId, draft.anonymity ?? "anonymous", draft.name, draft.tags])}` : "";
  return <ImportSession key={sessionKey} draft={draft} projectId={projectId} sessionKey={sessionKey} />;
}

function ImportSession({ draft, projectId, sessionKey }: {
  draft: SurveyCreationDraft | null; projectId: string | null; sessionKey: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [progress, setProgress] = React.useState<ImportProgress>();
  const [storageFailed, setStorageFailed] = React.useState(false);
  const saved = React.useRef<Checkpoint | undefined>(undefined);
  const lock = React.useRef(false);
  const checkpointKey = sessionKey + ":created-id";
  React.useEffect(() => {
    if (!sessionKey) return;
    try {
      const raw = window.sessionStorage.getItem(checkpointKey);
      if (!raw) return;
      // Older entries have no base revision. Do not silently adopt today's version.
      let entry: Partial<Checkpoint> | null;
      try { entry = JSON.parse(raw); }
      catch { setProgress("changed"); return; }
      if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.version !== "number" || !Number.isSafeInteger(entry.version) ||
        entry.version < 1 || typeof entry.saved !== "boolean") { setProgress("changed"); return; }
      saved.current = { id: entry.id, version: entry.version, saved: entry.saved };
      setProgress(entry.saved ? "saved" : "created");
    } catch { setStorageFailed(true); }
  }, [checkpointKey, sessionKey]);
  function restart() {
    if (lock.current) return;
    saved.current = undefined;
    setProgress(undefined);
    try { window.sessionStorage.removeItem(checkpointKey); }
    catch { setStorageFailed(true); }
  }
  function remember(entry: Checkpoint) {
    saved.current = entry;
    setProgress(entry.saved ? "saved" : "created");
    try { window.sessionStorage.setItem(checkpointKey, JSON.stringify(entry)); }
    catch { setStorageFailed(true); }
  }
  if (!draft) return <main className="mx-auto max-w-4xl space-y-6 p-6"><Button variant="outline" onClick={() => router.replace("/studio/survey")}>{t("survey.import.backList")}</Button><p role="alert">{t("survey.import.invalidDraft")}</p></main>;
  async function finish(id: string) {
    if (projectId) await linkProjectResource({ projectId, kind: "survey", resourceId: id });
    try {
      window.sessionStorage.removeItem(sessionKey);
      window.sessionStorage.removeItem(checkpointKey);
    } catch { /* The survey is already saved. Storage must not trigger another POST. */ }
    router.replace(withProjectId(surveyPath(id, "design"), projectId));
  }
  async function apply(markdown: string) {
    if (!draft || lock.current || progress === "changed") return;
    lock.current = true;
    try {
      const previous = saved.current;
      if (previous?.saved) {
        await finish(previous.id);
        return;
      }
      const parsed = parseSurveyDesignMarkdown(markdown);
      if (!parsed.ok) throw new Error(t("studioSuite.survey.fixMarkdownFirst"));
      const result = SurveyDraftInputSchema.safeParse({
        ...parsed.draft, title: draft.name, tags: draft.tags,
        template: { id: crypto.randomUUID(), title: t("survey.create.reportTitle", { name: draft.name }), sections: [] },
      });
      if (!result.success) throw new Error(t("survey.import.invalidLimits"));
      const input = result.data;
      const canonical = serializeSurveyDesignMarkdown(input);
      const created = previous ? await surveyRequest(`/surveys/${encodeURIComponent(previous.id)}`, {}, SurveyRuntimeSchema)
        : await surveyRequest("/surveys", { method: "POST", body: draft.anonymity === "identified"
          ? { draft: input, anonymity: draft.anonymity } : input }, SurveyRuntimeSchema);
      if (previous && (created.id !== previous.id || created.version !== previous.version ||
        created.publication || created.title !== draft.name || created.anonymity !== (draft.anonymity ?? "anonymous"))) {
        setProgress("changed");
        throw new Error(t("survey.import.changed"));
      }
      remember({ id: created.id, version: created.version, saved: false });
      const persisted = await surveyRequest(`/surveys/${encodeURIComponent(created.id)}/source`, { method: "PUT", body: {
        expectedVersion: previous?.version ?? created.version,
        documents: { design: canonical, publication: "# 发布设置\n", reportTemplate: serializeSurveyReportTemplateMarkdown(created.template) },
      } }, SurveyRuntimeSchema);
      remember({ id: created.id, version: persisted.version, saved: true });
      await finish(created.id);
    } finally {
      lock.current = false;
    }
  }
  return <main className="mx-auto max-w-5xl space-y-4 p-4 pb-24 sm:p-5">
    <header className="space-y-3"><Button variant="ghost" className="-ml-3 text-muted-foreground" onClick={() => router.replace(withProjectId("/studio/survey", projectId))}><ArrowLeft className="mr-2 size-4" aria-hidden/>{t("survey.import.backSurveys")}</Button><div><h1 className="text-24 font-semibold">{t("survey.import.title")}</h1><p className="mt-1 break-words text-14 text-muted-foreground">{draft.name}</p></div></header>
    <nav aria-label={t("survey.import.steps")} className="grid grid-cols-2 gap-2 text-13 sm:grid-cols-4 sm:gap-3">{steps.map(([id,label],index)=><span key={id} aria-current={index===0?"step":undefined} className={`flex items-center gap-2 ${index===0?'font-semibold':'text-muted-foreground'}`}><span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${index===0?'bg-primary text-primary-foreground':'border border-border'}`}>{index+1}</span>{t(label)}</span>)}</nav>
    <SurveyAiProposal destination={draft} progress={progress} onRestart={restart} storageUnavailable={storageFailed} locked={false} storageKey={sessionKey} onApply={apply} />
  </main>;
}
