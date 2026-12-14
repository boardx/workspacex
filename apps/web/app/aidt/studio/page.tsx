import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";

export default async function AidtStudioPage({
  searchParams,
}: {
  searchParams?: { view?: string | string[] };
}) {
  if (!isAidtModuleEnabled()) notFound();
  const { AidtStudioFrame } = await import("@/features/aidt/components/aidt-studio-frame");
  const rawView = Array.isArray(searchParams?.view) ? searchParams?.view[0] : searchParams?.view;
  return (
    <AppShell previewRole={null} fullscreen>
      <Suspense fallback={null}>
        <AidtStudioFrame initialView={rawView} />
      </Suspense>
    </AppShell>
  );
}
