"use client";
import * as React from "react";
import { activeSurveyBatchId, SurveyRuntimeSchema, type SurveyRuntime } from "@repo/contracts/survey-runtime";
import { useI18n } from "@/lib/i18n/provider";
import { activeResponseToken } from "@/lib/survey/library-rows";
import { surveyRequest } from "@/lib/survey/runtime-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuItem } from "@/components/ui/menu";

type CopyState =
  | { type: "checking" | "failed" }
  | { type: "copied"; kind: "link" | "id" }
  | { type: "manual"; kind: "link" | "id"; item: SurveyRuntime; value: string };

/** Authorize against current data before putting an invitation on the clipboard.
 *  Never substitute a later campaign's URL for the link the author selected. */
export function useLibraryShare(item: SurveyRuntime, enabled: boolean) {
  const { t } = useI18n();
  const token = enabled ? activeResponseToken(item) : null;
  const [state, setState] = React.useState<CopyState | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const manual = React.useRef<HTMLInputElement>(null);
  const generation = React.useRef<symbol | null>(null);
  React.useEffect(() => {
    setState(null);
    return () => { generation.current = null; };
  }, [token, item, enabled]);
  React.useEffect(() => {
    if (state?.type === "manual") {
      manual.current?.focus();
      manual.current?.select();
    }
    if (state?.type !== "copied") return;
    const timer = window.setTimeout(() => setState(null), 3000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const dismiss = () => {
    generation.current = null;
    setState(null);
    trigger.current?.focus();
  };
  const copy = async (kind: "id" | "link") => {
    if (!enabled || state?.type === "checking") return;
    const current = Symbol();
    generation.current = current;
    let value = item.id;
    if (kind === "link") {
      if (!token) return;
      setState({ type: "checking" });
      try {
        const fresh = await surveyRequest(`/surveys/${encodeURIComponent(item.id)}`, {}, SurveyRuntimeSchema);
        if (generation.current !== current) return;
        if (fresh.id !== item.id || activeSurveyBatchId(fresh) !== activeSurveyBatchId(item) || activeResponseToken(fresh) !== token) {
          setState({ type: "failed" });
          return;
        }
        value = `${window.location.origin}/surveys/${encodeURIComponent(token)}`;
      } catch {
        if (current === generation.current) setState({ type: "failed" });
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(value);
      if (current === generation.current) setState({ type: "copied", kind });
    } catch {
      if (current === generation.current) setState({ type: "manual", kind, item, value });
    }
  };
  const checking = state?.type === "checking";
  return {
    trigger,
    action: enabled && <>
      {token && <MenuItem disabled={checking} onSelect={() => void copy("link")}>{t("survey.library.copyLink")}</MenuItem>}
      <MenuItem disabled={checking} onSelect={() => void copy("id")}>{t("survey.library.copyId")}</MenuItem>
    </>,
    notice: enabled && state && (token || ("kind" in state && state.kind === "id")) && (
      <div className="flex w-full min-w-0 flex-wrap items-center gap-1 text-12" onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); dismiss(); }
      }}>
        <span role={state.type === "failed" ? "alert" : "status"}>
          {state.type === "checking" && t("survey.library.checkingLink")}
          {state.type === "failed" && t("survey.library.copyFailed")}
          {state.type === "copied" && t(state.kind === "id" ? "survey.library.idCopied" : "survey.workspace.linkCopied")}
          {state.type === "manual" && t(state.kind === "id" ? "survey.library.idManual" : "survey.workspace.manualCopy")}
        </span>
        {state.type === "failed" && <Button size="sm" variant="outline" onClick={() => {
          trigger.current?.focus();
          void copy("link");
        }}>{t("survey.library.retryCopy")}</Button>}
        {state.type === "manual" && state.item === item && (
          <Input ref={manual} aria-label={t(state.kind === "id" ? "survey.library.scope.id" : "survey.workspace.responseLink")}
            readOnly value={state.value} onFocus={event => event.target.select()} />
        )}
        {(state.type === "manual" || state.type === "failed") && (
          <Button size="sm" variant="ghost" aria-label={t("survey.library.closeCopy")} onClick={dismiss}>{t("common.close")}</Button>
        )}
      </div>
    ),
  };
}
