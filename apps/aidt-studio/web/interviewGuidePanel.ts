import { hasDiscoveryDraft, interviewRecords } from './discoveryCards';
import { t, tField } from './i18n';
import { editedGuideCard, numberQuestions } from './templates';
import type { Workshop } from './types';

export const guideDraftKey = (id: string) => `step1-guide-${id}`;
export const transcriptDraftKey = (workshopId: string, interviewId: string) =>
  's2-transcript-' + JSON.stringify([workshopId, interviewId]);

export function interviewGuideStarter(ws: Workshop, busy: boolean) {
  const topic = ws.steps[0];
  const user = ws.steps[1].fields['访谈对象'] || topic.fields['目标用户'];
  const goal = ws.steps[1].fields['想了解什么'] || topic.chosen || topic.fields['本轮命题'] ||
    [topic.fields['具体场景'], topic.fields['遇到的问题']].filter(Boolean).join(t('，', ', '));
  const box = document.createElement('div');
  box.className = 'card-box';
  const title = document.createElement('strong');
  title.textContent = t('2-1 · 制定访谈提纲', '2-1 · Draft the interview guide');
  const hint = document.createElement('p');
  hint.textContent = t('填好访谈对象和目标后发送，或先用上方的 5 分钟计时器讨论。', 'Send the participant and goal below, or use the 5-minute discussion timer first.');
  const sample = document.createElement('p');
  sample.style.cssText = 'white-space:pre-line;overflow-wrap:anywhere';
  sample.textContent = `${tField('访谈对象')}: ${user || ''}\n${tField('想了解什么')}: ${goal || ''}`;
  const fill = document.createElement('button');
  fill.type = 'button';
  fill.id = 'btn-s2-fill-context';
  fill.className = 'ghost';
  fill.disabled = busy;
  fill.textContent = t('填入下方输入框并修改', 'Edit in the message box');
  fill.onclick = () => {
    const input = document.querySelector<HTMLTextAreaElement>('#chat-input[data-step="1"]');
    if (!input || input.disabled) return;
    if (!input.value.trim()) {
      input.value = sample.textContent!;
      input.dispatchEvent(new Event('input'));
    } else {
      hint.textContent = t('输入框中已有草稿，请继续编辑或清空后再填入。', 'Your draft is safe. Continue editing or clear it to insert the example.');
    }
    input.focus();
  };
  box.append(title, hint, sample, fill);
  return box;
}

// Both chat and the regenerate button leave the participant workspace.
// Don't hide an in-flight transcript or the current discovery-card draft.
export function guideChangeWarning(
  ws: Workshop, capturing: boolean, pending: ReadonlyMap<string, unknown>, drafts: Record<string, string>
) {
  const step = ws.steps[1];
  if (!step.ready || step.confirmed) return;
  if (capturing) return t('请先结束录音并等待转写或上传完成。', 'Finish recording and wait for transcription or upload to complete.');
  const records = interviewRecords(step);
  if (records.some(record => pending.has(transcriptDraftKey(ws.id, record.id)))) {
    return t('请等待访谈记录保存。如保存失败，请点击「重试保存」。', 'Wait for the transcript to save. If it failed, choose Retry save.');
  }
  const i = records.findIndex(record => hasDiscoveryDraft(record, drafts));
  if (i >= 0) {
    const person = records[i].interviewee;
    return t(`请先保存或撤销第 ${i + 1} 位受访者「${person}」的发现卡修改。`,
      `Save or discard edits to participant #${i + 1} “${person}” first.`);
  }
}

export function reviewInterviewGuide(ws: Workshop, busy: boolean, confirm: () => void, replace: () => void) {
  const step = ws.steps[1];
  const version = Number(step.guideVersion) || 1;
  const edited = editedGuideCard(ws);
  const box = document.createElement('div');
  box.className = 'card-box';
  const heading = document.createElement('strong');
  heading.textContent = t(`2-1 · 核对并确认访谈提纲（V${version}）`, `2-1 · Review & Confirm Interview Guide (V${version})`);
  const hint = document.createElement('p');
  hint.style.cssText = 'margin:4px 0 8px;font-size:12.5px;color:var(--muted)';
  hint.textContent = edited
    ? t('右侧保留了手动编辑的提纲。你可以继续使用手改稿，或用下方新问题替换它。', 'The right panel keeps your edits. Keep that guide or replace it with the questions below.')
    : step.interviews?.length
      ? t('确认新提纲后继续访谈。已有受访者、访谈记录和发现卡会保留。', 'Confirm to resume interviewing. Your participants, transcripts and discovery cards are preserved.')
      : t('请核对这些问题，确认提纲后即可开始访谈。', 'Review the questions and confirm the guide to start interviewing.');
  box.append(heading, hint);
  const questions = document.createElement('div');
  for (const key of ['主要问题', '扩展问题'] as const) {
    const row = document.createElement('p');
    row.style.whiteSpace = 'pre-line';
    const label = document.createElement('strong');
    label.textContent = t(key, key === '主要问题' ? 'Core Questions' : 'Follow-up Questions');
    row.append(label, '\n' + numberQuestions(step.guideDraft![key]));
    questions.append(row);
  }
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'ghost';
  copy.id = 'btn-s2-copy-guide';
  copy.textContent = t('复制以上问题', 'Copy questions above');
  const status = document.createElement('small');
  status.setAttribute('role', 'status');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(Array.from(questions.children, row => row.textContent).join('\n\n'));
      status.textContent = t('已复制', 'Copied');
    } catch {
      window.getSelection()?.selectAllChildren(questions);
      status.textContent = t('无法访问剪贴板，请手动复制以上问题。', 'Clipboard unavailable. Copy the questions manually.');
    }
  };
  box.append(questions);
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
  copy.style.marginInline = '8px';
  box.append(copy, status);
  return box;
}
