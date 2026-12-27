"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/provider";
import { listCatalogReviews, type AiCatalogKind } from "@/lib/ai-catalog-admin";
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
    const count = listCatalogReviews(kind, { countsOnly: "true" }).then(page => page.counts.pending);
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

  // Browsing the views should not fetch a new page until Enter or Space activates one.
  function moveToView(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.nativeEvent.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
      : event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : null;
    if (next === null) return;
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
  }

  const tabBar = (
      <div
        role="group"
        aria-label={t(kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle")}
        className="flex flex-wrap gap-x-4 border-b sm:gap-x-7"
      >
        {tabs.map(({ id, label }, index) => (
          <button
            key={id}
            ref={active === id ? activeButton : undefined}
            type="button"
            aria-pressed={active === id}
            onKeyDown={event => moveToView(event, index)}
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
  const legacyLibrary = scope === "organization" && active === "library" &&
    (props.initialScreen === "catalog" || props.initialScreen === "work-catalog");
  const inline = scope !== "member" && !legacyLibrary && !reviewing;
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-2xl space-y-5 px-4 py-5 sm:px-6 lg:px-9 lg:py-8">
      {!inline && tabBar}
      {active === "reviews" && scope === "platform" ? (
        <CatalogPublicationReviews kind={kind} />
      ) : active === "public" && scope === "member" ? (
        <PublicAiCatalog kind={kind} />
      ) : legacyLibrary || scope === "member" ? (
        props.children
      ) : (
        <ManagedAiCatalog
          key={`${kind}:${active}`}
          orgView={scope === "organization" && active !== "manage" && active !== "reviews" ? active : "all"}
          kind={kind}
          orgId={scope === "organization" ? props.orgId : null}
          draftsOnly={active === "drafts"}
          tabs={tabBar}
        />
      )}
    </div>
  );
}
