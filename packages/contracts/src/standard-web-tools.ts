import { z } from 'zod';
import { NativeSessionResolveInput } from './native-session-binding';
export const STANDARD_WEB_LIMITS = { deadlineMs:10000, parseDeadlineMs:5000, maxBodyBytes:1048576, maxTextChars:60000, maxResults:5, maxResponseBytes:524288, maxElements:50000, maxParseWorkers:2, maxSnippetChars:8000 } as const;
const domain=z.string().min(1).max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/);
export const FREE_WEB_SEARCH_ENGINES = ['duckduckgo','mwmbl','wikipedia'] as const;
export const FreeWebSearchEngine = z.enum(FREE_WEB_SEARCH_ENGINES);
export const UnavailableSearchEngine = z.object({engine: FreeWebSearchEngine, reason: z.enum(['rate_limited','unavailable'])}).strict();
export const WebSearchInput=z.object({query:z.string().min(1).max(2000).regex(/\S/),domains:z.array(domain).max(10).optional(),limit:z.number().int().min(1).max(STANDARD_WEB_LIMITS.maxResults).optional(),timeRange:z.literal('all').optional(),mode:z.literal('free-multi-engine').optional()}).strict();
export const FetchUrlInput=z.object({url:z.string().url().max(4096)}).strict();
const source=z.object({sourceId:z.string().regex(/^web:[a-f0-9]{64}$/),url:z.string().url(),retrievedAt:z.string().datetime(),contentHash:z.string().regex(/^[a-f0-9]{64}$/)});
export const WebSearchOutput=z.object({results:z.array(source.extend({title:z.string().max(1000),snippet:z.string().max(30000),engines:z.array(FreeWebSearchEngine).max(FREE_WEB_SEARCH_ENGINES.length).optional()})).max(STANDARD_WEB_LIMITS.maxResults),truncated:z.boolean(),provider:z.enum(['boardx-google','builtin-free']),candidateLimit:z.literal(STANDARD_WEB_LIMITS.maxResults),domainFilter:z.literal('post-filter-provider-candidates'),contentKind:z.literal('search-snippet'),unavailableEngines:z.array(UnavailableSearchEngine).max(FREE_WEB_SEARCH_ENGINES.length).optional()}).strict();
export const FetchUrlOutput=source.extend({resolvedUrl:z.string().url(),title:z.string().max(1000),text:z.string().max(STANDARD_WEB_LIMITS.maxTextChars),truncated:z.boolean(),contentKind:z.literal('extracted-text'),extractor:z.enum(['mozilla-readability','utf8-text']),hashScope:z.literal('full-extracted-text')}).strict();
const identity=NativeSessionResolveInput.omit({runId:true}).extend({toolCallId:z.string().min(1).max(256),permissionRequestId:z.string().uuid().optional()});
export const StandardWebInvocation=z.discriminatedUnion('toolName',[
 identity.extend({toolName:z.literal('web_search'),toolArgs:WebSearchInput}).strict(),
 identity.extend({toolName:z.literal('fetch_url'),toolArgs:FetchUrlInput}).strict(),
]);
/**
 * issue #3204 (item 2) — failure reasons must be distinguishable.
 *
 * Manual testing of `fetch_url https://openai.com/index/navier-stokes-solution/` returned only
 * "Web source unavailable or refused; no content confirmed." Direct curl checks (default UA and
 * browser UA) showed upstream `HTTP/2 403` + `cf-mitigated: challenge` + `server: cloudflare` —
 * a genuine upstream refusal, so refusing was correct, but collapsing refused / unreachable /
 * timeout / blocked-by-policy into one message prevented both agent and user from deciding whether
 * to switch sources or retry.
 *
 * The cause had been flattened in three places: `standard-web-fetch` dropped the status code, a
 * controller `catch{}` swallowed all causes, and the Python side mapped any 503 to the same string.
 * This enum is the **single** shared source across all three places, distributed to Python via
 * `generated/standard_web_schema.json` with no duplicate copy.
 *
 * WARNING: Return only the enum + numeric status code, **never** the upstream body or headers —
 * `test_standard_web_unavailable.py` enforces that sensitive upstream content must not leak into
 * ToolMessage, and that rule is not relaxed here.
 * WARNING: No outbound policy is relaxed here: `blocked_by_policy` simply reports honestly that
 * our own gate blocked the request.
 */
export const StandardWebFailureReason=z.enum(['upstream_refused','upstream_unreachable','timeout','blocked_by_policy','unsupported_content','no_content','too_large','rate_limited','unknown']);
/** Model-facing guidance strings — single source of truth; Python only substitutes `{status}` without maintaining a second copy. */
export const STANDARD_WEB_FAILURE_GUIDANCE={
 upstream_refused:'The site returned HTTP {status}; no content was confirmed. This status alone does not establish why access failed or whether a later request could succeed. Do not cite this failed source; choose another authorized public source.',
 upstream_unreachable:'The site could not be reached (DNS or connection failure); no response was received. Do not cite this source; choose another authorized public source.',
 timeout:'The request timed out before the site responded; no content was received. One retry is reasonable, otherwise choose another authorized public source.',
 blocked_by_policy:'This URL was blocked by the outbound access policy, not by the site. Retrying the same URL will not help; choose another authorized public source.',
 unsupported_content:'The response was not HTML or UTF-8 text, so no content could be read. Do not cite this source; choose another authorized public source.',
 no_content:'The site responded but no readable text could be extracted (often a script-only or interstitial page). Do not cite this source; choose another authorized public source.',
 too_large:'The response exceeded the size limit and was discarded; no content confirmed. Do not cite this source; choose another authorized public source.',
 rate_limited:'Free web search is rate limited. Use results already obtained. Avoid immediate retries and preserve the free search mode.',
 unknown:'Web source unavailable or refused; no content confirmed. Do not cite this failed source. You may choose another authorized public source.',
} as const satisfies Record<z.infer<typeof StandardWebFailureReason>,string>;
export const StandardWebFailureBody=z.object({error:z.literal('standard_web_unavailable_or_refused'),reason:StandardWebFailureReason,upstreamStatus:z.number().int().min(100).max(599).optional()}).strict();
export const STANDARD_WEB_TOOLS={web_search:{input:WebSearchInput,output:WebSearchOutput},fetch_url:{input:FetchUrlInput,output:FetchUrlOutput}} as const;
