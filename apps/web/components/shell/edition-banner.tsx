"use client";

/**
 * 版次标识条 —— 本地版的常驻、全断点标识，加一个「这里做不到什么」的清单。
 */
import * as React from "react";
import { HardDrive, Info } from "lucide-react";
import {
  CAPABILITY_AVAILABILITY_LABEL,
  LOCAL_EGRESS_FACTS,
  type CapabilityAvailabilityValue,
  type EditionCapabilityId,
} from "@repo/contracts/deployment";
import { DEPLOYMENT_EDITION_LABEL, useEdition, useMissingCapabilities } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { EditionSwitch } from "./edition-switch";
import { EgressLedgerIndicator } from "./egress-ledger-indicator";
import { QuickLanguageToggle } from "./language-switcher";
import { LocalModelManagerButton } from "./local-model-manager-button";
import { SyncStatusPill } from "./sync-status-pill";
import { VersionUpdatePill } from "./version-update-pill";

const AVAILABILITY_KEYS: Record<CapabilityAvailabilityValue, MessageKey> = {
  full: "shell.edition.availability.full",
  limited: "shell.edition.availability.limited",
  absent: "shell.edition.availability.absent",
};

const EGRESS_WHEN_KEYS: Record<(typeof LOCAL_EGRESS_FACTS)[number]["id"], MessageKey> = {
  never: "shell.edition.egress.never.when",
  "on-request": "shell.edition.egress.on-request.when",
  blocked: "shell.edition.egress.blocked.when",
};

const EGRESS_STATEMENT_KEYS: Record<(typeof LOCAL_EGRESS_FACTS)[number]["id"], MessageKey> = {
  never: "shell.edition.egress.never.statement",
  "on-request": "shell.edition.egress.on-request.statement",
  blocked: "shell.edition.egress.blocked.statement",
};

export function EditionBanner({ className }: { className?: string }): React.ReactElement | null {
  const edition = useEdition();
  const missing = useMissingCapabilities();
  const { t, locale } = useI18n();
  const [open, setOpen] = React.useState(false);

  if (edition !== "local") return null;

  const editionLabel =
    locale === "en" ? t("shell.edition.label.local") : DEPLOYMENT_EDITION_LABEL[edition];

  return (
    <div
      data-testid="edition-banner"
      data-edition={edition}
      className={cn(
        "flex shrink-0 flex-col border-b border-ai-tint-foreground/20 bg-ai-tint text-ai-tint-foreground",
        className,
      )}
    >
      <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5">
        <HardDrive aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="text-11 font-semibold" data-testid="edition-banner-label">
          {editionLabel}
        </span>
        <span className="text-11">{t("shell.edition.summary")}</span>
        <EgressLedgerIndicator />
        <LocalModelManagerButton />
        <SyncStatusPill />
        <VersionUpdatePill />
        <button
          type="button"
          data-testid="edition-banner-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="ml-auto flex items-center gap-1 rounded-control px-1.5 py-0.5 text-11 font-medium underline-offset-2 transition-colors hover:bg-ai-tint-foreground/10 hover:underline"
        >
          <Info aria-hidden className="h-3 w-3" />
          {t("shell.edition.diffToggle", { count: missing.length })}
        </button>
        <QuickLanguageToggle testId="edition-banner-language-toggle" />
        <EditionSwitch />
      </div>
      {open && (
        <div className="border-t border-ai-tint-foreground/20 px-3 py-2">
          <p className="text-11 font-medium">{t("shell.edition.egressHeading")}</p>
          <ul data-testid="edition-egress-facts" className="mb-1.5 mt-0.5">
            {LOCAL_EGRESS_FACTS.map((fact) => (
              <li key={fact.id} data-testid={`edition-egress-${fact.id}`} className="py-0.5 text-11">
                <span className="font-medium">
                  {locale === "en" ? t(EGRESS_WHEN_KEYS[fact.id]) : fact.when}
                </span>
                <span className="mx-1 opacity-70">·</span>
                <span className="opacity-80">
                  {locale === "en" ? t(EGRESS_STATEMENT_KEYS[fact.id]) : fact.statement}
                </span>
              </li>
            ))}
          </ul>
          <ul data-testid="edition-capability-gaps">
            {missing.map((row) => {
              const capNameKey = `shell.edition.cap.${row.id as EditionCapabilityId}.name` as MessageKey;
              const capWhyKey = `shell.edition.cap.${row.id as EditionCapabilityId}.why` as MessageKey;
              const availLabel =
                locale === "en"
                  ? t(AVAILABILITY_KEYS[row.local])
                  : CAPABILITY_AVAILABILITY_LABEL[row.local];
              return (
                <li key={row.id} data-testid={`edition-capability-gap-${row.id}`} className="py-0.5 text-11">
                  <span className="font-medium">
                    {locale === "en" ? t(capNameKey) : row.capability}
                  </span>
                  <span className="mx-1 opacity-70">·</span>
                  <span data-testid={`edition-capability-state-${row.id}`}>
                    {t("shell.edition.localState", { state: availLabel })}
                  </span>
                  <span className="ml-1 opacity-80">
                    {locale === "en" ? t(capWhyKey) : row.why}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
