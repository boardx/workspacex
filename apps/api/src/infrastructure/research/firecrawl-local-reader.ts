import { z } from "zod";
import { ResearchRuntimeError, type GuidedSearchPort } from "../../application/research/guided-runtime-ports";
import { GUIDED_READ_CALL_BUDGET_MS } from "../../application/research/guided-search-budget";
import { assertPublicDocumentUrl, GoogleGuidedSearch, MAX_DOCUMENT_TEXT, readLimitedBytes } from "./google-guided-search";

const scrapeResponse = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: z.string(),
    blocked: z.boolean().optional(),
    source: z.string().optional(),
    warning: z.string().optional(),
    metadata: z.object({
      statusCode: z.number().int().min(200).max(299),
      contentType: z.string().optional(),
      engine: z.string().optional(),
    }),
  }),
});

const maxScrapeResponseBytes = 1_048_576;

export function createGuidedResearchSearch(
  localUrl = process.env.KERNEL_GUIDED_FIRECRAWL_LOCAL_URL,
  fetcher: typeof fetch = fetch,
): GuidedSearchPort {
  const baseline = new GoogleGuidedSearch(fetcher);
  if (!localUrl?.trim()) return baseline;

  const endpoint = URL.parse(localUrl);
  if (!endpoint || endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
      !endpoint.port || endpoint.pathname !== "/" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new ResearchRuntimeError("RESEARCH_FIRECRAWL_LOCAL_NOT_CONFIGURED");
  }
  const scrapeUrl = new URL("/v2/scrape", endpoint).href;
  return {
    search: (query, options) => baseline.search(query, options),
    read: (url, options) => readWithFirecrawl(scrapeUrl, url, fetcher, options?.signal),
  };
}

async function readWithFirecrawl(
  scrapeUrl: string,
  sourceUrl: string,
  fetcher: typeof fetch,
  parentSignal?: AbortSignal,
): Promise<Awaited<ReturnType<NonNullable<GuidedSearchPort["read"]>>>> {
  const deadline = AbortSignal.timeout(GUIDED_READ_CALL_BUDGET_MS);
  const signal = parentSignal ? AbortSignal.any([parentSignal, deadline]) : deadline;
  let url: URL;
  try {
    url = new URL(sourceUrl);
    await assertPublicDocumentUrl(url);
  } catch {
    throw new ResearchRuntimeError("RESEARCH_DOCUMENT_BLOCKED");
  }

  // Firecrawl Local must run with FIRECRAWL_CLOUD=off and private destinations disabled.
  // It validates subsequent redirects and browser subrequests at its own network boundary.
  try {
    const response = await fetcher(scrapeUrl, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.href, formats: ["markdown"] }),
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ResearchRuntimeError("RESEARCH_DOCUMENT_UNAVAILABLE");
    }
    const bytes = await readLimitedBytes(response, maxScrapeResponseBytes);
    const { data } = scrapeResponse.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (data.blocked || data.source === "firecrawl-cloud") throw new ResearchRuntimeError("RESEARCH_DOCUMENT_UNAVAILABLE");
    const text = data.markdown.trim();
    if (!text) throw new ResearchRuntimeError("RESEARCH_DOCUMENT_EMPTY");
    const mime = data.metadata.contentType?.split(";", 1)[0]?.trim().toLowerCase();
    const contentKind = mime === "application/pdf" || data.metadata.engine === "local-pdf"
      ? "pdf"
      : mime === "text/markdown" || mime === "text/plain" ? "text" : "html";
    return {
      text: text.slice(0, MAX_DOCUMENT_TEXT),
      contentKind,
      truncated: text.length > MAX_DOCUMENT_TEXT || (contentKind === "pdf" && Boolean(data.warning?.includes("local engine has no OCR"))),
    };
  } catch (error) {
    if (error instanceof ResearchRuntimeError) throw error;
    throw new ResearchRuntimeError("RESEARCH_DOCUMENT_UNAVAILABLE");
  }
}
