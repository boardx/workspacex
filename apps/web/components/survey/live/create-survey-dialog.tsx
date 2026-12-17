"use client";
import { WorkflowActionBar, WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";

import * as React from "react";
import { SurveyDraftInputSchema, SurveyRuntimeSchema, type SurveyRuntime } from "@repo/contracts/survey-runtime";
import { SurveyLibraryTemplateSchema, type SurveyLibraryTemplate } from "@repo/contracts/survey-template-library";
import { Input } from "@/components/ui/input";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import { tagInputLimits, surveySource } from "@repo/contracts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { surveyRequest, unwrapSurveyCollectionPayload } from "@/lib/survey/runtime-client";
import { getBuiltinSurveyTemplates } from "@/lib/survey/builtin-templates";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyMessage, surveyErrorMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { SurveyTemplatePicker } from "./survey-template-picker";
import { isSurveyPageElement } from "@repo/contracts/survey-question-types";

const TAG_LIMITS = tagInputLimits(surveySource.SurveyTagsSchema);

export function CreateSurveyDialog({open,onOpenChange,onCreated,knownTags,onReturnFocus,onProjectCreated}: {
  /** Existing tag vocabulary used for input suggestions. */
  knownTags?:ReadonlyMap<string,number>;
  onReturnFocus?:()=>void;
  onProjectCreated?: (created: SurveyRuntime) => void;
  open:boolean;onOpenChange:(open:boolean)=>void;onCreated:(id:string|null,mode:"blank"|"ai"|"template",draft?:SurveyCreationDraft)=>void;
}) {
  const { t, locale } = useI18n();
  const [anonymous, setAnonymous] = React.useState(true);
  const [name,setName]=React.useState("");
  const [tags,setTags]=React.useState<readonly string[]>([]);
  const [pendingTag,setPendingTag]=React.useState("");
  const [mode,setMode]=React.useState<"blank"|"ai"|"template">("blank");
  const [selected,setSelected]=React.useState("");
  const [templates,setTemplates]=React.useState<SurveyLibraryTemplate[]>([]);
  const [error,setError]=React.useState<SurveyDisplayMessage | null>(null);
  const [loading,setLoading]=React.useState(false);
  const [loadFailed,setLoadFailed]=React.useState(false);
  const [loadAttempt,setLoadAttempt]=React.useState(0);
  const [busy,setBusy]=React.useState(false);
  const templateSelect = React.useRef<HTMLSelectElement>(null);
  const templateErrorId = React.useId();
  const templateInvalid = !!error && "key" in error && error.key === "survey.create.templateRequired";
  const lock=React.useRef(false);
  const navigated=React.useRef(false);
  const builtins=React.useMemo(()=>getBuiltinSurveyTemplates("question"),[]);
  React.useEffect(()=>{if(open){navigated.current=false;setAnonymous(true);setName("");setTags([]);setPendingTag("");setMode("blank");setSelected("");setError(null);}},[open]);
  React.useEffect(()=>{
    if(!open || mode!=="template"){setLoading(false);return;}
    let active=true;setTemplates([]);setLoading(true);setLoadFailed(false);setError(null);
    void surveyRequest("/surveys/templates?kind=question").then(value=>{
      const unwrapped=unwrapSurveyCollectionPayload(value);
      if (!unwrapped) {
        if (active) { setLoadFailed(true); setError({key:"survey.create.invalidTemplateData"}); }
        return;
      }
      const parsed=SurveyLibraryTemplateSchema.array().safeParse(unwrapped);
      const rows=parsed.success
        ? parsed.data
        : unwrapped
            .map(entry=>SurveyLibraryTemplateSchema.safeParse(entry))
            .filter((res): res is { success: true; data: SurveyLibraryTemplate } => res.success)
            .map(res=>res.data);
      if(parsed.success && rows.some(row=>row.kind!=="question")){if(active){setLoadFailed(true);setError({key:"survey.create.invalidTemplateData"});}return;}
      if(!parsed.success && rows.length===0){if(active){setLoadFailed(true);setError({key:"survey.create.invalidTemplateData"});}return;}
      if(active)setTemplates(rows.filter(row=>row.kind==="question" && row.questions.some(question => !isSurveyPageElement(question))));
    }).catch(e=>{if(active){setLoadFailed(true);setError(surveyErrorMessage(e,"survey.create.loadTemplatesFailed"));}}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[open,mode,loadAttempt]);
  const source = [...builtins, ...templates].find(row => row.id === selected);
  const waitingForSelection=loading&&!builtins.some(template=>template.id===selected);
  function allTags(){return [...commitDraft(tags,pendingTag,TAG_LIMITS)];}
  async function create(event:React.FormEvent){
    event.preventDefault();if(lock.current||waitingForSelection)return;setError(null);
    if(mode==="template" && (!source || !source.questions.length)){setError({key:"survey.create.templateRequired"});templateSelect.current?.focus();return;}
    const parsed=SurveyDraftInputSchema.safeParse({title:name,tags:allTags(),
      questions:mode==="template" && source ? structuredClone(source.questions).map(question=>({...question,provenance:{source:"template",sourceId:source.id}})) : [],
      template:mode==="template" && source ? structuredClone(source.template) : {id:crypto.randomUUID(),title:t("survey.create.reportTitle",{name:name.trim()}),sections:[]},
    });
    if(!parsed.success){setError({key:"survey.create.invalidFields"});return;}
    if(mode==="ai"){
      navigated.current=true;
      onOpenChange(false);
      onCreated(null,"ai",{name:parsed.data.title,tags:parsed.data.tags??[], ...(!anonymous ? { anonymity: "identified" } : {})});
      return;
    }
    lock.current=true;setBusy(true);
    try {
      const created = await surveyRequest("/surveys", {
        method: "POST",
        body: anonymous ? parsed.data : { draft: parsed.data, anonymity: "identified" },
      }, SurveyRuntimeSchema);
      navigated.current = true;
      onOpenChange(false);
      if (onProjectCreated) onProjectCreated(created);
      else onCreated(created.id, mode);
    }
    catch(e){setError(surveyErrorMessage(e,"survey.create.failed"));}
    finally{lock.current=false;setBusy(false);}
  }
  return <Dialog open={open} onOpenChange={value=>{if(!lock.current)onOpenChange(value);}}><DialogContent className="max-w-2xl overflow-y-auto" onCloseAutoFocus={event=>{if(onReturnFocus&&!navigated.current){event.preventDefault();onReturnFocus();}}}>
    <DialogTitle>{t("survey.create.title")}</DialogTitle><DialogDescription className="sr-only">{t("survey.create.description")}</DialogDescription>
    <form className="space-y-5" onSubmit={event=>void create(event)}>
      <label className="block space-y-2 text-13">{t("survey.create.name")}<Input aria-label={t("survey.create.name")} disabled={busy} maxLength={SurveyDraftInputSchema.shape.title.maxLength ?? undefined} value={name} onChange={event=>setName(event.target.value)} autoFocus /></label>
      <TagField value={tags} onChange={setTags} draft={pendingTag} onDraftChange={setPendingTag} knownTags={knownTags} disabled={busy} {...TAG_LIMITS} testIdPrefix="survey-create-tag" label={t("survey.create.tags")} />
      <fieldset disabled={busy} className="space-y-3"><legend className="mb-2 text-13 font-medium">{t("survey.create.chooseMode")}</legend><div className="grid gap-3 sm:grid-cols-3">
        {([ ["blank","survey.create.blank","survey.create.blankHint"],["ai","survey.create.ai","survey.create.aiHint"],["template","survey.create.template","survey.create.templateHint"] ] as const).map(([value,title,description])=><label key={value} className={`rounded-lg border p-4 ${mode===value?"border-primary bg-accent":"border-border"}`}><input type="radio" name="survey-create-mode" value={value} checked={mode===value} onChange={()=>{setMode(value);setLoading(value==="template");setError(null);}} /><span className="ml-2 font-medium">{t(title)}</span><p className="mt-2 text-12 text-muted-foreground">{t(description)}</p></label>)}
      </div></fieldset>
      {mode === "template" && (
        <SurveyTemplatePicker
          builtins={builtins} templates={templates} source={source} selectRef={templateSelect}
          loading={loading} busy={busy} errorId={templateInvalid ? templateErrorId : undefined}
          adoptName={source && !name.trim() ? () => setName(source.title) : undefined}
          onSelect={id => {
            setSelected(id);
            if (templateInvalid) setError(null);
          }}
        />
      )}
      <div className="rounded-lg border border-border bg-muted/30 p-4">
        <label className="flex cursor-pointer items-center gap-2 text-13 font-medium">
          <input type="checkbox" aria-describedby="survey-privacy-hint" disabled={busy} checked={anonymous} onChange={event => setAnonymous(event.target.checked)} />
          {t("survey.workspace.anonymous")}
        </label>
        <p id="survey-privacy-hint" className="mt-1.5 text-12 leading-relaxed text-muted-foreground">
          {t(anonymous ? "survey.workspace.anonymousHint" : "survey.workspace.collectPrivacy")}
        </p>
      </div>
      {error&&<p id={templateErrorId} role="alert" className="text-13 text-destructive">{displaySurveyMessage(error,t,locale)}</p>}
      {mode==="template" && loadFailed && <WorkflowActionButton type="button" variant="outline" onClick={()=>setLoadAttempt(value=>value+1)}>{t("survey.templates.retry")}</WorkflowActionButton>}
      <WorkflowActionBar><WorkflowActionButton type="button" variant="outline" disabled={busy} onClick={()=>onOpenChange(false)}>{t("common.cancel")}</WorkflowActionButton><WorkflowActionButton type="submit" variant="primary" disabled={busy||!name.trim()||waitingForSelection}>{t(busy?"survey.create.creating":"survey.create.next")}</WorkflowActionButton></WorkflowActionBar>
    </form>
  </DialogContent></Dialog>;
}
