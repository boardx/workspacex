"use client";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as React from "react";
import { Activity, ChartColumn, Loader2, Radio, ShieldCheck, Siren } from "lucide-react";
import { PlatformConfirmation, PlatformLink } from "./platform-controls";
import { Badge } from "@/components/ui/badge";
import { instanceTelemetry } from "@repo/contracts";
import { AdminScreen } from "./admin-screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useOperatorPanel } from "./use-operator-panel";
import { Toggle } from "@/components/ui/toggle";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import {
  getLastTelemetryReport, getTelemetrySettings, updateTelemetryConsent,
} from "@/lib/instance-telemetry";
import type { UiState } from "@/lib/ui-state";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";

/**
 * D9 —— 实例管理员的「上报设置」页（`docs/proposals/PROP-OPS-INSTANCE-TELEMETRY-001.md`「UI」一节）。
 *
 * - 四个**独立**开关，没有「全开/全关」；每个开关旁原样展示契约 `TELEMETRY_CONSENT_COPY`
 *   的 `label` 与 `ifOff`——文案只在契约里一份，这里不抄。
 * - 上报总状态（`enabled` / `endpoint_unset` / `kill_switch`）如实说：没配地址或总开关关着时，
 *   同意项开着也不会发。
 * - 「看见传了什么」：最近一次上报尝试的原样报告体（格式化 JSON）、结果、以及因为没数据而缺席的分节。
 * - 同意变更在下一个上报周期生效，周期取契约 `TELEMETRY_REPORT_INTERVAL_SECONDS`。
 */
const T = instanceTelemetry;
type ConsentItem = instanceTelemetry.TelemetryConsentItemValue;
type ReporterState = instanceTelemetry.TelemetryReporterStateValue;
type Outcome = instanceTelemetry.TelemetryAttemptOutcomeValue;
type TelemetryErrorCode =
  | (typeof T.operations.getTelemetrySettings.err)[number]
  | (typeof T.operations.updateTelemetryConsent.err)[number]
  | (typeof T.operations.getLastTelemetryReport.err)[number];

/** 契约错误码 → 人话（闭集，契约新增码漏配编译不过）。 */
const ERROR_TEXT = {
  NOT_PLATFORM_SUPERUSER: "telemetry.permission",
  VALIDATION_FAILED: "telemetry.validation",
} as const satisfies Record<TelemetryErrorCode, MessageKey>;
type Failure = { kind: "message"; key: MessageKey } | { kind: "http"; status: number };
function failureCause(err: unknown): Failure {
  if (err instanceof ApiError) {
    const code = err.reasonCode;
    if (code !== null && Object.hasOwn(ERROR_TEXT, code)) return { kind: "message", key: ERROR_TEXT[code as TelemetryErrorCode] };
    return { kind: "http", status: err.status };
  }
  return { kind: "message", key: err instanceof TypeError ? "telemetry.network" : "telemetry.unknown" };
}
function failureText(cause: Failure, { t, locale }: ReturnType<typeof useI18n>): string {
  return cause.kind === "http" ? httpFailureText(cause.status, locale) : t(cause.key);
}
const CONSENT_TEXT = {
  health: { label: "telemetry.health.label", ifOff: "telemetry.health.ifOff" },
  usage: { label: "telemetry.usage.label", ifOff: "telemetry.usage.ifOff" },
  diagnostics: { label: "telemetry.diagnostics.label", ifOff: "telemetry.diagnostics.ifOff" },
  benchmark: { label: "telemetry.benchmark.label", ifOff: "telemetry.benchmark.ifOff" },
} as const satisfies Record<ConsentItem, { label: MessageKey; ifOff: MessageKey }>;
const STATE_TEXT = {
  enabled: { title: "telemetry.enabled", detail: "telemetry.enabledDetail" },
  endpoint_unset: { title: "telemetry.endpointUnset", detail: "telemetry.disabledDetail" },
  kill_switch: { title: "telemetry.killSwitch", detail: "telemetry.disabledDetail" },
} as const satisfies Record<ReporterState, { title: MessageKey; detail: MessageKey }>;
const OUTCOME_TEXT = {
  sent: "telemetry.sent", failed: "telemetry.failed", invalid: "telemetry.invalid",
} as const satisfies Record<Outcome, MessageKey>;

function formatInterval(seconds: number, t: ReturnType<typeof useI18n>["t"]): string {
  if (seconds % 86_400 === 0) return seconds === 86_400 ? t("telemetry.daily") : t("telemetry.days", { count: seconds / 86_400 });
  if (seconds % 3_600 === 0) return t("telemetry.hours", { count: seconds / 3_600 });
  return t("telemetry.seconds", { count: seconds });
}

function formatTime(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
    year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

export function TelemetrySettingsScreen(props: { state: UiState }) {
  return <OperatorSessionBoundary><TelemetryBody {...props} /></OperatorSessionBoundary>;
}

function TelemetryBody({ state }: { state: UiState }) {
  const { t } = useI18n();
  return (
    <AdminScreen
      state={state}
      moduleLabel={t("adminNavigation.item.telemetry")}
      title={t("adminNavigation.item.telemetry")}
      liveBacked
      hideOrgIdentity
      titleAside={<PlatformLink href="/platform-admin/ops-status"><Activity aria-hidden className="h-4 w-4"/>{t("platformOps.title")}</PlatformLink>}
      intro={t("telemetry.intro")}
      emptyHint={t("telemetry.empty")}
      denialReason={t("telemetry.denial")}
      successMessage={t("state.saved")}
    >
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <TelemetryConsentPanel />
        <div className="grid min-w-0 gap-5">
          <LastReportPanel />
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h3 className="flex items-center gap-2 text-16 font-semibold"><ShieldCheck aria-hidden className="h-4 w-4"/>{t("telemetry.privacy")}</h3>
            <p className="text-13 text-muted-foreground">{t("telemetry.intro")}</p>
            <PlatformLink href="/platform-admin/configuration?section=telemetry">{t("telemetry.settingsLink")}</PlatformLink>
          </section>
        </div>
      </div>
    </AdminScreen>
  );
}

// An invalid response must never be interpreted as a privacy preference or exposed as report JSON.
const readSettings = async () => T.operations.getTelemetrySettings.out.parse(await getTelemetrySettings());
const readReport = async () => {
  const response = await getLastTelemetryReport();
  // Validate the strict contract but preserve the received JSON key order for inspection.
  T.operations.getLastTelemetryReport.out.parse(response);
  return response;
};

export function TelemetryConsentPanel() {
  const i18n = useI18n();
  const { t } = i18n;
  const { state: settings, reload, accept } = useOperatorPanel(readSettings, failureCause);
  const id = React.useId();
  const [proposed, setProposed] = React.useState<{ item: ConsentItem; next: boolean } | null>(null);
  const [receipt, setReceipt] = React.useState<{ item: ConsentItem; changed: boolean } | null>(null);
  const [saving, setSaving] = React.useState<ConsentItem | null>(null);
  const [saveError, setSaveError] = React.useState<{ item: ConsentItem; cause: Failure } | null>(null);

  const toggle = async (item: ConsentItem, next: boolean) => {
    setProposed(null);
    setReceipt(null);
    setSaving(item);
    setSaveError(null);
    try {
      // 只传要改的那一项——四项互相独立。成功后以服务端返回为准，不做乐观更新。
      const out = T.operations.updateTelemetryConsent.out.parse(await updateTelemetryConsent({ [item]: next }));
      accept(out);
      setReceipt({ item, changed: out.consent[item] === next });
    } catch (err) {
      setSaveError({ item, cause: failureCause(err) });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 break-words rounded-xl border border-border bg-card p-5" data-testid="admin-telemetry-consent">
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-16 font-semibold">{t("telemetry.signals")}</h3>
          {settings.kind === "ready" && <Badge tone={settings.out.state === "enabled" ? "primary" : "neutral"}>{t("telemetry.count", {
            count: T.TelemetryConsentItem.options.filter(k => settings.out.consent[k]).length,
            total: T.TelemetryConsentItem.options.length,
          })}</Badge>}
          <Button size="sm" variant="outline" disabled={saving !== null || settings.kind === "loading"}
            onClick={() => { setSaveError(null); setReceipt(null); reload(); }}>
            {t("telemetry.refreshSettings")}
          </Button>
        </div>
        <p className="text-12 text-muted-foreground" data-testid="admin-telemetry-interval-note">
          {t("telemetry.interval", { interval: formatInterval(settings.kind === "ready" ? settings.out.intervalSeconds : T.TELEMETRY_REPORT_INTERVAL_SECONDS, t) })}
        </p>
      </div>
      {settings.kind === "loading" && (
        <p role="status" className="flex items-center gap-1.5 text-12 text-muted-foreground" data-testid="admin-telemetry-loading">
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />{t("ui.loading")}
        </p>
      )}
      {settings.kind === "failed" && (
        <p role="alert" className="text-12 text-destructive" data-testid="admin-telemetry-failed">{failureText(settings.cause, i18n)}</p>
      )}
      {settings.kind === "ready" && (
        <>
          <div
            className={`flex flex-col gap-0.5 rounded-md border p-3 ${settings.out.state === "enabled" ? "border-border bg-card" : "border-warning bg-warning-tint"}`}
            data-testid={`admin-telemetry-state-${settings.out.state}`}
          >
            <p className="text-14 font-medium text-card-foreground">{t(STATE_TEXT[settings.out.state].title)}</p>
            <p className="text-12 text-muted-foreground">{t(STATE_TEXT[settings.out.state].detail)}</p>
          </div>
          <ul className="flex flex-col divide-y divide-border">
            {T.TelemetryConsentItem.options.map((item) => {
              const Icon = { health: Activity, usage: ChartColumn, diagnostics: Siren, benchmark: Radio }[item];
              const copy = CONSENT_TEXT[item];
              const checked = settings.out.consent[item];
              return (
                <li key={item} className="flex items-start gap-3 py-5" data-testid={`admin-telemetry-consent-${item}`}>
                  <span className="hidden rounded-lg bg-accent p-2 text-brand-ink sm:block"><Icon aria-hidden className="h-4 w-4" /></span>
                  <Toggle
                    id={`${id}-${item}`}
                    aria-describedby={`${id}-${item}-off`}
                    checked={checked}
                    label={t(copy.label)}
                    disabled={saving !== null}
                    onCheckedChange={(next) => setProposed({ item, next })}
                    data-testid={`admin-telemetry-toggle-${item}`}
                    className="order-last ml-auto mt-0.5 shrink-0"
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-14 font-medium text-card-foreground">
                      <label className="cursor-pointer" htmlFor={`${id}-${item}`}>{t(copy.label)}</label>
                      <span className="ml-1.5 text-11 font-normal text-muted-foreground">{t(checked ? "telemetry.on" : "telemetry.off")}</span>
                      {saving === item && <span className="ml-1.5 text-11 font-normal text-muted-foreground" role="status"><Loader2 aria-hidden className="mr-1 inline h-3 w-3 animate-spin" />{t("telemetry.saving")}</span>}
                    </p>
                    <p id={`${id}-${item}-off`} className="text-12 text-muted-foreground" data-testid={`admin-telemetry-if-off-${item}`}>
                      {t("telemetry.ifOff", { consequence: t(copy.ifOff) })}
                    </p>
                    {receipt?.item === item && (
                      <p role="status" className={receipt.changed ? "text-11 text-success" : "text-11 text-warning"}>
                        {receipt.changed ? t("telemetry.persisted", { value: t(checked ? "telemetry.on" : "telemetry.off") }) : t("telemetry.unchanged")}
                      </p>
                    )}
                    {saveError?.item === item && (
                      <p role="alert" className="text-11 text-destructive" data-testid={`admin-telemetry-save-failed-${item}`}>
                        {t("telemetry.saveFailed", { value: t(checked ? "telemetry.on" : "telemetry.off"), reason: failureText(saveError.cause, i18n) })}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {proposed && <PlatformConfirmation
            title={t(proposed.next ? "telemetry.confirmOn" : "telemetry.confirmOff", { signal: t(CONSENT_TEXT[proposed.item].label) })}
            context={t("telemetry.scope")} cancel={() => setProposed(null)}
            submit={() => void toggle(proposed.item, proposed.next)} confirm={t("platformMembers.confirm")}>
            <p>{t("telemetry.changeSummary", {
              from: t(settings.out.consent[proposed.item] ? "telemetry.on" : "telemetry.off"),
              to: t(proposed.next ? "telemetry.on" : "telemetry.off"),
            })}</p>
            <p className="rounded-control bg-warning-tint p-3 text-warning-tint-foreground">
              {settings.out.state !== "enabled" && <strong className="block">{t(STATE_TEXT[settings.out.state].title)}</strong>}
              {proposed.next
                ? t(settings.out.state === "enabled" ? "telemetry.onNote" : "telemetry.disabledDetail")
                : t("telemetry.ifOff", { consequence: t(CONSENT_TEXT[proposed.item].ifOff) })}
            </p>
          </PlatformConfirmation>}
        </>
      )}
    </div>
  );
}

function LastReportPanel() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { state, reload } = useOperatorPanel(readReport, failureCause);
  const [wrap, setWrap] = React.useState(true);
  const [compact, setCompact] = React.useState(false);
  const [expanded, setExpanded] = React.useState(true);
  const reportId = React.useId();
  const last = state.kind === "ready" ? state.out.last : null;

  return (
    <div className="flex min-w-0 flex-col gap-2 break-words rounded-xl border border-border bg-card p-5" data-testid="admin-telemetry-last-report">
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-16 font-semibold">{t("telemetry.lastHeading")}</h3>
          <Button size="sm" variant="outline" disabled={state.kind === "loading"} onClick={reload}>
            {t("telemetry.refreshReport")}
          </Button>
        </div>
        <p className="text-12 text-muted-foreground">{t("telemetry.lastIntro")}</p>
      </div>
      {state.kind === "loading" && (
        <p role="status" className="flex items-center gap-1.5 text-12 text-muted-foreground" data-testid="admin-telemetry-last-loading">
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />{t("ui.loading")}
        </p>
      )}
      {state.kind === "failed" && (
        <p role="alert" className="text-12 text-destructive" data-testid="admin-telemetry-last-failed">{failureText(state.cause, i18n)}</p>
      )}
      {state.kind === "ready" && last === null && (
        <p className="text-12 text-muted-foreground" data-testid="admin-telemetry-last-none">{t("telemetry.lastNone")}</p>
      )}
      {last !== null && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-12 text-card-foreground" data-testid={`admin-telemetry-last-outcome-${last.outcome}`}>
            {formatTime(last.attemptedAt, locale)} · <span className={last.outcome === "sent" ? "text-success" : "text-destructive"}>{t(OUTCOME_TEXT[last.outcome])}</span>
          </p>
          {last.omittedForLackOfData.length > 0 && (
            <p className="text-12 text-muted-foreground" data-testid="admin-telemetry-last-omitted">
              {t("telemetry.omitted", { items: last.omittedForLackOfData.map((i) => t(CONSENT_TEXT[i].label)).join(locale === "en" ? ", " : "、") })}
            </p>
          )}
          {last.report === null ? (
            <p className="text-12 text-muted-foreground" data-testid="admin-telemetry-last-no-body">{t("telemetry.noBody")}</p>
          ) : (
            <>
              <p className="text-12 text-muted-foreground">
                {t("telemetry.reportPeriod", { time: formatTime(last.report.periodEnd, locale) })}
                <span className="ml-2">{t("telemetry.reportVersion", { version: last.report.productVersion })}</span>
              </p>
              <details className="text-12">
                <summary className="cursor-pointer py-1 font-medium">{t("telemetry.compare")}</summary>
                <ul className="divide-y">
                  {T.TelemetryConsentItem.options.map(item => <li key={item} className="flex justify-between gap-2 py-1">
                    <span>{t(CONSENT_TEXT[item].label)}</span>
                    <span>{t(last.report?.consent[item] ? "telemetry.on" : "telemetry.off")}</span>
                  </li>)}
                </ul>
              </details>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="outline" aria-expanded={expanded} aria-controls={reportId}
                  onClick={() => setExpanded(!expanded)}>{t(expanded ? "telemetry.hideReport" : "telemetry.showReport")}</Button>
                {expanded && <Checkbox checked={compact} onChange={event => setCompact(event.target.checked)} label={t("telemetry.compact")} />}
                {expanded && <Checkbox checked={wrap} onChange={(event) => setWrap(event.target.checked)} label={t("telemetry.wrap")} />}
              </div>
              <pre id={reportId} hidden={!expanded} tabIndex={0} role="region" aria-label={t("telemetry.reportPayload")}
                className={`max-h-96 overflow-auto rounded-md border border-border bg-card p-3 font-mono text-11 text-card-foreground ${wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre"}`}
                data-testid="admin-telemetry-last-body">
                {JSON.stringify(last.report, null, compact ? 0 : 2)}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
