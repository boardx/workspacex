"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/provider";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center text-foreground">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wider text-primary">404</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{t("shell.notFound.title")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("shell.notFound.description")}
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            href="/home"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
          >
            {t("shell.notFound.backHome")}
          </Link>
          <Link
            href="/chat"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            {t("shell.notFound.goToChat")}
          </Link>
        </div>
      </div>
    </main>
  );
}
