"use client";

import * as React from "react";
import {
  AlertOctagon,
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Edit3,
  Eye,
  FileCheck2,
  Flag,
  Gavel,
  Lightbulb,
  Link2,
  PlayCircle,
  ThumbsUp,
} from "lucide-react";
import {
  A1_PAPER_UNITS_HEIGHT,
  A1_PAPER_UNITS_WIDTH,
  BOARD_NOTE_TYPE_SPECS,
  type BoardNote,
  type BoardNoteKind,
  type BoardNoteVisibility,
} from "@repo/contracts/project-brain";
import { BRAIN_THEME } from "./brain-theme";

const INK_HEX = BRAIN_THEME.inkDark;
const DRAG_THRESHOLD_PX = 5;

const VISIBILITY_LABELS: Readonly<
  Record<BoardNoteVisibility, { readonly code: string; readonly zh: string; readonly en: string }>
> = {
  private_draft: { code: "internal_draft", zh: "内部草稿", en: "Internal Draft" },
  joint_room: { code: "project_shared", zh: "联合共享", en: "Project Shared" },
  client_ops: { code: "client_deliverable", zh: "客户交付", en: "Client Deliverable" },
};

const NOTE_KIND_SUBTITLE: Readonly<Record<BoardNoteKind, { readonly zh: string; readonly en: string }>> = {
  fact: { zh: "事实 Fact", en: "Fact" },
  observation: { zh: "观察·痛点", en: "Observation / Pain" },
  idea: { zh: "想法·假设", en: "Idea / Assumption" },
  conflict: { zh: "分歧·风险", en: "Conflict / Risk" },
  action: { zh: "行动", en: "Action" },
  decision: { zh: "决定", en: "Decision" },
};

function NoteKindIcon({ kind }: { kind: BoardNoteKind }) {
  const cls = "h-3.5 w-3.5 shrink-0";
  if (kind === "fact") return <FileCheck2 aria-hidden className={cls} />;
  if (kind === "observation") return <Eye aria-hidden className={cls} />;
  if (kind === "idea") return <Lightbulb aria-hidden className={cls} />;
  if (kind === "conflict") return <AlertOctagon aria-hidden className={cls} />;
  if (kind === "action") return <PlayCircle aria-hidden className={cls} />;
  return <Gavel aria-hidden className={cls} />;
}

export interface A1StickyNoteCardProps {
  readonly note: BoardNote;
  readonly isEn: boolean;
  readonly readOnly: boolean;
  readonly isPicked: boolean;
  readonly hasVoted: boolean;
  readonly isLinkingSource: boolean;
  readonly effectiveScale: number;
  readonly compact?: boolean;
  readonly listMode?: boolean;
  readonly onVoteToggle: (noteId: string) => void;
  readonly onPickToggle: (note: BoardNote) => void;
  readonly onUpdateText: (noteId: string, expectedRev: number, title: string, body: string) => void;
  readonly onMoveNote?: (noteId: string, expectedRev: number, nextX: number, nextY: number) => void;
  readonly onSelectForEdge?: (noteId: string) => void;
  readonly onRaiseObjection?: (note: BoardNote) => void;
  readonly onQuoteHistorical?: (note: BoardNote) => void;
}

export const A1StickyNoteCard = React.memo(function A1StickyNoteCard({
  note,
  isEn,
  readOnly,
  isPicked,
  hasVoted,
  isLinkingSource,
  effectiveScale,
  compact = false,
  listMode = false,
  onVoteToggle,
  onPickToggle,
  onUpdateText,
  onMoveNote,
  onSelectForEdge,
  onRaiseObjection,
  onQuoteHistorical,
}: A1StickyNoteCardProps) {
  const spec = BOARD_NOTE_TYPE_SPECS[note.kind];
  const visSpec = VISIBILITY_LABELS[note.visibility];
  const hasRevokedSource = note.evidenceRefs.some((r) => r.revokedAt !== null);

  const [editing, setEditing] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState(note.title);
  const [draftBody, setDraftBody] = React.useState(note.body);
  const isComposingRef = React.useRef(false);

  const [dragOffset, setDragOffset] = React.useState<{ dx: number; dy: number } | null>(null);
  const dragSessionRef = React.useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    crossedThreshold: boolean;
  } | null>(null);

  React.useEffect(() => {
    if (!editing) {
      setDraftTitle(note.title);
      setDraftBody(note.body);
    }
  }, [editing, note.title, note.body]);

  React.useEffect(() => {
    if (!dragOffset) return;
    function handleKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape" && dragSessionRef.current) {
        dragSessionRef.current = null;
        setDragOffset(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dragOffset]);

  function startEditing() {
    if (readOnly) return;
    setDraftTitle(note.title);
    setDraftBody(note.body);
    setEditing(true);
  }

  function commitInlineEdit() {
    if (isComposingRef.current) return;
    const cleanTitle = draftTitle.trim() || note.title;
    const cleanBody = draftBody.trim() || cleanTitle;
    setEditing(false);
    if (cleanTitle !== note.title || cleanBody !== note.body) {
      onUpdateText(note.id, note.rev, cleanTitle, cleanBody);
    }
  }

  function handleInlineKeyDown(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const nativeComposing = Boolean((e.nativeEvent as KeyboardEvent).isComposing);
    if (isComposingRef.current || nativeComposing) {
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commitInlineEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditing(false);
      setDraftTitle(note.title);
      setDraftBody(note.body);
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (readOnly || listMode || editing || !onMoveNote) return;
    const targetTag = (e.target as HTMLElement).tagName.toLowerCase();
    if (targetTag === "button" || targetTag === "input" || targetTag === "textarea") return;

    dragSessionRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: note.x,
      originY: note.y,
      crossedThreshold: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in jsdom may not implement setPointerCapture.
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const sess = dragSessionRef.current;
    if (!sess) return;
    const rawDx = e.clientX - sess.startClientX;
    const rawDy = e.clientY - sess.startClientY;
    if (!sess.crossedThreshold) {
      if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
      sess.crossedThreshold = true;
    }
    const scale = effectiveScale > 0 ? effectiveScale : 1;
    setDragOffset({ dx: rawDx / scale, dy: rawDy / scale });
  }

  function handlePointerUp() {
    const sess = dragSessionRef.current;
    dragSessionRef.current = null;
    if (!sess || !sess.crossedThreshold || !dragOffset || !onMoveNote) {
      setDragOffset(null);
      return;
    }
    const clampedX = Math.max(0, Math.min(A1_PAPER_UNITS_WIDTH - note.width, Math.round(sess.originX + dragOffset.dx)));
    const clampedY = Math.max(0, Math.min(A1_PAPER_UNITS_HEIGHT - note.height, Math.round(sess.originY + dragOffset.dy)));
    setDragOffset(null);
    if (clampedX !== note.x || clampedY !== note.y) {
      onMoveNote(note.id, note.rev, clampedX, clampedY);
    }
  }

  const displayX = dragOffset ? note.x + dragOffset.dx : note.x;
  const displayY = dragOffset ? note.y + dragOffset.dy : note.y;

  const positionStyle: React.CSSProperties = listMode
    ? {
        backgroundColor: spec.hex,
        color: INK_HEX,
      }
    : {
        position: "absolute",
        left: `${displayX}px`,
        top: `${displayY}px`,
        width: `${note.width}px`,
        minHeight: `${note.height}px`,
        transform: `rotate(${note.rotationDeg}deg)`,
        backgroundColor: spec.hex,
        color: INK_HEX,
        boxShadow: isLinkingSource
          ? "0 0 0 3px #78F1DC, 0 10px 24px rgba(0,0,0,0.42)"
          : "0 8px 20px rgba(0,0,0,0.36)",
      };

  if (compact && !listMode && !editing) {
    return (
      <div
        data-testid="a1-sticky-note"
        data-note-id={note.id}
        data-note-kind={note.kind}
        style={positionStyle}
        className="flex flex-col justify-between rounded-card p-2 text-11"
      >
        <div className="flex items-center justify-between gap-1 font-semibold">
          <span>{isEn ? NOTE_KIND_SUBTITLE[note.kind].en : NOTE_KIND_SUBTITLE[note.kind].zh}</span>
          <span>r{note.rev}</span>
        </div>
        <p className="line-clamp-2 font-medium">{note.title}</p>
      </div>
    );
  }

  return (
    <div
      data-testid="a1-sticky-note"
      data-note-id={note.id}
      data-note-kind={note.kind}
      data-note-visibility={visSpec.code}
      style={positionStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={startEditing}
      className="flex flex-col justify-between gap-2 rounded-card p-3 transition-shadow"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 text-10 font-semibold">
        <span
          className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5"
          style={{ backgroundColor: "rgba(15, 23, 42, 0.12)", color: INK_HEX }}
        >
          <NoteKindIcon kind={note.kind} />
          <span>{isEn ? NOTE_KIND_SUBTITLE[note.kind].en : NOTE_KIND_SUBTITLE[note.kind].zh}</span>
        </span>
        <div className="flex items-center gap-1">
          <span
            className="rounded-sm px-1.5 py-0.5"
            style={{ backgroundColor: "rgba(15, 23, 42, 0.10)", color: INK_HEX }}
          >
            {isEn ? visSpec.en : visSpec.zh}
          </span>
          <span
            data-testid="sticky-note-rev"
            className="rounded-sm px-1.5 py-0.5 font-mono"
            style={{ backgroundColor: "rgba(15, 23, 42, 0.14)", color: INK_HEX }}
          >
            rev#{note.rev}
          </span>
        </div>
      </div>

      {hasRevokedSource && (
        <div
          data-testid="sticky-note-needs-review"
          style={{ backgroundColor: BRAIN_THEME.warnBg, color: BRAIN_THEME.warnInk }}
          className="flex items-center gap-1 rounded-sm px-2 py-1 text-10 font-semibold"
        >
          <AlertTriangle aria-hidden className="h-3 w-3 shrink-0" />
          <span>{isEn ? "needs_review: cited source revoked" : "needs_review：引用源已撤回需重审"}</span>
        </div>
      )}

      {note.openBlockingObjectionCount > 0 && (
        <div
          data-testid="sticky-note-blocking-badge"
          style={{ backgroundColor: BRAIN_THEME.errBg, color: BRAIN_THEME.errInk }}
          className="flex items-center gap-1 rounded-sm px-2 py-0.5 text-10 font-semibold"
        >
          <Flag aria-hidden className="h-3 w-3 shrink-0" />
          <span>
            {isEn
              ? `${note.openBlockingObjectionCount} Blocking Objection`
              : `${note.openBlockingObjectionCount} 条阻塞异议`}
          </span>
        </div>
      )}

      {editing ? (
        <div className="flex flex-col gap-1.5" data-testid="sticky-note-editor">
          <input
            type="text"
            value={draftTitle}
            aria-label={isEn ? "Sticky note title" : "便签标题"}
            data-testid="sticky-note-inline-input"
            onChange={(e) => setDraftTitle(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={handleInlineKeyDown}
            style={{ backgroundColor: "rgba(255,255,255,0.86)", color: INK_HEX }}
            className="rounded-sm border border-border px-2 py-1 text-12 font-semibold"
            autoFocus
          />
          <textarea
            value={draftBody}
            rows={3}
            aria-label={isEn ? "Sticky note body" : "便签正文"}
            data-testid="sticky-note-inline-body"
            onChange={(e) => setDraftBody(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={handleInlineKeyDown}
            style={{ backgroundColor: "rgba(255,255,255,0.86)", color: INK_HEX }}
            className="rounded-sm border border-border px-2 py-1 text-11"
          />
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              data-testid="sticky-note-cancel-edit"
              onClick={() => setEditing(false)}
              style={{ backgroundColor: "rgba(15,23,42,0.12)", color: INK_HEX }}
              className="rounded-sm px-2 py-0.5 text-10 font-medium transition-colors"
            >
              {isEn ? "Cancel (Esc)" : "取消 (Esc)"}
            </button>
            <button
              type="button"
              data-testid="sticky-note-save-edit"
              onClick={commitInlineEdit}
              style={{ backgroundColor: INK_HEX, color: "#FFFFFF" }}
              className="rounded-sm px-2 py-0.5 text-10 font-medium transition-colors"
            >
              {isEn ? "Save (Enter)" : "保存 (Enter)"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-1">
          <h4 className="text-13 font-bold leading-snug" data-testid="sticky-note-title">
            {note.title}
          </h4>
          <p className="line-clamp-4 text-11 leading-relaxed" data-testid="sticky-note-body">
            {note.body}
          </p>
          {note.sourceRevLinks.length > 0 && (
            <p className="text-10 font-mono" style={{ color: "rgba(15,23,42,0.74)" }}>
              {note.sourceRevLinks.map((l) => `↳ ${l.sourceNoteId}@rev#${l.sourceRev}`).join(" ")}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-1.5 text-10" style={{ borderColor: "rgba(15,23,42,0.15)" }}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={readOnly}
            data-testid="sticky-note-vote-btn"
            aria-pressed={hasVoted}
            onClick={() => onVoteToggle(note.id)}
            style={{
              backgroundColor: hasVoted ? INK_HEX : "rgba(15,23,42,0.12)",
              color: hasVoted ? "#FFFFFF" : INK_HEX,
            }}
            className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
          >
            <ThumbsUp aria-hidden className="h-3 w-3" />
            <span data-testid="sticky-note-vote-count">{note.voteUserIds.length}</span>
          </button>

          <button
            type="button"
            data-testid="sticky-note-pick-btn"
            aria-pressed={isPicked}
            onClick={() => onPickToggle(note)}
            style={{
              backgroundColor: isPicked ? INK_HEX : "rgba(15,23,42,0.12)",
              color: isPicked ? "#78F1DC" : INK_HEX,
            }}
            className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 font-semibold transition-colors"
          >
            {isPicked ? <BookmarkCheck aria-hidden className="h-3 w-3" /> : <BookmarkPlus aria-hidden className="h-3 w-3" />}
            <span>{isPicked ? (isEn ? "Picked" : "已拾取") : isEn ? "Pick" : "拾取到共创台"}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {readOnly && onQuoteHistorical ? (
            <button
              type="button"
              data-testid="sticky-note-quote-current-btn"
              onClick={() => onQuoteHistorical(note)}
              style={{ backgroundColor: INK_HEX, color: "#78F1DC" }}
              className="rounded-sm px-2 py-0.5 font-semibold transition-colors"
            >
              {isEn ? "Quote into Current" : "引用到当前"}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={readOnly}
                data-testid="sticky-note-edit-btn"
                aria-label={isEn ? "Edit sticky note" : "编辑便签"}
                onClick={startEditing}
                style={{ backgroundColor: "rgba(15,23,42,0.12)", color: INK_HEX }}
                className="rounded-sm p-1 transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
              >
                <Edit3 aria-hidden className="h-3 w-3" />
              </button>
              {onSelectForEdge && (
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="sticky-note-link-btn"
                  aria-label={isEn ? "Link edge" : "连线"}
                  onClick={() => onSelectForEdge(note.id)}
                  style={{ backgroundColor: "rgba(15,23,42,0.12)", color: INK_HEX }}
                  className="rounded-sm p-1 transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
                >
                  <Link2 aria-hidden className="h-3 w-3" />
                </button>
              )}
              {onRaiseObjection && (
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="sticky-note-objection-btn"
                  aria-label={isEn ? "Raise blocking objection" : "提阻塞异议"}
                  onClick={() => onRaiseObjection(note)}
                  style={{ backgroundColor: "rgba(15,23,42,0.12)", color: INK_HEX }}
                  className="rounded-sm p-1 transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
                >
                  <Flag aria-hidden className="h-3 w-3" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
});
