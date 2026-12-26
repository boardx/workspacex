"use client";

// Calm, single-line 32px desktop local-edition status bar.
import * as React from "react";
import { HardDrive } from "lucide-react";
import { DEPLOYMENT_EDITION_LABEL, useEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { EditionSwitch } from "./edition-switch";
import { EgressLedgerIndicator } from "./egress-ledger-indicator";
import { VersionUpdatePill } from "./version-update-pill";
import { LocalModelSetupNotice } from "./local-model-setup-notice";

export function EditionBanner({ className }: { className?: string }): React.ReactElement | null {
  const edition = useEdition();
  const { t, locale } = useI18n();

  if (edition !== "local") return null;

  const editionLabel =
    locale === "en" ? t("shell.edition.label.local") : DEPLOYMENT_EDITION_LABEL[edition];

  return (<>
    <div
      data-testid="edition-banner"
      data-edition={edition}
      className={cn(
        "flex h-8 shrink-0 items-center gap-2 border-b border-border bg-muted/60 px-3 text-11 text-muted-foreground",
        className,
      )}
    >
      <span className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border bg-card px-1.5 py-0.5 text-11 font-medium text-foreground">
        <HardDrive aria-hidden className="h-3 w-3 shrink-0 text-primary" />
        <span data-testid="edition-banner-label">{editionLabel}</span>
      </span>
      <VersionUpdatePill />
      <EgressLedgerIndicator compact />
      <div className="ml-auto flex shrink-0 items-center">
        <EditionSwitch compact />
      </div>
    </div>
    <LocalModelSetupNotice />
  </>);
}
