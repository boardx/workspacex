/**
 * Deep Research 20-Round Benchmark Test Suite (Rounds 9, 11-18: Frontend Usability,
 * Source Insights, Copy Markdown, BibTeX Export, Source Filtering, Inline Citation Preview,
 * and TOC Active Section Highlighting).
 *
 * Written test-first before implementing Rounds 11-18.
 */
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { GuidedResearchReportDocument } from "@/components/research-studio/guided-research-report-document";
import { GuidedResearchSourceWorkspace } from "@/components/research-studio/guided-research-source-workspace";
import {
  computeReportMetrics,
  computeSourceInsights,
  formatReportAsMarkdown,
  formatReferencesBibtex,
} from "@/lib/research-source-insights";
import type { ReportDocument } from "@/lib/research-report-document";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";

function wrap(ui: React.ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

const SAMPLE_DOC: ReportDocument = {
  title: "Enterprise AI Deep Research 2026",
  summary: "Enterprise adoption accelerated in 2026 with verified citations [1](#research-reference-1).",
  introduction: "This report benchmarks Deep Research reliability across 3 enterprise teams.",
  sections: [
    {
      sectionId: "sec-1",
      title: "Market Landscape",
      body: "## Market Landscape\n\n### Adoption Trends\n\nRevenue grew 42% year-over-year [1](#research-reference-1) across regulated industries [2](#research-reference-2).",
    },
    {
      sectionId: "sec-2",
      title: "Architecture & Latency",
      body: "### Streaming Pipeline\n\nParallel chapter synthesis reduced TTFT by 58% [2](#research-reference-2).",
    },
  ],
  conclusion: "Grounded citations and sub-second streaming define 9/10 Deep Research quality.",
  references: [
    { number: 1, title: "Enterprise AI Adoption Report 2026", url: "https://reports.example.org/ai-2026" },
    { number: 2, title: "Low-Latency Streaming Benchmarks", url: "https://bench.example.net/streaming" },
  ],
};

describe("Deep Research Rounds 11-13: Source Insights, Clean Markdown & BibTeX Export", () => {
  it("R11: computeReportMetrics calculates word count, reading minutes, chapters, and source count", () => {
    const metrics = computeReportMetrics(SAMPLE_DOC);
    expect(metrics.chapterCount).toBe(2);
    expect(metrics.referenceCount).toBe(2);
    expect(metrics.wordCount).toBeGreaterThan(30);
    expect(metrics.readingMinutes).toBeGreaterThanOrEqual(1);
  });

  it("R11: computeSourceInsights calculates unique domains and full-text verification rate", () => {
    const insights = computeSourceInsights([
      { id: "1", url: "https://reports.example.org/a", decision: "accepted", document: { text: "Full text" } },
      { id: "2", url: "https://reports.example.org/b", decision: "accepted", document: { text: "Full text 2" } },
      { id: "3", url: "https://bench.example.net/c", decision: "accepted" },
      { id: "4", url: "https://excluded.example.com/d", decision: "excluded" },
    ] as never);
    expect(insights.activeCount).toBe(3);
    expect(insights.fullTextVerifiedCount).toBe(2);
    expect(insights.snippetOnlyCount).toBe(1);
    expect(insights.uniqueDomainCount).toBe(2);
  });

  it("R12: formatReportAsMarkdown produces clean copy-ready Markdown with canonical references", () => {
    const md = formatReportAsMarkdown(SAMPLE_DOC);
    expect(md).toContain("# Enterprise AI Deep Research 2026");
    expect(md).toContain("## 1. Market Landscape");
    expect(md).toContain("## 2. Architecture & Latency");
    expect(md).toContain("[1] Enterprise AI Adoption Report 2026 — https://reports.example.org/ai-2026");
    expect(md).not.toContain("#research-reference-1");
    expect(md).toContain("[1]");
  });

  it("R13: formatReferencesBibtex generates valid BibTeX entries for all report references", () => {
    const bib = formatReferencesBibtex(SAMPLE_DOC.references);
    expect(bib).toContain("@misc{workspacex_ref_1,");
    expect(bib).toContain("title = {Enterprise AI Adoption Report 2026}");
    expect(bib).toContain("howpublished = {\\url{https://reports.example.org/ai-2026}}");
    expect(bib).toContain("@misc{workspacex_ref_2,");
  });
});

describe("Deep Research Rounds 14-15: Source Workspace Filter, Badges & Direct Link", () => {
  const runtimeState = {
    sources: [
      {
        id: "src-1",
        title: "Enterprise AI Adoption Report 2026",
        url: "https://reports.example.org/ai-2026",
        content: "Snippet about enterprise adoption.",
        decision: "accepted",
        document: { url: "https://reports.example.org/ai-2026", summary: "Full text summary of AI adoption.", text: "Full text", retrievedAt: "2026-12-14T00:00:00Z", contentKind: "html", truncated: false, contentHash: "abc" },
      },
      {
        id: "src-2",
        title: "Low-Latency Streaming Benchmarks",
        url: "https://bench.example.net/streaming",
        content: "Snippet about streaming latency.",
        decision: "accepted",
      },
    ],
  } as unknown as GuidedResearchRuntime;

  it("R14 & R15: renders source coverage bar, domain pills, full-text vs snippet badges, and live keyword filter", () => {
    wrap(<GuidedResearchSourceWorkspace state={runtimeState} actions={null} />);

    expect(screen.getByTestId("research-source-insights-bar")).toBeTruthy();
    expect(screen.getByTestId("research-source-badge-src-1")).toBeTruthy();
    expect(screen.getByTestId("research-source-badge-src-2")).toBeTruthy();
    expect(screen.getByTestId("research-source-open-src-1")).toHaveAttribute("href", "https://reports.example.org/ai-2026");

    const filterInput = screen.getByTestId("research-source-filter-input");
    fireEvent.change(filterInput, { target: { value: "bench.example.net" } });

    expect(screen.queryByTestId("research-source-description-src-1")).toBeNull();
    expect(screen.getByTestId("research-source-description-src-2")).toBeTruthy();
    expect(screen.getByText("2.")).toBeVisible();
    fireEvent.change(filterInput, { target: { value: "ＢＥＮＣＨ   example.net" } });
    expect(screen.getByTestId("research-source-description-src-2")).toBeVisible();
    fireEvent.change(filterInput, { target: { value: "missing-result" } });
    expect(screen.getByText(/没有匹配的资料|No matching sources/)).toBeVisible();
    fireEvent.keyDown(filterInput, { key: "Escape" });
    expect(filterInput).toHaveFocus();
    expect(screen.getByTestId("research-source-description-src-1")).toBeVisible();
  });
});

describe("Deep Research Rounds 16-18: Report Metrics Bar, Copy Markdown, Interactive Citations & TOC", () => {
  it("R16 & R17: renders report metrics bar, one-click Copy Markdown, and interactive citation pills with preview", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    wrap(<GuidedResearchReportDocument document={SAMPLE_DOC} />);

    const metricsBar = screen.getByTestId("research-report-metrics-bar");
    expect(metricsBar.textContent).toContain("2");

    const copyBtn = screen.getByTestId("research-copy-markdown");
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("# Enterprise AI Deep Research 2026");

    const citations = screen.getAllByTestId("research-inline-citation");
    expect(citations.length).toBeGreaterThanOrEqual(2);
    expect(citations[0]).toHaveAttribute("data-citation-domain", "reports.example.org");
  });
});
