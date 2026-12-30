"use client";

/**
 * 组织切换的三段体感：走之前知道代价 → 走的路上有反应 → 落地知道到了哪。
 */
import * as React from "react";
import { describeRunsLeftBehind } from "@/lib/org-switch";
import { useI18n } from "@/lib/i18n/provider";
import { WorkspaceXButterflyLoader } from "@/components/shell/workspacex-butterfly-loader";

export interface PendingOrgSwitch {
  readonly orgId: string;
  readonly toLabel: string;
  readonly fromLabel: string;
  readonly runsInFlight: number;
}

export function shouldConfirmOrgSwitch(runsInFlight: number): boolean {
  return runsInFlight > 0;
}

function useLocalizedRunsNote(runsInFlight: number, fromLabel: string): string | null {
  const { locale, t } = useI18n();
  if (runsInFlight <= 0) return null;
  if (locale !== "en") {
    return describeRunsLeftBehind(runsInFlight, fromLabel);
  }
  return fromLabel === ""
    ? t("shell.orgSwitch.runsNoteUnnamed", { count: runsInFlight })
    : t("shell.orgSwitch.runsNoteNamed", { count: runsInFlight, from: fromLabel });
}

export function OrgSwitchConfirm({
  pending,
  onConfirm,
  onCancel,
}: {
  pending: PendingOrgSwitch;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const note = useLocalizedRunsNote(pending.runsInFlight, pending.fromLabel);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="org-switch-confirm-title"
      data-testid="org-switch-confirm"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-5 text-card-foreground shadow-lg">
        <h2 id="org-switch-confirm-title" className="text-16 font-semibold">
          {t("shell.orgSwitch.confirmTitle", { name: pending.toLabel })}
        </h2>
        {note !== null && (
          <p data-testid="org-switch-runs-note" className="mt-2 text-13 leading-relaxed text-muted-foreground">
            {note}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            data-testid="org-switch-cancel"
            onClick={onCancel}
            className="rounded-md border border-border px-3 py-1.5 text-13 transition-colors hover:bg-muted"
          >
            {t("shell.orgSwitch.stayHere")}
          </button>
          <button
            type="button"
            data-testid="org-switch-confirm-go"
            onClick={onConfirm}
            className="rounded-md bg-primary px-3 py-1.5 text-13 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("shell.orgSwitch.switchGo")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function OrgSwitchProgress({ toLabel }: { toLabel: string }) {
  const { t } = useI18n();
  return (
    <div
      data-testid="org-switch-progress"
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background/85 p-6 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-xs flex-col items-center gap-3.5 rounded-container border border-border-subtle/80 bg-card/90 px-8 py-9 shadow-sm backdrop-blur-md">
        <WorkspaceXButterflyLoader variant="loading" size="lg" />
        <p className="text-center text-14 font-medium tracking-tight text-card-foreground">
          {t("shell.orgSwitch.switching", { name: toLabel })}
        </p>
      </div>
    </div>
  );
}

export function OrgSwitchFailed({
  toLabel,
  onRetry,
  onDismiss,
}: {
  toLabel: string;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="org-switch-failed"
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 rounded-card border border-destructive bg-card p-3 text-card-foreground shadow-lg animate-wsx-card-enter motion-reduce:animate-none"
    >
      <p className="text-13 font-medium">{t("shell.orgSwitch.failedTitle", { name: toLabel })}</p>
      <p className="mt-1 text-12 leading-relaxed text-muted-foreground">
        {t("shell.orgSwitch.failedDesc")}
      </p>
      <div className="mt-2.5 flex justify-end gap-2">
        <button
          type="button"
          data-testid="org-switch-failed-dismiss"
          onClick={onDismiss}
          className="rounded-md border border-border px-2.5 py-1 text-12 transition-colors hover:bg-muted"
        >
          {t("shell.orgSwitch.gotIt")}
        </button>
        <button
          type="button"
          data-testid="org-switch-retry"
          onClick={onRetry}
          className="rounded-md bg-primary px-2.5 py-1 text-12 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          {t("shell.orgSwitch.retry")}
        </button>
      </div>
    </div>
  );
}

export function OrgSwitchLanded({
  toLabel,
  runsLeftBehind,
  fromLabel,
  onDismiss,
}: {
  toLabel: string;
  runsLeftBehind: number;
  fromLabel: string;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  React.useEffect(() => {
    const timer = window.setTimeout(onDismiss, 6000);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);
  const note = useLocalizedRunsNote(runsLeftBehind, fromLabel);
  return (
    <div
      data-testid="org-switch-landed"
      role="status"
      aria-live="polite"
      className="pointer-events-auto fixed bottom-4 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 rounded-card border border-border bg-card p-3 text-card-foreground shadow-lg animate-wsx-card-enter motion-reduce:animate-none"
    >
      <p className="text-13 font-medium">{t("shell.orgSwitch.landedTitle", { name: toLabel })}</p>
      {note !== null && (
        <p data-testid="org-switch-landed-note" className="mt-1 text-12 leading-relaxed text-muted-foreground">
          {note}
        </p>
      )}
      <button
        type="button"
        aria-label={t("shell.orgSwitch.dismissAria")}
        data-testid="org-switch-landed-dismiss"
        onClick={onDismiss}
        className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
      >
        ×
      </button>
    </div>
  );
}
