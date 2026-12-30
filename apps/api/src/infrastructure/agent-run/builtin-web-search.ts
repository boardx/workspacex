import { setTimeout as delay } from "node:timers/promises";
import { createDocument } from "domino";
import { z } from "zod";
import {
  FREE_WEB_SEARCH_ENGINES, FreeWebSearchEngine, STANDARD_WEB_LIMITS as limits, type WebSearchInput,
} from "@repo/contracts/standard-web-tools";
import { StandardWebFailure } from "../../domain/agent-run/standard-web-failure";
import { assertMcpEndpointAllowed } from "../../domain/mcp/remote-endpoint-guard";

type Engine = z.infer<typeof FreeWebSearchEngine>;
type Candidate = { url: string; title: string; snippet: string };
type Hit = Candidate & { identity: string; engines: Engine[] };
const userAgent = "WorkspaceX-Search/1.0 (https://github.com/boardx/workspacex/issues)";
const minInterval: Record<Engine, number> = { duckduckgo: 1_000, mwmbl: 1_000, wikipedia: 0 };

const wikiPage = z.object({
  key: z.string(), title: z.string(), excerpt: z.string().nullish(),
});
const webPage = z.object({ url: z.string(), title: z.string(), content: z.string().nullish() });
const list = z.object({ results: z.array(z.unknown()) });
const wikiList = z.object({ pages: z.array(z.unknown()) });

async function readBody(response: Response): Promise<string> {
  if (!response.body) throw new StandardWebFailure("no_content");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > limits.maxResponseBytes) throw new StandardWebFailure("too_large");
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function duckResults(body: string, endpoint: URL): Candidate[] {
  const doc = createDocument(body);
  if (doc.querySelector("#challenge-form, .anomaly-modal")) throw new StandardWebFailure("upstream_refused");
  const results = Array.from(doc.querySelectorAll(".result")).slice(0, 20);
  if (!results.length && !doc.querySelector(".no-results, .result--no-result")) {
    throw new StandardWebFailure("unsupported_content");
  }
  return results.flatMap(result => {
    if (result.classList.contains("result--ad")) return [];
    const link = result.querySelector(".result__a");
    const raw = link?.getAttribute("href");
    if (!raw) return [];
    const address = URL.parse(raw, endpoint);
    if (!address) return [];
    const redirect = ["duckduckgo.com", "html.duckduckgo.com"].includes(address.hostname) && address.pathname === "/l/";
    const url = redirect ? address.searchParams.get("uddg") : raw;
    return url ? [{
      url, title: link?.textContent?.trim() ?? "",
      snippet: result.querySelector(".result__snippet")?.textContent?.trim() ?? "",
    }] : [];
  });
}

function wikiResults(body: string, host: string): Candidate[] {
  return wikiList.parse(JSON.parse(body)).pages.flatMap(raw => {
    const page = wikiPage.safeParse(raw);
    if (!page.success) return [];
    return [{
      url: `https://${host}/wiki/${encodeURIComponent(page.data.key)}`,
      title: page.data.title,
      snippet: createDocument(page.data.excerpt ?? "").body.textContent?.trim() ?? "",
    }];
  });
}

function mwmblResults(body: string): Candidate[] {
  return list.parse(JSON.parse(body)).results.slice(0, 20).flatMap(raw => {
    const page = webPage.safeParse(raw);
    return page.success ? [{ url: page.data.url, title: page.data.title, snippet: page.data.content ?? "" }] : [];
  });
}

export class BuiltinWebSearch {
  private readonly heldUntil = new Map<Engine, number>();

  constructor(private readonly request: typeof fetch = fetch, private readonly now = Date.now) {}

  private async source(engine: Engine, query: string, chinese: boolean, signal?: AbortSignal): Promise<Candidate[]> {
    const now = this.now();
    if ((this.heldUntil.get(engine) ?? 0) > now) throw new StandardWebFailure("rate_limited", 429);
    this.heldUntil.set(engine, now + minInterval[engine]);
    const host = chinese ? "zh.wikipedia.org" : "en.wikipedia.org";
    const endpoint = new URL({
      duckduckgo: "https://html.duckduckgo.com/html/",
      mwmbl: "https://api.mwmbl.org/api/v2/search/",
      wikipedia: `https://${host}/w/rest.php/v1/search/page`,
    }[engine]);
    endpoint.searchParams.set("q", query);
    if (engine === "wikipedia") endpoint.searchParams.set("limit", "10");
    const response = await this.request(endpoint, {
      redirect: "error", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4_000)]) : AbortSignal.timeout(4_000),
      headers: { "User-Agent": userAgent, Accept: engine === "duckduckgo" ? "text/html" : "application/json" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) {
        const header = response.headers.get("retry-after")?.trim();
        const now = this.now();
        const delay = header && /^\d+$/.test(header) ? Number(header) * 1_000 : header ? Date.parse(header) - now : NaN;
        this.heldUntil.set(engine, now + (Number.isFinite(delay) ? Math.max(1_000, delay) : 30_000));
        throw new StandardWebFailure("rate_limited", 429);
      }
      throw new StandardWebFailure("upstream_refused", response.status);
    }
    const body = await readBody(response);
    if (engine === "duckduckgo") return duckResults(body, endpoint);
    if (engine === "wikipedia") return wikiResults(body, host);
    return mwmblResults(body);
  }

  private nextResearchQuery = 0;

  /** Space concurrent chapter queries so one task does not consume all engines
   * while the others see only Wikipedia. Individual 429 holds still apply. */
  async researchCandidates(query: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    while (this.nextResearchQuery > this.now()) {
      await delay(this.nextResearchQuery - this.now(), undefined, { signal });
    }
    this.nextResearchQuery = this.now() + Math.max(...Object.values(minInterval));
    const { hits } = await this.collect(query, signal);
    return hits;
  }

  private async collect(query: string, signal?: AbortSignal) {
    const engines = FREE_WEB_SEARCH_ENGINES;
    const chinese = /\p{Script=Han}/u.test(query);
    const settled = await Promise.allSettled(engines.map(engine => this.source(engine, query, chinese, signal)));
    signal?.throwIfAborted();
    const unavailableEngines = settled.flatMap((outcome, index) => {
      if (outcome.status === "fulfilled") return [];
      const reason = outcome.reason instanceof StandardWebFailure && outcome.reason.reason === "rate_limited"
        ? "rate_limited" as const : "unavailable" as const;
      return [{ engine: engines[index]!, reason }];
    });
    if (unavailableEngines.length === engines.length) {
      if (unavailableEngines.every(item => item.reason === "rate_limited")) throw new StandardWebFailure("rate_limited", 429);
      throw new StandardWebFailure("upstream_unreachable");
    }

    const hits = new Map<string, Hit>();
    let omitted = false;
    // Interleave ranks, and retain the first provider's original link when merging duplicates.
    for (let rank = 0; rank < 20; rank++) {
      for (const [index, outcome] of settled.entries()) {
        const result = outcome.status === "fulfilled" ? outcome.value[rank] : undefined;
        if (!result) continue;
        const engine = engines[index]!;
        if (!result.title.trim() || result.url.length > 4096) { omitted = true; continue; }
        let url: URL;
        try { url = assertMcpEndpointAllowed(result.url, { localOnlyOrg: false }); }
        catch { omitted = true; continue; }
        url.hash = "";
        const hit = hits.get(url.href);
        if (hit) {
          if (!hit.engines.includes(engine)) hit.engines.push(engine);
          continue;
        }
        omitted ||= result.snippet.length > limits.maxSnippetChars;
        hits.set(url.href, {
          identity: url.href, url: result.url, title: result.title.slice(0, 1000),
          snippet: result.snippet.slice(0, limits.maxSnippetChars), engines: [engine],
        });
      }
    }
    return { hits: [...hits.values()], unavailableEngines, omitted };
  }

  async search(input: z.infer<typeof WebSearchInput>) {
    const { hits, unavailableEngines, omitted } = await this.collect(input.query);
    const candidates = hits.slice(0, limits.maxResults);
    const eligible = candidates.filter(hit => {
      const host = new URL(hit.identity).hostname;
      return !input.domains?.length || input.domains.some(domain => host === domain || host.endsWith("." + domain));
    });
    const selected = eligible.slice(0, input.limit ?? limits.maxResults);
    return {
      results: selected, unavailableEngines,
      truncated: omitted || unavailableEngines.length > 0 || hits.length >= limits.maxResults || eligible.length > selected.length,
    };
  }
}
