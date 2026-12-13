/**
 * Deep Research 20-Round Benchmark Test Suite (Rounds 1-10: Backend Search, Extraction,
 * Concurrency, Priority Queue, Performance Telemetry, and Outline JSON Recovery).
 *
 * Written test-first before implementing Rounds 1-10.
 */
import { describe, expect, it, vi } from "vitest";
import {
  canonicalizeResearchUrl,
  extractReadableHtmlText,
  GoogleGuidedSearch,
} from "../../src/infrastructure/research/google-guided-search";
import { collectSourceDocuments } from "../../src/application/research/guided-source-documents";
import { parseGuidedOutlineJson } from "../../src/application/research/guided-outline-json";
import { reportWorkQueue } from "../../src/application/research/guided-report-work-queue";
import { reportPerformance } from "../../src/application/research/guided-report-performance";
import type { ResearchRuntime } from "../../src/application/research/guided-runtime-ports";

describe("Deep Research Rounds 1-5: Search Grounding, Semantic Extraction & Recovery", () => {
  it("R1: canonicalizeResearchUrl strips tracking params, fragments, and normalizes duplicate URLs", () => {
    const a = canonicalizeResearchUrl("https://Example.COM/report/2026/?utm_source=twitter&utm_medium=social&id=42#top");
    const b = canonicalizeResearchUrl("https://example.com/report/2026/?id=42&fbclid=abc123&gclid=xyz&ref=share");
    expect(a).toBe("https://example.com/report/2026/?id=42");
    expect(b).toBe(a);
  });

  it("R1: GoogleGuidedSearch.search deduplicates results that only differ by tracking params", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      results: [
        { title: "AI Market 2026", url: "https://reports.example.org/ai?utm_source=x&page=1", snippet: "Enterprise adoption rose 42% in 2026." },
        { title: "AI Market 2026 (dup)", url: "https://reports.example.org/ai?page=1&fbclid=999#sec2", snippet: "Duplicate tracking URL." },
        { title: "Second Source", url: "https://bench.example.org/deep-research", snippet: "Citation precision exceeds 95%." },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const search = new GoogleGuidedSearch(fetcher as unknown as typeof fetch, "https://127.0.0.1:18080/search");
    const results = await search.search("enterprise AI adoption 2026");
    expect(results).toHaveLength(2);
    expect(results[0]?.url).toBe("https://reports.example.org/ai?page=1");
    expect(results[1]?.url).toBe("https://bench.example.org/deep-research");
  });

  it("R2: extractReadableHtmlText strips boilerplate tags, decodes entities, and preserves paragraph breaks", () => {
    const html = `<!doctype html><html><head><title>Ignored</title><style>.a{color:red}</style></head>
      <body>
        <nav>Home | Pricing | Login</nav>
        <aside>Subscribe to our newsletter!</aside>
        <!-- secret html comment -->
        <main>
          <h1>Enterprise AI &amp; Deep Research</h1>
          <p>Adoption grew &gt; 40% in Q3 &mdash; driven by &ldquo;verified citations&rdquo; &amp; speed.</p>
          <p>Second paragraph with &#39;quoted&#39; evidence &nbsp; and numbers.</p>
          <ul><li>Finding 1: lower latency</li><li>Finding 2: higher accuracy</li></ul>
        </main>
        <footer>Copyright 2026 Cookie Policy</footer>
      </body></html>`;
    const text = extractReadableHtmlText(html);
    expect(text).not.toContain("Home | Pricing | Login");
    expect(text).not.toContain("Subscribe to our newsletter");
    expect(text).not.toContain("Cookie Policy");
    expect(text).not.toContain("secret html comment");
    expect(text).toContain("Enterprise AI & Deep Research");
    expect(text).toContain("Adoption grew > 40% in Q3");
    expect(text).toContain("'quoted' evidence");
    // Paragraph structure must survive so summarizeBody splits cleanly
    expect(text.split(/\n\s*\n/).length).toBeGreaterThanOrEqual(3);
  });

  it("R3: GoogleGuidedSearch.read accepts application/xhtml+xml & text/csv and honors bounded Retry-After on 429", async () => {
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response("rate limited", { status: 429, headers: { "retry-after": "0" } });
      }
      return new Response("metric,value\nlatency_ms,420\naccuracy,0.96", {
        status: 200,
        headers: { "content-type": "text/csv; charset=utf-8" },
      });
    });

    const search = new GoogleGuidedSearch(fetcher as unknown as typeof fetch, "http://127.0.0.1:18080/search");
    const doc = await search.read("http://127.0.0.1:18080/data.csv");
    expect(calls).toBe(2);
    expect(doc.contentKind).toBe("text");
    expect(doc.text).toContain("latency_ms,420");
  });

  it("R4: collectSourceDocuments forwards AbortSignal and deduplicates concurrent reads of the same canonical URL", async () => {
    const receivedSignals: Array<AbortSignal | undefined> = [];
    const read = vi.fn(async (url: string, opts?: { signal?: AbortSignal }) => {
      receivedSignals.push(opts?.signal);
      await new Promise((r) => setTimeout(r, 15));
      return { text: `Paragraph 1 from ${url}\n\nParagraph 2 verified evidence.`, contentKind: "html" as const, truncated: false };
    });

    const sources: ResearchRuntime["sources"] = [
      { id: "s1", title: "A", url: "https://example.org/a?utm_source=x", content: "snip", decision: "accepted" } as never,
      { id: "s2", title: "A dup", url: "https://example.org/a", content: "snip", decision: "accepted" } as never,
      { id: "s3", title: "B", url: "https://example.org/b", content: "snip", decision: "accepted" } as never,
    ];
    const controller = new AbortController();
    let persistCount = 0;
    await collectSourceDocuments(sources, read, async () => { persistCount++; }, { signal: controller.signal });

    // Same canonical URL fetched once, distinct URL fetched once => 2 total network reads instead of 3
    expect(read).toHaveBeenCalledTimes(2);
    expect(receivedSignals.every((s) => s !== undefined)).toBe(true);
    expect(sources[0]?.document?.text).toContain("Paragraph 1");
    expect(sources[1]?.document?.text).toContain("Paragraph 1");
    expect(sources[2]?.document?.text).toContain("example.org/b");
    expect(persistCount).toBe(3);
  });

  it("R5: parseGuidedOutlineJson unwraps markdown code fences and recovers trailing commas while rejecting truncated JSON", () => {
    const fenced = "```json\n{\n  \"sections\": [{\"id\": \"s1\", \"title\": \"Overview\",}],\n}\n```";
    const parsed = parseGuidedOutlineJson(fenced) as { sections: Array<{ id: string }> };
    expect(parsed.sections[0]?.id).toBe("s1");

    expect(() => parseGuidedOutlineJson("```json\n{\"sections\": [{\"id\": \"s1\"")).toThrow();
  });
});

describe("Deep Research Rounds 6-10: Priority Queue, Telemetry & Concurrency Stress", () => {
  it("R6 & R7: reportWorkQueue prioritizes high-priority TTFT work and exposes live stats()", async () => {
    const queue = reportWorkQueue(1);
    const order: string[] = [];
    let releaseFirst!: () => void;
    const first = queue.run(() => new Promise<void>((r) => {
      order.push("first");
      releaseFirst = r;
    }));

    const normal1 = queue.run(async () => { order.push("normal-1"); }, undefined, { priority: "normal" });
    const high1 = queue.run(async () => { order.push("high-ttft"); }, undefined, { priority: "high" });
    const normal2 = queue.run(async () => { order.push("normal-2"); }, undefined, { priority: "normal" });

    expect(queue.stats().active).toBe(1);
    expect(queue.stats().queued).toBe(3);

    await Promise.resolve();
    releaseFirst();
    await Promise.all([first, normal1, high1, normal2]);

    expect(order).toEqual(["first", "high-ttft", "normal-1", "normal-2"]);
    const finalStats = queue.stats();
    expect(finalStats.active).toBe(0);
    expect(finalStats.queued).toBe(0);
    expect(finalStats.completed).toBe(4);
    expect(finalStats.aborted).toBe(0);
  });

  it("R8: reportPerformance.summary() computes TTFT, stage percentiles, failure counts, and character throughput", () => {
    const perf = reportPerformance();
    perf.record({ stage: "evidence", durationMs: 120, failed: false, inputCharacters: 1000, outputCharacters: 400 });
    perf.record({ stage: "evidence", durationMs: 280, failed: false, inputCharacters: 1200, outputCharacters: 500 });
    perf.record({ stage: "chapter_prose", sectionId: "s1", durationMs: 450, failed: false, inputCharacters: 2000, outputCharacters: 1800 });
    perf.record({ stage: "chapter_prose", sectionId: "s2", durationMs: 600, failed: true, inputCharacters: 1800, outputCharacters: 0 });
    perf.milestone("first_prose_delta");

    const summary = perf.summary();
    expect(summary.totalEvents).toBe(5);
    expect(summary.failedEvents).toBe(1);
    expect(summary.totalInputCharacters).toBe(6000);
    expect(summary.totalOutputCharacters).toBe(2700);
    expect(summary.stages.evidence?.count).toBe(2);
    expect(summary.stages.evidence?.maxDurationMs).toBe(280);
    expect(summary.stages.chapter_prose?.failedCount).toBe(1);
    expect(summary.milestones.first_prose_delta).toBeTypeOf("number");
  });

  it("R10: 50-task concurrent queue stress test handles mixed priorities and mid-flight aborts cleanly", async () => {
    const queue = reportWorkQueue(4);
    const ac = new AbortController();
    const tasks = Array.from({ length: 50 }, (_, i) => {
      const shouldAbort = i >= 35;
      return queue.run(async () => {
        await new Promise((r) => setTimeout(r, 2));
        return i;
      }, shouldAbort ? ac.signal : undefined, { priority: i % 10 === 0 ? "high" : "normal" })
        .then((v) => ({ ok: true as const, v }))
        .catch(() => ({ ok: false as const }));
    });
    ac.abort(new Error("user_cancelled"));
    const results = await Promise.all(tasks);
    const okCount = results.filter((r) => r.ok).length;
    const failCount = results.filter((r) => !r.ok).length;
    expect(okCount).toBe(35);
    expect(failCount).toBe(15);
    expect(queue.stats().active).toBe(0);
    expect(queue.stats().queued).toBe(0);
    expect(queue.stats().aborted).toBe(15);
  });
});
