import { clipSourceText } from "../../application/research/guided-source-text";
import { z } from "zod";
import { BuiltinWebSearch } from "../agent-run/builtin-web-search";
import { declareOnRequestEgress } from "../egress/local-egress-guard";
import { GUIDED_SEARCH_PAGE_SIZE, ResearchRuntimeError, type GuidedSearchPort } from "../../application/research/guided-runtime-ports";
import { GUIDED_READ_CALL_BUDGET_MS } from "../../application/research/guided-search-budget";
import { canonicalizeResearchUrl, assertPublicDocumentUrl, GoogleGuidedSearch, MAX_DOCUMENT_TEXT, readLimitedBytes } from "./google-guided-search";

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
  const mode = process.env.KERNEL_GUIDED_LOCAL_DISCOVERY;
  const baseline = mode === "builtin"
    ? builtinDiscovery(fetcher) : new GoogleGuidedSearch(fetcher);
  // An explicitly selected local gateway must never silently dispatch to the default proxy.
  if (mode === "1" && !baseline.localDiscovery) throw new ResearchRuntimeError("RESEARCH_SEARCH_NOT_CONFIGURED");
  if (!localUrl?.trim()) return baseline;

  const endpoint = URL.parse(localUrl);
  if (!endpoint || endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
      !endpoint.port || endpoint.pathname !== "/" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new ResearchRuntimeError("RESEARCH_FIRECRAWL_LOCAL_NOT_CONFIGURED");
  }
  const scrapeUrl = new URL("/v2/scrape", endpoint).href;
  return {
    localDiscovery: baseline.localDiscovery,
    search: (query, options) => baseline.search(query, options),
    read: (url, options) => readWithFirecrawl(scrapeUrl, url, fetcher, options?.signal),
  };
}

/** Public search only. The built-in engines never fall back to the configured
 * proxy, and document reads get no loopback exemption from a proxy URL. */
function builtinDiscovery(fetcher: typeof fetch) {
  const engines = new BuiltinWebSearch(fetcher);
  const documents = new GoogleGuidedSearch(fetcher, "");
  return {
    localDiscovery: true,
    read: documents.read.bind(documents),
    async search(query, options) {
      const candidates = await declareOnRequestEgress("web_search", () =>
        engines.researchCandidates(query, options?.signal));
      const seen = new Set<string>();
      const results = [];
      for (const hit of candidates) {
        const url = canonicalizeResearchUrl(hit.identity);
        const content = hit.snippet.trim();
        if (!content || seen.has(url)) continue;
        seen.add(url);
        results.push({ title: hit.title, url, content });
        if (results.length >= GUIDED_SEARCH_PAGE_SIZE) break;
      }
      return results;
    },
  } satisfies GuidedSearchPort;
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
      text: clipSourceText(text, MAX_DOCUMENT_TEXT),
      contentKind,
      truncated: text.length > MAX_DOCUMENT_TEXT || (contentKind === "pdf" && Boolean(data.warning?.includes("local engine has no OCR"))),
    };
  } catch (error) {
    if (error instanceof ResearchRuntimeError) throw error;
    throw new ResearchRuntimeError("RESEARCH_DOCUMENT_UNAVAILABLE");
  }
}
