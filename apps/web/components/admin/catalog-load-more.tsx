"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

/** The manual control stays usable after failures and in browsers without an observer. */
export function CatalogLoadMore({ cursor, automatic, busy, loading, failure, onLoad }: {
  cursor: string;
  automatic: boolean;
  busy: boolean;
  loading?: boolean;
  failure?: string;
  onLoad: () => Promise<void>;
}) {
  const { t } = useI18n();
  const button = React.useRef<HTMLButtonElement>(null);
  const load = React.useRef(onLoad);
  React.useLayoutEffect(() => { load.current = onLoad; });
  React.useEffect(() => {
    if (!automatic || busy || !button.current || typeof IntersectionObserver === "undefined") return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (active && entries.some(entry => entry.isIntersecting)) {
        active = false;
        void load.current();
      }
    }, { rootMargin: "0px 0px 200px" });
    observer.observe(button.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [cursor, automatic, busy]);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {failure && <p role="alert" className="min-w-0 break-words text-13 text-destructive">{failure}</p>}
      <Button variant="outline" ref={button} disabled={busy} aria-busy={loading} onClick={() => void onLoad()}>
        {loading ? t("catalog.loading") : failure ? t("adminCommon.retry") : t("aiCatalog.more")}
      </Button>
    </div>
  );
}
