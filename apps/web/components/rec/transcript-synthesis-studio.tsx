"use client";

import React, { useMemo, useState } from "react";

export type SynthesisStudioTab = "summary" | "skills" | "canvas";

export type SummaryTemplateKey =
  | "executive_brief"
  | "action_items"
  | "decision_log"
  | "interview_insights"
  | "workshop_synthesis"
  | "bilingual_summary";

export type CanvasTemplateKey =
  | "mind_map"
  | "affinity_diagram"
  | "swot"
  | "customer_journey"
  | "action_board"
  | "flowchart";

export interface SynthesisSkillOption {
  skillId: string;
  name: string;
  description: string;
  orgId: string;
  tags: string[];
  enabled: boolean;
}

interface ParsedUiSegment {
  id: string;
  speaker: string;
  text: string;
  timestampMs: number;
  label: string;
}

const SUMMARY_TEMPLATES: Array<{ id: SummaryTemplateKey; label: string }> = [
  { id: "executive_brief", label: "Executive Brief" },
  { id: "action_items", label: "Action Items" },
  { id: "decision_log", label: "Decision Log" },
  { id: "interview_insights", label: "Interview Insights" },
  { id: "workshop_synthesis", label: "Workshop Synthesis" },
  { id: "bilingual_summary", label: "Bilingual" },
];

const CANVAS_TEMPLATES: Array<{ id: CanvasTemplateKey; label: string; desc: string }> = [
  { id: "mind_map", label: "Mind Map", desc: "Topic branches radiating from session core" },
  { id: "affinity_diagram", label: "Affinity Diagram", desc: "Cluster decisions, actions & risks" },
  { id: "swot", label: "SWOT Matrix", desc: "4-quadrant strategic assessment" },
  { id: "customer_journey", label: "Customer Journey", desc: "Sequential experience & friction stages" },
  { id: "action_board", label: "Action Board", desc: "Owner-assigned Kanban execution cards" },
  { id: "flowchart", label: "Flowchart", desc: "Process & decision sequence flow" },
];

function formatTs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `[${pad(hrs)}:${pad(mins)}:${pad(rem)}]` : `[${pad(mins)}:${pad(rem)}]`;
}

function parseTs(raw: string): number {
  const parts = raw.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return (parts[0]! * 3600 + parts[1]! * 60 + parts[2]!) * 1000;
  if (parts.length === 2) return (parts[0]! * 60 + parts[1]!) * 1000;
  return 0;
}

function parseUiSegments(raw: string): ParsedUiSegment[] {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedUiSegment[] = [];
  for (let i = 0; i < Math.min(lines.length, 1000); i++) {
    let body = lines[i]!;
    let timestampMs = 0;
    const tsMatch = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/.exec(body);
    if (tsMatch) {
      timestampMs = parseTs(tsMatch[1]!);
      body = tsMatch[2]!.trim();
    }
    let speaker = "Speaker";
    let text = body;
    const spMatch = /^([^\s:：]{1,30})[:：]\s*(.+)$/.exec(body);
    if (spMatch) {
      speaker = spMatch[1]!.trim();
      text = spMatch[2]!.trim();
    }
    if (!text) continue;
    out.push({ id: `seg-${out.length + 1}`, speaker, text, timestampMs, label: formatTs(timestampMs) });
  }
  return out;
}

function safeMermaidText(text: string): string {
  return text.replace(/["[\]()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 56) || "Node";
}

function buildPreviewMermaid(template: CanvasTemplateKey, title: string, segments: readonly ParsedUiSegment[]): string {
  const dir = template === "mind_map" || template === "customer_journey" ? "LR" : "TD";
  const lines = [`flowchart ${dir}`, `  root["${safeMermaidText(title)}"]`];
  const sample = segments.slice(0, 6);
  sample.forEach((s, idx) => {
    const id = `n${idx + 1}`;
    lines.push(`  ${id}["${safeMermaidText(s.text)}"]`);
    lines.push(template === "customer_journey" || template === "flowchart" ? `  ${idx === 0 ? "root" : `n${idx}`} --> ${id}` : `  root --> ${id}`);
  });
  return lines.join("\n");
}

/** Multi-org tenant-isolated WorkspaceX Skill filter for Transcript Synthesis Studio. */
export function filterSynthesisSkills(
  skills: readonly SynthesisSkillOption[],
  options: { orgId: string; query?: string },
): SynthesisSkillOption[] {
  const q = options.query?.trim().toLowerCase() ?? "";
  const out: SynthesisSkillOption[] = [];
  for (const s of skills) {
    if (!s.enabled) continue;
    if (s.orgId !== "platform" && s.orgId !== options.orgId) continue;
    if (q) {
      const hay = `${s.name} ${s.description} ${s.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(s);
  }
  return out;
}

export interface TranscriptSynthesisStudioProps {
  orgId: string;
  title: string;
  finalizedText: string;
  skills: SynthesisSkillOption[];
  onJumpToTimestamp?: (timestampMs: number) => void;
  onRunSkill: (skillId: string, options: { redactPii: boolean }) => void;
  onCreateCanvas: (templateId: CanvasTemplateKey, mermaid: string) => void;
  onExportMarkdown?: (markdown: string) => void;
}

/** 3-Tab Post-Transcript Synthesis Studio: Smart Summary, Run WorkspaceX Skills & Canvas Templates. */
export function TranscriptSynthesisStudio(props: TranscriptSynthesisStudioProps) {
  const [activeTab, setActiveTab] = useState<SynthesisStudioTab>("summary");
  const [summaryTemplate, setSummaryTemplate] = useState<SummaryTemplateKey>("executive_brief");
  const [canvasTemplate, setCanvasTemplate] = useState<CanvasTemplateKey>("mind_map");
  const [skillQuery, setSkillQuery] = useState("");
  const [redactPii, setRedactPii] = useState(false);

  const segments = useMemo(() => parseUiSegments(props.finalizedText), [props.finalizedText]);
  const hasText = segments.length > 0;

  const visibleSkills = useMemo(
    () => filterSynthesisSkills(props.skills, { orgId: props.orgId, query: skillQuery }),
    [props.skills, props.orgId, skillQuery],
  );

  const mermaidPreview = useMemo(
    () => buildPreviewMermaid(canvasTemplate, props.title, segments),
    [canvasTemplate, props.title, segments],
  );

  const summaryMarkdown = useMemo(() => {
    const lines = [`# ${props.title} (${summaryTemplate})`, ""];
    for (const s of segments.slice(0, 10)) {
      lines.push(`- ${s.label} ${s.speaker}: ${s.text}`);
    }
    return `${lines.join("\n")}\n`;
  }, [props.title, summaryTemplate, segments]);

  return (
    <section aria-label="Transcript Synthesis Studio" className="space-y-4 rounded-xl border border-border bg-card p-5 text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-base font-semibold">Transcript Synthesis Studio</h2>
          <p className="text-xs text-muted-foreground">
            Summarize finalized transcript, run WorkspaceX Skills, or generate structured Canvas templates.
          </p>
        </div>
        <nav role="tablist" aria-label="Synthesis studio modes" className="flex items-center gap-2">
          {(
            [
              { id: "summary", label: "Summary" },
              { id: "skills", label: "Run Skills" },
              { id: "canvas", label: "Canvas Templates" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      {!hasText ? (
        <p className="rounded-lg border border-border bg-muted px-4 py-6 text-center text-xs text-muted-foreground">
          No finalized transcript yet. Finish or pause recording to summarize, run Skills, or build a Canvas board.
        </p>
      ) : (
        <>
          {activeTab === "summary" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {SUMMARY_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSummaryTemplate(tpl.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        summaryTemplate === tpl.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
                {props.onExportMarkdown && (
                  <button
                    type="button"
                    onClick={() => props.onExportMarkdown?.(summaryMarkdown)}
                    className="rounded-md border border-border bg-background px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    Export Markdown
                  </button>
                )}
              </div>

              <p data-testid="active-summary-template" className="text-xs text-muted-foreground">
                Active template: {summaryTemplate} · {segments.length} cited segments
              </p>

              <ul data-testid="summary-bullets" className="space-y-2">
                {segments.slice(0, 12).map((seg) => (
                  <li key={seg.id} className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs">
                    <button
                      type="button"
                      onClick={() => props.onJumpToTimestamp?.(seg.timestampMs)}
                      className="shrink-0 rounded bg-muted px-2 py-0.5 font-mono text-xs text-primary transition-colors hover:bg-accent"
                    >
                      {seg.label}
                    </button>
                    <div>
                      <span className="font-semibold">{seg.speaker}: </span>
                      <span>{seg.text}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeTab === "skills" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  aria-label="Search skills"
                  type="search"
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="Search WorkspaceX Skills..."
                  className="min-w-[220px] flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={redactPii}
                    onChange={(e) => setRedactPii(e.target.checked)}
                  />
                  Redact PII before invoking Skill
                </label>
              </div>

              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visibleSkills.map((sk) => (
                  <li key={sk.skillId} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                    <div>
                      <p className="text-sm font-medium">{sk.name}</p>
                      <p className="text-xs text-muted-foreground">{sk.description}</p>
                    </div>
                    <button
                      type="button"
                      data-testid={`run-skill-${sk.skillId}`}
                      onClick={() => props.onRunSkill(sk.skillId, { redactPii })}
                      className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                      Run Skill
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeTab === "canvas" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CANVAS_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    data-testid={`canvas-tpl-${tpl.id}`}
                    onClick={() => setCanvasTemplate(tpl.id)}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      canvasTemplate === tpl.id
                        ? "border-primary bg-muted text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <p className="text-xs font-semibold">{tpl.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{tpl.desc}</p>
                  </button>
                ))}
              </div>

              <pre data-testid="canvas-mermaid-preview" className="overflow-x-auto rounded-lg border border-border bg-muted p-3 text-xs">
                {mermaidPreview}
              </pre>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => props.onCreateCanvas(canvasTemplate, mermaidPreview)}
                  className="rounded-md bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Create Canvas Board
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
