'use client';
import { useI18n } from "@/lib/i18n/provider";
import { STICKY_COLOR_PRESETS, type StickyVariant } from '@repo/whiteboard-core';
import { Button } from '@/components/ui/button';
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
      <span className="w-8 shrink-0 text-13 text-muted-foreground">颜色</span>
      <div role="group" aria-label={t("englishCleanup.boardMenuStickyColors")} onBlur={colorFocus.onBlur} onKeyDown={event => navigateCreationGroup(event)} className="flex min-w-0 flex-1 flex-wrap">{presets.map(([name, value]) => <button key={name} type="button" {...colorFocus.option(value)} data-testid={`board-sticky-default-${name}`} title={`新便利贴颜色 ${name}`} aria-label={`新便利贴颜色 ${name}`} aria-pressed={color.toUpperCase() === value.toUpperCase()} disabled={readOnly} onClick={() => onColorChange(value)} className="grid h-11 w-11 place-items-center rounded-lg transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <span className={`h-6 w-6 rounded-full border border-border shadow-sm ${color.toUpperCase() === value.toUpperCase() ? 'ring-2 ring-primary ring-offset-2' : ''}`} style={{ backgroundColor: value }} />
      </button>)}</div>
    </div>
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-13 text-muted-foreground">形状</span>
      <div role="group" aria-label={t("englishCleanup.boardMenuStickyShapes")} onBlur={shapeFocus.onBlur} onKeyDown={event => navigateCreationGroup(event)} className="flex gap-1">{([{ value: 'square', label: '方形便利贴' }, { value: 'rectangle', label: '长方形便利贴' }, { value: 'circle', label: '圆形便利贴' }] as const).map(item => <Button key={item.value} type="button" {...shapeFocus.option(item.value)} data-testid={`board-sticky-${item.value}`} data-board-create-tool="sticky" title={item.label} aria-label={item.label} aria-pressed={variant === item.value} variant={variant === item.value ? 'secondary' : 'ghost'} className="min-h-11 min-w-11" disabled={readOnly} draggable={!readOnly} onDragStart={event => { event.dataTransfer.setData('application/x-workspacex-board-tool', JSON.stringify({ kind: 'sticky', variant: item.value, color })); const preview = event.currentTarget.querySelector<HTMLElement>('[data-board-drag-preview]'); if (preview) event.dataTransfer.setDragImage?.(preview, preview.offsetWidth / 2, preview.offsetHeight / 2); }} onClick={() => onVariantChange(item.value)}>
        <span data-board-drag-preview><StickyToolPreview variant={item.value} color={color} /></span>
      </Button>)}</div>
      <Button data-testid="board-bulk-open" aria-label="批量创建便利贴" variant="ghost" className="ml-auto min-h-11 shrink-0 px-2 text-12" onClick={onBulk} disabled={readOnly}>批量创建</Button>
    </div>

  </div>;
}
