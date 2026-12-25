"use client";
import { useEffect, useState } from "react";
import { systemUptime } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { getAlertSettings, setAlertSettings, type AlertSettings } from "@/lib/system-uptime";

export function ServiceAlertSettings() {
  const { t, locale } = useI18n();
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [value, setValue] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "saving" | "saved" | "invalid" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    void getAlertSettings().then(data => {
      if (cancelled) return;
      setSettings(data);
      setValue(data.recipients.join(", "));
      setState("ready");
    }).catch(() => { if (!cancelled) setState("failed"); });
    return () => { cancelled = true; };
  }, [attempt]);

  async function save() {
    const recipients = value.trim() ? value.split(/[,，;；]/) : [];
    const input = systemUptime.operations.setServiceAlertSettings.in.safeParse({ recipients });
    if (!input.success) return setState("invalid");
    setState("saving");
    try {
      const data = await setAlertSettings(input.data.recipients);
      setSettings(data);
      setValue(data.recipients.join(", "));
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  return (
    <section className="mt-5 space-y-3 rounded-xl border bg-card p-5" aria-labelledby="alert-settings">
      <h2 id="alert-settings" className="font-semibold">{t("serviceAlerts.title")}</h2>
      <p className="text-13 text-muted-foreground">{t("serviceAlerts.description")}</p>
      {state === "loading" && <p role="status">{t("serviceAlerts.loading")}</p>}
      {settings && <>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-13">
          {!settings.monitoringConfigured ? <span role="alert">{t("serviceAlerts.noOrigin")}</span>
            : !settings.mailConfigured ? <span role="alert">{t("serviceAlerts.noMail")}</span>
            : settings.recipients.length ? <span>{t("serviceAlerts.enabled", { count: settings.recipients.length })}</span>
            : <span>{t("serviceAlerts.disabled")}</span>}
          {settings.lastObservedAt && <span className="text-muted-foreground">{t("serviceAlerts.last", { time: new Date(settings.lastObservedAt).toLocaleString(locale) })}</span>}
          {settings.pendingRetries > 0 && <span role="alert">{t("serviceAlerts.pending", { count: settings.pendingRetries })}</span>}
        </div>
        <form className="space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
          <label className="text-13 font-medium" htmlFor="alert-recipients">{t("serviceAlerts.addresses")}</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id="alert-recipients" inputMode="email" autoComplete="off" spellCheck={false} value={value}
              aria-invalid={state === "invalid"} aria-describedby="alert-hint"
              disabled={state === "saving" || !settings.monitoringConfigured}
              onChange={event => { setValue(event.target.value); setState("ready"); }} />
            <Button type="submit" disabled={state === "saving" || !settings.monitoringConfigured || value === settings.recipients.join(", ")}>
              {t(state === "saving" ? "serviceAlerts.saving" : "serviceAlerts.save")}
            </Button>
          </div>
          <p id="alert-hint" className="text-13 text-muted-foreground">{t("serviceAlerts.hint")}</p>
        </form>
      </>}
      {state === "saved" && <p role="status">{t("serviceAlerts.saved")}</p>}
      {state === "invalid" && <p role="alert">{t("serviceAlerts.invalid")}</p>}
      {state === "failed" && <div role="alert">{t("serviceAlerts.failed")}
        {!settings && <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t("serviceAlerts.retry")}</Button>}
      </div>}
    </section>
  );
}
