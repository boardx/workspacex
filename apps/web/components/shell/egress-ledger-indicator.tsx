"use client";

/**
 * Zero-egress ledger indicator displayed in the Local Edition status bar (backlog E4).
 */
import * as React from "react";
import { ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { egressLedgerState, type EgressLedgerState } from "@repo/contracts/deployment";
import { getEgressLedger, type GetEgressLedgerOut } from "@/lib/live-identity";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";

export const EGRESS_LEDGER_POLL_MS = 15_000;

const TONE: Record<EgressLedgerState, string> = {
  zero: "text-success",
  "on-request": "",
  blocked: "text-warning",
  unexpected: "text-destructive",
};

const VERDICT_MESSAGE_KEYS: Record<EgressLedgerState, MessageKey> = {
  zero: "shell.egress.verdict.zero",
  "on-request": "shell.egress.verdict.on-request",
  blocked: "shell.egress.verdict.blocked",
  unexpected: "shell.egress.verdict.unexpected",
};

const KIND_MESSAGE_KEYS: Record<GetEgressLedgerOut["recent"][number]["kind"], MessageKey> = {
  onRequest: "shell.egress.kind.onRequest",
  refused: "shell.egress.kind.refused",
  export: "shell.egress.kind.export",
  unexpected: "shell.egress.kind.unexpected",
};

type Loaded = { status: "loading" } | { status: "error" } | { status: "ok"; ledger: GetEgressLedgerOut };

export function EgressLedgerIndicator({
  load = getEgressLedger,
  pollMs = EGRESS_LEDGER_POLL_MS,
  compact = false,
}: {
  load?: () => Promise<GetEgressLedgerOut>;
  pollMs?: number;
  compact?: boolean;
}): React.ReactElement {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<Loaded>({ status: "loading" });
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const read = () => {
      load().then(
        (ledger) => {
          if (!cancelled) setState({ status: "ok", ledger });
        },
        () => {
          if (!cancelled) setState({ status: "error" });
        },
      );
    };
    read();
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      read();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") read();
    };
    const timer = setInterval(tick, pollMs);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load, pollMs]);

  if (state.status !== "ok") {
    return (
      <span data-testid="egress-ledger" data-state={state.status} className="flex items-center gap-1 text-11 text-muted-foreground">
        <ShieldQuestion aria-hidden className="h-3 w-3 shrink-0" />
        {state.status === "loading"
          ? t(compact ? "shell.egress.compactLoading" : "shell.egress.loading")
          : t(compact ? "shell.egress.compactError" : "shell.egress.error")}
      </span>
    );
  }

  const { counts, recent } = state.ledger;
  const verdict = egressLedgerState(counts);
  const Icon = verdict === "zero" || verdict === "on-request" ? ShieldCheck : ShieldAlert;
  const total = counts.onRequest + counts.refused + counts.export + counts.unexpected;
  const verdictLabel =
    compact && verdict === "zero"
      ? t("shell.egress.compactZero")
      : t(VERDICT_MESSAGE_KEYS[verdict]);
  return (
    <span className="relative flex items-center">
      <button
        type="button"
        data-testid="egress-ledger"
        data-state={verdict}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex items-center gap-1 rounded-control px-1.5 py-0.5 text-11 font-medium transition-colors hover:bg-muted",
          TONE[verdict],
        )}
      >
        <Icon aria-hidden className="h-3 w-3 shrink-0" />
        <span data-testid="egress-ledger-label">{verdictLabel}</span>
        {!compact && verdict !== "zero" && (
          <span data-testid="egress-ledger-counts" className="text-muted-foreground">
            {t("shell.egress.countsSummary", {
              onRequest: counts.onRequest,
              refused: counts.refused,
              exportCount: counts.export,
              unexpected: counts.unexpected,
            })}
          </span>
        )}
      </button>
      {open && (
        <span
          data-testid="egress-ledger-detail"
          className="absolute left-0 top-full z-20 mt-1 flex w-72 flex-col gap-0.5 rounded-control border border-border bg-popover p-2 text-11 text-popover-foreground shadow-md"
        >
          <span className="opacity-80">
            {t("shell.egress.detailHeader", {
              since: new Date(state.ledger.since).toLocaleString(locale),
              total,
            })}
          </span>
          {recent.length === 0 ? (
            <span data-testid="egress-ledger-empty">{t("shell.egress.empty")}</span>
          ) : (
            <ul data-testid="egress-ledger-recent">
              {recent
                .slice()
                .reverse()
                .map((r, i) => (
                  <li key={`${r.at}-${i}`} className="flex gap-1 py-0.5">
                    <span className="font-medium">{t(KIND_MESSAGE_KEYS[r.kind])}</span>
                    <span className="truncate">{r.target}</span>
                  </li>
                ))}
            </ul>
          )}
        </span>
      )}
    </span>
  );
}
