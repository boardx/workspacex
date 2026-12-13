import { describe, expect, it } from "vitest";
import {
  chunkLongTranscript,
  guardTranscriptForSynthesis,
  computeTranscriptCacheKey,
} from "../../src/domain/recording/transcript-long-context-guard";

describe("Round 7 (11 issues): Long-Transcript (100k+ char) Hierarchical Sentence-Boundary Chunker", () => {
  it("R07-01: keeps short transcript in a single chunk without unnecessary splitting", () => {
    const res = chunkLongTranscript("Short meeting note.", { maxChunkChars: 1000, overlapChars: 100 });
    expect(res.chunks).toHaveLength(1);
    expect(res.chunks[0]!.text).toBe("Short meeting note.");
  });

  it("R07-02: splits long transcript cleanly respecting maxChunkChars ceiling", () => {
    const text = Array.from({ length: 100 }, (_, i) => `Sentence number ${i} discussing AI roadmap milestones.`).join(" ");
    const res = chunkLongTranscript(text, { maxChunkChars: 400, overlapChars: 50 });
    expect(res.chunks.length).toBeGreaterThan(5);
    expect(res.chunks.every((c) => c.text.length <= 450)).toBe(true);
  });

  it("R07-03: handles 100,000-char multi-hour transcript in < 25ms", () => {
    const huge = "We reviewed the quarterly architecture and AI deployment plan. ".repeat(1700);
    const start = performance.now();
    const res = chunkLongTranscript(huge, { maxChunkChars: 4000, overlapChars: 200 });
    expect(res.chunks.length).toBeGreaterThan(20);
    expect(performance.now() - start).toBeLessThan(25);
  });

  it("R07-04: splits CJK transcripts cleanly at Chinese sentence punctuation ('。' / '！' / '？')", () => {
    const cjk = "我们今天讨论了语音转录的智能总结功能。接下来需要接入工作区技能和白板模板！第三阶段进行压测验证？".repeat(15);
    const res = chunkLongTranscript(cjk, { maxChunkChars: 120, overlapChars: 20 });
    expect(res.chunks.length).toBeGreaterThan(5);
    expect(res.chunks[0]!.text.endsWith("。") || res.chunks[0]!.text.endsWith("！") || res.chunks[0]!.text.endsWith("？")).toBe(true);
  });

  it("R07-05: preserves configurable overlap window between consecutive chunks", () => {
    const text = Array.from({ length: 20 }, (_, i) => `Turn ${i}: alpha beta gamma delta.`).join(" ");
    const res = chunkLongTranscript(text, { maxChunkChars: 150, overlapChars: 40 });
    const tailOfFirst = res.chunks[0]!.text.slice(-25);
    expect(res.chunks[1]!.text).toContain(tailOfFirst);
  });

  it("R07-06: estimates token count conservatively (CJK ~1.2 tok/char, ASCII ~0.25 tok/char)", () => {
    const res = chunkLongTranscript("Hello world 你好世界", { maxChunkChars: 500, overlapChars: 0 });
    expect(res.estimatedTokens).toBeGreaterThan(4);
  });

  it("R07-07: handles empty or whitespace-only input returning zero chunks", () => {
    const res = chunkLongTranscript("   ", { maxChunkChars: 500, overlapChars: 50 });
    expect(res.chunks).toEqual([]);
    expect(res.estimatedTokens).toBe(0);
  });

  it("R07-08: assigns sequential chunkIndex (0, 1, 2...) and totalChunks metadata", () => {
    const text = "Hello world sentence. ".repeat(40);
    const res = chunkLongTranscript(text, { maxChunkChars: 200, overlapChars: 20 });
    expect(res.chunks[0]!.chunkIndex).toBe(0);
    expect(res.chunks[res.chunks.length - 1]!.chunkIndex).toBe(res.chunks.length - 1);
  });

  it("R07-09: handles single giant unbroken token (> maxChunkChars) without infinite loop", () => {
    const unbroken = "A".repeat(1200);
    const res = chunkLongTranscript(unbroken, { maxChunkChars: 300, overlapChars: 50 });
    expect(res.chunks.length).toBeGreaterThanOrEqual(4);
  });

  it("R07-10: clamps overlapChars < maxChunkChars / 2 to guarantee forward progress", () => {
    const text = "Sentence one. Sentence two. Sentence three. ".repeat(10);
    const res = chunkLongTranscript(text, { maxChunkChars: 100, overlapChars: 999 });
    expect(res.chunks.length).toBeGreaterThan(2);
  });

  it("R07-11: flags requiresMapReduce=true when chunks.length > 1", () => {
    const shortRes = chunkLongTranscript("Hi.", { maxChunkChars: 500, overlapChars: 0 });
    const longRes = chunkLongTranscript("Sentence. ".repeat(100), { maxChunkChars: 100, overlapChars: 10 });
    expect(shortRes.requiresMapReduce).toBe(false);
    expect(longRes.requiresMapReduce).toBe(true);
  });
});

describe("Round 8 (11 issues): Multi-Org Isolation, Interim-Text Exclusion & Cache Digest Guard", () => {
  it("R08-01: approves finalized transcript owned by matching orgId", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-1",
      finalizedText: "[00:10] Alice: Ship v2.",
      interimText: "um maybe...",
      streamState: "completed",
    });
    expect(res.allowed).toBe(true);
    expect(res.canonicalText).toBe("[00:10] Alice: Ship v2.");
    expect(res.canonicalText).not.toContain("um maybe");
  });

  it("R08-02: blocks cross-org synthesis request (org-1 accessing org-2 transcript)", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-2",
      finalizedText: "Secret board transcript",
      streamState: "completed",
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("cross_tenant_denied");
  });

  it("R08-03: blocks synthesis when only unfinalized interimText exists (never summarizes fake interim)", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-1",
      finalizedText: "",
      interimText: "partial audio still streaming...",
      streamState: "recording",
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("no_finalized_text");
  });

  it("R08-04: allows live mid-meeting synthesis strictly over finalizedText while excluding interimText", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-1",
      finalizedText: "[00:05] Alice: First confirmed point.",
      interimText: "unstable interim words",
      streamState: "recording",
    });
    expect(res.allowed).toBe(true);
    expect(res.isPartialLiveSnapshot).toBe(true);
    expect(res.canonicalText).not.toContain("unstable");
  });

  it("R08-05: blocks synthesis while streamState='stopping' if finalizedText is empty", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-1",
      finalizedText: "   ",
      streamState: "stopping",
    });
    expect(res.allowed).toBe(false);
  });

  it("R08-06: computes deterministic SHA-256 cache key scoped by orgId + template + text", () => {
    const k1 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "Hello" });
    const k2 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "Hello" });
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^tsyn_[a-f0-9]{16}$/);
  });

  it("R08-07: isolates cache keys across different organizations for identical text", () => {
    const k1 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "Same text" });
    const k2 = computeTranscriptCacheKey({ orgId: "org-2", targetId: "executive_brief", canonicalText: "Same text" });
    expect(k1).not.toBe(k2);
  });

  it("R08-08: isolates cache keys across different summary templates or skill IDs", () => {
    const k1 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "Same text" });
    const k2 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "prd-draft", canonicalText: "Same text" });
    expect(k1).not.toBe(k2);
  });

  it("R08-09: invalidates cache key immediately when finalized transcript text changes", () => {
    const k1 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "v1" });
    const k2 = computeTranscriptCacheKey({ orgId: "org-1", targetId: "executive_brief", canonicalText: "v2" });
    expect(k1).not.toBe(k2);
  });

  it("R08-10: allows synthesis on streamState='error' when partial finalizedText was safely persisted", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "org-1",
      transcriptOrgId: "org-1",
      finalizedText: "[00:10] Alice: Preserved before network drop.",
      streamState: "error",
    });
    expect(res.allowed).toBe(true);
    expect(res.isPartialLiveSnapshot).toBe(true);
  });

  it("R08-11: rejects empty actorOrgId fail-closed", () => {
    const res = guardTranscriptForSynthesis({
      actorOrgId: "",
      transcriptOrgId: "org-1",
      finalizedText: "Text",
      streamState: "completed",
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("cross_tenant_denied");
  });
});
