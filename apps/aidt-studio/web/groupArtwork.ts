import { completedWorkshopSteps, workshopSteps } from './groupProgress';
import { escHtml as escapeHtml } from './activity';
import { t } from './i18n';
import { DT_STEP_COLORS, groupLabel, hashString } from './localProjectArtwork';

/** Deterministic, on-brand default project cover (6-step palette + hexagon motif). */
export function defaultCoverDataUri(seed: string, label: string): string {
  const h = hashString(seed || label || 'aidt');
  const [c1, c2] = DT_STEP_COLORS[h % DT_STEP_COLORS.length];
  const { glyph, size } = groupLabel(label.trim());
  const hex = (cx: number, cy: number, r: number, op: number) => {
    const pts = Array.from({ length: 6 }, (_, k) => {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
    return `<polygon points="${pts}" fill="#ffffff" fill-opacity="${op}"/>`;
  };
  const ox = (h >> 4) % 120;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/>${hex(470 + ox / 3, 90, 120, 0.12)}${hex(560, 260, 80, 0.1)}${hex(120 - ox / 4, 300, 90, 0.08)}${hex(330, 40, 46, 0.1)}<text x="54" y="226" font-family="PingFang SC, -apple-system, sans-serif" font-size="${size}" font-weight="800" fill="#ffffff" fill-opacity="0.92">${escapeHtml(glyph)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Workshop summaries report design activities and final report approval separately. */
export function renderWorkshopProgress(design: number, reportConfirmed: boolean): string {
  const done = completedWorkshopSteps(design, reportConfirmed);
  const total = workshopSteps;
  const items = Array.from({ length: total }, (_, i) => {
    const on = i < done;
    return `<svg class="hexp-cell ${on ? 'is-on' : ''}" viewBox="0 0 24 26" aria-hidden="true"><polygon points="12,1 23,7 23,19 12,25 1,19 1,7"/>${on ? '<path d="M7.5 13.2l3 3 6-6.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' : `<text x="12" y="16.6" text-anchor="middle">${i + 1}</text>`}</svg>`;
  }).join('');
  return `<div class="hexp" title="${t(`已完成 ${done} / ${total} 步`, `${done} / ${total} steps done`)}">${items}<span class="hexp-label tabular-nums">${done}/${total}</span></div>`;
}
