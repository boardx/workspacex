import type { InterviewRecord, StepState } from './types';
import { t } from './i18n';
import { legacyInterviewEvidence } from './legacyInterview';
import { showConfirmDialog } from './ui';

// Older workshops kept a single interview in step fields. With multiple
// participants those fields are only a mirror and may belong to someone else.
export function interviewRecords(step: StepState): InterviewRecord[] {
  if (step.interviews?.length) return step.interviews;
  return [{
    id: step.activeInterviewId || 'int-1',
    index: 1,
    interviewee: step.fields['访谈对象'] || t('受访者 1', 'Participant 1'),
    ...legacyInterviewEvidence(step),
  }];
}

// Offline interviews can be saved without a recording or transcript.
export function isDiscoveryComplete(record: InterviewRecord): boolean {
  return Boolean(record?.selectedQuote?.trim() && (record.behavior?.trim() || record.context?.trim()));
}

export function completedInterviews(step: StepState): InterviewRecord[] {
  return interviewRecords(step).filter(isDiscoveryComplete);
}

export function hasDiscoveryDraft(record: InterviewRecord, drafts: Record<string, string>) {
  const quote = drafts[`s2-quote-${record.id}`];
  const observation = drafts[`s2-obs-${record.id}`];
  const previous = record.behavior?.trim() || record.context || '';
  return (quote !== undefined && quote.trim() !== (record.selectedQuote || '').trim()) ||
    (observation !== undefined && observation.trim() !== previous.trim());
}

export async function confirmQuoteReplacement(quote: HTMLTextAreaElement | null) {
  if (!quote) return false;
  const before = quote.value;
  const replace = await showConfirmDialog(
    t('替换引言', 'Replace quote'), t('替换已有的用户引言？', 'Replace the existing quote?'),
    t('替换', 'Replace'), true
  );
  // Changing participants replaces this editor. A recording may also have updated the same field.
  return replace && quote.isConnected && !quote.disabled && quote.value === before && quote.getAttribute('aria-busy') !== 'true';
}

export function discoveryDraftNotice(
  row: HTMLElement, fields: HTMLTextAreaElement[], dirty: () => boolean, undo: () => void
) {
  const notice = document.createElement('span');
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'font-size:12px;color:var(--muted)';
  const reset = document.createElement('button');
  reset.id = 'btn-s2-discard-edits';
  reset.type = 'button';
  reset.className = 'ghost';
  reset.disabled = fields.some(field => field.disabled);
  reset.textContent = t('撤销本卡修改', 'Discard edits');
  reset.onclick = async () => {
    const before = fields.map(field => field.value);
    const discard = await showConfirmDialog(
      t('撤销本卡修改', 'Discard edits'),
      t('撤销尚未保存的引言和观察？', 'Discard the unsaved quote and observation?'),
      t('撤销', 'Discard'), true
    );
    if (discard && reset.isConnected && fields.every((field, i) =>
      field.value === before[i] && field.getAttribute('aria-busy') !== 'true')) undo();
  };
  const ready = row.querySelector('span');
  const refresh = () => {
    const unsaved = dirty();
    if (ready) ready.hidden = unsaved;
    reset.hidden = !unsaved;
    notice.textContent = unsaved ? t('引言或观察尚未保存', 'Unsaved quote or observation') : '';
  };
  for (const field of fields) field.addEventListener('input', refresh);
  row.append(notice, reset);
  refresh();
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
  // Remove only the known legacy sample. Keep uploaded photos and edited fields intact.
  let removedSample = false;
  for (const page of retained) {
    for (const img of page.querySelectorAll('.photo img[src$="/assets/samples/discovery.jpg"]')) {
      if (img.nextElementSibling?.matches('small')) img.nextElementSibling.remove();
      img.replaceWith(t('未上传现场照片', 'No field photo uploaded'));
      removedSample = true;
    }
  }
  if (retained.length === pages.length) return removedSample ? retained.map(page => page.outerHTML).join('\n') : html;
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
      title.textContent = t('用户发现卡', 'Participant Discovery Card') +
        (retained.length > 1 ? ` #${number} · ${completed[i].interviewee}` : '');
    }
    return page.outerHTML;
  }).join('\n');
}

export function revealDiscoveryCard(app: HTMLElement, interviewId: string) {
  const preview = app.querySelector<HTMLElement>('[data-artifact="2"]');
  if (!preview) return;
  const frame = preview.querySelector('iframe');
  const panel = preview.closest<HTMLElement>('.artifact-panel');
  preview.scrollIntoView?.({ block: 'start' });
  if (!panel || !frame) return;
  function position() {
    if (!frame?.isConnected || !panel) return;
    const pages = Array.from(frame.contentDocument?.querySelectorAll<HTMLElement>('article') ?? []);
    const page = pages.find(el => el.dataset.interviewId === interviewId);
    if (!page || page === pages[0]) return;
    const scale = frame.getBoundingClientRect().width / (frame.offsetWidth || 1);
    panel.scrollTop += frame.getBoundingClientRect().top - panel.getBoundingClientRect().top +
      page.getBoundingClientRect().top * scale;
  }
  if (frame.contentDocument?.querySelector('article')) position();
  else frame.addEventListener('load', position, { once: true });
}
