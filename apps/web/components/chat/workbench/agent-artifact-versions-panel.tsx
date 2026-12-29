"use client";

import * as React from "react";
import { ChevronDown, FileText, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AgentArtifactPreview } from "@/components/chat/workbench/agent-artifact-preview";
import {
  useAgentArtifactVersions, type AgentArtifactVersionOptions, type AgentArtifactVersionState,
} from "@/lib/chat-workbench/use-agent-artifact-versions";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

export interface AgentArtifactVersionsPanelProps extends AgentArtifactVersionOptions {
  readonly threadId: string;
  readonly embedded?: boolean;
  readonly onCountChange?: (count: number | null) => void;
}

export function AgentArtifactVersionsPanel({ embedded, onCountChange, ...options }: AgentArtifactVersionsPanelProps) {
  const state = useAgentArtifactVersions(options);
  const latestOnCountChange = React.useRef(onCountChange);
  latestOnCountChange.current = onCountChange;
  React.useEffect(() => { latestOnCountChange.current?.(state.count); }, [state.count]);
  return <AgentArtifactVersionsView embedded={embedded} state={state} />;
}

export function AgentArtifactVersionsView({ state, embedded = false, documentPreview = false, wordExcerpt = false }: {
  documentPreview?: boolean;
  wordExcerpt?: boolean;
  state: AgentArtifactVersionState;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const inputId = React.useId();
  const { artifact, selected, artifacts, loading, loadFailed, revision, notice } = state;
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const editorOpen = !documentPreview || editingKey === state.draftKey;
  const editToggle = React.useRef<HTMLButtonElement>(null);
  const scrollBeforeEdit = React.useRef<number | null>(null);
  React.useLayoutEffect(() => {
    const toggle = editToggle.current;
    if (!toggle || scrollBeforeEdit.current === null) return;
    if (editorOpen) {
      document.getElementById(inputId)?.focus();
      return;
    }
    const panel = toggle.closest('[role="tabpanel"]');
    if (panel) panel.scrollTop = scrollBeforeEdit.current;
    scrollBeforeEdit.current = null;
  }, [inputId, editorOpen]);
  if (embedded && !loading && !loadFailed && artifacts.length === 0 && !notice) return null;

  const latest = artifact?.versions.at(-1);
  const selectors = artifact && selected && <>
    <Select
      data-testid="artifact-picker" className={documentPreview ? "min-w-0 flex-1 border-0 bg-transparent px-1 text-14 font-medium" : "w-full min-w-0"}
      aria-label={t("artifactVersions.chooseArtifact", { name: artifact.name })}
      options={artifacts.filter((item) => item.versions.length > 0).map((item) => ({ value: item.artifactId, label: item.name }))}
      value={artifact.artifactId} onValueChange={state.selectArtifact}
    />
    <div className={cn("flex min-w-0 items-center gap-2", documentPreview && "max-w-[36%]")}>
      {!documentPreview && <FileText aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="flex min-w-0 flex-1" data-testid="chat-task-workbench-artifact-versions">
        <Select
          data-testid="artifact-version-picker" className={cn("min-w-0 flex-1", documentPreview && "border-0 bg-transparent px-1 text-muted-foreground")}
          aria-label={t("artifactVersions.chooseVersion", { version: selected.version })}
          options={[...artifact.versions].reverse().map((item) => ({
            value: String(item.version),
            label: item.basedOnVersion
              ? t("artifactVersions.basedVersion", { version: item.version, base: item.basedOnVersion })
              : t("artifactVersions.version", { version: item.version }),
          }))}
          value={String(selected.version)} onValueChange={(value) => state.selectVersion(Number(value))}
        />
      </span>
    </div>
  </>;
  return <section className="min-w-0 space-y-3" aria-label={t("artifactVersions.title")} data-testid="agent-artifact-versions-panel">
    {!embedded && <div className="flex items-center justify-between gap-2">
      <h3 className="text-13 font-medium">{t("artifactVersions.title")}</h3>
      <Button variant="ghost" size="sm" aria-label={t("artifactVersions.refreshProgress")} onClick={() => {
        state.refreshList();
        state.refreshProgress();
      }}><RefreshCw aria-hidden className="h-4 w-4" /></Button>
    </div>}
    {loading && <p role="status" data-testid="loading" className="flex items-center gap-2 text-13 text-muted-foreground">
      <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />{t("artifactVersions.loading")}
    </p>}
    {loadFailed && <div role="alert" data-testid="err-artifacts" className="rounded-container border border-border p-3 text-13">
      {t("artifactVersions.loadFailed")}
      <Button variant="ghost" size="sm" onClick={state.refreshList}>{t("artifactVersions.refresh")}</Button>
    </div>}
    {!embedded && state.count === 0 && <p data-testid="empty" className="rounded-container border border-dashed border-border p-4 text-13 text-muted-foreground">
      {t("artifactVersions.empty")}
    </p>}
    {artifact && selected && <>
      {!documentPreview && selectors}
      {documentPreview && latest && latest.version > selected.version && (
        <div data-testid="chat-preview-older" className="flex flex-wrap items-center justify-between gap-1 rounded-control bg-muted px-2 py-1 text-12">
          <span>{t("chatInspector.overview.older", { version: selected.version })}</span>
          <Button variant="ghost" size="sm" data-testid="chat-preview-latest" onClick={() => state.selectVersion(latest.version)}>
            {t("chatInspector.overview.latest", { version: latest.version })}
          </Button>
        </div>
      )}
      <AgentArtifactPreview key={state.draftKey} artifact={artifact} selected={selected}
        sessionToken={state.sessionToken} toolbar={documentPreview ? selectors : null} wordExcerpt={wordExcerpt} />
      {selected.changeNote.trim() && <details key={`note:${state.draftKey}`} className="rounded-control text-12 text-muted-foreground">
        <summary className="cursor-pointer rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("artifactVersions.changeNote")}</summary>
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{selected.changeNote}</p>
      </details>}
      {state.canEdit && documentPreview && (
        <Button ref={editToggle} type="button" variant="ghost" size="sm"
          className="h-auto min-h-8 max-w-full flex-wrap whitespace-normal text-left"
          data-testid="chat-preview-edit" aria-expanded={editorOpen} aria-controls={inputId + "-editor"}
          onClick={(event) => {
            if (!editorOpen) scrollBeforeEdit.current = event.currentTarget.closest('[role="tabpanel"]')?.scrollTop ?? 0;
            setEditingKey(editorOpen ? null : state.draftKey);
          }}>
          <ChevronDown className={cn("size-4", editorOpen && "rotate-180")} aria-hidden />
          {t(editorOpen ? "chatInspector.overview.collapseEditor" : "chatInspector.overview.edit")}
          {!editorOpen && state.instruction.trim() && (
            <span className="text-11 text-muted-foreground">{t("chatInspector.overview.draft")}</span>
          )}
        </Button>
      )}
      {state.canEdit && <div id={inputId + "-editor"} hidden={!editorOpen} className="space-y-2">
        <Label htmlFor={inputId}>{t("artifactVersions.editLabel", { version: selected.version })}</Label>
        <Textarea
          id={inputId} data-testid="artifact-edit-instruction" value={state.instruction}
          onChange={(event) => state.updateInstruction(event.target.value)}
          placeholder={t("artifactVersions.editPlaceholder")} disabled={state.submitting || Boolean(revision)}
        />
        <Button variant="primary" data-testid="artifact-continue" size="sm" onClick={() => void state.submit()}
          disabled={!state.instruction.trim() || state.submitting || Boolean(revision)}
        >
          {state.submitting && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {t(state.submitting ? "artifactVersions.submitting" : "artifactVersions.generate")}
        </Button>
      </div>}
      {state.canEdit && state.submissionError && <p role="alert" className="text-13 text-destructive">{t(state.submissionError)}</p>}
    </>}
    {notice && <div className="space-y-1 rounded-container border border-border-subtle px-3 py-2" role="status">
      <p className="text-13">{t(notice.key)}</p>
      <p className="text-12 text-muted-foreground [overflow-wrap:anywhere]">
        {t("artifactVersions.revisionOf", { name: notice.revision.name, version: notice.revision.version })}
      </p>
    </div>}
    {state.progressFailed && <div role="alert" className="text-13">
      {t("artifactVersions.progressFailed")}
      <Button variant="ghost" size="sm" onClick={state.refreshProgress}>{t("artifactVersions.refreshProgress")}</Button>
    </div>}
  </section>;
}
