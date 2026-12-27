"use client";
import { useEffect, useRef, useState } from "react";
import { systemUptime } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PlatformConfirmation } from "./platform-controls";
import { useI18n } from "@/lib/i18n/provider";
import { getAlertSettings, setAlertSettings, type AlertSettings } from "@/lib/system-uptime";

export function ServiceAlertSettings() {
  const { t, locale } = useI18n();
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [value, setValue] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "saving" | "saved" | "invalid" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  const [confirmOff, setConfirmOff] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const pending = useRef(false);
  const addresses = value.split(/[,，;；\r\n]+/).map(entry => entry.trim().toLowerCase()).filter(Boolean);
  const recipients = Array.from(new Set(addresses));
  const input = systemUptime.operations.setServiceAlertSettings.in.safeParse({ recipients });
  const invalidIndex = input.success ? undefined : input.error.issues.find(issue => typeof issue.path[1] === "number")?.path[1];
  const changed = settings && value !== settings.recipients.join(", ");
  const dirty = settings && (recipients.join(", ") !== settings.recipients.join(", ") || (value.trim() !== "" && !recipients.length));
  const invalid = !input.success || (value.trim() !== "" && !recipients.length);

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

  async function save(confirmed = false) {
    if (!dirty || !settings?.monitoringConfigured || pending.current) return;
    if (invalid || !input.success) {
      setState("invalid");
      field.current?.focus();
      return;
    }
    if (!input.data.recipients.length && !confirmed) {
      setConfirmOff(true);
      return;
    }
    setConfirmOff(false);
    pending.current = true;
    setState("saving");
    try {
      const data = await setAlertSettings(input.data.recipients);
      setSettings(data);
      setValue(data.recipients.join(", "));
      setState("saved");
    } catch {
      setState("failed");
    } finally {
      pending.current = false;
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
          <Textarea ref={field} id="alert-recipients" inputMode="email" autoComplete="off" spellCheck={false}
            rows={3} value={value} className="resize-y" aria-invalid={state === "invalid"}
            aria-describedby={state === "invalid" ? "alert-hint alert-error" : "alert-hint"}
            disabled={state === "saving" || !settings.monitoringConfigured}
            onChange={event => { setValue(event.target.value); setState("ready"); }} />
          <p id="alert-hint" className="text-13 text-muted-foreground">{t("serviceAlerts.hint")}</p>
          {state === "invalid" && (
            <p role="alert" id="alert-error" className="break-words text-13 text-destructive">
              {typeof invalidIndex === "number"
                ? t("serviceAlerts.invalidAddress", { address: recipients[invalidIndex] ?? "" })
                : t(input.success ? "serviceAlerts.invalid" : "serviceAlerts.limit")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {changed && <span role="status" className="mr-auto text-12 text-muted-foreground">
              {t("serviceAlerts.draft", { count: recipients.length })}
              {addresses.length !== recipients.length && <span className="ml-2">{t("serviceAlerts.duplicates")}</span>}
            </span>}
            {changed && <Button type="button" variant="ghost" disabled={state === "saving"}
              onClick={() => { setValue(settings.recipients.join(", ")); setState("ready"); field.current?.focus(); }}>
              {t("serviceAlerts.restore")}
            </Button>}
            <Button type="submit" variant="primary" disabled={state === "saving" || !settings.monitoringConfigured || !dirty}>
              {t(state === "saving" ? "serviceAlerts.saving" : state === "failed" ? "serviceAlerts.resubmit" : "serviceAlerts.save")}
            </Button>
          </div>
        </form>
        {confirmOff && <PlatformConfirmation title={t("serviceAlerts.confirmOff")}
          context={t("serviceAlerts.offScope", { count: settings.recipients.length })}
          confirm={t("serviceAlerts.disable")} cancel={() => { setConfirmOff(false); field.current?.focus(); }}
          submit={() => void save(true)}>
          <p>{t("serviceAlerts.offNote")}</p>
        </PlatformConfirmation>}
      </>}
      {state === "saved" && <p role="status">{t("serviceAlerts.saved")}</p>}
      {state === "failed" && <div role="alert" className="text-13 text-destructive">{t(settings ? "serviceAlerts.writeFailed" : "serviceAlerts.failed")}
        {!settings && <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t("serviceAlerts.retry")}</Button>}
      </div>}
    </section>
  );
}
