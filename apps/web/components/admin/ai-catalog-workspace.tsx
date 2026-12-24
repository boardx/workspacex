"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/provider";
import { listSkillReviews, listPublicationReviews, type AiCatalogKind } from "@/lib/ai-catalog-admin";
import { CatalogPublicationReviews } from "./catalog-publication-reviews";
import { ManagedAiCatalog } from "./managed-ai-catalog";
import { PublicAiCatalog } from "./public-ai-catalog";

type WorkspaceProps = {
  kind: AiCatalogKind;
  initialScreen?: string;
} & (
  | { scope: "platform" }
  | { scope: "organization"; orgId: string; children: React.ReactNode }
  | { scope: "member"; children: React.ReactNode }
);

type Tab = "manage" | "drafts" | "reviews" | "public" | "library";

// The path and authenticated role choose the scope. A URL can only select a view within it.
function initialTab({ scope, initialScreen }: WorkspaceProps): Tab {
  if (scope !== "platform") {
    if (initialScreen === "public") return "public";
    if (scope === "member" || initialScreen === "library" ||
        initialScreen === "catalog" || initialScreen === "work-catalog") return "library";
  }
  if (scope === "platform" && initialScreen === "reviews") return "reviews";
  return initialScreen === "drafts" ? "drafts" : "manage";
}

export function AiCatalogWorkspace(props: WorkspaceProps) {
  const { scope, kind } = props;
  const { t } = useI18n();
  const router = useRouter();
  const initial = initialTab(props);
  const [active, setActive] = React.useState(initial);
  React.useEffect(() => setActive(initial), [initial, props.initialScreen]);
  const activeButton = React.useRef<HTMLButtonElement>(null);
  const restoreFocus = React.useRef<Tab | null>(null);
  React.useLayoutEffect(() => {
    // Inline lists can remount the tab strip. Only restore focus lost during activation.
    const requested = restoreFocus.current;
    restoreFocus.current = null;
    if (requested === active && document.activeElement === document.body) {
      activeButton.current?.focus({ preventScroll: true });
    }
  }, [active]);
  const [pending, setPending] = React.useState(0);
  const reviewing = active === "reviews";
  React.useEffect(() => {
    if (scope !== "platform" || reviewing) return;
    let current = true;
    const count = kind === "skill"
      ? listSkillReviews({ countsOnly: "true" }).then(page => page.counts.pending)
      : listPublicationReviews().then(rows => rows.filter(row => row.kind === kind && row.status === "pending").length);
    void count.then(
      value => { if (current) setPending(value); },
      () => { if (current) setPending(0); },
    );
    return () => { current = false; };
  }, [scope, kind, reviewing]);

  function select(tab: Tab, button: HTMLButtonElement) {
    restoreFocus.current = tab !== active && document.activeElement === button ? tab : null;
    setActive(tab);
    const query = new URLSearchParams(window.location.search);
    query.set("screen", tab);
    const base = scope === "member" ? "" : scope === "platform" ? "/platform-admin" : "/org-admin";
    router.replace(`${base}/${kind}?${query}`, { scroll: false });
  }

  const tabs: { id: Tab; label: string }[] = [];
  if (scope !== "member") {
    tabs.push(
      { id: "manage", label: t("aiCatalog.allEntries") },
      { id: "drafts", label: t("aiCatalog.myDrafts") },
    );
  }
  if (scope === "platform") {
    tabs.push({ id: "reviews", label: t("aiCatalog.reviews") });
  } else {
    tabs.push(
      { id: "library", label: t(scope === "member" ? "aiCatalog.organization" : "aiCatalog.local") },
      { id: "public", label: t(scope === "member" ? "aiCatalog.public" : "aiCatalog.available") },
    );
  }

  const tabBar = (
      <div
        role="group"
        aria-label={t(kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle")}
        className="flex flex-wrap gap-x-4 border-b sm:gap-x-7"
      >
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            ref={active === id ? activeButton : undefined}
            type="button"
            aria-pressed={active === id}
            className="border-b-2 border-transparent py-3 text-14 text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-brand-ink aria-pressed:font-semibold aria-pressed:text-accent-foreground"
            onClick={event => select(id, event.currentTarget)}
          >
            {label}
            {id === "reviews" && !reviewing && pending > 0 && (
              <span aria-hidden className="ml-2 rounded-full bg-muted px-2">{pending}</span>
            )}
          </button>
        ))}
      </div>
  );
  const inline = scope !== "member" && (active === "manage" || active === "drafts" || active === "public");
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-2xl space-y-5 px-4 py-5 sm:px-6 lg:px-9 lg:py-8">
      {!inline && tabBar}
      {active === "reviews" && scope === "platform" ? (
        <CatalogPublicationReviews kind={kind} />
      ) : active === "public" && scope !== "platform" ? (
        <PublicAiCatalog kind={kind} tabs={inline ? tabBar : undefined} />
      ) : (active === "library" || scope === "member") && scope !== "platform" ? (
        props.children
      ) : (
        <ManagedAiCatalog
          key={scope === "platform" && kind === "skill" ? active : kind}
          kind={kind}
          orgId={scope === "organization" ? props.orgId : null}
          draftsOnly={active === "drafts"}
          tabs={tabBar}
        />
      )}
    </div>
  );
}
