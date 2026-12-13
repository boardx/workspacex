import { describe, expect, it } from "vitest";
import {
  parseTranscriptSegments,
  summarizeTranscript,
  verifySummaryCitations,
  SUMMARY_TEMPLATE_IDS,
  type TranscriptSegment,
} from "../../src/domain/recording/transcript-summary-engine";

const sampleTranscript = [
  "[00:00:12] Alice: Welcome everyone to the Q4 AI Transformation steering sync.",
  "[00:01:05] Bob: Decision: we will launch the customer support copilot pilot on Nov 15.",
  "[00:02:18] Alice: Action: @Bob finalize the RAG evaluation dataset by Friday.",
  "[00:03:40] Carol: Risk: legacy ERP latency is still 1.8s during peak hours.",
  "[00:04:55] Bob: 待办：@Carol 下周二前输出白板架构图。",
].join("\n");

describe("Round 1 (11 issues): Transcript Speaker/Timestamp Parsing & Chapter Segmentation", () => {
  it("R01-01: parses [HH:MM:SS] Speaker: text lines into typed segments with exact timestampMs", () => {
    const segs = parseTranscriptSegments(sampleTranscript);
    expect(segs).toHaveLength(5);
    expect(segs[0]!.speaker).toBe("Alice");
    expect(segs[0]!.timestampMs).toBe(12_000);
    expect(segs[1]!.timestampMs).toBe(65_000);
  });

  it("R01-02: parses [MM:SS] short timestamp format accurately", () => {
    const segs = parseTranscriptSegments("[02:30] Dave: Short timestamp test.");
    expect(segs[0]!.timestampMs).toBe(150_000);
    expect(segs[0]!.speaker).toBe("Dave");
  });

  it("R01-03: handles plain unlabelled transcript paragraphs by assigning default speaker 'Speaker'", () => {
    const segs = parseTranscriptSegments("First plain paragraph.\n\nSecond plain paragraph.");
    expect(segs).toHaveLength(2);
    expect(segs[0]!.speaker).toBe("Speaker");
  });

  it("R01-04: handles CJK full-width colon speaker labels ('张敏：内容')", () => {
    const segs = parseTranscriptSegments("[00:10] 张敏：我们下周启动客户访谈。");
    expect(segs[0]!.speaker).toBe("张敏");
    expect(segs[0]!.text).toContain("客户访谈");
  });

  it("R01-05: assigns stable sequential segment IDs (seg-1, seg-2, ...)", () => {
    const segs = parseTranscriptSegments(sampleTranscript);
    expect(segs.map((s) => s.id)).toEqual(["seg-1", "seg-2", "seg-3", "seg-4", "seg-5"]);
  });

  it("R01-06: ignores blank or whitespace-only lines cleanly", () => {
    const segs = parseTranscriptSegments("\n   \n[00:05] Alice: Hello\n\n");
    expect(segs).toHaveLength(1);
  });

  it("R01-07: returns empty array for empty transcript input", () => {
    expect(parseTranscriptSegments("   ")).toEqual([]);
  });

  it("R01-08: preserves original punctuation without silently stripping or rewriting text", () => {
    const segs = parseTranscriptSegments("[00:05] Alice: Wait — is latency 1.8s? Yes!");
    expect(segs[0]!.text).toBe("Wait — is latency 1.8s? Yes!");
  });

  it("R01-09: computes word/character length per segment accurately", () => {
    const segs = parseTranscriptSegments(sampleTranscript);
    expect(segs[0]!.charCount).toBeGreaterThan(20);
  });

  it("R01-10: handles missing timestamp on speaker-prefixed lines (timestampMs=0 fallback)", () => {
    const segs = parseTranscriptSegments("Alice: No timestamp here.");
    expect(segs[0]!.speaker).toBe("Alice");
    expect(segs[0]!.timestampMs).toBe(0);
  });

  it("R01-11: preserves chronological monotonicity across multi-hour [01:15:30] recordings", () => {
    const segs = parseTranscriptSegments("[01:15:30] Alice: Hour one.\n[02:00:00] Bob: Hour two.");
    expect(segs[0]!.timestampMs).toBe(4_530_000);
    expect(segs[1]!.timestampMs).toBe(7_200_000);
  });
});

describe("Round 2 (11 issues): 6-Template Structured Transcript Summarization", () => {
  const segments = parseTranscriptSegments(sampleTranscript);

  it("R02-01: supports all 6 canonical summary templates", () => {
    expect(SUMMARY_TEMPLATE_IDS).toEqual([
      "executive_brief",
      "action_items",
      "decision_log",
      "interview_insights",
      "workshop_synthesis",
      "bilingual_summary",
    ]);
  });

  it("R02-02: generates executive_brief with overview, key points, decisions, and actions", () => {
    const res = summarizeTranscript(segments, "executive_brief");
    expect(res.templateId).toBe("executive_brief");
    expect(res.bullets.length).toBeGreaterThanOrEqual(3);
    expect(res.decisions).toHaveLength(1);
    expect(res.actionItems).toHaveLength(2);
  });

  it("R02-03: extracts English & CJK action items with detected @owner tags", () => {
    const res = summarizeTranscript(segments, "action_items");
    expect(res.actionItems.some((a) => a.owner === "Bob")).toBe(true);
    expect(res.actionItems.some((a) => a.owner === "Carol")).toBe(true);
  });

  it("R02-04: extracts explicit decision log entries cleanly", () => {
    const res = summarizeTranscript(segments, "decision_log");
    expect(res.decisions[0]!.text).toContain("customer support copilot pilot");
    expect(res.decisions[0]!.segmentId).toBe("seg-2");
  });

  it("R02-05: extracts risk/pain-point signals in interview_insights template", () => {
    const res = summarizeTranscript(segments, "interview_insights");
    expect(res.risks.length).toBeGreaterThanOrEqual(1);
    expect(res.risks[0]!.text).toContain("ERP latency");
  });

  it("R02-06: groups speaker participation stats (turns & share %) accurately", () => {
    const res = summarizeTranscript(segments, "workshop_synthesis");
    expect(res.speakers.find((s) => s.speaker === "Alice")?.turns).toBe(2);
    expect(res.speakers.find((s) => s.speaker === "Bob")?.turns).toBe(2);
  });

  it("R02-07: includes bilingual header metadata in bilingual_summary template", () => {
    const res = summarizeTranscript(segments, "bilingual_summary");
    expect(res.markdown).toContain("Executive Summary / 核心摘要");
  });

  it("R02-08: handles empty transcript gracefully with explicit no-content notice (never fake summary)", () => {
    const res = summarizeTranscript([], "executive_brief");
    expect(res.bullets).toEqual([]);
    expect(res.hasContent).toBe(false);
    expect(res.markdown).toContain("No finalized transcript content");
  });

  it("R02-09: computes totalDurationMs from last segment timestamp", () => {
    const res = summarizeTranscript(segments, "executive_brief");
    expect(res.totalDurationMs).toBe(295_000);
  });

  it("R02-10: falls back to executive_brief when unknown templateId is supplied", () => {
    const res = summarizeTranscript(segments, "unknown_tpl" as never);
    expect(res.templateId).toBe("executive_brief");
  });

  it("R02-11: renders clean clickable timestamp labels ([01:05]) in generated Markdown", () => {
    const res = summarizeTranscript(segments, "executive_brief");
    expect(res.markdown).toContain("[01:05]");
  });
});

describe("Round 3 (11 issues): Evidence-Anchored Timestamp Citation & Provenance Guard", () => {
  const segments = parseTranscriptSegments(sampleTranscript);

  it("R03-01: verifies every generated summary bullet cites a real segmentId + timestampMs", () => {
    const sum = summarizeTranscript(segments, "executive_brief");
    const check = verifySummaryCitations(sum.bullets, segments);
    expect(check.valid).toBe(true);
    expect(check.coveragePct).toBe(100);
  });

  it("R03-02: detects fabricated segmentId not present in source transcript", () => {
    const check = verifySummaryCitations(
      [{ text: "Hallucinated decision", segmentId: "seg-999", timestampMs: 1000 }],
      segments,
    );
    expect(check.valid).toBe(false);
    expect(check.violations[0]!.reason).toBe("unknown_segment_id");
  });

  it("R03-03: detects mismatched timestampMs against referenced segment", () => {
    const check = verifySummaryCitations(
      [{ text: "Mismatched ts", segmentId: "seg-1", timestampMs: 999_999 }],
      segments,
    );
    expect(check.valid).toBe(false);
    expect(check.violations[0]!.reason).toBe("timestamp_mismatch");
  });

  it("R03-04: rejects bullet with missing/empty segmentId", () => {
    const check = verifySummaryCitations(
      [{ text: "Uncited bullet", segmentId: "", timestampMs: 0 }],
      segments,
    );
    expect(check.valid).toBe(false);
    expect(check.violations[0]!.reason).toBe("missing_citation");
  });

  it("R03-05: computes partial coveragePct accurately across mixed valid/invalid bullets", () => {
    const check = verifySummaryCitations(
      [
        { text: "Valid", segmentId: "seg-1", timestampMs: 12_000 },
        { text: "Invalid", segmentId: "seg-ghost", timestampMs: 0 },
      ],
      segments,
    );
    expect(check.coveragePct).toBe(50);
  });

  it("R03-06: returns valid=true and coveragePct=100 for empty bullet list", () => {
    const check = verifySummaryCitations([], segments);
    expect(check.valid).toBe(true);
    expect(check.coveragePct).toBe(100);
  });

  it("R03-07: rejects empty bullet text as empty_bullet", () => {
    const check = verifySummaryCitations(
      [{ text: "   ", segmentId: "seg-1", timestampMs: 12_000 }],
      segments,
    );
    expect(check.valid).toBe(false);
    expect(check.violations[0]!.reason).toBe("empty_bullet");
  });

  it("R03-08: fails closed when source segments list is empty but bullets exist", () => {
    const check = verifySummaryCitations(
      [{ text: "Claim", segmentId: "seg-1", timestampMs: 12_000 }],
      [],
    );
    expect(check.valid).toBe(false);
  });

  it("R03-09: computes uniqueCitedSegmentCount deduplicating repeated citations", () => {
    const check = verifySummaryCitations(
      [
        { text: "A", segmentId: "seg-1", timestampMs: 12_000 },
        { text: "B", segmentId: "seg-1", timestampMs: 12_000 },
      ],
      segments,
    );
    expect(check.uniqueCitedSegmentCount).toBe(1);
  });

  it("R03-10: allows 0ms timestamp when source segment itself has timestampMs=0", () => {
    const noTs: TranscriptSegment[] = [{ id: "seg-1", speaker: "Alice", text: "Hello", timestampMs: 0, charCount: 5 }];
    const check = verifySummaryCitations([{ text: "Hello", segmentId: "seg-1", timestampMs: 0 }], noTs);
    expect(check.valid).toBe(true);
  });

  it("R03-11: does not mutate input segments or bullets arrays", () => {
    const copy = [...segments];
    verifySummaryCitations([{ text: "A", segmentId: "seg-1", timestampMs: 12_000 }], copy);
    expect(copy).toHaveLength(5);
  });
});
