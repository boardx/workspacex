import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { ReportDocument } from "@/lib/research-report-document";
import { cn } from "@/lib/utils";
import { chapterBody, reportSectionHeadings } from "./guided-research-report-document";

export function ResearchReportContents({ report, headings }: {
  report: ReportDocument;
  headings: NonNullable<ReportDocument["headings"]>;
}) {
  const { t } = useI18n();
  const [hash, setHash] = useState("");
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const paper = nav.current?.closest(".research-paper");
    const anchors = Array.from((paper ?? document).querySelectorAll<HTMLElement>(
      '[id^="research-report-section-"],#research-report-summary,#research-report-introduction,#research-report-references,#research-report-conclusion'
    )).filter(el => /^research-report-(section-\d+(-subsection-\d+)?|summary|introduction|references|conclusion)$/.test(el.id)).reverse();
    const sync = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      const section = target?.closest<HTMLElement>('[id^="research-report-"]');
      setHash(section ? `#${section.id}` : window.location.hash);
    };
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const headerHeight = nav.current ? parseFloat(getComputedStyle(nav.current).getPropertyValue("--research-anchor-header")) || 0 : 0;
        const origin = paper?.querySelector(":scope > header")?.getBoundingClientRect().bottom ?? 0;
        const readingLine = Math.max(origin, headerHeight) + 1.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) + 2;
        const target = anchors.find(el => el.getBoundingClientRect().top <= readingLine);
        setHash(target ? `#${target.id}` : "");
      });
    };
    sync();
    window.addEventListener("hashchange", sync);
    (paper ?? document).addEventListener("scroll", onScroll);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("hashchange", sync);
      (paper ?? document).removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [report]);
  const links = [
    ...(report.summary ? [{ id: "summary", title: headings.summary }] : []),
    ...(report.introduction ? [{ id: "introduction", title: headings.introduction }] : []),
    ...report.sections.flatMap((section, index) => [
      { id: `section-${index}`, title: `${index + 1}. ${section.title}`, style: "font-medium" },
      ...reportSectionHeadings(chapterBody(section.body, section.title)).map(heading => ({
        id: `section-${index}-subsection-${heading.index}`, title: heading.title, style: "py-1 pl-6 text-xs",
      })),
    ]),
    ...(report.conclusion ? [{ id: "conclusion", title: headings.conclusion }] : []),
    ...(report.references.length ? [{ id: "references", title: headings.references, style: "border-t" }] : []),
  ];
  const term = query.trim().toLowerCase();
  const visible = links.filter(link => link.title.toLowerCase().includes(term));
  const activeId = hash || "#research-report-" + links[0]?.id;
  return <nav ref={nav} aria-label={t("research.live.reportContents")} className="space-y-1 text-sm text-muted-foreground">
    {links.length > 5 && <div className="flex flex-wrap items-center gap-2 pb-2">
      <input ref={search} type="search" className="min-h-10 min-w-0 flex-1 rounded-lg border bg-card px-3 text-foreground"
        aria-label={t("research.toc.find")} placeholder={t("research.toc.find")} value={query}
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") setQuery("");
          if (event.key === "Enter" && visible.length) nav.current?.querySelector("a")?.click();
        }} />
      <span role="status" className="tabular-nums">{visible.length ? visible.length + " / " + links.length : t("research.toc.empty")}</span>
      {query && <button type="button" className="min-h-10 underline" onClick={() => { setQuery(""); search.current?.focus(); }}>{t("research.toc.clear")}</button>}
    </div>}
    <div className="max-h-[42dvh] space-y-1 overflow-y-auto overscroll-contain">
    {visible.map(link => {
      const href = `#research-report-${link.id}`;
      const current = activeId === href;
      return <a key={link.id} href={href} aria-current={current ? "location" : undefined}
        className={cn("block min-h-10 rounded-lg p-2 [overflow-wrap:anywhere] transition-colors hover:bg-muted focus-visible:outline-ring", "style" in link && link.style, current && "bg-muted text-foreground")}>{link.title}</a>;
    })}
    </div>
  </nav>;
}
