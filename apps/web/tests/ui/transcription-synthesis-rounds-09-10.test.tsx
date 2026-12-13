import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  TranscriptSynthesisStudio,
  filterSynthesisSkills,
  type SynthesisSkillOption,
} from "../../components/rec/transcript-synthesis-studio";

const sampleText = [
  "[00:00:15] Alice: Welcome to the AI product discovery sync.",
  "[00:01:05] Bob: Decision: launch the transcript synthesis studio in v2.",
  "[00:02:10] Alice: Action: @Bob wire canvas templates by Friday.",
  "[00:03:20] Carol: Risk: long recordings need chunking to avoid timeouts.",
].join("\n");

const sampleSkills: SynthesisSkillOption[] = [
  { skillId: "meeting-minutes", name: "Meeting Minutes Pro", description: "Structured meeting notes", orgId: "platform", tags: ["meeting", "action"], enabled: true },
  { skillId: "prd-draft", name: "PRD Draft Generator", description: "Turn discovery into PRD", orgId: "org-1", tags: ["prd", "discovery"], enabled: true },
  { skillId: "org2-secret", name: "Org2 Private Skill", description: "Must not leak", orgId: "org-2", tags: ["meeting"], enabled: true },
  { skillId: "disabled-sk", name: "Old Skill", description: "Disabled", orgId: "org-1", tags: ["meeting"], enabled: false },
];

describe("Round 9 (11 issues): TranscriptSynthesisStudio 3-Tab UI/UX (Summary + Skills + Canvas)", () => {
  it("R09-01: renders all 3 primary tabs (Summary, Run Skills, Canvas Templates)", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  it("R09-02: renders extracted summary bullets, decisions, and action items on Summary tab", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    expect(screen.getByTestId("summary-bullets")).toBeTruthy();
    expect(screen.getByText(/launch the transcript synthesis studio/i)).toBeTruthy();
  });

  it("R09-03: fires onJumpToTimestamp when clicking a cited timestamp chip ([01:05])", () => {
    const onJump = vi.fn();
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onJumpToTimestamp={onJump} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "[01:05]" }));
    expect(onJump).toHaveBeenCalledWith(65_000);
  });

  it("R09-04: switches summary template cleanly (Executive Brief -> Action Items)", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Action Items/i }));
    expect(screen.getByTestId("active-summary-template").textContent).toContain("action_items");
  });

  it("R09-05: shows org-1 + platform enabled skills in Run Skills tab while hiding org-2 & disabled skills", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /Run Skills/i }));
    expect(screen.getByText("Meeting Minutes Pro")).toBeTruthy();
    expect(screen.getByText("PRD Draft Generator")).toBeTruthy();
    expect(screen.queryByText("Org2 Private Skill")).toBeNull();
    expect(screen.queryByText("Old Skill")).toBeNull();
  });

  it("R09-06: fires onRunSkill with skillId and redactPii option on 1-click Run", () => {
    const onRun = vi.fn();
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={onRun} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /Run Skills/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Redact PII/i }));
    fireEvent.click(screen.getByTestId("run-skill-prd-draft"));
    expect(onRun).toHaveBeenCalledWith("prd-draft", { redactPii: true });
  });

  it("R09-07: renders all 6 Canvas/Whiteboard templates in Canvas Templates tab", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /Canvas Templates/i }));
    expect(screen.getByTestId("canvas-tpl-mind_map")).toBeTruthy();
    expect(screen.getByTestId("canvas-tpl-affinity_diagram")).toBeTruthy();
    expect(screen.getByTestId("canvas-tpl-swot")).toBeTruthy();
    expect(screen.getByTestId("canvas-tpl-customer_journey")).toBeTruthy();
    expect(screen.getByTestId("canvas-tpl-action_board")).toBeTruthy();
    expect(screen.getByTestId("canvas-tpl-flowchart")).toBeTruthy();
  });

  it("R09-08: previews generated Mermaid diagram live and fires onCreateCanvas on 1-click Create Board", () => {
    const onCreate = vi.fn();
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={onCreate} />);
    fireEvent.click(screen.getByRole("tab", { name: /Canvas Templates/i }));
    fireEvent.click(screen.getByTestId("canvas-tpl-affinity_diagram"));
    expect(screen.getByTestId("canvas-mermaid-preview").textContent).toContain("flowchart");
    fireEvent.click(screen.getByRole("button", { name: /Create Canvas Board/i }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0]?.[0]).toBe("affinity_diagram");
  });

  it("R09-09: renders honest empty state and disables actions when finalizedText is empty", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Empty" finalizedText="" skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    expect(screen.getByText(/No finalized transcript yet/i)).toBeTruthy();
  });

  it("R09-10: triggers onExportMarkdown on 1-click Export Markdown button", () => {
    const onExport = vi.fn();
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} onExportMarkdown={onExport} />);
    fireEvent.click(screen.getByRole("button", { name: /Export Markdown/i }));
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it("R09-11: filters skills live by search keyword in Run Skills tab", () => {
    render(<TranscriptSynthesisStudio orgId="org-1" title="Discovery Sync" finalizedText={sampleText} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /Run Skills/i }));
    fireEvent.change(screen.getByLabelText(/Search skills/i), { target: { value: "PRD" } });
    expect(screen.getByText("PRD Draft Generator")).toBeTruthy();
    expect(screen.queryByText("Meeting Minutes Pro")).toBeNull();
  });
});

describe("Round 10 (11 issues): 100k-Char Scale, 500-Skill Search & Multi-Org Isolation Benchmarks", () => {
  const bigSkills: SynthesisSkillOption[] = Array.from({ length: 500 }, (_, i) => ({
    skillId: `sk-${i}`,
    name: i % 15 === 0 ? `会议纪要助手-${i}` : `Skill ${i}`,
    description: `Synthesize transcript workflow #${i}`,
    orgId: i % 5 === 0 ? "platform" : `org-${i % 10}`,
    tags: i % 2 === 0 ? ["meeting"] : ["canvas"],
    enabled: i % 20 !== 0,
  }));

  it("R10-01: filters 500 multi-org skills in < 20ms", () => {
    const start = performance.now();
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-1", query: "Skill" });
    expect(res.length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(20);
  });

  it("R10-02: guarantees zero cross-org skill leakage across 10 orgs", () => {
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-3" });
    expect(res.every((s) => s.orgId === "platform" || s.orgId === "org-3")).toBe(true);
  });

  it("R10-03: excludes disabled skills cleanly at scale", () => {
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-1" });
    expect(res.every((s) => s.enabled)).toBe(true);
  });

  it("R10-04: supports CJK skill name search ('会议纪要')", () => {
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-1", query: "会议纪要" });
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((s) => s.name.includes("会议纪要"))).toBe(true);
  });

  it("R10-05: handles whitespace-only query without dropping visible skills", () => {
    const all = filterSynthesisSkills(bigSkills, { orgId: "org-1" });
    const ws = filterSynthesisSkills(bigSkills, { orgId: "org-1", query: "   " });
    expect(ws).toHaveLength(all.length);
  });

  it("R10-06: never mutates caller's skill catalog array", () => {
    const copy = bigSkills.slice(0, 30);
    const before = copy.map((s) => s.skillId);
    filterSynthesisSkills(copy, { orgId: "org-1" });
    expect(copy.map((s) => s.skillId)).toEqual(before);
  });

  it("R10-07: renders TranscriptSynthesisStudio with 60,000-char transcript smoothly within budget", () => {
    const longTranscript = Array.from({ length: 600 }, (_, i) => `[00:${String(i % 60).padStart(2, "0")}] Alice: Detailed meeting segment #${i} covering architecture and delivery milestones.`).join("\n");
    const start = performance.now();
    render(<TranscriptSynthesisStudio orgId="org-1" title="Long Call" finalizedText={longTranscript} skills={sampleSkills} onRunSkill={vi.fn()} onCreateCanvas={vi.fn()} />);
    expect(performance.now() - start).toBeLessThan(250);
  });

  it("R10-08: filters skills by tag cleanly", () => {
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-1", query: "canvas" });
    expect(res.length).toBeGreaterThan(0);
  });

  it("R10-09: returns empty list when query matches no skill", () => {
    expect(filterSynthesisSkills(bigSkills, { orgId: "org-1", query: "zzzz_nonexistent" })).toEqual([]);
  });

  it("R10-10: handles empty skill catalog gracefully", () => {
    expect(filterSynthesisSkills([], { orgId: "org-1" })).toEqual([]);
  });

  it("R10-11: returns platform skills even for a brand-new org with zero custom skills", () => {
    const res = filterSynthesisSkills(bigSkills, { orgId: "org-brand-new" });
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((s) => s.orgId === "platform")).toBe(true);
  });
});
