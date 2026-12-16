"use client";

import { useBoardMenuRef } from "./use-board-menu-avoidance";
import * as Dialog from "@radix-ui/react-dialog";
import { X, type LucideIcon } from "lucide-react";
import { BOARD_MENU_SURFACE } from "./board-menu-appearance";
import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, cloneElement, isValidElement } from "react";
import { BOARD_POPOVER_WIDTH, boardAnchoredMenuPosition, scheduleBoardMenuPosition } from "./board-menu-position";
import { BoardSubmenuChevron } from "./board-submenu-chevron";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/provider";
import {
  whiteboardProjectBilingualEn,
  whiteboardProjectBilingualZhCN,
} from "@/lib/i18n/namespaces/whiteboard-project-bilingual";

const INSPECTOR_TESTID_BY_LABEL: Record<string, string> = {
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorActions"]]: "actions",
  [whiteboardProjectBilingualEn["wb.popover.inspectorActions"]]: "actions",
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorLayout"]]: "layout",
  [whiteboardProjectBilingualEn["wb.popover.inspectorLayout"]]: "layout",
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorAppearance"]]: "appearance",
  [whiteboardProjectBilingualEn["wb.popover.inspectorAppearance"]]: "appearance",
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorSticky"]]: "sticky",
  [whiteboardProjectBilingualEn["wb.popover.inspectorSticky"]]: "sticky",
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorText"]]: "text",
  [whiteboardProjectBilingualEn["wb.popover.inspectorText"]]: "text",
  [whiteboardProjectBilingualZhCN["wb.popover.inspectorMetadata"]]: "metadata",
  [whiteboardProjectBilingualEn["wb.popover.inspectorMetadata"]]: "metadata",
};
import { Button } from "@/components/ui/button";

// Preset groups contain normal toggle buttons. Moving focus previews the option
// name; only Space/Enter commits it. Native fields retain their own editing keys.
function navigatePresetGroup(event: ReactKeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  const button = event.target;
  if (!(button instanceof HTMLButtonElement) || !button.hasAttribute("aria-pressed")) return;
  const group = button.closest('[role="group"]');
  if (!group || !event.currentTarget.contains(group)) return;
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const options = Array.from(group.querySelectorAll<HTMLButtonElement>('button[aria-pressed]:not(:disabled)'))
    .filter(option => option.closest('[role="group"]') === group && !option.closest('[hidden], [inert], [aria-hidden="true"]'));
  const index = options.indexOf(button);
  if (index < 0 || options.length < 2) return;
  let next = 0;
  if (event.key === "End") next = options.length - 1;
  if (event.key === "ArrowLeft") next = (index + options.length - 1) % options.length;
  if (event.key === "ArrowRight") next = (index + 1) % options.length;
  event.preventDefault();
  event.stopPropagation();
  options[next]?.focus();
}

const BOARD_TOOLBAR = "[data-board-selection-toolbar]";
const BOARD_SELECTION = "[data-board-selection-bounds]";
const BOARD_OBSTACLES = `[data-board-chrome], ${BOARD_TOOLBAR}, [data-handle-kind]`;

type MenuAnchor = { left: number; top: number; maxHeight: number; side: "above" | "below" | "left" | "right"; width?: number; overlaysSelection?: boolean };

/** Non-modal inspector: explicit entry, Escape/outside dismissal and focus return. */
export function BoardToolPopover({ label, children, trigger, open, onOpenChange, placement = "right", compact = false, hideTitle = false, showChevron = true, icon: Icon, expandOnNarrowViewport = false, onEscapeKeyDown, onCloseAutoFocus }: { label: string; children: ReactNode; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; placement?: "left" | "right" | "above"; compact?: boolean; hideTitle?: boolean; showChevron?: boolean; icon?: LucideIcon; expandOnNarrowViewport?: boolean; onEscapeKeyDown?: (event: KeyboardEvent) => void; onCloseAutoFocus?: (event: Event) => void }) {
  const { t } = useI18n();
  const id = useId();
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = open ?? localOpen;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useBoardMenuRef<HTMLDivElement>();
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor>({ left: 16, top: 80, maxHeight: 0, side: "above" });
  const update = useCallback(() => {
      if (!isOpen || !content) return;
      const trigger = triggerRef.current;
      if (!trigger) return;
      const bounds = trigger.getBoundingClientRect();
      const margin = 16, gap = 8;
      const width = Math.min(compact ? 208 : BOARD_POPOVER_WIDTH, window.innerWidth - margin * 2);
      const contentHeight = content.scrollHeight;
      const surface = content.parentElement;
      const border = surface ? Math.max(0, surface.offsetHeight - surface.clientHeight) : 0;
      const setPosition = (next: MenuAnchor) => setAnchor(previous =>
        previous.left === next.left && previous.top === next.top && previous.maxHeight === next.maxHeight &&
        previous.side === next.side && previous.width === next.width && previous.overlaysSelection === next.overlaysSelection ? previous : next);
      const editor = trigger.closest('[data-testid="collaborative-editor"]');
      const toolbar = trigger.closest(`${BOARD_TOOLBAR}, [data-board-chrome]`);
      const context = trigger.hasAttribute("data-board-context-anchor");
      const editorBounds = editor?.getBoundingClientRect();
      if (editor && editorBounds?.width && editorBounds.height && (toolbar || context)) {
        const viewport = {
          left: Math.max(0, editorBounds.left), right: Math.min(window.innerWidth, editorBounds.right),
          top: Math.max(0, editorBounds.top), bottom: Math.min(window.innerHeight, editorBounds.bottom),
        };
        if (expandOnNarrowViewport && viewport.right - viewport.left < 640) {
          const dock = editor.querySelector('[data-board-chrome="dock"]')?.getBoundingClientRect();
          const bottom = Math.min(viewport.bottom - margin, (dock?.top ?? viewport.bottom) - gap);
          const top = Math.max(viewport.top + margin, Math.min(bounds.bottom + gap, bottom - 240));
          setPosition({ left: viewport.left + margin, top, maxHeight: Math.max(2, bottom - top),
            width: viewport.right - viewport.left - margin * 2, side: "below", overlaysSelection: true });
          return;
        }
        const chrome = Array.from(editor.querySelectorAll(BOARD_OBSTACLES))
          .filter(element => element !== toolbar)
          .map(element => element.getBoundingClientRect())
          .filter(rect => rect.width > 0 && rect.height > 0);
        const selection = editor.querySelector(BOARD_SELECTION)?.getBoundingClientRect();
        const position = boardAnchoredMenuPosition(bounds, toolbar?.getBoundingClientRect() ?? bounds, viewport,
          { width, height: (contentHeight || 320) + border }, placement, chrome, selection, { preferFullHeight: true });
        if (position) {
          setPosition(position);
          return;
        }
      }
      const height = Math.min((contentHeight || 320) + border, window.innerHeight - 96);
      const above = Math.max(0, bounds.top - gap - 72);
      const below = Math.max(0, window.innerHeight - bounds.bottom - gap - margin);
      let side: 'above' | 'below' | 'left' | 'right' = placement;
      if (placement === 'above' && above < Math.min(height, 80) && below > above) side = 'below';
      if (placement !== 'above') {
        const right = window.innerWidth - bounds.right - gap - margin;
        const left = bounds.left - gap - margin;
        if ((placement === 'right' ? right : left) >= width) side = placement;
        else if ((placement === 'right' ? left : right) >= width) side = placement === 'right' ? 'left' : 'right';
        else side = above >= height || above >= below ? 'above' : 'below';
      }
      const next = {
        left: side === 'right' ? bounds.right + gap : side === 'left' ? bounds.left - gap - width : Math.max(margin, Math.min(bounds.left, window.innerWidth - width - margin)),
        top: side === 'above' ? bounds.top - gap : side === 'below' ? bounds.bottom + gap : Math.max(72, Math.min(bounds.top, window.innerHeight - height - margin)),
        maxHeight: side === 'above' ? above : side === 'below' ? below : window.innerHeight - 88,
        side,
      };
      setPosition(next);
  }, [isOpen, placement, compact, content, expandOnNarrowViewport]);
  useLayoutEffect(update, [update]);
  const positioned = isOpen && anchor.maxHeight >= 2;
  useLayoutEffect(() => {
    if (!positioned || !content || content.contains(document.activeElement)) return;
    // The portal mounts hidden until its anchor is measured. Browsers ignore
    // autofocus during that first frame; jsdom accepts it even while hidden.
    const controls = content.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]');
    for (const control of controls) {
      if (control.tabIndex < 0 || control.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
      control.focus({ preventScroll: true });
      if (document.activeElement === control) break;
    }
  }, [content, positioned]);
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!isOpen || !content || !trigger) return;
    const scheduler = scheduleBoardMenuPosition(update);
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduler.request);
    const layout = new MutationObserver(scheduler.request);
    sizes?.observe(content);
    // The inspector moves by updating its ancestors' inline placement, even
    // when the trigger itself keeps the same size. Watch those nodes only.
    for (let node: HTMLElement | null = trigger; node && node !== document.body; node = node.parentElement) {
      sizes?.observe(node);
      layout.observe(node, { attributes: true, attributeFilter: ["class", "style", "hidden"], childList: true });
    }
    const editor = trigger.closest('[data-testid="collaborative-editor"]');
    editor?.querySelectorAll(`${BOARD_SELECTION}, ${BOARD_OBSTACLES}`).forEach(element => {
      sizes?.observe(element);
      layout.observe(element, { attributes: true, attributeFilter: ["style", "hidden"] });
    });
    window.addEventListener("resize", scheduler.request);
    window.addEventListener("scroll", scheduler.request, true);
    return () => {
      layout.disconnect();
      sizes?.disconnect();
      scheduler.cancel();
      window.removeEventListener("resize", scheduler.request);
      window.removeEventListener("scroll", scheduler.request, true);
    };
  }, [isOpen, content, update]);
  const updateOpen = (next: boolean) => { setLocalOpen(next); onOpenChange?.(next); if (next) window.dispatchEvent(new CustomEvent("board-inspector-open", { detail: id })); };
  useEffect(() => { const closeOthers = (event: Event) => { if (isOpen && (event as CustomEvent<string>).detail !== id) { setLocalOpen(false); onOpenChange?.(false); } }; window.addEventListener("board-inspector-open", closeOthers); return () => window.removeEventListener("board-inspector-open", closeOthers); }, [id, isOpen, onOpenChange]);
  const cueDirection = isOpen && anchor.maxHeight > 0 && anchor.side === "below" ? "below" : "above";
  const cue = showChevron ? <BoardSubmenuChevron open={isOpen} direction={cueDirection} className="absolute right-0 top-1/2 -translate-y-1/2" /> : null;
  // Keep the main icon centered at its original size. The cue occupies the
  // button's right edge instead of becoming another flex-layout child.
  const actualTrigger = isValidElement<{children?: ReactNode;className?: string}>(trigger) ? cloneElement(trigger, {className:cn(trigger.props.className,"relative")}, <>{trigger.props.children}{cue}</>) : trigger;
  return <Dialog.Root modal={false} open={isOpen} onOpenChange={updateOpen}>
    <Dialog.Trigger ref={triggerRef} asChild>{actualTrigger ?? <Button data-testid={`board-inspector-${INSPECTOR_TESTID_BY_LABEL[label] ?? "open"}`} variant="ghost" className="relative min-h-11 shrink-0 px-3">{label}{cue}</Button>}</Dialog.Trigger>
    <Dialog.Portal><Dialog.Content ref={menuRef} data-testid="board-tool-popover" data-board-popover-preferred-placement={placement} data-board-popover-placement={anchor.side} data-board-menu-overlays-selection={anchor.overlaysSelection || undefined} style={{
      left: anchor.left,
      top: anchor.top,
      transform: anchor.side === "above" ? "translateY(-100%)" : undefined,
      maxHeight: anchor.maxHeight,
      width: anchor.width ?? (compact ? 208 : undefined),
      visibility: anchor.maxHeight < 2 ? "hidden" : undefined,
      pointerEvents: anchor.maxHeight < 2 ? "none" : undefined,
    }} aria-describedby={undefined} onCloseAutoFocus={onCloseAutoFocus} onKeyDown={navigatePresetGroup} onEscapeKeyDown={event => {
      if (event.isComposing || event.keyCode === 229) event.preventDefault();
      onEscapeKeyDown?.(event);
    }} className={cn(BOARD_MENU_SURFACE, "fixed z-50 max-h-[calc(100dvh-12rem)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11 [&_select]:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0")}>
      <div ref={setContent} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2", compact ? "gap-y-1 p-2" : "gap-y-4 p-4")}>
        {Icon && <Icon aria-hidden className="col-start-1 row-start-1 ml-1 size-5 text-card-foreground" />}
        <Dialog.Title className={hideTitle || Icon ? "sr-only" : cn("col-start-1 row-start-1 font-medium", compact ? "text-12" : "text-14")}>{label}</Dialog.Title>
        <div className="col-span-2 col-start-1 row-start-2 min-w-0">{children}</div>
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label={t("wb.popover.closeLabel", { label })} className={cn("col-start-2 row-start-1", compact ? "h-6 w-6 !min-h-6 !min-w-6" : "min-h-11 min-w-11")}>
            <X className="h-4 w-4" />
          </Button>
        </Dialog.Close>
      </div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
