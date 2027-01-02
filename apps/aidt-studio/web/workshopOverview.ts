import { escHtml as escapeHtml } from './activity';
import { designSteps } from './groupProgress';
import { isEn, t } from './i18n';
import { confirmationTime, reportState } from './reportReview';
import { getCardTitle, STEP_META } from './templates';
import type { Workshop } from './types';
import { workshopGuide } from './workshopGuide';
import './workshopOverview.css';

function hasWork(ws: Workshop, index: number) {
  const step = ws.steps[index];
  return Boolean(step.ready || step.chosen || step.guideDraft || step.personaCandidates?.length ||
    step.ideas?.sketches?.length || step.top3Cards?.length || step.storyboardFrames?.length ||
    step.prototypeGallery?.length || step.forma3dGallery?.length || step.customPrototypeImage ||
    step.interviews?.some(row => row.selectedQuote || row.behavior || row.context || row.transcript) ||
    step.activityLogs?.length || step.boardPhotos?.length || step.notes?.some(note => !note.guideOnly) ||
    Object.values(step.fields).some(value => value?.trim()) ||
    STEP_META[index].cardIndexes.some(i => ws.artifacts.saved[i]?.trim()));
}

export function renderWorkshopOverview(root: HTMLElement, ws: Workshop, options: {
  title: (index: number) => string;
  unlocked: (index: number) => boolean;
  go: (index: number) => void;
  reportDirty: boolean;
  delivery: string;
}) {
  const confirmed = ws.steps.filter(step => step.confirmed).length;
  const pending = ws.steps.findIndex((step, index) => !step.confirmed && options.unlocked(index));
  const next = pending < 0 ? 7 : pending;
  const stage = ws.steps[next];
  const guide = stage && workshopGuide(ws, next, isEn());
  const report = reportState(ws.report, options.reportDirty);
  const reportTitle = t('项目报告', 'Project report');
  const status = report.confirmed ? t('已确认', 'Confirmed') : ws.report.needsReview ? t('待复核', 'Review needed')
    : report.generated ? t('草稿', 'Draft') : t('预览报告结构', 'Preview outline');
  const reportAction = report.confirmed ? t('查看已确认报告', 'View confirmed report')
    : report.generated ? t('复核报告草稿', 'Review report draft') : t('生成项目报告', 'Create project report');
  const reportDescription = report.confirmed
    ? [confirmationTime(ws.report), options.delivery].filter(Boolean).join(' · ') || t('报告已确认，可以导出。', 'Ready for export.')
    : t('核对六步成果，补充小组结论，再确认并导出报告。', 'Review the six outputs, add your conclusions, then confirm and export.');
  const output = (i: number) => STEP_META[i].cardIndexes.map(getCardTitle).join(t('、', ', '));
  const number = (index: number) => String(index + 1).padStart(2, '0');
  const callToAction = !stage ? reportAction : stage.needsReview ? t('复核本步成果', 'Review this step')
    : hasWork(ws, next) ? t(`继续第 ${number(next)} 步`, `Continue step ${number(next)}`)
    : t(`开始第 ${number(next)} 步`, `Start step ${number(next)}`);
  const arrow = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
  const team = [ws.teamName !== ws.title && ws.teamName, ws.members].filter(Boolean).join(' · ');

  root.className = 'workshop-overview';
  root.innerHTML = `
    <div class="journey">
      <header>
        <h1>${escapeHtml(ws.title || ws.teamName)}</h1>
        ${team ? `<p>${escapeHtml(team)}</p>` : ''}
      </header>
      <section class="journey-focus" style="--step:var(--dt-${stage ? next + 1 : 7}-h)" aria-labelledby="journey-next-title">
        <div class="journey-caption">${stage ? number(next) + '　' + escapeHtml(options.title(next)) : reportTitle}</div>
        <h2 id="journey-next-title">${escapeHtml(guide?.action || reportAction)}</h2>
        <p>${escapeHtml(guide?.question || reportDescription)}</p>
        ${guide?.source ? `<blockquote>${t('上一步已确认', 'Confirmed in the previous step')} · ${escapeHtml(guide.source)}</blockquote>` : ''}
        <div class="journey-result">${stage ? `<small>${t('本步产出', 'Output')}</small> ${escapeHtml(output(next))}` : ''}</div>
        <button type="button" class="primary" id="ov-next-go" ${options.unlocked(next) ? '' : 'disabled'}>${callToAction}${arrow}</button>
      </section>
      <section class="journey-map" aria-labelledby="journey-map-title">
        <div class="journey-progress">
          <h2 id="journey-map-title">${t('设计思维六步', 'Six design steps')}</h2>
          <span>${t('已确认', 'Confirmed')} <b>${confirmed} / ${designSteps}</b></span>
        </div>
        <ol>${STEP_META.map((_, i) => {
          const step = ws.steps[i];
          const label = step.confirmed ? t('已确认', 'Confirmed') : step.needsReview ? t('待复核', 'Review needed')
            : hasWork(ws, i) ? t('进行中', 'In progress') : i === next ? t('从这里开始', 'Start here') : t('未开始', 'Not started');
          return `<li style="--step:var(--dt-${i + 1}-h)">
            <button type="button" class="dt-hex-btn journey-step ${step.confirmed ? 'done' : step.needsReview ? 'review' : ''}"
              data-step="${i}" ${i === next ? 'aria-current="step"' : ''} ${options.unlocked(i) ? '' : 'disabled'}>
              <span class="journey-num">${number(i)}</span>
              <span class="journey-copy"><strong>${escapeHtml(options.title(i))}</strong><span>${escapeHtml(output(i))}</span></span>
              <span class="journey-state">${step.confirmed ? '✓ ' : ''}${label}</span>
              ${arrow}
            </button>
          </li>`;
        }).join('')}</ol>
      </section>
      ${stage ? `<button class="journey-report" type="button" data-step="7" ${options.unlocked(7) ? '' : 'disabled'}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H5v20h14V7zM14 2v5h5M9 12h6m-6 4h4"/></svg>
        <strong>${reportTitle}</strong>
        <span>${t(`还有 ${designSteps - confirmed} 步未确认`, `${designSteps - confirmed} unconfirmed steps`)}</span>
        <b>${status}</b>${arrow}
      </button>` : ''}
    </div>`;
  root.querySelector('#ov-next-go')?.addEventListener('click', () => options.go(next));
  root.querySelectorAll<HTMLButtonElement>('button[data-step]').forEach(button => {
    button.addEventListener('click', () => options.go(Number(button.dataset.step)));
  });
}
