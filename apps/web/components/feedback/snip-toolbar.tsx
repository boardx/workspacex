"use client";

import * as React from "react";
import {
  Check, Circle, Copy, Download, Eraser, Grid2X2, Highlighter, Loader2, Maximize,
  MoveUpRight, Pencil, Redo2, RotateCcw, Square, Type, Undo2, X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { CaptureArea } from "./capture-feedback";
import type { MarkTool } from "./snip-marks";
import styles from "./snip.module.css";

export type Tool = MarkTool | "eraser";
export type Output = "confirm" | "copy" | "save";
export const inks = ["#f23838", "#ff9426", "#fadc29", "#21b564", "#1677e8", "#25272d", "#ffffff"];
export const tools = [
  ["rect", Square, "R"], ["ellipse", Circle, "O"], ["arrow", MoveUpRight, "A"],
  ["pen", Pencil, "P"], ["highlight", Highlighter, "H"], ["mosaic", Grid2X2, "M"],
  ["text", Type, "T"], ["eraser", Eraser, "E"],
] as const;

type Props = {
  area: CaptureArea | null;
  tool: Tool | null;
  color: string;
  size: number;
  canUndo: boolean;
  canRedo: boolean;
  saving: Output | null;
  ready: boolean;
  onTool: (tool: Tool) => void;
  onColor: (color: string) => void;
  onSize: (size: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onFull: () => void;
  onReset: () => void;
  onCancel: () => void;
  onExport: (output: Output) => void;
};

export function SnipToolbar(props: Props) {
  const { t } = useI18n();
  const { area, tool, color, size, saving, onExport } = props;
  const bar = React.useRef<HTMLDivElement>(null);
  const showStyle = tool && tool !== "eraser";
  const showColor = tool !== "mosaic";

  React.useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    const { offsetWidth: width, offsetHeight: height } = node;
    const { innerWidth: w, innerHeight: h } = window;
    const left = area ? area.x + area.width - width : (w - width) / 2;
    let top = 16;
    if (area) {
      const below = area.y + area.height + 12;
      const above = area.y - height - 12;
      top = below + height <= h - 6 ? below : above >= 6 ? above : h - height - 10;
    }
    node.style.left = Math.max(6, Math.min(w - width - 6, left)) + "px";
    node.style.top = Math.max(6, top) + "px";
    node.dataset.low = String(top > h / 2);
  }, [area, tool]);

  function action(name: string, Icon: typeof Check, label: string, onClick: () => void, disabled = false, active?: boolean) {
    return (
      <button type="button" key={name} className={name === "confirm" ? styles.confirm : styles.action}
        data-testid={`feedback-screenshot-${name}`} aria-label={label} aria-pressed={active}
        data-hint={label} onClick={onClick} disabled={disabled || (!props.ready && ["confirm", "save", "copy"].includes(name)) || (saving !== null && name !== "cancel")}>
        {saving === name ? <Loader2 className="size-4 animate-spin" /> : <Icon aria-hidden size={17} strokeWidth={name === "confirm" ? 2.6 : 1.85} />}
      </button>
    );
  }

  return (
    <div ref={bar} className={styles.bar} data-testid="feedback-screenshot-toolbar"
      role="toolbar" aria-label={t("feedbackOverlay.capture.title")} onPointerDown={event => event.preventDefault()}>
      <div className={styles.strip}>
        {area ? (
          <div className={styles.group}>
            {tools.map(([name, Icon, key]) => action(name, Icon, t(`feedbackOverlay.capture.${name}`) + "  " + key,
              () => props.onTool(name), false, tool === name))}
          </div>
        ) : <span className={styles.hint}>{t("feedbackOverlay.capture.hint")}</span>}
        <div className={styles.group}>
          {area && <>
            {action("undo", Undo2, t("feedbackOverlay.capture.undo"), props.onUndo, !props.canUndo)}
            {action("redo", Redo2, t("feedbackOverlay.capture.redo"), props.onRedo, !props.canRedo)}
            <span className={styles.rule} />
            {action("reset", RotateCcw, t("feedbackOverlay.capture.reset"), props.onReset)}
          </>}
          {action("full", Maximize, t("feedbackOverlay.capture.full"), props.onFull)}
          <span className={styles.rule} />
          {action("cancel", X, t("feedbackOverlay.cancel") + "  Esc", props.onCancel)}
          {area && <>
            {action("save", Download, t("feedbackOverlay.capture.save"), () => onExport("save"))}
            {action("copy", Copy, t("feedbackOverlay.capture.copy"), () => onExport("copy"))}
            {action("confirm", Check, t("feedbackOverlay.capture.add") + "  Enter", () => onExport("confirm"))}
          </>}
        </div>
      </div>
      {area && showStyle && (
        <div className={styles.palette}>
          {[2, 4, 6].map(weight => (
            <button type="button" key={weight} aria-label={t("feedbackOverlay.capture.weight", { weight })}
              aria-pressed={size === weight} disabled={!!saving} onClick={() => props.onSize(weight)}
              data-testid={`feedback-screenshot-size-${weight}`}>
              <span style={{ width: weight * 2, height: weight * 2, background: "currentColor" }} />
            </button>
          ))}
          {showColor && <>
            <span className={styles.rule} />
            {inks.map(ink => (
              <button type="button" key={ink} aria-label={t("feedbackOverlay.capture.ink", { ink })}
                aria-pressed={color === ink} disabled={!!saving} onClick={() => props.onColor(ink)}
                data-testid={`feedback-screenshot-ink-${ink.slice(1)}`}>
                <span style={{ background: ink }} />
              </button>
            ))}
          </>}
        </div>
      )}
    </div>
  );
}
