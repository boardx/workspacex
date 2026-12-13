# WorkSpaceX Comprehensive User-Perspective E2E Test Plan (Web + Desktop)

> Covers end-to-end user verification across both the **Browser Web Client** (`apps/web` + `apps/api`)
> and the **Desktop Client** (`apps/desktop-tauri` + `crates/workspacex-core` + `packages/local-runtime`).
>
> Designed to run in two 10-round verification campaigns:
> - **Campaign 1 (Pre-Runtime 2.0, Rounds 1–10)**: Full regression after the 6-Wave OSS refactoring.
> - **Campaign 2 (Post-Runtime 2.0, Rounds 11–20)**: Full verification of unified Local / Cloud / Hybrid AI execution plus regression across all Web + Desktop journeys.

## 1. User-Perspective Test Case Matrix

| Case ID | Surface | User Persona & Journey | Automated Verification Suite |
|---|---|---|---|
| `E2E-D01` | Desktop Client | User launches local Rust gateway (`workspacex-core`), verifies health, status, hardware tier detection, and mode switching (`local-only` / `hybrid-ai` / `private-ai`) | `cargo test --manifest-path crates/workspacex-core/Cargo.toml` |
| `E2E-D02` | Desktop Client | User invokes local capabilities (`/v1/capabilities/catalog`, `/v1/capabilities/invoke`), ingests & searches local SQLite/vector knowledge base (`/v1/knowledge/*`), checks memory budget & benchmark ledger | `crates/workspacex-core/tests/gateway_integration.rs` |
| `E2E-D03` | Desktop Client | Tauri desktop shell (`apps/desktop-tauri`) compiles cleanly and exposes `get_desktop_info`, `open_in_browser`, `check_for_update` | `cargo check --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml` |
| `E2E-D04` | Desktop Local Runtime | User runs model preflight, memory budget checks, local backup/restore, supervisor policy, PGlite server lifecycle, and usage spool | `pnpm --filter @repo/local-runtime test` |
| `E2E-W01` | Browser Web | User accesses workspace UI, navigation, chat experience, canvas templates, and whiteboard; production build blocks `/preview/*`, `/dev/*`, `/kitchen-sink` | `pnpm --filter web exec vitest run` |
| `E2E-W02` | Browser Canvas & Board | User edits Mermaid diagrams and workshop templates (`PESTEL`, `SWOT`, `BMC`, `Persona`, `Journey Map`, `MAAU`), verifies Fabric roundtrip & whiteboard core operations | `pnpm --filter @repo/fabric-markdown test && pnpm --filter @repo/whiteboard-core test` |
| `E2E-A01` | API Auth & RLS | User logs in, rotates sessions, enforces org-scoped RLS tenant isolation, permission propagation, and dev-mode production hard gate | `apps/api/tests/auth/` + `apps/api/tests/kernel/` + `@repo/dev-mode-accounts` |
| `E2E-A02` | API Chat, Agent & MCP | User creates conversations, streams agent runs, invokes skills & MCP tools with permission grants | `apps/api/tests/chat/` + `apps/api/tests/agent-runtime/` + `apps/api/tests/skill/` |
| `E2E-A03` | API Asset Governance & KG | User creates/governs assets with durable PG adapters (`TD-012`), manages files, and queries knowledge graph | `apps/api/tests/asset/` + `apps/api/tests/files/` + `apps/api/tests/knowledge-graph/` |
| `E2E-A04` | API Research / Interview / Survey | User runs research plans, digital interviews, surveys, and realtime recording | `apps/api/tests/research/` + `apps/api/tests/itv/` + `apps/api/tests/survey/` + `apps/api/tests/recording/` |
| `E2E-O01` | OSS & Contracts Boundary | All 148 contract suites (1,527 tests) pass; core OSS packages build standalone without ops-plane; self-host compose valid; zero Chinese comment regression | `packages/contracts/tests/` + `audit:oss-standalone` + `audit:chinese-comments:check` |
| `E2E-R2-01` | Unified Runtime 2.0 | **Local-Only Zero-Egress**: when local engine fails or is offline, `local-only` NEVER sends a single request to cloud endpoints even if `cloudAuthorized: true` | `crates/workspacex-core` + `packages/local-runtime` unified executor tests |
| `E2E-R2-02` | Unified Runtime 2.0 | **Hybrid AI Local-First & Authorized Fallback**: tries local first; blocks fallback with `CLOUD_AUTHORIZATION_REQUIRED` if unauthorized; executes cloud fallback with full provenance when authorized | `crates/workspacex-core` + `packages/local-runtime` + `apps/web` unified executor tests |
| `E2E-R2-03` | Unified Runtime 2.0 | **Private AI / Cloud-Only Routing**: routes to configured private org endpoint or authorized cloud endpoint with unified response envelope & evidence provenance | `crates/workspacex-core` + `packages/contracts` + `apps/web` unified executor tests |

## 2. 10-Round Campaign Schedule

| Round | Focus Area | Surface |
|---|---|---|
| Round 1 | Desktop Rust Core (`workspacex-core`) & Gateway Integration + Tauri Shell Check | Desktop |
| Round 2 | Desktop Local Runtime (`@repo/local-runtime`) Lifecycle, Memory Budget, Backup/Restore | Desktop |
| Round 3 | Browser Web UI Unit & Integration (`apps/web/tests/`) + Preview Production Guard | Browser |
| Round 4 | Canvas (`@repo/fabric-markdown`) & Collaborative Whiteboard (`@repo/whiteboard-core`) | Browser + Desktop |
| Round 5 | API Auth, Identity, Dev-Mode Gate & Kernel DI / Permission Propagation | API + Web |
| Round 6 | API Chat, Agent Runtime, Skills & MCP Execution | API + Web |
| Round 7 | API Asset Governance PG Persistence (`TD-012`), Files & Knowledge Graph | API |
| Round 8 | API Research Studio, Digital Interview, Survey & Recording | API |
| Round 9 | Contracts (1,527 tests), OSS Standalone Boundary & Self-Host Compose | Full Stack |
| Round 10 | Live Full-Stack Integration & Cross-Surface Smoke Verification + Round 1–10 Audit | Browser + Desktop |
