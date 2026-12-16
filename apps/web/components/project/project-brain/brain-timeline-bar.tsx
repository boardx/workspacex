"use client";

import * as React from "react";
import { Clock, CornerUpRight, History, RotateCcw } from "lucide-react";
import type {
  BoardNote,
  ProjectBrainEventEnvelope,
  ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { BRAIN_THEME } from "./brain-theme";

export interface BrainTimelineBarProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly latestSeq: number;
  readonly asOfSeq: number;
  readonly events: readonly ProjectBrainEventEnvelope[];
  readonly isEn: boolean;
  readonly onChangeAsOfSeq: (seq: number) => void;
  readonly onQuoteNoteToCurrent: (note: BoardNote) => void;
}

export function BrainTimelineBar({
  snapshot,
  latestSeq,
  asOfSeq,
  events,
  isEn,
  onChangeAsOfSeq,
  onQuoteNoteToCurrent,
}: BrainTimelineBarProps) {
  const isHistoricalReplay = asOfSeq < latestSeq;
  const maxSeq = Math.max(1, latestSeq);
  const recentEvents = events.slice(-5).reverse();
  const quotableNote = snapshot.notes.find((n) => n.archivedAt === null) ?? null;

  return (
    <footer
      data-testid="project-brain-timeline-bar"
      style={{
        height: "116px",
        backgroundColor: "#0D1324",
        color: "#E2E8F0",
        borderColor: "rgba(120, 241, 220, 0.22)",
      }}
      className="flex shrink-0 flex-col justify-between border-t px-4 py-2 text-11"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span style={{ color: BRAIN_THEME.cyan }} className="inline-flex items-center gap-1 font-semibold">
            <History aria-hidden className="h-3.5 w-3.5" />
            {isEn ? "Brain Evolution Timeline" : "大脑演进时间轴"}
          </span>
          <span className="font-mono text-11" data-testid="brain-timeline-seq-readout">
            seq #{asOfSeq} / #{maxSeq}
          </span>

          {isHistoricalReplay && (
            <span
              role="status"
              data-testid="brain-timeline-readonly-banner"
              style={{ backgroundColor: "rgba(255, 229, 141, 0.2)", color: "#FFE58D" }}
              className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-10 font-semibold"
            >
              <Clock aria-hidden className="h-3 w-3" />
              {isEn
                ? `Read-Only Historical Replay at seq #${asOfSeq} (board mutations locked)`
                : `历史只读回放模式（seq #${asOfSeq}，画布写操作已锁定）`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isHistoricalReplay && quotableNote && (
            <button
              type="button"
              data-testid="brain-timeline-quote-btn"
              onClick={() => onQuoteNoteToCurrent(quotableNote)}
              style={{ backgroundColor: "rgba(120, 241, 220, 0.18)", color: "#78F1DC" }}
              className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-10 font-semibold transition-colors"
            >
              <CornerUpRight aria-hidden className="h-3 w-3" />
              <span>
                {isEn
                  ? `Quote "${quotableNote.title.slice(0, 18)}" into Current`
                  : `引用「${quotableNote.title.slice(0, 14)}」到当前最新态`}
              </span>
            </button>
          )}

          {isHistoricalReplay && (
            <button
              type="button"
              data-testid="brain-timeline-return-latest"
              onClick={() => onChangeAsOfSeq(maxSeq)}
              style={{ backgroundColor: "#78F1DC", color: "#090D1B" }}
              className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-10 font-semibold transition-colors"
            >
              <RotateCcw aria-hidden className="h-3 w-3" />
              <span>{isEn ? "Return to Live Head" : "回到当前最新"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span style={{ color: BRAIN_THEME.textMuted }} className="font-mono text-10">
          #1
        </span>
        <input
          type="range"
          min={1}
          max={maxSeq}
          step={1}
          value={Math.min(asOfSeq, maxSeq)}
          aria-label={isEn ? "Brain evolution sequence scrubber" : "大脑演进序列滑块"}
          data-testid="brain-timeline-slider"
          onChange={(e) => onChangeAsOfSeq(Number(e.target.value))}
          className="h-2 flex-1 cursor-pointer"
        />
        <span style={{ color: BRAIN_THEME.cyan }} className="font-mono text-10">
          #{maxSeq}
        </span>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto text-10" data-testid="brain-timeline-events">
        {recentEvents.map((evt) => (
          <button
            key={evt.id}
            type="button"
            data-testid={`brain-timeline-tick-${evt.seq}`}
            onClick={() => onChangeAsOfSeq(evt.seq)}
            style={{
              backgroundColor: evt.seq === asOfSeq ? "rgba(120,241,220,0.22)" : "rgba(17,23,42,0.9)",
              color: evt.seq === asOfSeq ? "#78F1DC" : "#94A3B8",
              borderColor: "rgba(148,163,184,0.22)",
            }}
            className="shrink-0 rounded-sm border px-2 py-0.5 font-mono transition-colors"
          >
            #{evt.seq} {evt.kind}
          </button>
        ))}
      </div>
    </footer>
  );
}
