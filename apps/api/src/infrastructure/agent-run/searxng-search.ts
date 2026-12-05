import { z } from "zod";
import {
  FREE_WEB_SEARCH_ENGINES, FreeWebSearchEngine, STANDARD_WEB_LIMITS as limits, type WebSearchInput,
} from "@repo/contracts/standard-web-tools";
import { StandardWebFailure } from "../../domain/agent-run/standard-web-failure";
import { assertMcpEndpointAllowed } from "../../domain/mcp/remote-endpoint-guard";

type Engine = z.infer<typeof FreeWebSearchEngine>;
type Hit = { identity: string; url: string; title: string; snippet: string; engines: Engine[] };

const candidate = z.object({
  url: z.string(), title: z.string(), content: z.string().nullish(), engine: z.string().optional(),
  engines: z.array(z.string()).optional(),
});
const payload = z.object({
  results: z.array(z.unknown()),
  unresponsive_engines: z.array(z.tuple([z.string(), z.string()])).default([]),
});

function freeEngines(values: string[]): Engine[] {
  return [...new Set(values)].flatMap(value => {
    const parsed = FreeWebSearchEngine.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
}

async function readJson(response: Response): Promise<unknown> {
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
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export class SearxngSearch {
  private readonly endpoint: URL;

  constructor(base: string, private readonly request: typeof fetch = fetch) {
    const url = URL.parse(base);
    if (!url || url.protocol !== "http:" || !["127.0.0.1", "searxng"].includes(url.hostname) ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new StandardWebFailure("search_not_configured");
    }
    this.endpoint = new URL("/search", url);
  }

  async search(input: z.infer<typeof WebSearchInput>) {
    if (/(?:^|\s)!/u.test(input.query)) throw new StandardWebFailure("blocked_by_policy");
    const body = new URLSearchParams({
      q: input.query, format: "json", engines: FREE_WEB_SEARCH_ENGINES.join(","),
      language: /\p{Script=Han}/u.test(input.query) ? "zh-CN" : "en-US", safesearch: "1",
    });
    const response = await this.request(this.endpoint, {
      method: "POST", body: body.toString(), redirect: "error", signal: AbortSignal.timeout(limits.deadlineMs),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new StandardWebFailure(response.status === 429 ? "rate_limited" : "upstream_refused", response.status);
    }
    const { results, unresponsive_engines } = payload.parse(await readJson(response));
    const unavailableEngines = freeEngines(unresponsive_engines.map(([engine]) => engine)).map(engine => ({
      engine,
      reason: unresponsive_engines.some(([name, error]) => name === engine && /\b429\b|too many requests|rate limit/i.test(error))
        ? "rate_limited" as const : "unavailable" as const,
    }));
    if (unavailableEngines.length === FREE_WEB_SEARCH_ENGINES.length) {
      if (unavailableEngines.some(item => item.reason === "rate_limited")) throw new StandardWebFailure("rate_limited");
      throw new StandardWebFailure("upstream_unreachable");
    }

    const hits = new Map<string, Hit>();
    let omitted = false;
    for (const raw of results) {
      const parsed = candidate.safeParse(raw);
      if (!parsed.success) {
        omitted = true;
        continue;
      }
      const result = parsed.data;
      const engines = freeEngines(result.engines ?? (result.engine ? [result.engine] : []));
      if (!engines.length || !result.title.trim() || result.url.length > 4096) {
        omitted = true;
        continue;
      }
      let url: URL;
      try {
        url = assertMcpEndpointAllowed(result.url, { localOnlyOrg: false });
      } catch {
        omitted = true;
        continue;
      }
      url.hash = "";
      const existing = hits.get(url.href);
      if (existing) {
        existing.engines = [...new Set([...existing.engines, ...engines])];
      } else {
        const snippet = result.content ?? "";
        omitted ||= snippet.length > limits.maxSnippetChars;
        hits.set(url.href, {
          identity: url.href, url: result.url, title: result.title.slice(0, 1000),
          snippet: snippet.slice(0, limits.maxSnippetChars), engines,
        });
      }
    }
    const candidates = [...hits.values()].slice(0, limits.maxResults);
    const eligible = candidates.filter(hit => {
      const host = new URL(hit.identity).hostname;
      return !input.domains?.length || input.domains.some(domain => host === domain || host.endsWith("." + domain));
    });
    const selected = eligible.slice(0, input.limit ?? limits.maxResults);
    return {
      results: selected, unavailableEngines,
      truncated: omitted || unavailableEngines.length > 0 || hits.size >= limits.maxResults || eligible.length > selected.length,
    };
  }
}
