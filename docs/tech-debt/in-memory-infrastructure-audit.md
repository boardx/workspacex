# In-Memory Infrastructure Audit (TD-013)

- **Tracking**: Refs #8248 (Wave 5B — Remaining `in-memory-*.ts` Infrastructure Audit & Hardening)
- **Baseline**: `origin/develop` (`73dd1f7df`)
- **Scope**: All `apps/api/src/infrastructure/**/in-memory-*.ts` files (15 total on disk; 2 asset governance stubs already replaced in production by PR #8258 are excluded from Wave 5B hardening and recorded separately for inventory completeness, leaving **13 remaining files** audited in full).

## Executive Summary

| Category | Count | Production Wired (`apps/api/src`) | Action Taken / Hardening Status |
| --- | ---: | --- | --- |
| **Test-only** | 7 | No (0 runtime imports/bindings) | Annotated with `@internal Test-only in-memory implementation` JSDoc in this PR; safe for multi-instance production |
| **Intentional single-node ephemeral** | 3 | Yes (process-local or unused legacy DI token) | Verified intentional/bounded or superseded by PG adapter; no immediate persistence blocker |
| **Production-wired stateful** | 3 | Yes (`kernel.module.ts` active bindings) | **Requires Redis / PG adapter** for horizontal multi-instance production scaling |
| *Excluded (replaced in PR #8258)* | *2* | *No (0 runtime imports/bindings)* | *Production bindings replaced by `PgAssetGovernanceRepository` and `PgReviewClockRepository` in PR #8258 (TD-012)* |
| **Total on disk** | **15** | — | — |

---

## 1. Test-Only Implementations (7 files)

Zero production imports or DI bindings exist in `apps/api/src/` (including `apps/api/src/kernel.module.ts` and `apps/api/src/kernel/*.providers.ts`). All 7 files have been marked with `@internal Test-only in-memory implementation` JSDoc to prevent accidental production wiring.

| File | Exports | `apps/api/src` Runtime Refs | `apps/api/tests` Refs | Production Replacement / Status |
| --- | --- | ---: | ---: | --- |
| `apps/api/src/infrastructure/agent-run/in-memory-subtask-run-store.ts` | `InMemorySubtaskRunStore` | 0 | 5 | Replaced in prod by `PgSubtaskRunStore` (`SUBTASK_RUN_STORE`, `apps/api/src/kernel.module.ts:2364-2366`) |
| `apps/api/src/infrastructure/interview/in-memory-candidate-store.ts` | `InMemoryCandidateStore`, `HistoryBasedCandidateSuggester` | 0 | 1 | Test-only fixture; not wired into `KernelModule` |
| `apps/api/src/infrastructure/interview/in-memory-consent-token-repository.ts` | `InMemorySigningTokenRepository`, `InMemoryPortalTokenRepository`, `InMemoryConsentSnapshotRepository`, `FixedConsentRenderParamsProvider`, `FixedConsentSessionFactsProvider` | 0 | 8 | Replaced in prod by `PgConsentTokenRepository` (`apps/api/src/kernel.module.ts:574`) |
| `apps/api/src/infrastructure/interview/in-memory-export-file-store.ts` | `InMemoryExportFileStore` | 0 | 1 | Test-only fixture; not wired into `KernelModule` |
| `apps/api/src/infrastructure/interview/in-memory-portal-repository.ts` | `InMemoryPortalConsentStateRepository`, `InMemorySubjectRequestRepository`, `FixedTranscriptCopySourceReader`, `InMemoryTranscriptCopyFileStore` | 0 | 2 | Test-only fixture; not wired into `KernelModule` |
| `apps/api/src/infrastructure/interview/in-memory-withdrawal-repository.ts` | `InMemoryWithdrawalRepository`, `FixedWithdrawalSegmentLocator`, `InMemoryPendingDeletionQueue`, `InMemoryRetrievalIndex`, `InMemoryCascadeInvalidationStore`, `InMemoryReportSegmentAnnotator`, `InMemorySignedDecisionReviewNotifier` | 0 | 5 | Test-only fixture; not wired into `KernelModule` |
| `apps/api/src/infrastructure/recording/in-memory-realtime-asr-ticket-store.ts` | `InMemoryRealtimeAsrTicketStore` | 0 | 1 | Replaced in prod by `PgRealtimeAsrTicketStore` (`REALTIME_ASR_TICKET_STORE`, `apps/api/src/kernel.module.ts:3547`) |

---

## 2. Intentional Single-Node Ephemeral Implementations (3 files)

These files are bound in `apps/api/src/kernel.module.ts`, but their in-memory lifecycle is either intentionally process-local with durable truth elsewhere, or retained only as an unconsumed legacy DI token after migration to PostgreSQL.

| File | Exports | Production Wiring (`kernel.module.ts`) | Active Runtime Consumers | Rationale & Hardening Status |
| --- | --- | --- | --- | --- |
| `apps/api/src/infrastructure/agent-run/in-memory-run-event-bus.ts` | `InMemoryRunEventBus` | `RUN_EVENT_BUS` (`kernel.module.ts:2353-2361`, wrapped in `NotifyingRunEventBus`) | Agent run execution & WS streaming subscribers | **Intentional local event bus / bounded replay buffer** (`MAX_EVENTS_PER_RUN = 5_000`, `MAX_TRACKED_RUNS = 2_000`). Durable run ledger already lives in Postgres (`agent_run_steps`), and terminal notifications are persisted by `NotifyingRunEventBus`. Only needs a Redis Pub/Sub bridge if WS clients reconnect across replicas. |
| `apps/api/src/infrastructure/identity/in-memory-in-flight-calls.ts` | `InMemoryInFlightCalls`, `CallOutcome` | `IN_FLIGHT_CALLS` (`kernel.module.ts:2019`) | Capability disable/drain reporting | **Intentional process-local in-flight tracker**. In-flight execution handles live on the local Node process; no durable store is appropriate. Cross-replica drain aggregation is only relevant if multi-replica control-plane coordination is introduced. |
| `apps/api/src/infrastructure/mcp/in-memory-mcp-tool-store.ts` | `createInMemoryMcpToolStore` | `MCP_TOOL_STORE` (`kernel.module.ts:1883-1886`) | **0 active consumers** in `apps/api/src` | **Unused legacy DI token**. Production MCP discovery (`DISCOVER_REMOTE_MCP_TOOLS_DEPS_FACTORY` at `kernel.module.ts:1893-1897`) uses `PgMcpToolStore` per org, and `MCP_SERVER_STORE` uses `createPgMcpServerStore(db)`. Retained solely to avoid removing a public DI symbol; safe to deprecate and remove in a future cleanup PR. |

---

## 3. Production-Wired Stateful Implementations (3 files)

These files hold mutable application or security state in process memory and are actively consumed by HTTP controllers or guards in production. Single-instance deployments work, but **multi-instance horizontal scaling or rolling deploys will observe split-brain state or lost state** until backed by Redis or PostgreSQL.

| File | Exports Wired | Production Wiring (`kernel.module.ts`) | Active Consumers | Multi-Instance Risk | Concrete Hardening Path |
| --- | --- | --- | --- | --- | --- |
| `apps/api/src/infrastructure/identity/in-memory-session-store.ts` | `InMemorySessionStore`, `InMemoryAuthorizationCache`, `UuidDecisionIdFactory` | `SESSION_STORE` (`:2184`), `AUTHORIZATION_CACHE` (`:2218`), `DECISION_ID_FACTORY` (`:2219`) | `AuthOrgController` (`auth-org.controller.ts:92-93`), `IdentityController` (`identity.controller.ts:91-92`) | While opaque auth tokens (`SESSION_TOKEN_STORE`) are already Redis-backed (`RedisSessionTokenStore`), user org/project context (`SESSION_STORE`) and cached authorization verdicts (`AUTHORIZATION_CACHE`) are process-local. Switching org or revoking a role on Replica A does not invalidate Replica B's cache/context. (`UuidDecisionIdFactory` is stateless and safe.) | Implement Redis-backed `SessionStore` and `AuthorizationCache` (or Redis Pub/Sub invalidation for local cache) reusing `redisConfig()`, keeping in-memory as the `KERNEL_SESSION_STORE=file` / desktop fallback. |
| `apps/api/src/infrastructure/interview/in-memory-insight-candidate-store.ts` | `InMemoryInsightCandidateStore` | `INSIGHT_CANDIDATE_STORE` (`:3047-3050`) | `InterviewInsightController` (`interview-insight.controller.ts:58`) | Generated insight candidates live only in the generating replica's RAM. A subsequent `accept` request routed to another replica (or after a deploy) returns 404. | Back with Redis TTL keys (e.g. 24h ephemeral staging) or a Postgres staging table with TTL cleanup, preserving the domain rule that unaccepted candidates are not committed as final insights. |
| `apps/api/src/infrastructure/system/in-memory-rate-limiter.ts` | `InMemoryRateLimiter` | `SURVEY_ATTACHMENT_RATE_LIMITER` (`:1578-1581`), `RATE_LIMITER_PORT` (`:1583-1586`) | `ClientErrorReportRateLimitGuard`, `SurveySubmissionRateLimitGuard`, `SurveyAttachmentRateLimitGuard` | Bounded O(1) FIFO memory prevents OOM on a single node, but N replicas grant N× the configured rate-limit budget and every deploy resets all counters. | Implement `RedisRateLimiter` behind `RateLimiterPort` using atomic `INCR`/`EXPIRE` (or Lua sliding window) on existing Redis infrastructure; keep `InMemoryRateLimiter` as single-node/desktop fallback. |

---

## 4. Excluded Asset Governance Stubs (Replaced in PR #8258)

Recorded for full reconciliation of all 15 `in-memory-*.ts` files under `apps/api/src/infrastructure/`:

| File | `apps/api/src` Runtime Refs | `apps/api/tests` Refs | Status |
| --- | ---: | ---: | --- |
| `apps/api/src/infrastructure/asset/in-memory-asset-governance-repository.ts` | 0 | 3 | Production wiring replaced by `PgAssetGovernanceRepository` in PR #8258 (TD-012) |
| `apps/api/src/infrastructure/asset/in-memory-review-clock-repository.ts` | 0 | 0 | Production wiring replaced by `PgReviewClockRepository` in PR #8258 (TD-012) |
