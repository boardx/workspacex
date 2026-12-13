# Realtime Transcription Synthesis (Summary + Skills + Canvas Templates) — 10-Round 9.0+ Benchmark & UI/UX Spec

## 1. Market Benchmark (Target: 9.3 / 10)

| Dimension | Market Leaders (Otter.ai / Fireflies / 飞书妙记 / 讯飞听见 / Notion AI) | Pre-Upgrade Baseline | Upgraded (9.3/10) |
|---|---|---|---|
| **Structured Summary** | Multi-template summaries, chapters, decisions, action items with owners & clickable timestamps | Raw transcript + export only | 6 structured templates + speaker-attributed chapters + verified timestamp citations (R1–R3) |
| **Skill Invocation** | Generic AI chat sidebar | Disconnected from transcript | Intent-ranked WorkspaceX Skill recommender + token-budgeted context pack + 1-click Run (R4) |
| **Canvas / Visual Output** | Static outline only | No transcript-to-canvas bridge | 6 Canvas templates (`mind_map`, `affinity_diagram`, `swot`, `customer_journey`, `action_board`, `flowchart`) generating non-overlapping 2D layout + Mermaid (R5) |
| **Long-Context & Multi-Org** | Multi-hour recording chunking, PII hygiene | Single raw string | Hierarchical sentence-boundary chunker (100k+ chars), interim-text guard, PII redaction & zero cross-org leakage (R6–R8) |
| **Post-Transcript UI/UX** | Split action studio beside transcript | Edit/copy toolbar only | 3-tab `TranscriptSynthesisStudio` (`Summary` / `Run Skill` / `Canvas Template`) with 100% semantic Design Tokens (R9–R10) |

---

## 2. 10-Round Strict RED → FIX → GREEN Ledger (110 Issues)

- **Rounds 1–3 (33 issues)** — `apps/api/src/domain/recording/transcript-summary-engine.ts`:
  - R1: Transcript speaker/timestamp parsing & topic chapter segmentation
  - R2: 6-template structured summarization (Executive Brief, Action Items, Decision Log, Interview Insights, Workshop Synthesis, Bilingual)
  - R3: Evidence-anchored timestamp citation & anti-hallucination provenance guard
- **Rounds 4–6 (33 issues)** — `apps/api/src/domain/recording/transcript-skill-canvas-bridge.ts`:
  - R4: WorkspaceX Skill intent recommender & token-budgeted handoff context pack
  - R5: 6 Canvas/Whiteboard template generators (non-overlapping 2D nodes/edges + Mermaid)
  - R6: Multi-format synthesis export (Markdown w/ frontmatter, JSON bundle, formula-safe CSV actions, PII redaction)
- **Rounds 7–8 (22 issues)** — `apps/api/src/domain/recording/transcript-long-context-guard.ts`:
  - R7: Long-transcript (100k+ char) sentence-boundary hierarchical chunker
  - R8: Multi-org isolation, interim-text exclusion & SHA-256 cache digest guard
- **Rounds 9–10 (22 issues)** — `apps/web/components/rec/transcript-synthesis-studio.tsx`:
  - R9: `TranscriptSynthesisStudio` 3-tab UI/UX (Summary + Skill Runner + Canvas Template Preview)
  - R10: 100,000-char scale, 50-Skill search & multi-org tenant isolation stress benchmarks
