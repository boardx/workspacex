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
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const anchors = Array.from(nav.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])
      .map(link => document.getElementById(link.hash.slice(1))).filter((el): el is HTMLElement => !!el).reverse();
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
        const readingLine = headerHeight + 1.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) + 2;
        const target = anchors.find(el => el.getBoundingClientRect().top <= readingLine);
        if (target) setHash(`#${target.id}`);
      });
    };
    sync();
    window.addEventListener("hashchange", sync);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("hashchange", sync);
      document.removeEventListener("scroll", onScroll, true);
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
  return <nav ref={nav} aria-label={t("research.live.reportContents")} className="space-y-1 text-sm text-muted-foreground">
    {links.map((link, index) => {
      const href = `#research-report-${link.id}`;
      const current = hash ? hash === href : index === 0;
      return <a key={link.id} href={href} aria-current={current ? "location" : undefined}
        className={cn("block rounded p-2", "style" in link && link.style, current && "bg-muted text-foreground")}>{link.title}</a>;
    })}
  </nav>;
}
