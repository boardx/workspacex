import { escHtml as escapeHtml } from './activity';
import { t, tField } from './i18n';
import { STEP_META, researchCardLabel } from './templates';
import type { Workshop } from './types';
import type { workshopGuide } from './workshopGuide';

type Guide = ReturnType<typeof workshopGuide>;

export function guideQuestion(guide: Guide, index: number) {
  if (!guide.question) return t('本步成果已确认。可以回看讨论和成果卡。', 'This step is confirmed. You can review the discussion and outputs.');
  return index === 0 ? guide.question + t(' 有疑问随时可以问我。', ' Ask me if you need help.') : guide.question;
}

export function previousWork(ws: Workshop, index: number, guide: Guide) {
  const previous = ws.steps[index - 1];
  if (!previous) return '';
  const label = t(`第 0${index} 步`, `Step 0${index}`);
  const confirmed = previous.confirmed && !previous.needsReview;
  const fields = Object.entries(previous.fields).filter(([, value]) => value?.trim() && value.trim() !== guide.source);
  const summary = guide.source
    ? `<div class="stage-source" ${index === 1 ? 'data-topic-handoff' : ''}><strong>${label} · ${t('已确认', 'Confirmed')}</strong>
         <p>${escapeHtml(guide.source)}</p></div>` : '';
  if (!fields.length) return summary;
  const state = confirmed ? t('查看上一步资料', 'View previous details') : t('上一步草稿，尚未确认', 'Unconfirmed draft from the previous step');
  return summary + `<details class="stage-reference"><summary>${label} · ${state}</summary>
    ${fields.map(([key, value]) => `<p><strong>${escapeHtml(tField(key))}</strong>　${escapeHtml(value)}</p>`).join('')}</details>`;
}

// Each saved turn has a student bubble followed by a facilitator reply.
export function collapseEarlierTurns(slot: HTMLElement, count: number) {
  const earlier = Array.from(slot.children).slice(0, count * 2);
  if (!earlier.length) return;
  const history = document.createElement('details');
  history.className = 'stage-reference';
  const summary = document.createElement('summary');
  summary.textContent = t('查看之前的讨论', 'View earlier discussion');
  history.append(summary, ...earlier);
  slot.prepend(history);
}

// Explain when each card will appear. These cues are never written to the cards.
export function emptyOutputs(index: number) {
  const hints = [
    t('说清谁在什么场景遇到了困难，再选择或自拟一个研究问题。', 'Describe who struggled, where and why. Choose or write a research question.'),
    t('写下访谈对象和想了解的经历，核对访谈问题。', 'Name the participant and the experience you want to explore.'),
    t('为同一位受访者保存一句原话和一个观察到的行为。', 'Save a quote and an observed action from the same person.'),
    t('从访谈中提炼需求，区分观察到的事实和还需验证的推测。', 'Use interview evidence to separate needs from assumptions.'),
    t('核对画像后，写下并选定一个不预设答案的问题。', 'Review the persona, then choose an open question that leaves room for different solutions.'),
    t('从投票前三名里选择一个点子。', 'Select one of the three top ideas.'),
    t('选用一张草图、故事板或原型，说明准备让用户尝试的动作。', 'Choose a sketch, storyboard or prototype and describe the task to try.'),
    t('写下这次试用要验证的目标。', 'Define what to test.'),
    t('记录用户做了什么、说了什么。', 'Record what the participant did and said.'),
    t('用一条反馈说明下一版先改什么。', 'Use feedback to choose the first improvement.'),
  ];
  return `<section class="panel artifact-panel">
    <div class="artifactbar"><strong>${t('本步成果', 'Step outputs')}</strong></div>
    <ol class="stage-outputs">${STEP_META[index].cardIndexes.map(i => `
      <li><strong>${escapeHtml(researchCardLabel(i))}</strong><p>${hints[i]}</p></li>`).join('')}
    </ol></section>`;
}
