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

  it("bounds the evidence text", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(document("x".repeat(60_001)));
    const result = await createGuidedResearchSearch(endpoint, fetcher).read!(source);
    expect(result.text).toHaveLength(60_000);
    expect(result.truncated).toBe(true);
  });
});
