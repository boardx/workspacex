"use client";
import { WorkflowActionBar, WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";

import * as React from "react";
import { SurveyDraftInputSchema, SurveyRuntimeSchema, type SurveyRuntime } from "@repo/contracts/survey-runtime";
import { Input } from "@/components/ui/input";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import { tagInputLimits, surveySource } from "@repo/contracts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { surveyRequest } from "@/lib/survey/runtime-client";
import { copySurveyTemplate, useSurveyTemplates } from "./use-survey-templates";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyMessage, surveyErrorMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { CreationMethods } from "./creation-methods";
import { guardTemplateSearchEscape, SurveyTemplatePicker } from "./survey-template-picker";

const TAG_LIMITS = tagInputLimits(surveySource.SurveyTagsSchema);
const NAME_LIMIT = SurveyDraftInputSchema.shape.title.maxLength;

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
  const followTemplateName = React.useRef(false);
  const focusAdoptedName = React.useRef(false);
  const nameHint = React.useId();
  const privacyHint = React.useId();
  const blankName = !!name && !name.trim();
  React.useLayoutEffect(() => {
    if (focusAdoptedName.current) {
      focusAdoptedName.current = false;
      nameField.current?.focus();
      nameField.current?.select();
    }
  }, [name]);
  function clearLinkedName() {
    if (!followTemplateName.current) return;
    followTemplateName.current = false;
    setName("");
  }
  const [tags,setTags]=React.useState<readonly string[]>([]);
  const [pendingTag,setPendingTag]=React.useState("");
  const [mode,setMode]=React.useState<"blank"|"ai"|"template">("blank");
  const picker = useSurveyTemplates(open && mode === "template");
  const { source } = picker;
  const [error,setError]=React.useState<SurveyDisplayMessage | null>(null);
  const [busy,setBusy]=React.useState(false);
  const nameField = React.useRef<HTMLInputElement>(null);
  const templateSelect = React.useRef<HTMLSelectElement>(null);
  const templateErrorId = React.useId();
  const templateInvalid = !!error && "key" in error && error.key === "survey.create.templateRequired";
  const lock=React.useRef(false);
  const navigated=React.useRef(false);
  React.useEffect(()=>{if(open){navigated.current=false;followTemplateName.current=false;setAnonymous(true);setName("");setTags([]);setPendingTag("");setMode("blank");setError(null);}},[open]);
  const waitingForSelection = mode === "template" && picker.loading && !source;
  function allTags(){return [...commitDraft(tags,pendingTag,TAG_LIMITS)];}
  async function create(event:React.FormEvent){
    event.preventDefault();if(lock.current||waitingForSelection||!name.trim())return;setError(null);
    if(mode==="template" && (!source || !source.questions.length)){setError({key:"survey.create.templateRequired"});templateSelect.current?.focus();return;}
    const parsed=SurveyDraftInputSchema.safeParse({title:name,tags:allTags(),
      ...(mode==="template" && source ? copySurveyTemplate(source) : {
        questions: [], template: {id:crypto.randomUUID(),title:t("survey.create.reportTitle",{name:name.trim()}),sections:[]},
      }),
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
  return <Dialog open={open} onOpenChange={value=>{if(!lock.current)onOpenChange(value);}}><DialogContent className="max-h-[94dvh] max-w-5xl gap-3 p-0"
    onEscapeKeyDown={guardTemplateSearchEscape}
    onOpenAutoFocus={event => { event.preventDefault(); nameField.current?.focus({ preventScroll: true }); }} onCloseAutoFocus={event=>{if(onReturnFocus&&!navigated.current){event.preventDefault();onReturnFocus();}}}>
    <DialogTitle className="px-4 pt-4 sm:px-6 sm:pt-6">{t("survey.create.title")}</DialogTitle><DialogDescription className="sr-only">{t("survey.create.description")}</DialogDescription>
    <form className="flex min-h-0 flex-col" onSubmit={event=>void create(event)}>
      <div className="survey-scrollbar min-h-0 space-y-4 overflow-y-auto px-4 pb-4 pt-1 sm:px-6">
        <CreationMethods mode={mode} busy={busy} onSelect={value => {
          if (value !== "template") clearLinkedName();
          setMode(value);
          setError(null);
        }} />
      <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2 sm:gap-5">
      <label className="block min-w-0 space-y-2 text-13 font-medium">
        <span className="flex flex-wrap justify-between gap-1">
          <span>{t("survey.create.name")} <span aria-hidden="true" className="text-destructive">*</span></span>
          <span id={nameHint} aria-live="polite" className={blankName || name.length === NAME_LIMIT ? "text-12 text-warning" : "text-12 tabular-nums text-muted-foreground"}>
            {blankName ? (locale === "en" ? "Enter a name, not just spaces." : "名称不能只含空格") :
              NAME_LIMIT && <>{name.length === NAME_LIMIT && (locale === "en" ? "Limit reached · " : "已达上限 · ")}{name.length}/{NAME_LIMIT}</>}
          </span>
        </span>
        <Input ref={nameField} placeholder={locale === "en" ? "e.g. Quarterly team survey" : "例如，季度团队体验调研"} aria-label={t("survey.create.name")} disabled={busy}
          aria-required="true" aria-invalid={blankName || undefined} aria-describedby={nameHint}
          maxLength={NAME_LIMIT ?? undefined} value={name}
          onChange={event => { followTemplateName.current = false; setName(event.target.value); }} />
      </label>
      <TagField value={tags} onChange={setTags} draft={pendingTag} onDraftChange={setPendingTag} knownTags={knownTags} disabled={busy} {...TAG_LIMITS} testIdPrefix="survey-create-tag" label={t("survey.create.tags")} />
      </div>
      {mode === "template" && (
        <SurveyTemplatePicker
          {...picker} selectRef={templateSelect} busy={busy} errorId={templateInvalid ? templateErrorId : undefined}
          adoptName={source && !name.trim() ? () => {
            followTemplateName.current = true;
            focusAdoptedName.current = true;
            setName(source.title);
          } : undefined}
          onSelect={id => {
            if (!id) clearLinkedName();
            if (id && followTemplateName.current) {
              const next = [...picker.builtins, ...picker.templates].find(entry => entry.id === id);
              if (next) setName(next.title);
            }
            picker.onSelect(id);
            if (templateInvalid) setError(null);
          }}
        />
      )}
      <div className={`rounded-card border px-4 pb-3 pt-1 ${anonymous ? "border-border bg-muted/30" : "border-warning/40 bg-warning-tint text-warning-tint-foreground"}`}>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-13 font-medium">
          <input type="checkbox" className="size-4 cursor-pointer accent-primary" aria-describedby={privacyHint} disabled={busy} checked={anonymous} onChange={event => setAnonymous(event.target.checked)} />
          {t("survey.workspace.anonymous")}
        </label>
        <p id={privacyHint} aria-live="polite" className={`pl-6 text-12 leading-relaxed ${anonymous ? "text-muted-foreground" : ""}`}>
          {t(anonymous ? "survey.workspace.anonymousHint" : "survey.workspace.collectPrivacy")}
        </p>
      </div>
      </div>
      {error && <p id={templateErrorId} role="alert" className="max-h-24 shrink-0 overflow-y-auto break-words px-4 py-2 text-13 text-destructive sm:px-6">{displaySurveyMessage(error,t,locale)}</p>}
      <WorkflowActionBar className="shrink-0 border-t border-border px-4 py-3 sm:px-6">
        <span aria-live="polite" className="mr-auto min-w-0 basis-full text-12 sm:flex-1 text-muted-foreground">
          {mode === "ai" ? (locale === "en" ? "Review the AI proposal before creating a draft." : "先与 AI 迭代，采用后创建草稿") :
            mode === "template" ? (locale === "en" ? "Next creates an editable copy." : "下一步将复制模板为草稿") :
              (locale === "en" ? "Next creates a blank draft." : "下一步将创建空白草稿")}
        </span>
        <WorkflowActionButton type="button" variant="outline" disabled={busy} onClick={()=>onOpenChange(false)}>{t("common.cancel")}</WorkflowActionButton>
        <WorkflowActionButton type="submit" variant="primary" disabled={busy||!name.trim()||waitingForSelection}>{t(busy?"survey.create.creating":"survey.create.next")}</WorkflowActionButton>
      </WorkflowActionBar>
    </form>
  </DialogContent></Dialog>;
}
