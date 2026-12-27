import type { InterviewRecord, StepState } from './types';
import { t } from './i18n';

// Older workshops kept a single interview in step fields. With multiple
// participants those fields are only a mirror and may belong to someone else.
export function interviewRecords(step: StepState): InterviewRecord[] {
  if (step.interviews?.length) return step.interviews;
  const fields = step.fields;
  return [{
    id: step.activeInterviewId || 'int-1',
    index: 1,
    interviewee: fields['访谈对象'] || t('受访者 1', 'Participant 1'),
    transcript: step.interviewTranscript || '',
    quoteOptions: step.interviewQuotes || [],
    selectedQuote: fields['一句原话'] || fields['用户原话'] || '',
    context: fields['当时情境'] || '',
    behavior: fields['观察到的行为'] || fields['主要行为'] || fields['行为描述'] || '',
    photoDataUrl: step.discoveryPhoto || '',
  }];
}

// Offline interviews can be saved without a recording or transcript.
export function isDiscoveryComplete(record: InterviewRecord): boolean {
  return Boolean(record?.selectedQuote?.trim() && (record.behavior?.trim() || record.context?.trim()));
}

export function completedInterviews(step: StepState): InterviewRecord[] {
  return interviewRecords(step).filter(isDiscoveryComplete);
}

// Older versions saved pages for unfinished participants as well. Keep edits
// made directly in the card editor when removing those extra pages.
export function savedDiscoveryPages(html: string | null, step: StepState, completed: InterviewRecord[]): string | null {
  if (!html || !completed.length) return null;
  const template = document.createElement('template');
  template.innerHTML = html;
  const pages = Array.from(template.content.querySelectorAll('article'));
  let retained = pages;
  if (pages.length !== completed.length) {
    const original = interviewRecords(step).filter(r =>
      r && (r.selectedQuote || r.context || r.photoDataUrl || r.transcript || r.interviewee)
    );
    if (pages.length !== original.length) return null;
    retained = pages.filter((_, i) => isDiscoveryComplete(original[i]));
  }
  for (const [i, page] of retained.entries()) {
    if (page.dataset.interviewId && page.dataset.interviewId !== completed[i].id) return null;
    const quote = page.querySelector('.quote [role=textbox]');
    if (quote && !quote.textContent?.trim()) return null;
  }
  if (retained.length === pages.length) return html;
  return retained.map((page, i) => {
    const number = i + 1;
    page.id = i ? `card3-${number}` : 'card3';
    if (!i) {
      page.style.removeProperty('margin-top');
      page.style.removeProperty('page-break-before');
      page.style.removeProperty('break-before');
    }
    const title = page.querySelector('header h1');
    if (title) {
      title.textContent = t('人物发现卡', 'Participant Discovery Card') +
        (retained.length > 1 ? ` #${number} · ${completed[i].interviewee}` : '');
    }
    return page.outerHTML;
  }).join('\n');
}
