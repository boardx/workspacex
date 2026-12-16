'use client';
import { useI18n } from "@/lib/i18n/provider";
import { STICKY_COLOR_PRESETS, type StickyVariant } from '@repo/whiteboard-core';
import { Button } from '@/components/ui/button';
import { Layers, Plus, Check } from 'lucide-react';
import { navigateCreationGroup, useCreationGroupTabStop } from './board-creation-group-navigation';
import { StickyToolPreview } from './board-tool-preview';

export function BoardStickyPicker({ color, variant, readOnly, onColorChange, onVariantChange, onBulk }: { color: string; variant: StickyVariant; readOnly: boolean; onColorChange: (color: string) => void; onVariantChange: (variant: StickyVariant) => void; onBulk: () => void }) {
  const { t } = useI18n();
  const presets = Object.entries(STICKY_COLOR_PRESETS);
  const entryColor = presets.find(([, value]) => value === color.toUpperCase())?.[1] ?? STICKY_COLOR_PRESETS.yellow;
  const colorFocus = useCreationGroupTabStop(entryColor);
  const shapeFocus = useCreationGroupTabStop(variant);
  return <div data-testid="board-sticky-picker" className="w-full min-w-0 space-y-1 p-1">
    <div className="flex items-center gap-2">
      <div role="group" aria-label={t("englishCleanup.boardMenuStickyColors")} onBlur={colorFocus.onBlur} onKeyDown={event => navigateCreationGroup(event)} className="flex min-w-0 flex-1 flex-wrap">{presets.map(([name, value]) => <button key={name} type="button" {...colorFocus.option(value)} data-testid={`board-sticky-default-${name}`} title={t("wb.sticky.newColor", { name })} aria-label={t("wb.sticky.newColor", { name })} aria-pressed={color.toUpperCase() === value.toUpperCase()} disabled={readOnly} onClick={() => onColorChange(value)} className="grid h-11 w-9 flex-1 place-items-center rounded-lg transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <span className={`grid size-6 place-items-center rounded-md border border-border ${color.toUpperCase() === value.toUpperCase() ? 'ring-2 ring-card-foreground ring-offset-2 ring-offset-card' : ''}`} style={{ backgroundColor: value }}>{color.toUpperCase() === value.toUpperCase() && <Check aria-hidden className="size-3.5 text-brand-warm-foreground" />}</span>
      </button>)}</div>
    </div>
    <div className="flex items-center gap-2 border-t border-border pt-1">
      <div role="group" aria-label={t("englishCleanup.boardMenuStickyShapes")} onBlur={shapeFocus.onBlur} onKeyDown={event => navigateCreationGroup(event)} className="flex gap-1">{([{ value: 'square', label: t("wb.sticky.square") }, { value: 'rectangle', label: t("wb.sticky.rectangle") }, { value: 'circle', label: t("wb.sticky.circle") }] as const).map(item => <Button key={item.value} type="button" {...shapeFocus.option(item.value)} data-testid={`board-sticky-${item.value}`} data-board-create-tool="sticky" title={item.label} aria-label={item.label} aria-pressed={variant === item.value} variant={variant === item.value ? 'secondary' : 'ghost'} className="min-h-11 min-w-11" disabled={readOnly} draggable={!readOnly} onDragStart={event => { event.dataTransfer.setData('application/x-workspacex-board-tool', JSON.stringify({ kind: 'sticky', variant: item.value, color })); const preview = event.currentTarget.querySelector<HTMLElement>('[data-board-drag-preview]'); if (preview) event.dataTransfer.setDragImage?.(preview, preview.offsetWidth / 2, preview.offsetHeight / 2); }} onClick={() => onVariantChange(item.value)}>
        <span data-board-drag-preview><StickyToolPreview variant={item.value} color={color} /></span>
      </Button>)}</div>
      <Button data-testid="board-bulk-open" aria-label={t("wb.sticky.bulkCreate")} title={t("wb.sticky.bulkCreate")} variant="ghost" size="icon" className="relative ml-auto size-11 shrink-0 text-card-foreground" onClick={onBulk} disabled={readOnly}><Layers aria-hidden className="size-5" /><Plus aria-hidden className="absolute right-1 top-1 size-3 rounded-sm bg-card" /></Button>
    </div>

  </div>;
}
