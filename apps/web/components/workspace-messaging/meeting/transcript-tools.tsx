"use client";
import * as React from "react";
import { Check, Copy, CircleAlert } from "lucide-react";
import type { MeetingSegment } from "@/lib/workspace-messaging/meeting-api";
import { elapsed } from "./common";

export const quote = (s: MeetingSegment) => elapsed(s.startMs) + " " + s.displayName + "  " + s.text;

export function useTranscriptSearch(segments: readonly MeetingSegment[]) {
  const [query, setQuery] = React.useState("");
  const [speaker, setSpeaker] = React.useState("");
  const term = query.trim().toLowerCase();
  const matched = React.useMemo(() => {
    if (!term && !speaker) return segments;
    return segments.filter((s) => (!speaker || s.userId === speaker) &&
      (!term || s.text.toLowerCase().includes(term) || s.displayName.toLowerCase().includes(term)));
  }, [segments, speaker, term]);
  const reset = () => { setQuery(""); setSpeaker(""); };
  return { query, setQuery, speaker, setSpeaker, term, matched, reset };
}

export function SpeakerFilter({ segments, speaker, change }: {
  segments: readonly MeetingSegment[];
  speaker: string;
  change: (id: string) => void;
}) {
  const entries = React.useMemo(() => {
    const people = new Map<string, { name: string; count: number }>();
    const names = new Map<string, number>();
    for (const s of segments) {
      const person = people.get(s.userId);
      if (person) person.count++;
      else {
        const n = (names.get(s.displayName) ?? 0) + 1;
        names.set(s.displayName, n);
        people.set(s.userId, { name: s.displayName + (n > 1 ? " (" + n + ")" : ""), count: 1 });
      }
    }
    return [...people];
  }, [segments]);
  return (
    <select aria-label="按发言人筛选" value={speaker} onChange={(e) => change(e.target.value)}>
      <option value="">全部发言人</option>
      {entries.map(([id, p]) => (
        <option key={id} value={id}>{p.name} · {p.count} 条</option>
      ))}
    </select>
  );
}

// Match a literal string, including punctuation such as C++ and [API].
export function highlight(text: string, term: string): React.ReactNode {
  if (!term) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.split(new RegExp("(" + escaped + ")", "gi"))
    .map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
}

export function CopyTranscript({ text, label, compact }: {
  text: string;
  label: string;
  compact?: boolean;
}) {
  const [feedback, setFeedback] = React.useState("");
  React.useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2300);
    return () => clearTimeout(timer);
  }, [feedback]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback("已复制");
    } catch {
      setFeedback("复制失败");
    }
  };
  return (
    <button
      type="button"
      aria-label={feedback || label}
      title={feedback === "复制失败" ? "复制失败，请手动选择原文复制" : feedback || label}
      className="mt-copy-text"
      onClick={() => void copy()}
      disabled={!text}
    >
      {feedback === "已复制" ? <Check size={14} /> : feedback ? <CircleAlert size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{feedback || (!compact && "复制")}</span>
    </button>
  );
}
