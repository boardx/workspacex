import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";

export default async function AidtStudioPage({
  searchParams,
}: {
  searchParams?: { view?: string | string[]; personal?: string };
}) {
  if (!isAidtModuleEnabled()) notFound();
  const rawView = Array.isArray(searchParams?.view) ? searchParams?.view[0] : searchParams?.view;
  const personal = searchParams?.personal === "1";
  const launchStudio = rawView === "academy" || rawView === "models" || personal;
  const { AidtHome, AidtStudioLaunch } = await import("@/features/aidt/entry/home");
  return (
    <AppShell previewRole={null} fullscreen={launchStudio}>
      <Suspense fallback={null}>
        {launchStudio ? <AidtStudioLaunch view={rawView} personal={personal} /> : <AidtHome />}
      </Suspense>
    </AppShell>
  );
}
