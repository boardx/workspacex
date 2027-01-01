"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, History, Sparkles, X } from "lucide-react";
import { FirstAiExamples } from "@/components/chat/first-ai-examples";
import { DevelopmentStart } from "@/components/home/development-start";
import { cn } from "@/lib/utils";
import { roomIcons } from "./shared";
import { cleanWorkDisplayTitle } from "./home-usability-model";
import type { useRoomHistory } from "./use-room-history";

export interface FocusLensArea {
  readonly name: string;
  readonly purpose: string;
  readonly action: string;
  readonly assist: string;
  readonly prompt: string;
  readonly href: string;
  readonly count: number | null;
}

interface HomeSpotlightComposerProps {
  readonly zh: boolean;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly openDraft: (prompt: string) => void;
  readonly onAssistDraft: (prompt: string) => void;
  readonly showExamples: boolean;
  readonly blocked: boolean;
  readonly zone: number;
  readonly onSelectZone: (zone: number) => void;
  readonly areas: readonly FocusLensArea[];
  readonly showSignalCounts: boolean;
  readonly history: ReturnType<typeof useRoomHistory>;
}

/**
 * R2 & R3: Apple Spotlight-Grade Unified AI Command Composer + Calm Workspace Focus Lenses.
 *
 * Elevates "Start working with AI" to Position #1 (< 180px from top of viewport), merges project
 * draft targeting (`DevelopmentStart variant="composer"`), and replaces the nested 3D-map-list box
 * with a clean 1-line focus lens strip.
 */
export function HomeSpotlightComposer({
  zh,
  value,
  onChange,
  openDraft,
  onAssistDraft,
  showExamples,
  blocked,
  zone,
  onSelectZone,
  areas,
  showSignalCounts,
  history,
}: HomeSpotlightComposerProps): JSX.Element {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const lensButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const activeArea = zone >= 0 ? areas[zone] : undefined;
  const submitLabel = zh ? "在 AI 对话中打开草稿" : "Open draft in AI chat";

  // Global "/" shortcut focuses the Spotlight composer when no other input is active
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const returnToAllLenses = React.useCallback(() => {
    const prevZone = zone;
    onSelectZone(-1);
    if (prevZone >= 0) {
      lensButtonRefs.current[prevZone]?.focus({ preventScroll: true });
    }
  }, [zone, onSelectZone]);

  const resumeItem = history.item;

  return (
    <section
      aria-label={zh ? "AI 工作启动台" : "AI workspace launcher"}
      className="flex flex-col gap-3"
    >
      {/* Primary Spotlight Surface */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          openDraft(value.trim());
        }}
        className="group flex flex-col gap-3 rounded-container border border-border bg-card p-3.5 shadow-sm transition-all duration-fast focus-within:border-control-outline focus-within:shadow-md sm:p-4"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-ai-tint text-ai-tint-foreground">
            <Sparkles size={15} aria-hidden="true" />
          </span>
          <input
            ref={inputRef}
            data-testid="live-input"
            aria-label={zh ? "AI 对话草稿" : "AI chat draft"}
            maxLength={1900}
            value={value}
            placeholder={
              zh
                ? activeArea
                  ? `在「${activeArea.name}」中，写下你想推进的问题…`
                  : "和 AI 一起工作，直接写下你想推进的事…（按 / 快速聚焦）"
                : activeArea
                  ? `In ${activeArea.name}, describe what you want to work on…`
                  : "What would you like to work on with AI? (Press / to focus)"
            }
            onChange={(e) => onChange(e.target.value)}
            className="min-w-0 flex-1 rounded-control bg-transparent px-1 py-0.5 text-14 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-16"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex h-7 items-center gap-1 rounded-pill bg-muted/65 px-2.5 text-12 font-medium text-card-foreground">
              <span>{activeArea ? activeArea.name : zh ? "个人 AI 对话" : "Personal AI chat"}</span>
              {activeArea && (
                <button
                  type="button"
                  aria-label={zh ? "清除领域限定" : "Clear focus area"}
                  onClick={() => onSelectZone(-1)}
                  className="ml-0.5 rounded-pill p-0.5 text-muted-foreground transition-colors duration-fast hover:bg-background hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </span>

            <DevelopmentStart variant="composer" />
          </div>

          <button
            type="submit"
            data-testid="live-draft"
            aria-label={submitLabel}
            title={submitLabel}
            className="inline-flex h-8 items-center gap-1.5 rounded-pill bg-action px-3.5 text-12 font-medium text-action-foreground shadow-sm transition-colors duration-fast hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            <span>{zh ? "开始对话" : "Open chat"}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </form>

      {/* Draft Conflict Protection Alert */}
      {blocked && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-control border border-border bg-muted/60 px-3 py-2 text-12 text-card-foreground"
        >
          <span>{zh ? "已有未发送的草稿，已保留原文。" : "An existing draft was kept."}</span>
          <Link
            href="/chat"
            prefetch={false}
            className="font-medium text-brand-ink underline underline-offset-4 transition-colors duration-fast hover:text-card-foreground"
          >
            {zh ? "查看草稿" : "View draft"}
          </Link>
        </p>
      )}

      {/* First-Time User Starter Chips */}
      {showExamples && !value && !blocked && <FirstAiExamples home onChoose={openDraft} />}

      {/* Calm Single-Line Workspace Focus Lenses + Quick Resume */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          data-testid="room-list"
          role="group"
          aria-label={zh ? "工作焦点筛选" : "Workspace focus lenses"}
          className="flex flex-wrap items-center gap-1.5"
        >
          {activeArea && (
            <button
              type="button"
              data-testid="all-rooms"
              onClick={returnToAllLenses}
              className="inline-flex h-7 items-center gap-1 rounded-pill border border-border bg-background px-2.5 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{zh ? "全部空间" : "All areas"}</span>
            </button>
          )}

          {areas.map((item, idx) => {
            const Icon = roomIcons[idx]!;
            const selected = zone === idx;
            const countText =
              showSignalCounts && item.count
                ? zh
                  ? `${String(item.count)} 条最近工作`
                  : `${String(item.count)} recent ${item.count === 1 ? "item" : "items"}`
                : null;
            return (
              <button
                key={item.href}
                ref={(el) => {
                  lensButtonRefs.current[idx] = el;
                }}
                type="button"
                data-testid={`room-list-${String(idx)}`}
                aria-pressed={selected}
                title={item.purpose}
                onClick={() => onSelectZone(selected ? -1 : idx)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-pill border px-2.5 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-card text-muted-foreground hover:border-control-outline hover:bg-muted/50 hover:text-card-foreground",
                )}
              >
                <Icon size={13} aria-hidden="true" />
                <span>{item.name}</span>
                {countText && (
                  <span
                    aria-label={countText}
                    title={countText}
                    className={cn(
                      "rounded-pill px-1.5 text-10",
                      selected
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <span className="sr-only">{countText}</span>
                    <span aria-hidden="true">{item.count}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {resumeItem && (
          <Link
            data-testid="room-resume"
            href={resumeItem.href}
            prefetch={false}
            title={resumeItem.title}
            onClick={() => history.remember(resumeItem.id)}
            className="inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-pill border border-border-subtle bg-muted/40 px-2.5 text-12 text-muted-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <History size={13} aria-hidden="true" className="shrink-0" />
            <span className="shrink-0">{history.returning ? (zh ? "上次打开" : "Resume") : zh ? "最近" : "Recent"}</span>
            <strong className="max-w-44 truncate font-medium text-card-foreground">
              {cleanWorkDisplayTitle(resumeItem.title)}
            </strong>
            <ChevronRight size={13} aria-hidden="true" className="shrink-0" />
          </Link>
        )}
      </div>

      {/* Progressive Disclosure: Compact Focus Lens Context Bar (only when a lens is active) */}
      {activeArea && (
        <div
          data-testid="room-actions"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              returnToAllLenses();
            }
          }}
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-muted/35 px-3.5 py-2.5"
        >
          <div className="flex min-w-0 flex-col gap-0.5" role="status">
            <strong className="text-13 font-semibold text-card-foreground">{activeArea.name}</strong>
            <span className="text-12 text-muted-foreground">{activeArea.purpose}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="room-ai"
              title={zh ? "在个人对话中打开可编辑的草稿" : "Open an editable draft in personal chat"}
              onClick={() => onAssistDraft(activeArea.prompt)}
              className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-border bg-card px-3 text-12 font-medium text-card-foreground shadow-sm transition-colors duration-fast hover:border-control-outline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sparkles size={13} aria-hidden="true" className="text-ai" />
              <span>{activeArea.assist}</span>
            </button>
            <Link
              href={activeArea.href}
              prefetch={false}
              data-testid="open-room"
              className="inline-flex h-8 items-center gap-1 rounded-pill bg-primary px-3 text-12 font-medium text-primary-foreground transition-colors duration-fast hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{activeArea.action}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
