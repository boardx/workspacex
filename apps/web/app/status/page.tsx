"use client";

import { ServiceStatusPanel } from "@/components/admin/service-status-panel";
import { AppShell } from "@/components/shell/app-shell";
import { useBrowserTitle } from "@/components/system/browser-title";
import { useI18n } from "@/lib/i18n/provider";

export default function ServiceStatusPage() {
  const { t } = useI18n();
  const title = t("serviceStatus.title");
  useBrowserTitle(title);
  // Require a real session even with ?guest=1. No admin sidebar or role is needed.
  return (
    <AppShell management previewRole={null}>
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-8 sm:py-10">
        <h1 className="mb-5 text-24 font-semibold tracking-tight sm:text-30">{title}</h1>
        <ServiceStatusPanel />
      </div>
    </AppShell>
  );
}
