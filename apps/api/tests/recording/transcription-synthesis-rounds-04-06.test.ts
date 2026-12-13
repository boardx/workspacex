import { describe, expect, it } from "vitest";
import { parseTranscriptSegments, summarizeTranscript } from "../../src/domain/recording/transcript-summary-engine";
import {
  recommendSkillsForTranscript,
  buildTranscriptSkillInvocationPack,
  generateCanvasTemplateFromTranscript,
  exportTranscriptActionsCsv,
  exportTranscriptSynthesisMarkdown,
  CANVAS_TEMPLATE_IDS,
  type TranscriptSkillCatalogEntry,
} from "../../src/domain/recording/transcript-skill-canvas-bridge";

const segments = parseTranscriptSegments([
  "[00:00:10] Alice: Welcome to our customer discovery interview on enterprise AI workflow.",
  "[00:01:00] Bob: Decision: adopt WorkspaceX Skills for automated PRD drafting.",
  "[00:02:00] Alice: Action: @Bob send the follow-up proposal to client@acme.io (+86-13800138000).",
  "[00:03:00] Carol: Risk: onboarding latency slows down field sales adoption.",
].join("\n"));

const summary = summarizeTranscript(segments, "executive_brief");

const skillCatalog: TranscriptSkillCatalogEntry[] = [
  { skillId: "meeting-minutes", name: "Meeting Minutes Pro", orgId: "platform", keywords: ["decision", "action", "meeting", "sync"], enabled: true },
  { skillId: "prd-draft", name: "PRD Generator", orgId: "platform", keywords: ["prd", "feature", "workflow", "roadmap"], enabled: true },
  { skillId: "user-interview-synthesis", name: "Interview Synthesizer", orgId: "org-1", keywords: ["interview", "customer", "discovery", "pain"], enabled: true },
  { skillId: "disabled-skill", name: "Disabled Skill", orgId: "org-1", keywords: ["interview", "prd"], enabled: false },
  { skillId: "other-org-skill", name: "Secret Org2 Skill", orgId: "org-2", keywords: ["interview", "prd", "decision"], enabled: true },
];

describe("Round 4 (11 issues): WorkspaceX Skill Recommendation & Context-Pack Builder", () => {
  it("R04-01: recommends top matching enabled Skills for org-1 + platform", () => {
    const recs = recommendSkillsForTranscript(segments, skillCatalog, { orgId: "org-1" });
    expect(recs.length).toBeGreaterThanOrEqual(2);
    expect(recs[0]!.score).toBeGreaterThan(0);
  });

  it("R04-02: strictly excludes other orgs' private skills (zero cross-org leakage)", () => {
    const recs = recommendSkillsForTranscript(segments, skillCatalog, { orgId: "org-1" });
    expect(recs.some((r) => r.skillId === "other-org-skill")).toBe(false);
  });

  it("R04-03: strictly excludes disabled skills", () => {
    const recs = recommendSkillsForTranscript(segments, skillCatalog, { orgId: "org-1" });
    expect(recs.some((r) => r.skillId === "disabled-skill")).toBe(false);
  });

  it("R04-04: ranks 'user-interview-synthesis' high when transcript contains customer discovery interview", () => {
    const recs = recommendSkillsForTranscript(segments, skillCatalog, { orgId: "org-1" });
    expect(recs.map((r) => r.skillId)).toContain("user-interview-synthesis");
  });

  it("R04-05: builds structured skill invocation pack with orgId, sessionId, summary & transcript", () => {
    const pack = buildTranscriptSkillInvocationPack({
      orgId: "org-1",
      sessionId: "rec-42",
      skillId: "prd-draft",
      segments,
      summary,
      maxChars: 4000,
    });
    expect(pack.skillId).toBe("prd-draft");
    expect(pack.provenance.sessionId).toBe("rec-42");
    expect(pack.promptPayload).toContain("PRD");
  });

  it("R04-06: enforces strict maxChars budget in skill invocation pack", () => {
    const pack = buildTranscriptSkillInvocationPack({
      orgId: "org-1",
      sessionId: "rec-42",
      skillId: "meeting-minutes",
      segments,
      summary,
      maxChars: 180,
    });
    expect(pack.promptPayload.length).toBeLessThanOrEqual(180);
    expect(pack.truncated).toBe(true);
  });

  it("R04-07: redacts PII (emails & phones) in skill invocation pack when redactPii=true", () => {
    const pack = buildTranscriptSkillInvocationPack({
      orgId: "org-1",
      sessionId: "rec-42",
      skillId: "meeting-minutes",
      segments,
      summary,
      maxChars: 4000,
      redactPii: true,
    });
    expect(pack.promptPayload).not.toContain("client@acme.io");
    expect(pack.promptPayload).not.toContain("13800138000");
  });

  it("R04-08: rejects empty segments with ready=false instead of sending blank prompt to LLM", () => {
    const pack = buildTranscriptSkillInvocationPack({
      orgId: "org-1",
      sessionId: "rec-42",
      skillId: "meeting-minutes",
      segments: [],
      summary: summarizeTranscript([], "executive_brief"),
      maxChars: 4000,
    });
    expect(pack.ready).toBe(false);
  });

  it("R04-09: computes deterministic invocationHash for idempotent skill run tracking", () => {
    const a = buildTranscriptSkillInvocationPack({ orgId: "org-1", sessionId: "rec-42", skillId: "prd-draft", segments, summary, maxChars: 4000 });
    const b = buildTranscriptSkillInvocationPack({ orgId: "org-1", sessionId: "rec-42", skillId: "prd-draft", segments, summary, maxChars: 4000 });
    expect(a.invocationHash).toBe(b.invocationHash);
    expect(a.invocationHash).toMatch(/^[a-f0-9]{16}$/);
  });

  it("R04-10: supports CJK skill keywords matching Chinese transcripts", () => {
    const zhSegs = parseTranscriptSegments("[00:10] 张敏：我们需要整理一份客户访谈洞察和需求文档。");
    const zhCatalog: TranscriptSkillCatalogEntry[] = [
      { skillId: "zh-interview", name: "访谈洞察", orgId: "platform", keywords: ["访谈", "洞察"], enabled: true },
    ];
    const recs = recommendSkillsForTranscript(zhSegs, zhCatalog, { orgId: "org-1" });
    expect(recs[0]!.skillId).toBe("zh-interview");
  });

  it("R04-11: respects maxRecommendations cap", () => {
    const recs = recommendSkillsForTranscript(segments, skillCatalog, { orgId: "org-1", limit: 1 });
    expect(recs).toHaveLength(1);
  });
});

describe("Round 5 (11 issues): 6 Canvas / Whiteboard Template Generators (2D Nodes/Edges + Mermaid)", () => {
  it("R05-01: supports all 6 canonical Canvas/Whiteboard templates", () => {
    expect(CANVAS_TEMPLATE_IDS).toEqual([
      "mind_map",
      "affinity_diagram",
      "swot",
      "customer_journey",
      "action_board",
      "flowchart",
    ]);
  });

  it("R05-02: generates mind_map with root node, branch nodes, edges, and valid Mermaid diagram", () => {
    const canvas = generateCanvasTemplateFromTranscript("mind_map", "Q4 Discovery", summary);
    expect(canvas.templateId).toBe("mind_map");
    expect(canvas.nodes.length).toBeGreaterThanOrEqual(4);
    expect(canvas.edges.length).toBeGreaterThanOrEqual(3);
    expect(canvas.mermaid).toContain("flowchart");
  });

  it("R05-03: generates affinity_diagram grouping Decisions, Action Items, and Risks into columns", () => {
    const canvas = generateCanvasTemplateFromTranscript("affinity_diagram", "Q4 Affinity", summary);
    expect(canvas.nodes.some((n) => n.group === "decisions")).toBe(true);
    expect(canvas.nodes.some((n) => n.group === "actions")).toBe(true);
    expect(canvas.nodes.some((n) => n.group === "risks")).toBe(true);
  });

  it("R05-04: generates action_board Kanban columns with owner metadata on cards", () => {
    const canvas = generateCanvasTemplateFromTranscript("action_board", "Action Board", summary);
    expect(canvas.nodes.some((n) => n.label.includes("Bob"))).toBe(true);
  });

  it("R05-05: generates swot 4-quadrant canvas layout", () => {
    const canvas = generateCanvasTemplateFromTranscript("swot", "SWOT", summary);
    expect(canvas.nodes.some((n) => n.label.includes("Strengths"))).toBe(true);
    expect(canvas.nodes.some((n) => n.label.includes("Threats"))).toBe(true);
  });

  it("R05-06: generates customer_journey sequential stages connected by directed edges", () => {
    const canvas = generateCanvasTemplateFromTranscript("customer_journey", "Journey", summary);
    expect(canvas.edges.length).toBeGreaterThanOrEqual(2);
  });

  it("R05-07: generates flowchart with sequential decision & action steps", () => {
    const canvas = generateCanvasTemplateFromTranscript("flowchart", "Flow", summary);
    expect(canvas.mermaid).toContain("-->");
  });

  it("R05-08: guarantees zero overlapping (x, y) coordinates among generated canvas nodes", () => {
    const canvas = generateCanvasTemplateFromTranscript("mind_map", "No Overlap", summary);
    const coords = canvas.nodes.map((n) => `${n.x},${n.y}`);
    expect(new Set(coords).size).toBe(canvas.nodes.length);
  });

  it("R05-09: sanitizes special characters (quotes, brackets) in Mermaid labels to prevent syntax errors", () => {
    const trickySegs = parseTranscriptSegments('[00:10] Alice: Decision: ship "Alpha (v2)" [beta]');
    const canvas = generateCanvasTemplateFromTranscript("flowchart", 'Title "A" (B)', summarizeTranscript(trickySegs, "executive_brief"));
    expect(canvas.mermaid).not.toContain('""');
    expect(canvas.mermaid).toContain("flowchart");
  });

  it("R05-10: handles empty summary cleanly with single empty-state root node", () => {
    const canvas = generateCanvasTemplateFromTranscript("mind_map", "Empty", summarizeTranscript([], "executive_brief"));
    expect(canvas.nodes).toHaveLength(1);
    expect(canvas.edges).toEqual([]);
  });

  it("R05-11: attaches sourceSegmentId traceability metadata on evidence-derived canvas nodes", () => {
    const canvas = generateCanvasTemplateFromTranscript("affinity_diagram", "Trace", summary);
    expect(canvas.nodes.some((n) => n.sourceSegmentId === "seg-2")).toBe(true);
  });
});

describe("Round 6 (11 issues): Multi-Format Synthesis Export & PII-Redacted Sharing", () => {
  it("R06-01: prepends UTF-8 BOM to action-item CSV for Excel CJK compatibility", () => {
    const csv = exportTranscriptActionsCsv(summary);
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("R06-02: neutralizes CSV formula injection (=, +, -, @) in action item text", () => {
    const evilSegs = parseTranscriptSegments("[00:10] Alice: Action: =CMD|' /C calc'!A0");
    const csv = exportTranscriptActionsCsv(summarizeTranscript(evilSegs, "action_items"));
    expect(csv).toContain("'=CMD");
  });

  it("R06-03: redacts email and phone PII in CSV export when redactPii=true", () => {
    const csv = exportTranscriptActionsCsv(summary, { redactPii: true });
    expect(csv).not.toContain("client@acme.io");
    expect(csv).not.toContain("13800138000");
  });

  it("R06-04: exports full Markdown synthesis with YAML frontmatter (title, sessionId, template)", () => {
    const md = exportTranscriptSynthesisMarkdown({ title: "Discovery Call", sessionId: "rec-42", summary });
    expect(md).toContain("---\ntitle: Discovery Call");
    expect(md).toContain("sessionId: rec-42");
  });

  it("R06-05: includes embedded Mermaid canvas block when canvasTemplate provided", () => {
    const canvas = generateCanvasTemplateFromTranscript("mind_map", "Discovery", summary);
    const md = exportTranscriptSynthesisMarkdown({ title: "Discovery Call", sessionId: "rec-42", summary, canvas });
    expect(md).toContain("```mermaid");
  });

  it("R06-06: redacts PII in Markdown synthesis export when redactPii=true", () => {
    const md = exportTranscriptSynthesisMarkdown({ title: "Discovery Call", sessionId: "rec-42", summary, redactPii: true });
    expect(md).not.toContain("client@acme.io");
    expect(md).toContain("[REDACTED_EMAIL]");
  });

  it("R06-07: emits header-only CSV when no action items exist", () => {
    const noAction = summarizeTranscript(parseTranscriptSegments("[00:05] Alice: Hello."), "executive_brief");
    const csv = exportTranscriptActionsCsv(noAction);
    const lines = csv.replace(/^\uFEFF/, "").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe("segment_id,timestamp,owner,action");
  });

  it("R06-08: includes speaker participation breakdown in Markdown synthesis", () => {
    const md = exportTranscriptSynthesisMarkdown({ title: "Discovery Call", sessionId: "rec-42", summary });
    expect(md).toContain("Alice");
    expect(md).toContain("Bob");
  });

  it("R06-09: includes formatted timestamp column in CSV action export", () => {
    const csv = exportTranscriptActionsCsv(summary);
    expect(csv).toContain("[02:00]");
  });

  it("R06-10: escapes commas and quotes in CSV action export per RFC 4180", () => {
    const commaSegs = parseTranscriptSegments('[00:10] Alice: Action: review "A, B" plan');
    const csv = exportTranscriptActionsCsv(summarizeTranscript(commaSegs, "action_items"));
    expect(csv).toContain('""A, B""');
  });

  it("R06-11: preserves unredacted contact info when redactPii=false (default internal mode)", () => {
    const md = exportTranscriptSynthesisMarkdown({ title: "Internal", sessionId: "rec-42", summary, redactPii: false });
    expect(md).toContain("client@acme.io");
  });
});
