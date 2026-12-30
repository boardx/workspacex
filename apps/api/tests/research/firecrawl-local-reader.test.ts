import { afterEach, describe, expect, it, vi } from "vitest";
import { createGuidedResearchSearch } from "../../src/infrastructure/research/firecrawl-local-reader";
import { GoogleGuidedSearch } from "../../src/infrastructure/research/google-guided-search";

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn().mockResolvedValue([{ address: "93.184.215.14", family: 4 }]) }));
vi.mock("node:dns/promises", () => ({ lookup }));

const source = "https://example.org/policy";
const endpoint = "http://127.0.0.1:3002";
const document = (markdown: string, contentType = "text/html", statusCode = 200) =>
  Response.json({ success: true, data: { markdown, metadata: { contentType, statusCode } } });

afterEach(() => vi.unstubAllEnvs());

describe("guided research Firecrawl Local experiment", () => {
  it("selects the existing search and reader by default", () => {
    vi.stubEnv("KERNEL_GUIDED_FIRECRAWL_LOCAL_URL", undefined);
    expect(createGuidedResearchSearch()).toBeInstanceOf(GoogleGuidedSearch);
  });

  it("keeps the Google search results and uses Firecrawl only for source reads", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ results: [{ url: source, title: "Policy", snippet: "Excerpt" }] }))
      .mockResolvedValueOnce(document("# Policy\n\nOriginal evidence.", "application/pdf"));
    const provider = createGuidedResearchSearch(endpoint, fetcher);
    expect(await provider.search("policy")).toEqual([{ url: source, title: "Policy", content: "Excerpt" }]);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("q=policy");
    await expect(provider.read!(source)).resolves.toEqual({
      text: "# Policy\n\nOriginal evidence.", contentKind: "pdf", truncated: false,
    });
    const [url, options] = fetcher.mock.calls[1]!;
    expect(String(url)).toBe(endpoint + "/v2/scrape");
    expect(options).toMatchObject({ method: "POST", redirect: "error" });
    expect(JSON.parse(String(options?.body))).toEqual({ url: source, formats: ["markdown"] });
  });

  it("rejects non-loopback service configuration", () => {
    expect(() => createGuidedResearchSearch("https://api.firecrawl.dev")).toThrow("RESEARCH_FIRECRAWL_LOCAL_NOT_CONFIGURED");
  });

  it("does not send a private source URL to the provider", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(createGuidedResearchSearch(endpoint, fetcher).read!("http://127.0.0.1/file"))
      .rejects.toMatchObject({ reasonCode: "RESEARCH_DOCUMENT_BLOCKED" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not use an upstream error page as evidence", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(document("Access denied", "text/html", 403));
    await expect(createGuidedResearchSearch(endpoint, fetcher).read!(source))
      .rejects.toMatchObject({ reasonCode: "RESEARCH_DOCUMENT_UNAVAILABLE" });
  });

  it("marks PDFs with unreadable scanned pages as incomplete", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      success: true,
      data: {
        markdown: "Readable first page",
        metadata: { statusCode: 200, engine: "local-pdf" },
        warning: "1 page(s) of this PDF are scanned images; the local engine has no OCR, so their text is missing.",
      },
    }));
    await expect(createGuidedResearchSearch(endpoint, fetcher).read!(source))
      .resolves.toMatchObject({ contentKind: "pdf", truncated: true });
  });

  it.each([[60_000, "x"], [59_999, "🍊"]] as const)("bounds the evidence text at %i complete characters", async (size, suffix) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(document("x".repeat(size) + suffix));
    const result = await createGuidedResearchSearch(endpoint, fetcher).read!(source);
    expect(result.text).toBe("x".repeat(size));
    expect(result.truncated).toBe(true);
  });
});

describe("built-in local candidate discovery", () => {
  it("searches public engines directly, deduplicates and limits results without using the proxy", async () => {
    vi.stubEnv("KERNEL_GUIDED_LOCAL_DISCOVERY", "builtin");
    vi.stubEnv("KERNEL_GUIDED_SEARCH_URL", endpoint);
    const fetcher = vi.fn<typeof fetch>(async address => {
      const url = new URL(String(address));
      if (url.hostname === "html.duckduckgo.com") return new Response("unavailable", { status: 429 });
      if (url.hostname === "api.mwmbl.org") return Response.json({ results: [
        { url: source, title: "Original", content: "Original abstract" },
        { url: source + "?utm_source=test", title: "Duplicate", content: "Other" },
        { url: source + "/blank", title: "Missing", content: "" },
        ...Array.from({ length: 14 }, (_, i) => ({ url: source + "/" + i, title: "Paper", content: "Abstract" })),
      ] });
      return Response.json({ pages: [{ key: "Learning", title: "Learning", excerpt: "Related concept" }] });
    });
    const port = createGuidedResearchSearch("", fetcher);
    expect(port.localDiscovery).toBe(true);
    const hits = await port.search("Learning");
    expect(hits).toHaveLength(10);
    expect(hits[0]).toEqual({ url: source, title: "Original", content: "Original abstract" });
    expect(hits[1]?.url).toBe("https://en.wikipedia.org/wiki/Learning");
    expect(new Set(hits.map(hit => hit.url)).size).toBe(10);
    expect(hits.every(hit => hit.content.length > 0)).toBe(true);
    expect(fetcher.mock.calls.map(([address]) => new URL(String(address)).hostname).sort())
      .toEqual(["api.mwmbl.org", "en.wikipedia.org", "html.duckduckgo.com"]);
    await expect(port.read!(endpoint + "/private")).rejects.toMatchObject({ reasonCode: "RESEARCH_DOCUMENT_BLOCKED" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("propagates cancellation to engine requests and stops waiting chapters before dispatch", async () => {
    vi.stubEnv("KERNEL_GUIDED_LOCAL_DISCOVERY", "builtin");
    const controller = new AbortController();
    const fetcher = vi.fn<typeof fetch>((_, options) => new Promise((_, reject) => {
      options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true });
    }));
    const port = createGuidedResearchSearch(endpoint, fetcher);
    const pending = ["one", "two"].map(query => port.search(query, { signal: controller.signal }));
    controller.abort();
    const outcomes = await Promise.allSettled(pending);
    expect(outcomes.every(item => item.status === "rejected")).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every(([, options]) => options?.signal?.aborted)).toBe(true);
  });
});

it.each([undefined, "https://example.org/search"])("rejects explicit local gateway mode without a loopback provider (%s)", url => {
  vi.stubEnv("KERNEL_GUIDED_LOCAL_DISCOVERY", "1");
  vi.stubEnv("KERNEL_GUIDED_SEARCH_URL", url);
  expect(() => createGuidedResearchSearch("")).toThrow("RESEARCH_SEARCH_NOT_CONFIGURED");
});
