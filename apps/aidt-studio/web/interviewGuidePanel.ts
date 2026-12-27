import { interviewRecords } from './discoveryCards';
import { t } from './i18n';
import { editedGuideCard, numberQuestions } from './templates';
import type { Workshop } from './types';

export const guideDraftKey = (id: string) => `step1-guide-${id}`;

// Both chat and the regenerate button leave the participant workspace.
// Don't hide an in-flight transcript or the current discovery-card draft.
export function guideChangeWarning(
  ws: Workshop, capturing: boolean, pending: ReadonlyMap<string, unknown>, drafts: Record<string, string>
) {
  const step = ws.steps[1];
  if (!step.ready || step.confirmed) return;
  if (capturing) return t('请先结束录音并等待转写或上传完成。', 'Finish recording and wait for transcription or upload to complete.');
  const records = interviewRecords(step);
  const record = records.find(item => item.id === step.activeInterviewId) ?? records[0];
  if (pending.has(`s2-transcript-${ws.id}-${record.id}`)) {
    return t('请先确认访谈记录已保存，再重新生成问题。', 'Wait for the transcript to save before regenerating questions.');
  }
  const quote = drafts[`s2-quote-${record.id}`];
  const observation = drafts[`s2-obs-${record.id}`];
  if ((quote !== undefined && quote !== record.selectedQuote) ||
      (observation !== undefined && observation !== (record.behavior?.trim() || record.context || ''))) {
    return t('请先保存发现卡中的引言和观察。', 'Save the quote and observation in the discovery card first.');
  }
}

export function reviewInterviewGuide(ws: Workshop, busy: boolean, confirm: () => void, replace: () => void) {
  const step = ws.steps[1];
  const version = Number(step.guideVersion) || 1;
  const edited = editedGuideCard(ws);
  const box = document.createElement('div');
  box.className = 'card-box';
  const heading = document.createElement('strong');
  heading.textContent = t(`第 1 步 · 核对并确认访谈提纲（V${version}）`, `Step 1 · Review & Confirm Interview Guide (V${version})`);
  const hint = document.createElement('p');
  hint.style.cssText = 'margin:4px 0 8px;font-size:12.5px;color:var(--muted)';
  hint.textContent = edited
    ? t('右侧保留了手动编辑的提纲。你可以继续使用手改稿，或用下方新问题替换它。', 'The right panel keeps your edits. Keep that guide or replace it with the questions below.')
    : step.interviews?.length
      ? t('确认新提纲后继续访谈。已有受访者、访谈记录和发现卡会保留。', 'Confirm to resume interviewing. Your participants, transcripts and discovery cards are preserved.')
      : t('请核对这些问题，确认提纲后即可开始访谈。', 'Review the questions and confirm the guide to start interviewing.');
  box.append(heading, hint);
  for (const key of ['主要问题', '扩展问题'] as const) {
    const row = document.createElement('p');
    row.style.whiteSpace = 'pre-line';
    const label = document.createElement('strong');
    label.textContent = t(key, key === '主要问题' ? 'Core Questions' : 'Follow-up Questions');
    row.append(label, '\n' + numberQuestions(step.guideDraft![key]));
    box.append(row);
  }
  const next = document.createElement('button');
  next.type = 'button';
  next.dataset.confirmGuide = '1';
  next.className = 'primary';
  next.disabled = busy;
  next.textContent = edited
    ? t('保留右侧手改稿，继续访谈', 'Keep edited guide and continue')
    : t('✓ 确认访谈提纲（2-1），开始采访用户 →', '✓ Confirm Interview Guide (2-1) & Start Interviews →');
  next.onclick = confirm;
  box.append(next);
  if (edited) {
    const useNew = document.createElement('button');
    useNew.type = 'button';
    useNew.dataset.replaceGuide = '1';
    useNew.className = 'ghost';
    useNew.disabled = busy;
    useNew.textContent = t('用新问题替换右侧手改稿', 'Replace edited guide with new questions');
    useNew.onclick = replace;
    box.append(useNew);
  }
  return box;
}
