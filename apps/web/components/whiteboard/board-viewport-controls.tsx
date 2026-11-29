"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Map, Maximize2, Minus, Plus, Scan, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n/provider";
import { BoardSubmenuChevron, type BoardSubmenuDirection } from "./board-submenu-chevron";
import { BOARD_ZOOM_MAX, BOARD_ZOOM_MIN, clampBoardZoom } from "./fabric/board-fabric-object";

const ZOOM_PRESETS = [50, 100, 150, 200] as const;
const ZOOM_STEP = .1;
// These tracks use CSS pixels so text-only enlargement cannot expand one control into its neighbor.
const ICON_TARGET = "h-[44px] min-h-[44px] w-[44px] min-w-[44px]";
const ICON_GLYPH = "h-[16px] w-[16px] shrink-0";

interface BoardViewportControlsProps {
  zoom: number;
  onZoom: (zoom: number) => void;
  onFitBoard: () => void;
  onFitSelection: () => void;
  hasSelection: boolean;
  editing?: boolean;
  minimap?: ReactNode;
}

export function BoardViewportControls({
  zoom, onZoom, onFitBoard, onFitSelection, hasSelection, editing = false, minimap,
}: BoardViewportControlsProps) {
  const { t } = useI18n();
  const fitBoardLabel = t("englishCleanup.boardMenuFitBoard");
  const zoomInLabel = t("englishCleanup.boardNavZoomIn");
  const zoomOutLabel = t("englishCleanup.boardNavZoomOut");
  const minimapLabel = t("englishCleanup.boardNavMinimap");
  const closeMinimapLabel = t("englishCleanup.boardNavCloseMinimap");
  const canZoomIn = zoom < BOARD_ZOOM_MAX;
  const canZoomOut = zoom > BOARD_ZOOM_MIN;
  const adjustZoom = (step: number) => onZoom(clampBoardZoom(zoom + step));
  const mapId = useId();
  const mapTrigger = useRef<HTMLButtonElement>(null);
  const mapPanel = useRef<HTMLElement>(null);
  const focusMap = useRef(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomContent, setZoomContent] = useState<HTMLDivElement | null>(null);
  const [zoomDirection, setZoomDirection] = useState<BoardSubmenuDirection>("above");

  useLayoutEffect(() => {
    if (!mapOpen || !focusMap.current) return;
    mapPanel.current?.querySelector<SVGSVGElement>("[data-board-minimap-navigation]")?.focus();
    focusMap.current = false;
  }, [mapOpen]);

  useLayoutEffect(() => {
    if (!zoomContent) return;
    // Radix owns collision placement. Retain the last side so the closed cue stays stable.
    const update = () => {
      const side = zoomContent.getAttribute("data-side");
      if (side === "top") setZoomDirection("above");
      else if (side === "bottom") setZoomDirection("below");
      else if (side === "left" || side === "right") setZoomDirection(side);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(zoomContent, { attributes: true, attributeFilter: ["data-side"] });
    return () => observer.disconnect();
  }, [zoomContent]);

  function dismissMap() {
    setMapOpen(false);
    mapTrigger.current?.focus();
  }

  function handleMapEscape(event: KeyboardEvent<HTMLElement>) {
    if (!mapOpen || event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dismissMap();
  }

  // Keep the 4px spacing rhythm stable when text alone grows to 400%.
  return (
    <div
      style={{ "--board-navigation-space": "4px" } as CSSProperties}
      className={`absolute bottom-[96px] right-[16px] z-30 flex max-w-[calc(100%_-_32px)] items-end gap-[calc(var(--board-navigation-space)*3)] max-sm:bottom-auto max-sm:top-[80px] xl:bottom-[20px] ${editing ? "max-sm:hidden" : ""}`}
    >
      {mapOpen && minimap && (
        <section
          ref={mapPanel}
          id={mapId}
          data-board-chrome="minimap"
          aria-label={minimapLabel}
          onKeyDown={handleMapEscape}
          className="absolute bottom-full right-0 mb-3 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border-subtle bg-card p-2 shadow-lg max-sm:bottom-auto max-sm:top-full max-sm:mb-0 max-sm:mt-3 max-sm:max-h-[calc(100dvh-9rem)] max-sm:overflow-y-auto"
        >
          <div className="flex min-h-11 items-center justify-between gap-2 pl-1">
            <h2 className="text-13 font-medium">{minimapLabel}</h2>
            <Button type="button" variant="ghost" size="icon" onClick={dismissMap} aria-label={closeMinimapLabel} title={closeMinimapLabel} className={`${ICON_TARGET} shrink-0`}>
              <X aria-hidden="true" className={ICON_GLYPH} />
            </Button>
          </div>
          {minimap}
          <p className="px-1 pt-2 text-11 leading-relaxed text-muted-foreground">
            {t("englishCleanup.boardNavMinimapKeys")}
          </p>
        </section>
      )}
      <div
        data-board-chrome="zoom"
        data-testid="board-navigation-controls"
        role="toolbar"
        aria-label={t("englishCleanup.boardNavCanvasView")}
        className="grid min-w-0 max-w-full grid-cols-[44px_44px_minmax(0,1fr)_44px_auto] items-center rounded-xl border border-border-subtle bg-card p-[var(--board-navigation-space)] shadow-sm"
      >
        <Button
          ref={mapTrigger}
          data-testid="board-overview-fit"
          variant="ghost"
          size="icon"
          className={ICON_TARGET}
          title={minimapLabel}
          aria-label={t("englishCleanup.boardNavToggleMinimap")}
          aria-expanded={mapOpen}
          aria-controls={mapOpen ? mapId : undefined}
          disabled={!minimap}
          onKeyDown={handleMapEscape}
          onClick={event => {
            focusMap.current = !mapOpen && event.detail === 0;
            setMapOpen(!mapOpen);
          }}
        >
          <Map aria-hidden="true" className={ICON_GLYPH} />
        </Button>
        <Button data-testid="board-zoom-direct-out" variant="ghost" size="icon" className={ICON_TARGET} aria-label={zoomOutLabel} title={zoomOutLabel} disabled={!canZoomOut} onClick={() => adjustZoom(-ZOOM_STEP)}>
          <Minus aria-hidden="true" className={ICON_GLYPH} />
        </Button>
        <DropdownMenu open={zoomOpen} onOpenChange={setZoomOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              data-testid="board-zoom-menu"
              variant="ghost"
              className="h-auto min-h-[44px] min-w-0 gap-[calc(var(--board-navigation-space)*2)] whitespace-normal px-[calc(var(--board-navigation-space)*2)]"
              aria-label={t("englishCleanup.boardNavZoomMenu")}
            >
              <span data-testid="board-zoom-value" className="min-w-0 whitespace-normal break-all tabular-nums">{Math.round(zoom * 100)}%</span>
              <BoardSubmenuChevron open={zoomOpen} direction={zoomDirection} testId="board-zoom-submenu-chevron" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent ref={setZoomContent} data-testid="board-zoom-content" align="end" side="top">
            <DropdownMenuItem data-testid="board-zoom-in" disabled={!canZoomIn} onSelect={() => adjustZoom(ZOOM_STEP)}>
              <Plus aria-hidden="true" className={ICON_GLYPH} />{zoomInLabel}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="board-zoom-out" disabled={!canZoomOut} onSelect={() => adjustZoom(-ZOOM_STEP)}>
              <Minus aria-hidden="true" className={ICON_GLYPH} />{zoomOutLabel}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="board-zoom-fit-selection" disabled={!hasSelection} onSelect={onFitSelection}>
              <Scan aria-hidden="true" className={ICON_GLYPH} />{t("englishCleanup.boardNavFitSelection")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("englishCleanup.boardNavZoomPresets")}</DropdownMenuLabel>
            {ZOOM_PRESETS.map(preset => (
              <DropdownMenuItem
                key={preset}
                data-testid={`board-zoom-preset-${preset}`}
                className="tabular-nums"
                onSelect={() => onZoom(preset / 100)}
              >
                {preset === 100 ? t("englishCleanup.boardNavActualSize") : `${preset}%`}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button data-testid="board-zoom-direct-in" variant="ghost" size="icon" className={ICON_TARGET} aria-label={zoomInLabel} title={zoomInLabel} disabled={!canZoomIn} onClick={() => adjustZoom(ZOOM_STEP)}>
          <Plus aria-hidden="true" className={ICON_GLYPH} />
        </Button>
        <Button variant="ghost" title={`${fitBoardLabel} (1)`} aria-label={fitBoardLabel} data-testid="board-zoom-fit-board" className="h-auto min-h-[44px] w-[44px] min-w-[44px] gap-1.5 px-0 xl:w-auto xl:px-2.5" onClick={onFitBoard}>
          <Maximize2 aria-hidden="true" className={ICON_GLYPH} />
          <span className="hidden text-12 xl:inline">{fitBoardLabel}</span>
        </Button>
      </div>
    </div>
  );
}
