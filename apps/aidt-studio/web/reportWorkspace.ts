import { t } from './i18n';
import { showConfirmDialog } from './ui';
import type { Workshop } from './types';
import './reportWorkspace.css';

export function reportFactPrompt(id: string, members?: string) {
  if (id === '2.1') return members?.trim()
    ? t(`已同步小组成员 ${members}，请补充各自分工…`, `Group members: ${members}. Add each person's role…`)
    : t('写下组员姓名和各自负责的任务…', 'List members and their responsibilities…');
  if (id === '4.6') return t('在哪里试用过原型？完成了哪些工作？', 'Where was the prototype piloted? What was completed?');
  return t('记录观察到的变化、样本数和证据来源…', 'Describe observed changes, sample size and sources…');
}

/** A fact must be acknowledged before the form advances or generation starts. */
export function bindReportFact(app: HTMLElement, id: string, source: Workshop, options: {
  request(value: string): Promise<Workshop>;
  current(): Workshop | null;
  accept(updated: Workshop): void;
  error(error: unknown): void;
  refresh(): void;
}) {
  const input = app.querySelector<HTMLTextAreaElement>('#fact-input')!;
  const hint = app.querySelector<HTMLElement>('#fact-hint')!;
  const controls = app.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>(
    '#fact-card button:enabled, #fact-input:enabled, #btn-gen-fast:enabled, #btn-gen-ai:enabled'
  );
  const resetHint = () => {
    input.removeAttribute('aria-invalid');
    hint.textContent = '';
  };
  input.addEventListener('input', resetHint);
  let pending = false;
  const save = async (value: string, refresh: boolean) => {
    if (pending || options.current() !== source || !input.isConnected) return false;
    if (!value) {
      input.setAttribute('aria-invalid', 'true');
      hint.textContent = t('请填写本项资料，或选择「标为待补」。', 'Enter a detail or choose Mark TBD.');
      input.focus();
      return false;
    }
    pending = true;
    controls.forEach(el => { el.disabled = true; });
    resetHint();
    hint.textContent = t('正在保存资料…', 'Saving detail…');
    try {
      const updated = await options.request(value);
      if (!input.isConnected || options.current() !== source) return false;
      if (updated.id !== source.id || updated.report?.facts?.[id] !== value) {
        throw new Error(t('未收到本项资料，请核对后重试。', 'This detail was not saved. Check and retry.'));
      }
      input.value = '';
      options.accept(updated);
    } catch (error) {
      if (input.isConnected && options.current() === source) options.error(error);
      return false;
    } finally {
      pending = false;
      controls.forEach(el => { el.disabled = false; });
      resetHint();
    }
    if (refresh) options.refresh();
    return true;
  };
  app.querySelector('#btn-save-fact')!.addEventListener('click', () => void save(input.value.trim(), true));
  app.querySelector('#btn-skip-fact')!.addEventListener('click', () => void save(t('待补', 'TBD'), true));
  return () => input.value.trim() ? save(input.value.trim(), false) : !pending;
}

export function bindReportEditor(body: HTMLElement, editor: HTMLTextAreaElement, original: string, save: () => void) {
  const saveButton = body.querySelector<HTMLButtonElement>('#rep-save')!;
  const revert = body.querySelector<HTMLButtonElement>('#rep-revert')!;
  const status = body.querySelector<HTMLElement>('#rep-pdf-status')!;
  editor.setAttribute('aria-label', t('项目报告正文 Markdown', 'Report Markdown'));
  editor.setAttribute('aria-describedby', status.id);
  saveButton.setAttribute('aria-keyshortcuts', 'Control+S Meta+S');
  saveButton.title = t('保存修改（Ctrl / ⌘ + S）', 'Save changes (Ctrl / ⌘ + S)');
  function sync() {
    const empty = !editor.value.trim();
    const changed = original !== editor.value;
    editor.setAttribute('aria-invalid', String(empty));
    saveButton.disabled = !changed || empty;
    revert.disabled = !changed;
    body.querySelectorAll<HTMLButtonElement>('#rep-md, #rep-pdf, #rep-toggle').forEach(btn => { btn.disabled = empty; });
    if (empty) {
      body.querySelector<HTMLButtonElement>('#rep-confirm')!.disabled = true;
      status.textContent = t('正文不能为空。请输入内容或撤销修改后再导出。', 'Enter report text or revert your changes before exporting.');
    }
  }
  saveButton.onclick = save;
  editor.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    saveButton.click();
  });
  revert.onclick = async () => {
    if (!await showConfirmDialog(t('撤销未保存的修改？', 'Discard unsaved changes?'),
        t('正文将恢复到上次保存的内容。', 'Restore the last saved text.'), t('撤销修改', 'Discard changes'), true)) return;
    if (!editor.isConnected || editor.disabled) return;
    editor.value = original;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.focus();
  };
  editor.addEventListener('input', sync);
  sync();
}

export function mountReportPreview(body: HTMLElement, workshopId: string, frame: HTMLIFrameElement) {
  const toolbar = document.createElement('div');
  toolbar.className = 'report-preview-tools';
  const chapter = document.createElement('select');
  chapter.id = 'rep-chapter';
  chapter.setAttribute('aria-label', t('跳转到报告章节', 'Jump to report section'));
  const zoom = document.createElement('button');
  zoom.id = 'rep-zoom';
  zoom.type = 'button';
  const key = 'aidt.report.chapter.' + workshopId;
  let fullSize = false;
  const fit = () => {
    const doc = frame.contentDocument;
    if (!doc?.documentElement) return;
    const scale = fullSize ? 1 : Math.min(1, Math.max(0.35, (frame.clientWidth - 18) / 820));
    doc.documentElement.style.zoom = String(scale);
    zoom.textContent = fullSize ? t('适合宽度', 'Fit width') : t('原大 100%', 'Actual size 100%');
  };
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    const sections = Array.from(doc.querySelectorAll<HTMLElement>('.rep-doc > section'));
    if (!sections.length) return;
    chapter.replaceChildren();
    for (const [index, section] of sections.entries()) {
      const header = section.querySelector('.rep-sec-head h2');
      const number = header?.querySelector('.rep-sec-num')?.textContent;
      const title = header?.textContent?.trim();
      const label = number && title ? number + ' · ' + title.slice(number.length).trim() : title || t('封面', 'Cover');
      chapter.add(new Option(label, String(index)));
    }
    const jump = () => {
      const section = sections[chapter.selectedIndex];
      if (section) doc.defaultView?.scrollTo(0, section.getBoundingClientRect().top + doc.defaultView.scrollY);
    };
    chapter.onchange = () => {
      jump();
      try { sessionStorage.setItem(key, chapter.value); } catch { /* Storage is optional in embedded views. */ }
    };
    zoom.onclick = () => { fullSize = !fullSize; fit(); jump(); };
    toolbar.hidden = false;
    fit();
    try {
      const saved = sessionStorage.getItem(key);
      if (saved && /^\d+$/.test(saved) && sections[Number(saved)]) chapter.selectedIndex = Number(saved);
    } catch { /* Start at the cover without storage. */ }
    jump();
  });
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      if (!frame.isConnected) observer.disconnect();
      else fit();
    });
    observer.observe(frame);
  }
  toolbar.hidden = true;
  toolbar.append(chapter, zoom);
  body.append(toolbar, frame);
}
