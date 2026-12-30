# Guided research runtime

The normal `/research?session=…` workspace reads a durable session runtime. Brief, directions, outline, research planning and report generation all call the configured server model port. The legacy checkpoint generation endpoints also use that model port rather than deterministic templates.

## Configuration

- `KERNEL_GUIDED_RESEARCH_MODEL_PROVIDER` and `KERNEL_GUIDED_RESEARCH_MODEL_ID` optionally override the general `KERNEL_MODEL_PROVIDER` and `KERNEL_MODEL_ID`.
- The model port uses the existing server model credentials and base URL configuration. The configured chat provider is separately composed with streaming enabled for research report generation, without changing the global chat streaming rollout flag. A different explicitly selected provider retains its own streaming capabilities; providers without token output are not presented as simulated token streams.
- Guided research uses the existing BoardX Google Custom Search proxy at `https://www.web-search.boardx.us/`. It sends `GET ?q=<query>` and consumes `results` entries with `title`, `url`, and `snippet`. No Tavily key or application-side Google key is required; upstream Google credentials are managed by the existing proxy.
- `KERNEL_GUIDED_SEARCH_URL` optionally overrides that endpoint for a trusted compatible gateway or isolated loopback test provider. Remove any old Tavily endpoint override when deploying this change. Queries are sent to this configured destination; authorization headers and model credentials are never forwarded.
- Credentials belong in local/deployment secrets, never in tracked files.

## Optional local discovery

Leave `KERNEL_GUIDED_LOCAL_DISCOVERY` unset to retain the ordinary search path. Set it on the API process before startup to change candidate discovery for that deployment. The offline WorkspaceX Local desktop runtime keeps web search disabled.

- `builtin` runs the existing [multi-engine search](../operations/builtin-web-search.md) in the API process. It sends public queries to DuckDuckGo, Mwmbl and Wikipedia. It needs network access and does not fall back to the configured proxy. Use it only where these destinations may receive the research terms.
- `1` enables expansion with a loopback `KERNEL_GUIDED_SEARCH_URL` that implements the proxy contract above. With this setting an external or missing proxy fails configuration before any queries are sent. The operator controls the local gateway’s upstreams and costs.

For a candidate list alone, run from the repository root with dependencies installed. Supply the topic and one or more section titles. This command does not create a session, call a model, read page bodies or generate a report.

```sh
KERNEL_GUIDED_LOCAL_DISCOVERY=builtin node --import tsx apps/api/scripts/discover-research-sources.ts "Python" "pathlib" "asyncio" > candidates.ndjson
```

Each distinct URL is emitted with its title and query as a JSON line. Counts go to stderr. Exit 1 signals a failed query or no candidates and preserves earlier rows. Exit 2 indicates invalid input or configuration. Treat results as unverified leads.

The guided workflow uses the confirmed outline to generate bounded queries without model calls for keyword selection or retry planning. It interleaves results across queries, removes duplicate and excluded URLs, diversifies sites and limits the shortlist per task to one search page. Progress distinguishes discovery, reads and screening. Intermediate result pages are transient. Source screening, evidence extraction and writing still use the configured model. Candidate counts depend on provider availability, policy and topic. They do not predict citations or the total token cost of a report.

## Persistence and concurrency

Apply migration `20260905120000_guided_research_runtime.sql`. The runtime row belongs to the existing research session and tenant. Both owner and explicit collaborator authorization are rechecked inside short transactions before each external operation and each persisted write. No database transaction spans a model/search call.

Confirming a step is a single durable command: it saves the submitted draft, performs any required current-step model generation, persists the destination step, and generates its content (including the research plan and real search after outline confirmation). The UI immediately shows destination loading and does not dispatch a second generation command. A failed destination operation stays at that step for explicit retry; reconnecting only reads persisted progress and never silently repeats a confirmation. Available earlier steps can be explicitly reconfirmed with a draft, invalidating downstream outputs. Completing an already generated, reviewed report preserves it.

Commands bind session, node, request ID and expected version. The store atomically reserves the next version, records the request fingerprint and fences writes by version and active request. Repeating a finished request returns the current persisted snapshot without replaying its effects. A changed payload with the same request ID is rejected. A running command prevents another writer; progress renews its ten-minute lease; after the lease expires, a new version can recover, and the old writer cannot overwrite it.

Existing checkpoint sessions import their saved directions and outline and keep an immutable original session snapshot. Older search/report checkpoints have no trustworthy source records, so the UI explains the migration and resumes at research for a real rerun, rather than displaying an invented completed report.

Messages, model attempts, proposals, drafts, tasks, retrieved content, source decisions and report are stored server-side. The UI polls while an operation is running and can recover after navigation or a disconnected request. Failed/interrupted searches retain successful results; retries skip succeeded tasks. Saving an earlier step retracts downstream availability and invalidates its generated outputs. Applying a proposal requires its original version and target node.

## Sources and reports

Initial searches use the confirmed topic, region and section titles. Source IDs are minted by the server, URLs/content come from the search provider, and sources are included automatically. Users can add a URL or remove a source without per-source confirmation. Removed records persist as excluded tombstones, so search retries cannot resurrect them. Existing pending records become accepted when generating a report; explicitly excluded records remain excluded. Reports must cover every enabled outline section and reference only retained source IDs. Links are resolved from those persisted records, not from URLs invented by the report model. Report evidence uses verified quotations from retrieved documents. A structurally valid citation does not guarantee semantic correctness.

Source editing uses versioned, idempotent `add_source` (`sourceUrl`) and `remove_source` (`sourceId`) commands on the research node, including when revisiting it after report generation. An added URL is queried through the configured search port, never fetched directly. Only an exact normalized URL match with nonempty provider content can become evidence, with a succeeded task tied to an enabled section. Failed additions leave existing tasks, sources and reports unchanged. Duplicate additions do not duplicate evidence; explicitly re-adding a removed URL restores its existing evidence. Successful source changes invalidate the report. These operations do not bypass incomplete search tasks.

## Verification

- API integration: `node --import tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter @repo/api exec vitest run tests/research/guided-runtime-persistence.test.ts`
- UI: `pnpm --filter web exec vitest run tests/ui/guided-research-live.test.tsx tests/ui/guided-research-flow.test.tsx tests/ui/guided-research-checkpoints-live.test.tsx tests/ui/guided-research-home-live.test.tsx`
- Browser: `node --import tsx .harness/scripts/with-test-isolation.ts -- pnpm --filter web exec playwright test guided-research-runtime.spec.ts --config=playwright.fullstack-smoke.config.ts --project=seeded`

The automated provider fixtures are explicitly configured HTTP/test doubles. They verify the real application and persistence paths, but do not constitute a real model/Google proxy production smoke test. A live model test additionally requires model credentials and authorization for the external requests.

## Recovering existing failed searches

Reopen the saved session and retry failed tasks. Existing successes and source decisions are preserved. Unavailable, malformed or empty provider responses remain failed tasks. See the report generation rules below for the explicit partial-research action.

## Streamed report generation (#2828)

Report generation follows a token-event/final-result lifecycle: provider fragments are sent while the model is still producing the report, and the complete structured report is accepted only after outline and citation validation. The command stream uses the same authorization, request identity and version fence as ordinary commands. It emits an initial snapshot, ordered report deltas and a final result, rather than duplicating all sources in every token frame.

A bounded, checkpointed report preview is persisted with the request ID and sequence. It is provisional text, not a validated report. Refresh or connection loss recovers the saved preview and ongoing operation without resubmitting the model call. Failed or invalid generation remains visibly incomplete; downloading/completing a report still requires validated final content.

When all search tasks have ended but some failed, the user may explicitly choose to generate from existing sources. Pending/running tasks and missing retained evidence still block generation. Failed tasks are not relabeled as successes: the report carries the partial-research basis and model context includes the evidence gaps. Ordinary confirmation without the explicit choice retains the stricter guard.

## Outline-driven chapter reports (#2868)

Reports are generated in separate model calls for each enabled outline chapter, followed by a synthesis call for the title and executive summary. Chapter context prioritizes its search-task evidence and includes a bounded set of retained source excerpts. Prompts require the chapter's questions to be answered through findings, analysis, implications and recommendations; missing evidence is explicitly described. A length target encourages depth, but is not grounds to fabricate facts. New chapters must contain multiple subheadings and substantive paragraphs, preserve the requested section ID, and pass source validation.

All chapter calls belong to the same durable command. The report stream accumulates actual provider fragments in outline order. Each model attempt is persisted; reloading the browser resumes the stored preview and does not dispatch another generation command. Failure in any chapter or final synthesis retains an unfinished preview and never publishes a complete report.

New report bodies identify sources beside the relevant claims with `[[source:<id>]]` markers. The UI renders validated retained-source references as linked superscript numbers and produces one reference entry per normalized URL. Repeated sources reuse their number. Markdown exports retain the same citation mapping. Existing reports with section-level source IDs remain readable through section-level references. Source records, not model-supplied URLs, remain authoritative.

## Evidence-directed acquisition

The confirmed plan defines the research questions, scope and permitted
sources. The research agent's decision instructions guide whether existing
evidence is sufficient and what targeted query would address a remaining gap.
The runtime owns source authorization, query validation, deduplication, read
and model concurrency, attempt limits, persistence and citation verification.

The first implementation keeps the original search and recovery path. When
an eligible task has accepted original documents and spare acquisition
capacity, the agent receives bounded excerpts and makes one follow-up
decision per batch, up to two decisions per task. Each decision can stop or
select a single targeted query. The next decision only runs if the previous
query added readable evidence and acquisition capacity remains. Runtime checks
preserve the original site's constraints, discard repeated queries and
enforce the existing limits. If no original is available or the model
decision cannot be used, the runtime retains the existing scoped supplement
path. Search snippets remain useful for discovery. The report evidence
pipeline still verifies supporting excerpts against the original text.

For a fresh task with already accepted original documents, the runtime can
reuse those documents or change the initial query based on the same decision
instructions. Preview excerpts come from direct matches verified verbatim
against original documents. They are sent with authorized progress snapshots
and displayed with source links until the report is available.

The runtime loads its bundled research-acquisition Skill from
`apps/api/src/application/research/skills/research-acquisition/SKILL.md`.
Its instructions are versioned with the application and the runtime validates
each decision.

During composite report generation, the first enabled chapter can start
writing and review while another chapter is still searching. Once the second
chapter is ready, it can write without waiting for the first. The two early
chapters share one model request queue. The early path
requires successful local tasks and the existing readable-source target.
It uses a scoped snapshot, and records model attempts on the same durable
write lane as acquisition. Its provisional chapter stays private during
search. After source preparation, the runtime checks the scoped evidence
fingerprint. A changed source, task association or chapter scope discards
the early result and triggers normal writing. The unchanged ordered prefix enters the checkpoint with its question evidence
and review warnings.
Warnings still block formal publication and remain eligible for later retry.
The final report is synthesized and validated only after acquisition ends.

```mermaid
flowchart LR
    A["Confirmed questions"] --> B["Search, read and screen a batch"]
    B --> C["Assess evidence and remaining gaps"]
    C -->|Targeted query within budget| B
    C -->|Sufficient evidence or budget reached| D["Generate report and disclose gaps"]
```

Compare runs with the same confirmed plan. Record search attempts, unique
originals opened, time to first verifiable finding, acquisition duration and
report delivery time. Check question coverage and quote integrity alongside
latency. A fixture run can demonstrate fewer external requests, while timing
claims for production require representative live runs.

### Design and acceptance

The design targets the following behavior. The current scheduling overlap is limited to the first two enabled chapters.

| Surface | Proposed behavior |
| --- | --- |
| Research Skill | Receive confirmed question IDs, allowed sources, accumulated verified evidence and remaining budget. Before the first search and after each read batch, choose to reuse evidence, issue bounded targeted queries, or stop with explicit gaps. |
| Application runtime | Validate decisions against the confirmed plan and source policy. Apply budgets before dispatch, deduplicate queries and documents, and checkpoint the accepted decision and resulting evidence. Recover the same command after interruption without reissuing completed work. |
| Progress UI | Present cited findings as soon as verified excerpts support them. Show unresolved questions and distinguish provisional findings from the formal report. Refresh restores persisted findings. |
| Chapter scheduling | Start a chapter after its questions settle. Bind the chapter to a versioned evidence snapshot. If new evidence invalidates that snapshot, recheck the affected chapter before synthesis. Publish the formal report only after whole-report validation. |

Proposed API contract delta for review: extend the existing research snapshot
and event projection with question progress, verified finding references and
chapter evidence revision. A finding references an accepted source and exact
verified excerpt. Client projections must enforce the existing session and
source access checks. Existing snapshots without these fields remain readable.

Run the fixed-input scheduling comparison from the repository root:

```shell
pnpm --filter @repo/api exec tsx scripts/benchmark-research-acquisition-overlap.ts
```

Set `WORKSPACEX_ENV_FILE` to an authorized model configuration to run the
same comparison with genuine inference and replayed search/read delays.
Set `WSX_RESEARCH_BENCHMARK_SLOW_FIRST=1` in controlled mode to
exercise a first chapter that is still writing when the second becomes ready.
The benchmark alternates the baseline and current order, measures the
first approved chapter and final report, and requires valid citations,
direct verbatim evidence in both chapters, and zero quality warnings.
The baseline isolates chapter overlap. Its search and report validators
are shared with the current version.

In the two controlled rounds on 2026-11-30, mean first-chapter time was
1,113 → 770 ms, and mean report delivery time was 1,307 → 1,168 ms.
Searches, reads, and model calls were identical. These figures characterize
the controlled workload and do not establish production latency.

Run two verification rounds against the final revision:

1. Controlled API and UI regression. Prove that sufficient existing material
   incurs no web search, an unresolved question triggers a scoped follow-up,
   repeated queries stop within budget, rejected sources cannot become cited
   findings, and refresh restores progress.
2. Full research journey. With the same confirmed plan and comparable sources,
   capture baseline and new acquisition duration, original pages opened, time
   to first verified finding and final report delivery. Confirm one chapter can
   write while another acquires evidence, simulate interruption and late
   evidence, and verify citation accuracy and question coverage before comparing
   latency. Fix any unmet criterion and rerun the affected rounds.
