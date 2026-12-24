"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

/** The manual control stays usable after failures and in browsers without an observer. */
export function CatalogLoadMore({ cursor, automatic, busy, onLoad }: {
  cursor: string;
  automatic: boolean;
  busy: boolean;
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
    <Button variant="outline" ref={button} disabled={busy} onClick={() => void onLoad()}>
      {t("aiCatalog.more")}
    </Button>
  );
}
