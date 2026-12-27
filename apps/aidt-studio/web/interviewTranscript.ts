import { confirmQuoteReplacement } from './discoveryCards';
import { t } from './i18n';
import { appendSpeech, type InlineTranscript } from './inlineTranscript';
import { transcriptDraftKey } from './interviewGuidePanel';
import type { InterviewRecord, Workshop } from './types';
import { showToast } from './ui';

// This frame is remounted on account changes. Only pending/failed transcripts survive lobby navigation.
const transcriptWrites = new Map<string, { text: string; timer?: number; writing?: Promise<boolean>; failed?: boolean }>();
export const pendingTranscripts: ReadonlyMap<string, unknown> = transcriptWrites;

function transcriptSaveStatus(container: HTMLElement, status: 'pending' | 'failed' | 'saved') {
  const badge = container.querySelector<HTMLElement>('#interview-save-badge');
  const retry = container.querySelector<HTMLElement>('#btn-s2-retry-save');
  if (retry) retry.hidden = status !== 'failed';
  if (!badge) return;
  badge.style.color = status === 'failed' ? '#b91c1c' : status === 'saved' ? 'var(--ok)' : 'var(--muted)';
  badge.textContent = status === 'failed' ? t('未保存，原文已保留在输入框', 'Not saved. Your text is still in the editor.')
    : status === 'pending' ? t('正在保存…', 'Saving…') : t('✓ 已保存', '✓ Saved');
}

interface TranscriptOptions {
  appEl: HTMLElement;
  recControls: HTMLElement;
  dataBox: HTMLElement;
  activeRec: InterviewRecord;
  activeId: string;
  ownerId: string;
  fieldDrafts: Record<string, string>;
  inCurrentInterview: () => boolean;
  live: () => {
    workshop: Workshop | null;
    page: number;
    busy: boolean;
    interviewRecording: boolean;
    interviewDraining: boolean;
    interviewSpeech?: { key: string; draft: InlineTranscript };
    step2AudioUploadBusy: boolean;
    step2MagicBusy: boolean;
  };
  render: () => void;
  api: <T>(url: string, options?: RequestInit) => Promise<T>;
}

export function bindInterviewTranscript({
  appEl, recControls, dataBox, activeRec, activeId, ownerId, fieldDrafts, inCurrentInterview, live, render, api,
}: TranscriptOptions) {
  const tKey = transcriptDraftKey(ownerId, activeId);
  const currentTranscript = () => fieldDrafts[tKey] ?? transcriptWrites.get(tKey)?.text ?? activeRec.transcript ?? '';
  const speech = () => {
    const current = live().interviewSpeech;
    return current?.key === tKey ? current.draft : undefined;
  };

  const saveBadge = document.createElement('span');
  saveBadge.id = 'interview-save-badge';
  saveBadge.setAttribute('role', 'status');
  saveBadge.style.cssText = 'font-size:12px;color:var(--ok);margin-left:auto';
  saveBadge.textContent = live().interviewRecording ? t('录音中', 'Recording') : activeRec.transcript ? t('✓ 已有访谈记录', '✓ Transcript ready') : t('等待录入', 'Ready');

  const retrySave = document.createElement('button');
  retrySave.type = 'button';
  retrySave.id = 'btn-s2-retry-save';
  retrySave.hidden = true;
  retrySave.className = 'ghost';
  retrySave.disabled = live().busy || live().interviewRecording || live().interviewDraining;
  retrySave.textContent = t('重试保存', 'Retry save');
  retrySave.onclick = () => {
    const { busy, interviewRecording, interviewDraining } = live();
    if (retrySave.isConnected && inCurrentInterview() && !busy && !interviewRecording && !interviewDraining) {
      void persistInterviewDraft(currentTranscript(), true);
    }
  };
  recControls.append(saveBadge, retrySave);
  // A blur, upload or step action can replace these nodes during a pending write.
  const showSave = (status: 'pending' | 'failed' | 'saved') => {
    if (inCurrentInterview() && !live().interviewRecording) transcriptSaveStatus(appEl, status);
  };
  if (transcriptWrites.has(tKey) && !live().interviewRecording) {
    transcriptSaveStatus(recControls, transcriptWrites.get(tKey)?.failed ? 'failed' : 'pending');
  }
  const transcriptTa = document.createElement('textarea');
  transcriptTa.id = 'interview-transcript';
  transcriptTa.setAttribute('aria-label', t('访谈记录', 'Interview transcript'));
  transcriptTa.dataset.owner = activeId;
  transcriptTa.rows = 4;
  transcriptTa.placeholder = t(
    '点击上方「现场实时录音」或「上传录音/文本文件」，也可以直接在此粘贴或补充访谈对话记录…',
    'Click "Record Live", upload an audio/text file, or paste/type your interview notes here…'
  );
  transcriptTa.style.cssText = 'width:100%;min-height:96px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;resize:vertical;background:#fff;font-size:13px;line-height:1.55';
  transcriptTa.value = speech()?.visible ?? currentTranscript();
  transcriptTa.disabled = live().busy;

  const persistInterviewDraft = (text: string, now = false) => {
    const clean = text.trim();
    const state = transcriptWrites.get(tKey) ?? { text };
    state.text = text;
    state.failed = false;
    showSave('pending');
    transcriptWrites.set(tKey, state);
    if (state.timer !== undefined) window.clearTimeout(state.timer);
    const send = async () => {
      try {
        const res = await api<{ workshop: Workshop }>(`/api/workshops/${ownerId}/steps/1/action`, {
          method: 'POST',
          body: JSON.stringify({ action: 'save_interview_transcript', interviewId: activeId, transcript: clean }),
        });
        const stored = res.workshop?.steps[1]?.interviews?.find(rec => rec.id === activeId);
        if (res.workshop?.id !== ownerId || stored?.transcript?.trim() !== clean) throw new Error('interview_save_failed');
        const workshop = live().workshop;
        if (workshop?.id !== ownerId) return true;
        const record = workshop.steps[1].interviews?.find(item => item.id === activeId);
        if (record) record.transcript = clean;
        if (!inCurrentInterview() || fieldDrafts[tKey]?.trim() !== clean) return true;
        if (live().page === 1 && clean && !live().interviewRecording && document.getElementById('btn-s2-unlock-discovery') &&
          !['interview-transcript', 'btn-s2-excerpt'].includes(document.activeElement?.id || '')) render();
        return true;
      } catch {
        return false;
      }
    };
    const commit = () => {
      state.timer = undefined;
      // Serialize writes so a slow earlier response cannot win over a later edit.
      const writing = (state.writing ?? Promise.resolve(true)).then(send);
      state.writing = writing;
      void writing.then((saved) => {
        if (state.writing !== writing || state.timer !== undefined) return;
        state.failed = !saved;
        if (saved) transcriptWrites.delete(tKey);
        showSave(saved ? 'saved' : 'failed');
      });
      return writing;
    };
    if (now) return commit();
    state.timer = window.setTimeout(commit, 1000);
  };

  const currentField = () => {
    const field = inCurrentInterview() ? document.querySelector<HTMLTextAreaElement>('#interview-transcript') : null;
    return field?.dataset.owner === activeId ? field : null;
  };
  const appendTranscript = (text: string, documentUpload = false) => {
    const ta = currentField();
    const prev = fieldDrafts[tKey] ?? ta?.value ?? currentTranscript();
    const merged = documentUpload ? [prev, text].filter(Boolean).join('\n') : appendSpeech(prev, text);
    fieldDrafts[tKey] = merged;
    if (ta) {
      ta.value = merged;
      ta.scrollTop = ta.scrollHeight;
    }
    return merged;
  };

  transcriptTa.addEventListener('input', () => {
    const value = speech()?.edit(transcriptTa.value) ?? transcriptTa.value;
    fieldDrafts[tKey] = value;
    persistInterviewDraft(value);
  });
  transcriptTa.addEventListener('blur', event => {
    if (event.relatedTarget === excerpt) return;
    if (transcriptTa.value.trim() && document.getElementById('btn-s2-unlock-discovery')) {
      window.setTimeout(() => {
        if (transcriptTa.isConnected && !live().busy && !live().interviewRecording && !live().step2AudioUploadBusy) render();
      }, 150);
    }
  });
  const quoteKey = `s2-quote-${activeId}`;
  const obsKey = `s2-obs-${activeId}`;
  const excerpt = document.createElement('button');
  excerpt.id = 'btn-s2-excerpt';
  excerpt.type = 'button';
  excerpt.className = 'ghost';
  excerpt.textContent = t('将选中文字填入用户引言', 'Use selected text as the quote');
  const canExcerpt = () => inCurrentInterview() && live().page === 1 && !live().busy && !live().interviewRecording && !live().interviewDraining && !live().step2MagicBusy;
  excerpt.disabled = !canExcerpt();
  excerpt.onclick = async () => {
    if (!excerpt.isConnected || !canExcerpt()) return;
    const selection = transcriptTa.value.slice(transcriptTa.selectionStart, transcriptTa.selectionEnd).trim();
    if (!selection) {
      showToast(t('请先在访谈记录中选中一段原话。', 'Select a passage in the transcript first.'), 'warn');
      return transcriptTa.focus();
    }
    const quote = appEl.querySelector<HTMLTextAreaElement>('#s2-quote-input');
    if (quote?.getAttribute('aria-busy') === 'true') return;
    const previous = fieldDrafts[quoteKey] ?? activeRec.selectedQuote;
    if (previous?.trim() && previous !== selection && !(await confirmQuoteReplacement(quote))) return;
    if (!excerpt.isConnected || !canExcerpt()) return;
    if (quote) {
      quote.value = selection;
      quote.dispatchEvent(new Event('input'));
    } else {
      fieldDrafts[quoteKey] = selection;
      render();
    }
    document.getElementById('s2-quote-input')?.focus();
  };
  dataBox.append(transcriptTa, excerpt);

  const flushBeforeSwitch = async () => {
    const pending = transcriptWrites.get(tKey);
    if (!pending) return true;
    if (pending.failed) {
      appEl.querySelector<HTMLButtonElement>('#btn-s2-retry-save')?.focus();
      return false;
    }
    const saved = await (pending.timer === undefined ? pending.writing : persistInterviewDraft(pending.text, true));
    return !!saved && !transcriptWrites.has(tKey);
  };
  return {
    tKey, quoteKey, obsKey, currentTranscript, currentField, appendTranscript,
    persistInterviewDraft, flushBeforeSwitch, saveBadge, transcriptTa,
  };
}
