import { isDiscoveryComplete } from './discoveryCards';
import { t } from './i18n';
import type { InterviewRecord } from './types';
import { showConfirmDialog } from './ui';

export function transcriptSaveStatus(container: HTMLElement, status: 'pending' | 'failed' | 'saved') {
  const badge = container.querySelector<HTMLElement>('#interview-save-badge');
  const retry = container.querySelector<HTMLElement>('#btn-s2-retry-save');
  if (retry) retry.hidden = status !== 'failed';
  if (!badge) return;
  badge.style.color = status === 'failed' ? '#b91c1c' : status === 'saved' ? 'var(--ok)' : 'var(--muted)';
  badge.textContent = status === 'failed' ? t('未保存，原文已保留在输入框', 'Not saved. Your text is still in the editor.')
    : status === 'pending' ? t('正在保存…', 'Saving…') : t('✓ 已保存', '✓ Saved');
}

export function participantControls(container: HTMLElement, list: InterviewRecord[], active: InterviewRecord, actions: {
  busy: boolean;
  canDelete: boolean;
  select: (id: string) => void;
  rename: (value: string) => void;
  remove: () => void;
}) {
  const tabs = document.createElement('div');
  tabs.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px';
  const names = list.map((record, i) => record.interviewee?.trim() || t(`受访者 ${i + 1}`, `Participant ${i + 1}`));
  const labels = names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name) ? name : `${name} · #${i + 1}`);
  list.forEach((record, i) => {
    const current = record.id === active.id;
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = current ? 'accent' : 'ghost';
    tab.style.cssText = 'max-width:100%;white-space:normal;overflow-wrap:anywhere;font-size:12.5px;padding:5px 11px;border-radius:999px';
    tab.setAttribute('aria-pressed', String(current));
    tab.disabled = actions.busy;
    tab.textContent = `👤 ${labels[i]}${isDiscoveryComplete(record) ? ' ✓' : ''}`;
    if (!current) tab.onclick = () => actions.select(record.id);
    tabs.append(tab);
  });
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px dashed var(--border)';
  const label = document.createElement('label');
  label.style.cssText = 'font-size:12px;font-weight:600;color:var(--muted)';
  label.textContent = t('当前受访者称呼', 'Participant Name');
  const name = document.createElement('input');
  name.id = label.htmlFor = 's2-participant-name';
  name.type = 'text';
  name.value = active.interviewee || '';
  name.disabled = actions.busy;
  name.placeholder = t('例如：王阿姨 · 68岁独居老人 / 李同学 · 大二学生', 'e.g., Alex · 2nd-year student');
  name.style.cssText = 'flex:1;min-width:150px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:#fff';
  const save = document.createElement('button');
  save.type = 'button';
  save.disabled = actions.busy;
  save.className = 'ghost';
  save.style.cssText = 'font-size:12px;padding:5px 10px';
  save.textContent = t('保存称呼', 'Save Name');
  const commit = () => {
    if (!name.isConnected || name.disabled) return;
    const value = name.value.trim();
    if (!value) {
      name.setCustomValidity(t('请输入受访者称呼。', 'Enter a participant name.'));
      name.reportValidity();
    } else if (value !== active.interviewee?.trim()) {
      actions.rename(value);
    }
  };
  name.oninput = () => name.setCustomValidity('');
  name.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      commit();
    }
  };
  name.onchange = commit;
  save.onclick = commit;
  row.append(label, name, save);
  if (list.length > 1) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.disabled = actions.busy || !actions.canDelete;
    remove.style.cssText = 'font-size:12px;padding:5px 9px;color:#b91c1c';
    remove.textContent = t('删除本受访者', 'Delete participant');
    remove.onclick = async () => {
      const person = labels[list.indexOf(active)];
      const confirmed = await showConfirmDialog(
        t('删除本受访者', 'Delete participant'),
        t(`删除「${person}」及其访谈记录、照片和发现卡？删除后无法恢复。`,
          `Delete “${person}” and their transcript, photo and discovery card? This cannot be undone.`),
        t('删除', 'Delete'), true
      );
      if (confirmed && remove.isConnected && !remove.disabled) actions.remove();
    };
    row.append(remove);
  }
  container.append(tabs, row);
  return name;
}
