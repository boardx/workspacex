"use client";

import * as React from "react";
import { AlertTriangle, CircleAlert, CircleCheck, CircleHelp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { getServiceStatus, type ServiceStatus } from "@/lib/system-uptime";
import { cn } from "@/lib/utils";

type Service = ServiceStatus["services"][number];
type Day = Service["days"][number];

const states = {
  up: { icon: CircleCheck, ink: "text-success", bar: "bg-success" },
  degraded: { icon: AlertTriangle, ink: "text-warning", bar: "bg-warning" },
  down: { icon: CircleAlert, ink: "text-destructive", bar: "bg-destructive" },
  unknown: { icon: CircleHelp, ink: "text-muted-foreground", bar: "bg-border" },
};

function overall(services: readonly Service[]) {
  if (!services.length || services.every(s => s.status === "unknown")) return "waiting";
  if (services.every(s => s.status === "down")) return "down";
  if (services.some(s => s.status === "down")) return "partial";
  if (services.some(s => s.status === "degraded")) return "degraded";
  if (services.some(s => s.status === "unknown")) return "unknown";
  return "up";
}

function dayState(day: Day) {
  if (!day.checks) return "unknown";
  if (!day.downChecks) return "up";
  return day.downChecks === day.checks ? "down" : "degraded";
}

function useServiceStatus() {
  const [data, setData] = React.useState<ServiceStatus>();
  const [loading, setLoading] = React.useState(true);
  const [revision, refresh] = React.useReducer(n => n + 1, 0);
  React.useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(refresh, 60_000);
    const deadline = window.setTimeout(() => {
      controller.abort();
      setData(undefined);
      setLoading(false);
    }, 15_000);
    setLoading(true);
    void getServiceStatus(controller.signal).catch(() => undefined).then(snapshot => {
      // A failed refresh must never leave an earlier all-clear on screen.
      if (controller.signal.aborted) return;
      window.clearTimeout(deadline);
      setData(snapshot);
      setLoading(false);
    });
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [revision]);
  return { data, loading, refresh };
}

function DailyChecks({ service }: { service: Service }) {
  const { t, locale } = useI18n();
  const { days } = service;
  // Hold a date rather than an index so a refresh across midnight doesn't move the selection.
  const [date, setDate] = React.useState<string>();
  const [hover, setHover] = React.useState<string>();
  const selected = days.find(day => day.date === date) ?? days.at(-1);
  if (!selected) return <p className="text-12 text-muted-foreground">{t("serviceStatus.day.unknown")}</p>;
  const visible = days.find(day => day.date === hover) ?? selected;
  function label(day: Day) {
    const counts = day.checks ? t(day.downChecks ? "serviceStatus.probes" : "serviceStatus.passed", {
      total: day.checks.toLocaleString(locale), failed: day.downChecks.toLocaleString(locale),
    }) : t("serviceStatus.day.unknown");
    return `${day.date} · ${counts}`;
  }
  return (
    <div className="mt-2">
      <div className="relative flex h-10 items-center gap-0.5 rounded-control focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 sm:gap-1">
        {days.map(day => (
          <span key={day.date} aria-hidden className={cn(
            "min-w-0 flex-1 rounded-sm transition-all duration-fast motion-reduce:transition-none",
            states[dayState(day)].bar, day === visible ? "h-10" : "h-7",
          )} />
        ))}
        <input type="range" min={0} max={days.length - 1} step={1} value={days.indexOf(selected)}
          aria-label={t("serviceStatus.timeline", { service: t(`serviceStatus.name.${service.id}`) })}
          aria-valuetext={label(selected)}
          onMouseMove={e => {
            const { left, width } = e.currentTarget.getBoundingClientRect();
            setHover(days[Math.floor((e.clientX - left) / width * days.length)]?.date);
          }}
          onMouseLeave={() => setHover(undefined)}
          onKeyDown={() => setHover(undefined)}
          onChange={e => setDate(days[e.currentTarget.valueAsNumber]?.date)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-12 tabular-nums text-muted-foreground">
        <span className="hidden sm:block">{days[0]?.date}</span>
        <span>{label(visible)}</span>
        <span className="hidden sm:block">{days.at(-1)?.date}</span>
      </div>
    </div>
  );
}

function StatusReport({ data }: { data: ServiceStatus }) {
  const { t, locale } = useI18n();
  // One failure in a month of minute checks still needs to be visible in the rate.
  const percent = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  const timestamp = new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZoneName: "short",
  });
  const time = (iso: string) => timestamp.format(new Date(iso));
  if (!data.services.length) {
    return <p data-testid="empty" className="py-8 text-14 text-muted-foreground">{t("serviceStatus.empty")}</p>;
  }
  return (
    <>
      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-18 font-semibold">{t("serviceStatus.availability")}</h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-12 text-muted-foreground">
            {(["up", "degraded", "down", "unknown"] as const).map(key => (
              <li key={key} className="flex items-center gap-1.5">
                <span aria-hidden className={cn("h-3 w-2 rounded-sm", states[key].bar)} />
                {t(`serviceStatus.day.${key}`)}
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-1.5 text-13 text-muted-foreground">{t("serviceStatus.history")}</p>
        <ul className="mt-4 divide-y divide-border rounded-container border border-border bg-card text-card-foreground">
          {data.services.map(service => {
            const { icon: Icon, ink } = states[service.status];
            const rate = service.availability === null ? "—" : `${percent.format(service.availability)}%`;
            return (
              <li key={service.id} className="p-4 sm:px-6 sm:py-5">
                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
                  <h4 className="text-16 font-semibold">{t(`serviceStatus.name.${service.id}`)}</h4>
                  <span className="flex items-center gap-1.5 text-13 font-medium">
                    <Icon aria-hidden className={cn("h-4 w-4", ink)} />
                    {t(`serviceStatus.state.${service.status}`)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-12 tabular-nums text-muted-foreground">
                  <span>{t("serviceStatus.rate", { value: rate })}</span>
                  {service.status !== "unknown" && service.latencyMs !== null && (
                    <span>{t("serviceStatus.latency", { ms: service.latencyMs })}</span>
                  )}
                  {service.checkedAt && <time dateTime={service.checkedAt} className="sm:ml-auto">
                    {t("serviceStatus.lastChecked", { time: time(service.checkedAt) })}
                  </time>}
                </div>
                <DailyChecks service={service} />
              </li>
            );
          })}
        </ul>
      </section>
      <section className="mt-8">
        <h3 className="border-b border-border pb-3 text-18 font-semibold">{t("serviceStatus.incidents")}</h3>
        {data.incidents.length === 0 ? (
          <p className="py-5 text-14 text-muted-foreground">{t("serviceStatus.none")}</p>
        ) : (
          <ol className="divide-y divide-border">
            {data.incidents.map(({ service, startedAt, resolvedAt }) => (
              <li key={`${service}-${startedAt}`} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 py-4 text-14">
                <span className="flex items-center gap-2 font-medium">
                  {resolvedAt ? <CircleCheck aria-hidden className="h-4 w-4 text-success" /> : <CircleAlert aria-hidden className="h-4 w-4 text-destructive" />}
                  {t(`serviceStatus.name.${service}`)}
                  <span className="text-13 font-normal text-muted-foreground">{t(resolvedAt ? "serviceStatus.resolved" : "serviceStatus.ongoing")}</span>
                </span>
                <span className="text-13 tabular-nums text-muted-foreground">
                  <time dateTime={startedAt}>{time(startedAt)}</time>
                  {resolvedAt && <> – <time dateTime={resolvedAt}>{time(resolvedAt)}</time></>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

export function ServiceStatusPanel() {
  const { t, locale } = useI18n();
  const { data, loading, refresh } = useServiceStatus();
  const summary = overall(data?.services ?? []);
  const { icon: Icon, ink } = states[summary === "partial" ? "down" : summary === "waiting" ? "unknown" : summary];
  return (
    <div className="min-w-0 text-background-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-container bg-muted p-4 sm:p-6">
        <div className="flex items-center gap-3" role="status">
          <Icon aria-hidden className={cn("h-7 w-7 shrink-0", ink)} />
          <div>
            <h2 className="text-18 font-semibold sm:text-20">
              {!data && loading ? t("serviceStatus.loading") : t(`serviceStatus.${summary}`)}
            </h2>
            {data && <p className="mt-0.5 text-13 text-muted-foreground">
              {t("serviceStatus.updated", { time: new Date(data.generatedAt).toLocaleTimeString(locale) })}
            </p>}
          </div>
        </div>
        <Button type="button" disabled={loading} variant="outline" onClick={refresh}>
          <RefreshCw aria-hidden className={cn("h-4 w-4", loading && "motion-safe:animate-spin")} />
          {t(data || loading ? "serviceStatus.refresh" : "serviceStatus.retry")}
        </Button>
      </div>
      {data ? <StatusReport data={data} /> : loading ? (
        <div data-testid="loading" aria-hidden className="mt-8 space-y-4 motion-safe:animate-pulse">
          {[1, 2, 3].map(n => <div key={n} className="h-24 rounded-card bg-muted" />)}
        </div>
      ) : <p data-testid="err-status" role="alert" className="py-5 text-14">{t("serviceStatus.failed")}</p>}
    </div>
  );
}
