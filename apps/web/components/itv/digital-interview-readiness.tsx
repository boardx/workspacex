"use client";
import { interviewQualityText } from "@/lib/interview-quality-text";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { Button } from "@/components/ui/button";
import type { DigitalInterviewQualityProjection } from "@/lib/interview-api";

export function DigitalInterviewReadiness({ quality, pending, onDecide }:
  { readonly quality: DigitalInterviewQualityProjection; readonly pending?: boolean;
    readonly onDecide: (status: "ready" | "warning_accepted", rationale: string | null) => void }) {
 const { t, locale } = useI18n();
  const status = quality.readiness?.status ?? "blocking";
  const issues = quality.readiness?.issues ?? [];
  const assessment = JSON.stringify([status, issues.map(issue => JSON.stringify([issue.code, issue.severity, issue.message, issue.objectId])).sort()]);
  const [draft, setDraft] = React.useState({ assessment, text: "" });
  const rationale = draft.assessment === assessment ? draft.text : "";
  return <section data-testid="itv-readiness" className="mt-5 rounded-xl border border-border p-4"><h3 className="font-semibold">{t("itv.readiness.title")}</h3>
    {issues.length > 0 && <ul className="mt-3 space-y-1 text-sm">{issues.map((issue, index) => <li className={issue.severity === "blocking" ? "text-destructive" : "text-warning"} key={`${issue.code}-${index}`}>{interviewQualityText(issue, locale)}</li>)}</ul>}
    {status === "warning" && <label className="mt-3 grid gap-2 text-sm">{t("itv.readiness.reason")}<textarea value={rationale} onChange={(e) => setDraft({ assessment, text: e.target.value })} rows={3} className="rounded-lg border border-input bg-background px-3 py-2" /></label>}
    <Button data-testid="itv-start-ready" className="mt-4" variant="primary" disabled={pending || status === "blocking" || status === "warning" && (rationale.trim().length < 10 || rationale.trim().length > 300)} onClick={() => onDecide(status === "ready" ? "ready" : "warning_accepted", status === "ready" ? null : rationale.trim())}>{t("itv.readiness.confirm")}</Button>
  </section>;
}
