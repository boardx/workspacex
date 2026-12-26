import { t } from './i18n';
import { reportState } from './reportReview';
import type { Workshop } from './types';

// Selection and confirmation are independent. The step currently being
// reviewed keeps its checkmark until the user actually changes its output.
export function workshopProgress(
  workshop: Workshop, page: number, unlocked: (index: number) => boolean, title: (index: number) => string,
  reportDirty: boolean,
) {
  const steps = [
    ['understand', t('理解', 'Understand')], ['empathize', t('共情', 'Empathize')],
    ['define', t('定义', 'Define')], ['ideate', t('创意', 'Ideate')],
    ['prototype', t('原型', 'Prototype')], ['test', t('测试', 'Test')],
  ];
  const attributes = (base: string, i: number, done: boolean) => {
    const active = page === i;
    const name = i === 7 ? t('项目报告', 'Report') : title(i);
    const label = '0' + (i === 7 ? 7 : i + 1) + ' · ' + name + (done ? t('，已完成', ', complete') : '');
    const classes = [base, active && 'is-current', done && 'is-done'].filter(Boolean).join(' ');
    return `class="${classes}" data-top-step="${i}" aria-label="${label}" title="${label}"` +
      (active ? ' aria-current="step"' : '') + (unlocked(i) ? '' : ' disabled');
  };
  const buttons = steps.map(([cls, short], i) => {
    const done = !!workshop.steps[i]?.confirmed;
    return `<button type="button" ${attributes('dt-mini-hex hex-' + cls, i, done)}>
      <span class="dt-mini-hex-shape"><i>${done ? '✓' : '0' + (i + 1)}</i></span>
      <span class="dt-mini-hex-lbl">${short}</span></button>`;
  });
  const reportDone = reportState(workshop.report, reportDirty).confirmed;
  return `<nav class="dt-topbar-hex-dock" aria-label="${t('当前设计思维步骤', 'Design Thinking Progress')}">
    ${buttons.join('')}
    <button type="button" ${attributes('dt-mini-report', 7, reportDone)}>${reportDone ? '✓ ' : ''}07 ${t('报告', 'Report')}</button>
  </nav>`;
}
