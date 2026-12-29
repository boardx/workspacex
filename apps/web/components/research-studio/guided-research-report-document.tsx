import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { CitationNavigation } from "./research-citation-navigation";
import { ResearchComparison } from "./research-comparison";
import { useI18n } from "@/lib/i18n/provider";
import { research as C } from "@repo/contracts";
import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { researchWorkspaceStyle } from "./research-workspace-style";
import { cn } from "@/lib/utils";
import { WorkflowActionButton as Button, WorkflowActionBar } from "./research-workflow-actions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { citationHref, reportSectionHeadings, researchReferenceUrl, type ReportDocument, type ReportReference } from "@/lib/research-report-document";
import { computeReportMetrics, extractHostname, formatReferencesBibtex, formatReportAsMarkdown } from "@/lib/research-source-insights";

export { reportSectionHeadings };

export function ResearchReportMarkdown({ text, references, headingPrefix, anchorPrefix = "" }: { text: string; references: ReportReference[]; headingPrefix?: string; anchorPrefix?: string }) {
  const { t } = useI18n();
  const jump = useContext(CitationNavigation);
  const footnotePrefix = useId();
  const scopedFootnote = (id: string) => footnotePrefix + "-" + id.replace(/^user-content-/, "");
  let headingIndex = 0;
  const headingId = () => headingPrefix ? `${headingPrefix}-subsection-${headingIndex++}` : undefined;
  return <div className="chat-markdown min-w-0 break-words text-16 leading-8 [&_p]:text-16 [&_li]:text-16">
    <TooltipProvider>
    <ReactMarkdown remarkRehypeOptions={{ clobberPrefix: "", footnoteLabel: t("research.report.footnotes"), footnoteBackLabel: (index) => t("research.report.backToFootnote", { number: index + 1 }) }} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} skipHtml components={{
      p: ({ children }) => <p className="my-4 leading-8">{children}</p>,
      h1: ({ children }) => <h4 id={headingId()} className="mb-3 mt-7 scroll-mt-6 text-18 font-semibold">{children}</h4>,
      h2: ({ children, id }) => id === "user-content-footnote-label" ? <h4 id={scopedFootnote(id)} className="mt-6 font-semibold">{children}</h4> : <h4 id={headingId()} className="mb-3 mt-7 scroll-mt-6 text-18 font-semibold">{children}</h4>,
      h3: ({ children }) => <h4 id={headingId()} className="mb-3 mt-6 scroll-mt-6 text-16 font-semibold">{children}</h4>,
      h4: ({ children }) => <h5 id={headingId()} className="mb-2 mt-5 scroll-mt-6 text-14 font-semibold">{children}</h5>,
      h5: ({ children }) => <h6 id={headingId()} className="mb-2 mt-4 scroll-mt-6 text-14 font-semibold">{children}</h6>,
      h6: ({ children }) => <h6 id={headingId()} className="mb-2 mt-4 scroll-mt-6 text-12 font-semibold">{children}</h6>,
      li: ({ children, id }) => <li id={id ? scopedFootnote(id) : undefined} className="my-2 leading-8">{children}</li>,
      a: ({ href, children, node, id, "aria-label": label }) => {
        if (href && (node?.properties.dataFootnoteRef !== undefined || node?.properties.dataFootnoteBackref !== undefined)) {
          return <a href={`#${scopedFootnote(href.slice(1))}`} id={id ? scopedFootnote(id) : undefined}
            aria-label={label} aria-describedby={id ? scopedFootnote("footnote-label") : undefined} className="text-primary underline">{children}</a>;
        }
        const citation = references.find((item) => citationHref(item.number) === href);
        if (citation && researchReferenceUrl(citation.url)) {
          const domain = extractHostname(citation.url);
          const tooltip = domain ? `${citation.title} (${domain})` : citation.title;
          const link = <a id={footnotePrefix + "-cite-" + node?.position?.start.offset} href={citation.url} target="_blank" rel="noopener noreferrer" title={jump ? undefined : tooltip}
              aria-label={t("research.report.citation", { number: citation.number, title: citation.title })}
              data-citation-domain={domain} data-testid="research-inline-citation"
              onClick={event => {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
                  && jump?.(citation, event.currentTarget)) event.preventDefault();
              }}
              className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-md bg-primary/10 px-1 py-0.5 font-medium tabular-nums text-primary no-underline transition-colors hover:bg-primary/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {citation.number}
            </a>;
          return <sup className="mx-0.5 inline-block whitespace-nowrap align-super text-xs leading-none">
            {jump ? <Tooltip>
              <TooltipTrigger asChild>{link}</TooltipTrigger>
              <TooltipContent collisionPadding={12} className="max-w-60 break-words text-xs leading-5">
                {tooltip}<span className="block">{t("research.sources.linkHint")}</span>
              </TooltipContent>
            </Tooltip> : link}
          </sup>;
        }
        if (href && /^#research-report-[a-z0-9-]+$/.test(href)) return <a href={`#${anchorPrefix}${href.slice(1)}`} className="text-primary underline">{children}</a>;
        const url = href && researchReferenceUrl(href) ? href : null;
        return url ? <a href={url} target="_blank" rel="noopener noreferrer" className="break-words text-primary underline underline-offset-4 transition-colors hover:decoration-primary focus-visible:outline-ring">{children}</a> : <span>{children}</span>;
      },
      img: ({ alt }) => <span>{alt}</span>,
      table: ResearchComparison,
    }}>{text}</ReactMarkdown>
    </TooltipProvider>
  </div>;
}

export function chapterBody(body: string, title: string) {
  const heading = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+([^\n]+)(?:\n+|$)/.exec(body) ?? /^(?:[ \t]*\r?\n)* {0,3}(\S[^\n]*)\r?\n {0,3}(?:=+|-+)[ \t]*(?:\r?\n+|$)/.exec(body);
  return heading && heading[1]!.trim() === title.trim() ? body.slice(heading[0].length) : body;
}

export function GuidedResearchReportDocument({ document, compact = false, provisional = false, historical = false, idPrefix = "", limitations, actions, fileActions, moreActions, onRegenerate, regenerateDisabled = false }: { document: ReportDocument; compact?: boolean; provisional?: boolean; historical?: boolean; idPrefix?: string; title?: string; limitations?: string; actions?: ReactNode; fileActions?: ReactNode; moreActions?: ReactNode; validationNotice?: ReactNode; onRegenerate?: () => void; regenerateDisabled?: boolean }) {
  const { t, locale } = useI18n();
  const headings = document.headings ?? C.guidedResearchReportFraming({ topic: document.title, goal: document.summary, focus: document.introduction ?? "" }).headings;
  const root = useRef<HTMLElement>(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"markdown" | "bibtex" | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  const anchorId = (id: string) => `${idPrefix}${id}`;
  const metrics = useMemo(() => computeReportMetrics(document), [document]);
  const anchors = useMemo(() => [
    ...(document.summary ? [{ id: "research-report-summary", title: headings.summary }] : []),
    ...(document.introduction ? [{ id: "research-report-introduction", title: headings.introduction }] : []),
    ...document.sections.flatMap((section, index) => [{ id: `research-report-section-${index}`, title: `${index + 1}. ${section.title}` }, ...reportSectionHeadings(chapterBody(section.body, section.title)).map((heading) => ({ id: `research-report-section-${index}-subsection-${heading.index}`, title: heading.title, subsection: true }))]),
    ...(document.conclusion ? [{ id: "research-report-conclusion", title: headings.conclusion }] : []),
    ...(document.references.length ? [{ id: "research-report-references", title: headings.references }] : []),
  ], [document, headings]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !root.current || anchors.length === 0) return;
    const targets = anchors
      .map((a) => root.current?.querySelector(`#${CSS.escape(idPrefix + a.id)}`))
      .filter((el): el is Element => Boolean(el));
    if (targets.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible?.target.id) setActiveAnchor(visible.target.id);
      },
      { rootMargin: "0px 0px -70% 0px", threshold: 0.1 },
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [anchors, idPrefix]);

  const [copyFailed, setCopyFailed] = useState(false);
  const [copying, setCopying] = useState(false);
  useEffect(() => {
    if (!copiedMode) return;
    const timer = window.setTimeout(() => setCopiedMode(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedMode]);

  const handleCopy = async (mode: "markdown" | "bibtex") => {
    setCopyFailed(false);
    setCopiedMode(null);
    setCopying(true);
    try {
      const text = mode === "markdown" ? formatReportAsMarkdown(document) : formatReferencesBibtex(document.references);
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
    } catch {
      setCopyFailed(true);
    } finally {
      setCopying(false);
    }
  };

  return <div className="space-y-6">{historical && !compact && <p className="text-12 text-muted-foreground">{t("research.report.history")}</p>}<article ref={root} className={cn(!compact && researchWorkspaceStyle.report, "mx-auto w-full")} data-testid={anchorId(provisional ? "research-report-preview-text" : "research-report-document")}>
    <header className="min-w-0 break-words border-b border-border pb-6 pt-3 xl:col-start-2">
      <h2 className="text-24 font-semibold leading-relaxed tracking-tight sm:text-30">{document.title || t("research.node.report")}</h2>
      {!provisional && (
        <div data-report-ui data-testid="research-report-metrics-bar" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span>{t("research.history.words", { count: metrics.wordCount.toLocaleString(locale) })}</span>
            <span>·</span>
            <span>{t("research.history.read", { count: metrics.readingMinutes })}</span>
            <span>·</span>
            <span>{t("research.history.chapters", { count: metrics.chapterCount })}</span>
            <span>·</span>
            <span>{t("research.history.refs", { count: metrics.referenceCount })}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-report-ui
              disabled={copying} data-testid="research-copy-markdown"
              onClick={() => { void handleCopy("markdown"); }}
              className="min-h-10 rounded-lg border border-border bg-background px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {copiedMode === "markdown" ? t("research.history.copied") : t("research.history.copy")} Markdown
            </button>
            {document.references.length > 0 && (
              <button
                type="button"
                data-report-ui
                disabled={copying} data-testid="research-copy-bibtex"
                onClick={() => { void handleCopy("bibtex"); }}
                className="min-h-10 rounded-lg border border-border bg-background px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {copiedMode === "bibtex" ? t("research.history.copied") : t("research.history.copy")} BibTeX
              </button>
            )}
          </div>
        </div>
      )}
      {copyFailed && <p role="alert" className="mt-2 text-sm text-destructive">{t("research.history.failed")}</p>}
      <span role="status" className="sr-only">{copiedMode && t("research.history.copied") + " " + (copiedMode === "markdown" ? "Markdown" : "BibTeX")}</span>
      {!provisional && limitations && <p className="mt-3 rounded-md border border-destructive/40 bg-muted p-3 text-sm text-background-foreground" data-testid="research-report-limitations">{limitations}</p>}
    </header>
    {!compact && anchors.length > 0 && <nav aria-label={t("research.report.contentsLabel")} className="min-w-0 border-b border-border pb-5 xl:sticky xl:top-6 xl:col-start-1 xl:row-start-2 xl:max-h-[calc(100vh-5rem)] xl:self-start xl:overflow-y-auto xl:border-b-0 xl:border-r xl:pr-5"><div className="flex items-center justify-between"><h3 className="text-14 font-semibold">{t("research.report.contents")}</h3><button type="button" data-report-ui aria-expanded={contentsOpen} aria-controls={anchorId("research-report-contents")} onClick={() => setContentsOpen(!contentsOpen)} className="rounded-sm px-2 py-1 text-12 text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring xl:hidden">{t(contentsOpen ? "research.report.collapse" : "research.report.expand")}</button></div><ol id={anchorId("research-report-contents")} className={`${contentsOpen ? "block" : "hidden"} mt-4 space-y-2 text-12 leading-relaxed xl:block`}>{anchors.map((anchor) => { const fullId = anchorId(anchor.id); const isActive = activeAnchor === fullId; return <li key={anchor.id}><a href={`#${fullId}`} aria-current={isActive ? "location" : undefined} className={cn("block rounded-sm transition-colors hover:text-background-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", "subsection" in anchor ? "pl-3 text-11" : "", isActive ? "font-semibold text-primary" : "text-muted-foreground")}>{anchor.title}</a></li>; })}</ol></nav>}
    <div className="min-w-0 space-y-10 xl:col-start-2 xl:row-start-2">
    {document.summary && <section id={anchorId("research-report-summary")} className="scroll-mt-6 space-y-3 border-l-2 border-primary pl-5"><h3 className="text-18 font-semibold">{headings.summary}</h3><ResearchReportMarkdown anchorPrefix={idPrefix} text={document.summary} references={document.references} /></section>}
    {document.introduction && <section id={anchorId("research-report-introduction")} className="scroll-mt-6 space-y-3" data-testid="research-report-introduction"><h3 className="text-20 font-semibold">{headings.introduction}</h3><ResearchReportMarkdown anchorPrefix={idPrefix} text={document.introduction} references={document.references} /></section>}
    {document.sections.map((section, index) => <section id={anchorId(`research-report-section-${index}`)} key={`${section.sectionId}-${index}`} className="min-w-0 scroll-mt-6 space-y-4 border-t border-border pt-8" data-testid="research-report-chapter"><h3 className="text-20 font-semibold leading-relaxed">{index + 1}. {section.title}</h3><ResearchReportMarkdown anchorPrefix={idPrefix} text={chapterBody(section.body, section.title)} references={document.references} headingPrefix={anchorId(`research-report-section-${index}`)} /></section>)}
    {document.conclusion && <section id={anchorId("research-report-conclusion")} className="scroll-mt-6 space-y-3 border-t border-border pt-8" data-testid="research-report-conclusion"><h3 className="text-20 font-semibold">{headings.conclusion}</h3><ResearchReportMarkdown anchorPrefix={idPrefix} text={document.conclusion} references={document.references} /></section>}
    {document.references.length > 0 && <section id={anchorId("research-report-references")} className="scroll-mt-6 space-y-3 border-t border-border pt-8" aria-label={headings.references} data-testid="research-report-references"><h3 className="text-18 font-semibold">{headings.references}</h3><ol className="list-decimal space-y-3 pl-5 text-12 leading-relaxed">{document.references.map((reference) => <li key={reference.number} id={anchorId(`research-reference-${reference.number}`)}><a href={reference.url} target="_blank" rel="noopener noreferrer" className="break-words text-primary underline underline-offset-2 transition-colors hover:decoration-primary">{reference.title}</a>{!compact && <p className="mt-1 break-all text-muted-foreground">{reference.url}</p>}</li>)}</ol></section>}
    </div>
  </article>{!historical && <><WorkflowActionBar placement="footer" data-testid="research-report-actions"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" aria-label={t("research.report.more")} data-testid="research-report-more-actions">{t("research.report.more")}</Button></DropdownMenuTrigger><DropdownMenuContent align="end">{moreActions}{moreActions && onRegenerate && <DropdownMenuSeparator />}{onRegenerate && <DropdownMenuItem disabled={regenerateDisabled} onSelect={onRegenerate}>{t("research.report.regenerate")}</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>{fileActions}{actions}</WorkflowActionBar></>}</div>;
}
