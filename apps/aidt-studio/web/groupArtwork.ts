import { completedWorkshopSteps, workshopSteps } from './groupProgress';
import { escHtml as escapeHtml } from './activity';
import { t } from './i18n';
import { groupCoverArtwork } from './localProjectArtwork';

/** Deterministic, on-brand default project cover (6-step palette + hexagon motif). */
export function defaultCoverDataUri(seed: string, label: string): string {
  const { colors: [c1, c2], glyph, size, shapes } = groupCoverArtwork(seed, label);
  const artwork = shapes.map(({ points, opacity }) =>
    `<polygon points="${points}" fill="#ffffff" fill-opacity="${opacity}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/>${artwork}<text x="54" y="226" font-family="PingFang SC, -apple-system, sans-serif" font-size="${size}" font-weight="800" fill="#ffffff" fill-opacity="0.92">${escapeHtml(glyph)}</text></svg>`;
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
  return `<div class="hexp" role="progressbar" aria-label="${t('累计完成设计步骤', 'Design steps completed')}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" title="${t(`已完成 ${done} / ${total} 步`, `${done} / ${total} steps done`)}">${items}<span class="hexp-label tabular-nums">${done}/${total}</span></div>`;
}
