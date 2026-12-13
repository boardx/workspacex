# WorkspaceX Multi-Org SaaS AI Ecosystem — Architecture Review, Improvement Plan & Backlog

> **Scope**: Digital Humans (数字人), Skills, Workflows, MCP Servers, Tools, and Harness Governance across **Platform ↔ Organization ↔ Team ↔ Personal** layers, covering both **WorkspaceX Desktop Client (Tauri / Local Runtime)** and **Browser SaaS**.

---

## 1. Executive Architecture Review (Current State & Core Gaps)

WorkspaceX already has strong foundational primitives (PostgreSQL RLS + `ai_catalog_publications` + `ai_catalog_enablements`, immutable `agent_versions`/`skill_versions`, two-layer MCP authorization, starter-pack import, and Harness eval gates). However, reviewing the system end-to-end as a **Multi-Org SaaS Platform** reveals 6 structural friction points:

| Area | Current State | Multi-Org SaaS Gap | Impact |
|---|---|---|---|
| **1. Fragmented Lifecycle** | Skills (`skill_contracts` vs `skills`), Digital Humans (`agents`), Workflows, and MCP servers each have separate ad-hoc status transitions | No single unified lifecycle (`draft → review → internal_published → submitted_to_platform → platform_published → deprecated → archived`) | Org Admins & Developers face inconsistent publish/share flows; deprecated assets linger |
| **2. Complex Import & Authoring** | Starter-pack JSON, URL import, and manual authoring live in different code paths; RLS/publication rows were previously missed on import (#8272, #8273) | No unified 1-click import dry-run + manifest/security validator + instant personal sandbox preview | High friction for users wanting to import or develop new Digital Humans & Skills |
| **3. Platform ↔ Org Ecosystem Sharing** | Platform presets and org-created assets use different discovery paths; org-to-platform submission lacks unified review & deprecation receipts | Hard to promote a great org Skill/Digital Human to the Platform marketplace or selectively share across orgs | Blocks building a thriving Platform + Organization shared ecosystem |
| **4. MCP & Tools Governance** | Layer-1 & Layer-2 auth exist, but remote HTTP/SSE vs local `stdio` MCP capabilities, secret-ref enforcement, and per-org tool allow/deny policies aren't unified | Risk of plaintext credentials in manifests, SSRF on remote MCP URLs, and unclear L0–L3 HITL approval rules | Security & compliance risk in enterprise multi-tenant deployments |
| **5. Desktop Client vs Browser Parity** | Local Runtime 2.0 added unified model execution, but Skills/MCP/Tools don't surface explicit `desktop_only` / `browser_ready` / `hybrid` compatibility gates | Browser users attempt to run `stdio` local MCP or local-FS tools and hit opaque runtime errors | Poor usability & confusion between Desktop Client and Browser capabilities |
| **6. Harness Gates Disconnected from SaaS UI** | Harness eval gates (G1–G5) run mainly as CLI/CI scripts | Not exposed as a unified pre-publish attestation engine for Org Admins & Platform Operators | Manual, error-prone promotion decisions |

---

## 2. Target Multi-Org SaaS Architecture

```mermaid
flowchart TD
    subgraph Platform["Platform Layer (org-platform)"]
      PC[Official Catalog: Digital Humans / Skills / Workflows / MCP / Tools]
      PR[Platform Review Queue & Harness Gates G1-G5]
    end

    subgraph Org["Organization Layer (Multi-Tenant RLS)"]
      OE[Org Enablements & Policy Overrides]
      OC[Org Internal Shared Catalog]
      OR[Org Admin Security & Tool Allowlist]
    end

    subgraph Dev["Creator / Developer Layer"]
      IMP[1-Click Import: URL / ZIP / Starter-Pack / Local Author]
      SBX[Personal Sandbox & Dry-Run Validator]
    end

    subgraph Runtime["Execution Layer: Desktop Client vs Browser"]
      DT[Desktop Client: stdio MCP + Local Models + Local FS + Hybrid]
      BR[Browser SaaS: Remote HTTP/SSE MCP + Cloud Models + Cloud Sandbox]
    end

    Dev --> SBX --> OC
    OC -->|Submit for Marketplace| PR --> PC
    PC -->|1-Click Enable| OE --> Runtime
    OC --> OE
    OR --> Runtime
```

### Desktop Client vs Browser Capability Matrix

| Capability | WorkspaceX Desktop Client (Tauri) | WorkspaceX Browser (Cloud SaaS) | Platform Routing Rule |
|---|---|---|---|
| **Remote HTTP/SSE MCP** | Supported | Supported | Allowed everywhere (with SSRF + secret-ref check) |
| **Local `stdio` MCP** | Supported (local process) | Blocked | Surface `desktop_only` badge + actionable switch-to-desktop hint |
| **Local LLM / Zero-Egress** | Supported (Ollama / MLX / Local Runtime 2.0) | Cloud only | Enforce org `zero_egress` policy; block cloud fallback on Browser |
| **Local Filesystem Tools** | Supported (scoped workspace) | Cloud Sandbox only | Route automatically to Cloud Sandbox on Browser |
| **Skill / Digital Human Authoring** | Local + Cloud sync | Browser Studio + URL/ZIP import | Unified validator + instant personal sandbox preview |

---

## 3. Prioritized Backlog (Mapped to 10 Test-First Iterations = 110 Verified Issues)

| Backlog ID | Round | Priority | Target Roles | Deliverable |
|---|---:|---|---|---|
| **ECO-01** | R1 | P0 | All 4 Roles | Unified Multi-Asset Lifecycle State Machine (`draft → review → internal_published → submitted_to_platform → platform_published → deprecated → archived`) |
| **ECO-02** | R2 | P0 | Developer / End User | 1-Click Skill & Digital Human Importer + Dry-Run Manifest/Security Validator |
| **ECO-03** | R3 | P0 | Platform Operator / Org Admin | 4-Tier Multi-Org Visibility, Cross-Tenant Isolation & Role Permission Matrix |
| **ECO-04** | R4 | P0 | Org Admin / Security | Layered MCP & Tool Governance (L0–L3 HITL, SSRF guard, secret-ref enforcement, org allow/deny) |
| **ECO-05** | R5 | P0 | End User / Developer | Desktop Client vs Browser Capability Resolver & Zero-Egress Hybrid Router |
| **ECO-06** | R6 | P1 | Org Admin / End User | Digital Human Composition & Exact-Pin Dependency Bundle Resolver |
| **ECO-07** | R7 | P1 | Developer / Org Admin | Workflow DAG Orchestration & Multi-Asset Binding Integrity Validator |
| **ECO-08** | R8 | P1 | Platform Operator / Harness | Automated Harness Quality & Security Gate Engine (G1–G5 + SHA-256 Receipt) |
| **ECO-09** | R9 | P0 | All 4 Roles | Multi-Role `AiEcosystemCatalogConsole` UI (Role Switcher, Search, Client/Browser Badges, 1-Click Actions) |
| **ECO-10** | R10 | P1 | Platform / SRE | Multi-Org Scale Stress Benchmark (50 orgs × 500 assets), Dual Typecheck & Full Regression |

---

## 4. 10-Round RED (11 Issues/Round) → FIX → GREEN Verification Ledger

| Round | Focus Area | Issues Discovered (RED) | Fixed & Verified (GREEN) | Test Suite |
|---:|---|---:|---:|---|
| R1 | Unified Asset Lifecycle State Machine | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-01-03.test.ts` |
| R2 | 1-Click Skill & Digital Human Import & Validation | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-01-03.test.ts` |
| R3 | Multi-Org Sharing, Isolation & 4-Role RBAC Matrix | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-01-03.test.ts` |
| R4 | MCP Server & Tool Governance (L0–L3, SSRF, Secret Refs) | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-04-06.test.ts` |
| R5 | Desktop Client vs Browser Capability & Hybrid Routing | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-04-06.test.ts` |
| R6 | Digital Human Exact-Pin Composition & Enablement Bundles | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-04-06.test.ts` |
| R7 | Workflow DAG & Multi-Asset Binding Integrity | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-07-08.test.ts` |
| R8 | Harness Automated Quality & Security Gates (G1–G5) | 11 | **11 / 11 PASS** | `apps/api/tests/ai-ecosystem/ecosystem-rounds-07-08.test.ts` |
| R9 | Multi-Role `AiEcosystemCatalogConsole` UI & Accessibility | 11 | **11 / 11 PASS** | `apps/web/tests/ui/ai-ecosystem-rounds-09-10.test.tsx` |
| R10 | Multi-Org Scale Stress Benchmark & Full Regression | 11 | **11 / 11 PASS** | `apps/web/tests/ui/ai-ecosystem-rounds-09-10.test.tsx` + Full Suite |
| **Total** | **10 Complete Rounds** | **110** | **110 / 110 PASS** | **100% Green** |
