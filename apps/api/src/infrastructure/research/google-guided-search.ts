import { clipSourceText } from "../../application/research/guided-source-text";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { inflateSync } from "node:zlib";
import { research as C } from "@repo/contracts";
import { GUIDED_SEARCH_PAGE_SIZE, ResearchRuntimeError, type GuidedSearchPort } from "../../application/research/guided-runtime-ports";

const MAX_DOCUMENT_BYTES = 1_048_576;
export const MAX_DOCUMENT_TEXT = 60_000;
const DOCUMENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/pdf",
]);

const TRACKING_PARAM_NAMES = new Set([
  "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid",
  "spm", "ref", "ref_src", "igshid", "_hsenc", "_hsmi", "yclid",
]);

/** Canonicalize a research URL for deduplication: strip fragments & ad/tracking params, sort query keys. */
export function canonicalizeResearchUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = "";
  const kept: Array<[string, string]> = [];
  for (const [key, value] of url.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_PARAM_NAMES.has(lower)) continue;
    kept.push([key, value]);
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  url.search = "";
  for (const [k, v] of kept) url.searchParams.append(k, v);
  return url.href;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
  mdash: "—", ndash: "–", ldquo: "\"", rdquo: "\"", lsquo: "'", rsquo: "'", hellip: "...",
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_HTML_ENTITIES) return NAMED_HTML_ENTITIES[lower]!;
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

/** Semantic HTML-to-text extractor: removes boilerplate chrome, decodes entities, preserves paragraph structure. */
export function extractReadableHtmlText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|main|h[1-6]|li|tr|blockquote|pre)>/gi, "\n\n")
    .replace(/<(h[1-6]|li|tr|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const decoded = decodeHtmlEntities(stripped);
  const paragraphs = decoded
    .split(/\n{2,}/)
    .map((block) => block.replace(/[ \t\r\n]+/g, " ").trim())
    .filter(Boolean);
  return paragraphs.join("\n\n");
}

/** BoardX's existing Google Custom Search proxy returns excerpts, not full-page content. */
export class GoogleGuidedSearch implements GuidedSearchPort {
  readonly localDiscovery: boolean;

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly endpoint = process.env.KERNEL_GUIDED_SEARCH_URL ?? "https://www.web-search.boardx.us/",
  ) {
    this.localDiscovery = process.env.KERNEL_GUIDED_LOCAL_DISCOVERY === "1" && !!trustedLoopbackOrigin(endpoint);
  }

  async search(query: string, options?: { signal?: AbortSignal }) {
    if (!this.endpoint.trim()) throw new ResearchRuntimeError("RESEARCH_SEARCH_NOT_CONFIGURED");
    try {
      const url = new URL(this.endpoint);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
        throw new ResearchRuntimeError("RESEARCH_SEARCH_NOT_CONFIGURED");
      }
      url.searchParams.set("q", query);
      const response = await transientFetch(this.fetcher, url.href, {
        method: "GET", headers: { Accept: "application/json", "User-Agent": "boardx-research-agent" },
        signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000), redirect: "error",
      });
      if (!response.ok) throw new ResearchRuntimeError("RESEARCH_SEARCH_UNAVAILABLE");
      const hits = C.GuidedResearchSearchProviderResponse.parse(await response.json()).results;
      const usable = new Map<string, { title: string; url: string; content: string }>();
      for (const hit of hits) {
        const sourceUrl = new URL(hit.url);
        if (!["http:", "https:"].includes(sourceUrl.protocol) || sourceUrl.username || sourceUrl.password) {
          throw new ResearchRuntimeError("RESEARCH_CONTENT_REFERENCE_INVALID");
        }
        const content = clipSourceText(hit.snippet.trim(), 30000);
        if (!content) continue;
        const canonical = canonicalizeResearchUrl(sourceUrl.href);
        if (!usable.has(canonical)) usable.set(canonical, { title: hit.title, url: canonical, content });
      }
      if (hits.length && !usable.size) throw new ResearchRuntimeError("RESEARCH_SEARCH_CONTENT_EMPTY");
      return [...usable.values()].slice(0, GUIDED_SEARCH_PAGE_SIZE);
    } catch (error) {
      if (error instanceof ResearchRuntimeError) throw error;
      throw new ResearchRuntimeError("RESEARCH_SEARCH_UNAVAILABLE");
    }
  }

  async read(url: string, options?: { signal?: AbortSignal }) {
    try {
      let parsed = new URL(url);
      const signal = options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000);
      let response: Response;
      for (let hop = 0; ; hop++) {
        await assertPublicDocumentUrl(parsed, trustedLoopbackOrigin(this.endpoint));
        signal.throwIfAborted();
        response = await transientFetch(this.fetcher, parsed.href, { headers: { Accept: "text/html,text/plain,text/markdown,application/pdf" }, signal, redirect: "manual" });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || hop >= 3) throw new Error("unavailable");
        parsed = new URL(location, parsed);
      }
      if (!response.ok) throw new Error("unavailable");
      const type = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (!DOCUMENT_TYPES.has(type)) throw new Error("unsupported");
      const bytes = await readLimitedBytes(response, MAX_DOCUMENT_BYTES);
      const isHtml = type === "text/html" || type === "application/xhtml+xml";
      const text = type === "application/pdf"
        ? extractPdfText(bytes)
        : isHtml
          ? extractReadableHtmlText(new TextDecoder().decode(bytes))
          : new TextDecoder().decode(bytes);
      const clean = clipSourceText((isHtml ? text : text.replace(/[ \t]+/g, " ").replace(/\r\n/g, "\n")).trim(), MAX_DOCUMENT_TEXT);
      if (!clean) throw new Error("empty");
      return { text: clean, contentKind: type === "application/pdf" ? "pdf" as const : isHtml ? "html" as const : "text" as const, truncated: text.length > MAX_DOCUMENT_TEXT };
    } catch (error) {
      if (error instanceof ResearchRuntimeError) throw error;
      throw new ResearchRuntimeError(`RESEARCH_DOCUMENT_${error instanceof Error ? error.message.toUpperCase() : "UNAVAILABLE"}`);
    }
  }
}

/** One bounded retry for rate limiting/temporary upstream failures; never retry 4xx auth errors. */
async function transientFetch(fetcher: typeof fetch, url: string, options: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try { response = await fetcher(url, options); }
    catch (error) {
      if (attempt || options.signal?.aborted || !(error instanceof TypeError)) throw error;
      await retryDelay(options.signal);
      continue;
    }
    if (attempt || ![429, 502, 503, 504].includes(response.status)) return response;
    const retryAfterSec = Number(response.headers.get("retry-after"));
    const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec >= 0
      ? Math.min(1500, Math.round(retryAfterSec * 1000))
      : 250;
    await response.body?.cancel();
    await retryDelay(options.signal, delayMs);
  }
}
async function retryDelay(signal?: AbortSignal | null, ms = 250): Promise<void> {
  signal?.throwIfAborted();
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function assertPublicDocumentUrl(url: URL, allowedLoopbackOrigin?: string): Promise<void> {
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error("blocked");
  const hostname = url.hostname.replace(/^\[(.*)]$/, "$1").toLowerCase();
  if (!hostname) throw new Error("blocked");
  if (allowedLoopbackOrigin && url.origin === allowedLoopbackOrigin && isLoopbackHost(hostname)) return;
  if (hostname === "localhost" || hostname.endsWith(".localhost")) throw new Error("blocked");
  const literal = isIP(hostname) ? hostname : null;
  if (literal) {
    if (isPrivateAddress(literal)) throw new Error("blocked");
    return;
  }
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((record) => isPrivateAddress(record.address))) throw new Error("blocked");
}

function trustedLoopbackOrigin(endpoint: string): string | undefined {
  try {
    const url = new URL(endpoint);
    const hostname = url.hostname.replace(/^\[(.*)]$/, "$1").toLowerCase();
    return isLoopbackHost(hostname) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function isLoopbackHost(hostname: string): boolean {
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
  const literal = isIP(hostname) ? hostname : null;
  return literal ? isLoopbackAddress(literal) : false;
}

function isLoopbackAddress(address: string): boolean {
  const normalized = normalizeIp(address);
  if (normalized.includes(":")) return normalized === "::1";
  const [first] = normalized.split(".").map((part) => Number(part));
  return first === 127;
}

function isPrivateAddress(address: string): boolean {
  const normalized = normalizeIp(address);
  if (normalized.includes(":")) return isPrivateIpv6(normalized);
  return isPrivateIpv4(normalized);
}

function normalizeIp(address: string): string {
  const lower = address.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? mapped[1]! : lower;
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

function isPrivateIpv6(address: string): boolean {
  const lower = address.toLowerCase();
  return lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb");
}

export async function readLimitedBytes(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error("too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function extractPdfText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const pieces: string[] = [];
  for (const stream of pdfStreams(raw)) pieces.push(...extractPdfStreamText(stream));
  pieces.push(...extractPdfStreamText(raw));
  const text = pieces.join(" ").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text || /%pdf/i.test(text.slice(0, 100))) throw new Error("empty");
  return text;
}

function pdfStreams(raw: string): string[] {
  const streams: string[] = [];
  const re = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (let match = re.exec(raw); match; match = re.exec(raw)) {
    const dict = match[1] ?? "";
    const body = Buffer.from(match[2] ?? "", "latin1");
    if (/\/Filter\s*\/FlateDecode/.test(dict)) {
      try { streams.push(inflateSync(body).toString("latin1")); } catch { /* ignore corrupt streams */ }
    } else {
      streams.push(body.toString("latin1"));
    }
  }
  return streams;
}

function extractPdfStreamText(value: string): string[] {
  const out: string[] = [];
  const tj = /\((?:\\.|[^\\)])*\)\s*Tj|\[(.*?)\]\s*TJ|<([0-9a-fA-F\s]+)>\s*Tj/g;
  for (let match = tj.exec(value); match; match = tj.exec(value)) {
    const token = match[0];
    if (token.includes("TJ")) {
      for (const item of token.match(/\((?:\\.|[^\\)])*\)|<([0-9a-fA-F\s]+)>/g) ?? []) out.push(decodePdfToken(item));
    } else {
      out.push(decodePdfToken(token.replace(/\s*Tj$/, "")));
    }
  }
  return out.filter(Boolean);
}

function decodePdfToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.startsWith("<")) return decodePdfHex(trimmed.slice(1, -1));
  if (!trimmed.startsWith("(")) return "";
  return trimmed.slice(1, -1).replace(/\\([nrtbf()\\])/g, (_m, esc: string) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" })[esc] ?? esc);
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (!clean) return "";
  const bytes = Buffer.from(clean.length % 2 ? `${clean}0` : clean, "hex");
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  return bytes.toString("utf8");
}
