"use client";
import * as React from "react";
import { activeSurveyBatchId, SurveyRuntimeSchema, type SurveyRuntime } from "@repo/contracts/survey-runtime";
import { useI18n } from "@/lib/i18n/provider";
import { activeResponseToken } from "@/lib/survey/library-rows";
import { surveyRequest } from "@/lib/survey/runtime-client";
import { Input } from "@/components/ui/input";
import { MenuItem } from "@/components/ui/menu";

/** Authorize against current data before putting an invitation on the clipboard.
 *  Never substitute a later campaign's URL for the link the author selected. */
export function useLibraryShare(item: SurveyRuntime, enabled: boolean) {
  const { t } = useI18n();
  const token = enabled ? activeResponseToken(item) : null;
  const [state, setState] = React.useState<"idle" | "checking" | "copied" | "failed" | "manual">("idle");
  const [fallback, setFallback] = React.useState<{ item: SurveyRuntime; link: string } | null>(null);
  const manual = React.useRef<HTMLInputElement>(null);
  const generation = React.useRef<symbol | null>(null);
  React.useEffect(() => {
    setState("idle");
    setFallback(null);
    return () => { generation.current = null; };
  }, [token, item]);
  React.useEffect(() => {
    if (state === "manual") {
      manual.current?.focus();
      manual.current?.select();
    }
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    if (!token || state === "checking") return;
    const current = Symbol();
    generation.current = current;
    setState("checking");
    let link: string;
    try {
      const fresh = await surveyRequest(`/surveys/${encodeURIComponent(item.id)}`, {}, SurveyRuntimeSchema);
      if (generation.current !== current) return;
      if (fresh.id !== item.id || activeSurveyBatchId(fresh) !== activeSurveyBatchId(item) || activeResponseToken(fresh) !== token) {
        setState("failed");
        return;
      }
      link = `${window.location.origin}/surveys/${encodeURIComponent(token)}`;
    } catch {
      if (current === generation.current) setState("failed");
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      if (current === generation.current) setState("copied");
    } catch {
      if (current === generation.current) {
        setFallback({ item, link });
        setState("manual");
      }
    }
  };
  return {
    action: token && <MenuItem disabled={state === "checking"} onSelect={() => void copy()}>{t("survey.library.copyLink")}</MenuItem>,
    notice: token && state !== "idle" && (
      <div className="w-full text-12" role={state === "failed" ? "alert" : "status"}>
        {t(state === "checking" ? "survey.library.checkingLink" : state === "failed" ? "survey.library.copyFailed"
          : state === "copied" ? "survey.workspace.linkCopied" : "survey.workspace.manualCopy")}
        {state === "manual" && fallback?.item === item && (
          <Input ref={manual} aria-label={t("survey.workspace.responseLink")} readOnly value={fallback.link} onFocus={event => event.target.select()} />
        )}
      </div>
    ),
  };
}
