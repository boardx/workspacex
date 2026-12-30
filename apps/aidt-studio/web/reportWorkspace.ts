import { t } from './i18n';
import { showConfirmDialog } from './ui';
import { addReportSearch } from './reportSearch';
import type { Workshop } from './types';
import './reportWorkspace.css';
import { previewChapters } from './reportNavigation';

export const REPORT_SUPPLEMENTS: Array<[string, string, string]> = [
  ['2.1', '团队成员与分工', 'Team Members & Roles'],
  ['4.6', '实施或试点进展', 'Implementation / Pilot Progress'],
  ['5.2', '成效与证据', 'Outcomes & Evidence'],
];

export function reportFactPrompt(id: string, members?: string) {
  if (id === '2.1') return members?.trim()
    ? t(`已同步小组成员 ${members}，请补充各自分工…`, `Group members: ${members}. Add each person's role…`)
    : t('写下组员姓名和各自负责的任务…', 'List members and their responsibilities…');
  if (id === '4.6') return t('在哪里试用过原型？完成了哪些工作？', 'Where was the prototype piloted? What was completed?');
  return t('记录观察到的变化、样本数和证据来源…', 'Describe observed changes, sample size and sources…');
}

type FactOptions = {
  request(value: string, id: string): Promise<Workshop>;
  current(): Workshop | null;
  accept(updated: Workshop): void;
  error(error: unknown): void;
  refresh(): void;
};

// The facilitator menu redraws the page without replacing the active workshop.
const corrections = new WeakMap<Workshop, { key: string; value: string }>();

function addFactReview(app: HTMLElement, source: Workshop, write: (id: string, value: string) => Promise<boolean>) {
  const facts = source.report.facts ?? {};
  const saved = REPORT_SUPPLEMENTS.filter(([key]) => key in facts);
  if (!saved.length) return;
  const review = document.createElement('details');
  review.id = 'report-facts';
  const summary = document.createElement('summary');
  const isPending = (key: string) => ['待补', 'TBD'].includes(facts[key]?.trim());
  const pending = saved.filter(([key]) => isPending(key)).length;
  summary.textContent = t(`核对资料 · 已填 ${saved.length - pending} 项，待补 ${pending} 项`, `Review · ${saved.length - pending} filled, ${pending} pending`);
  const filter = document.createElement('button');
  filter.type = 'button';
  filter.textContent = t('仅显示待补', 'Show pending only');
  filter.setAttribute('aria-pressed', 'false');
  filter.onclick = () => {
    const active = filter.getAttribute('aria-pressed') !== 'true';
    filter.setAttribute('aria-pressed', String(active));
    filter.textContent = active ? t('显示全部', 'Show all') : t('仅显示待补', 'Show pending only');
    review.querySelectorAll<HTMLElement>('[data-complete]').forEach(el => { el.hidden = active; });
  };
  review.append(summary);
  if (pending) review.append(filter);
  let resume: HTMLButtonElement | undefined;
  for (const [key, zh, en] of saved) {
    const label = t(zh, en);
    const row = document.createElement('div');
    if (!isPending(key)) row.dataset.complete = 'true';
    const heading = document.createElement('strong');
    heading.textContent = label;
    const text = document.createElement('p');
    text.textContent = facts[key];
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'ghost';
    edit.dataset.factEdit = key;
    if (corrections.get(source)?.key === key) resume = edit;
    edit.textContent = t('修改', 'Edit');
    edit.setAttribute('aria-label', t(`修改${label}`, `Edit ${label}`));
    row.append(heading, edit, text);
    review.append(row);
    edit.onclick = () => {
      const controls = app.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>(
        '#report-facts button:enabled, #fact-card button:enabled, #fact-input:enabled, #btn-gen-fast:enabled, #btn-gen-ai:enabled'
      );
      controls.forEach(el => { el.disabled = true; });
      const field = document.createElement('textarea');
      field.id = 'fact-correction';
      field.setAttribute('aria-label', label);
      const draft = corrections.get(source);
      field.value = draft?.key === key ? draft.value : facts[key];
      const save = document.createElement('button');
      save.id = 'save-correction';
      save.type = 'button';
      save.className = 'primary';
      save.textContent = t('保存修改', 'Save changes');
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = t('取消', 'Cancel');
      cancel.onclick = () => {
        corrections.delete(source);
        row.replaceChildren(heading, edit, text);
        controls.forEach(el => { el.disabled = false; });
        review.ontoggle = null;
        edit.focus();
      };
      save.disabled = !field.value.trim();
      field.oninput = () => {
        corrections.set(source, { key, value: field.value });
        save.disabled = !field.value.trim();
      };
      save.onclick = async () => {
        const value = field.value.trim();
        if (!value) return;
        field.disabled = cancel.disabled = save.disabled = true;
        if (!await write(key, value)) field.disabled = cancel.disabled = save.disabled = false;
      };
      review.ontoggle = () => { review.open = true; };
      row.replaceChildren(heading, field, save, cancel);
      field.focus();
    };
  }
  const target = app.querySelector('#fact-card') ?? app.querySelector('#btn-gen-fast')?.closest('.card-box');
  target?.before(review);
  if (resume && target) {
    review.open = true;
    resume.click();
  }
}

/** A fact must be acknowledged before the form advances or generation starts. */
export function bindReportFact(app: HTMLElement, id: string | undefined, source: Workshop, options: FactOptions) {
  const write = async (key: string, value: string, clear?: () => void) => {
    if (options.current() !== source) return false;
    const card = app.querySelector('#fact-card, #report-facts');
    try {
      const updated = await options.request(value, key);
      if (!card?.isConnected || options.current() !== source) return false;
      if (updated.id !== source.id || updated.report?.facts?.[key] !== value) {
        throw new Error(t('未收到本项资料，请核对后重试。', 'This detail was not saved. Check and retry.'));
      }
      clear?.();
      options.accept(updated);
      return true;
    } catch (error) {
      if (card?.isConnected && options.current() === source) options.error(error);
      return false;
    }
  };
  addFactReview(app, source, async (key, value) => {
    if (!await write(key, value)) return false;
    corrections.delete(source);
    options.refresh();
    return true;
  });
  if (!id) return () => !app.querySelector('#fact-correction');
  const input = app.querySelector<HTMLTextAreaElement>('#fact-input')!;
  const hint = app.querySelector<HTMLElement>('#fact-hint')!;
  const resetHint = () => {
    input.removeAttribute('aria-invalid');
    hint.textContent = '';
  };
  input.addEventListener('input', resetHint);
  if (id === '5.2') {
    const prompts = document.createElement('div');
    prompts.className = 'evidence-prompts';
    for (const [label, value] of [
      [t('尚未试点', 'No pilot yet'), t('尚未试点，暂无真实成效数据。', 'No pilot yet. Outcome evidence is not available.')],
      [t('添加样本数', 'Add sample size'), t('样本数：', 'Sample size: ')],
      [t('添加来源', 'Add source'), t('证据来源：', 'Evidence source: ')],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        const at = input.value.indexOf(value);
        if (at < 0) input.value += (input.value.trim() ? '\n' : '') + value;
        const end = at < 0 ? input.value.length : at + value.length;
        input.focus();
        input.setSelectionRange(end, end);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      prompts.append(button);
    }
    input.before(prompts);
  }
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
    const controls = app.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>(
      '#report-facts button:enabled, #fact-card button:enabled, #fact-input:enabled, #btn-gen-fast:enabled, #btn-gen-ai:enabled'
    );
    controls.forEach(el => { el.disabled = true; });
    resetHint();
    hint.textContent = t('正在保存资料…', 'Saving detail…');
    try {
      if (!await write(id, value, () => { input.value = ''; })) return false;
    } finally {
      pending = false;
      controls.forEach(el => { el.disabled = false; });
      resetHint();
    }
    if (refresh) {
      options.refresh();
      app.querySelector<HTMLElement>('#fact-input, #btn-gen-fast')?.focus();
    }
    return true;
  };
  app.querySelector('#btn-save-fact')!.addEventListener('click', () => void save(input.value.trim(), true));
  app.querySelector('#btn-skip-fact')!.addEventListener('click', async () => {
    const value = input.value;
    if (value.trim() && !await showConfirmDialog(t('将这项资料标为待补？', 'Mark this detail as TBD?'),
      t('尚未保存的内容将被替换。', 'This replaces your unsaved text.'), t('标为待补', 'Mark TBD'), true)) return;
    if (input.value === value) await save(t('待补', 'TBD'), true);
  });
  return () => !input.disabled && (input.value.trim() ? save(input.value.trim(), false) : !pending);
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
    body.querySelectorAll<HTMLButtonElement>('#rep-md, #rep-package, #rep-pdf, #rep-toggle').forEach(btn => { btn.disabled = empty; });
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
  const reader = document.createElement('div');
  reader.className = 'report-reader';
  const toolbar = document.createElement('div');
  toolbar.className = 'report-preview-tools';
  reader.append(toolbar);
  const button = (id: string, label: string, aria = label) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.id = 'rep-' + id;
    control.textContent = label;
    control.title = aria;
    control.setAttribute('aria-label', aria);
    toolbar.append(control);
    return control;
  };
  const previous = button('prev-chapter', '‹', t('上一章', 'Previous chapter'));
  const chapter = document.createElement('select');
  chapter.id = 'rep-chapter';
  chapter.setAttribute('aria-label', t('跳转到报告章节', 'Jump to report section'));
  toolbar.append(chapter);
  const next = button('next-chapter', '›', t('下一章', 'Next chapter'));
  const zoom = document.createElement('button');
  zoom.id = 'rep-zoom';
  zoom.type = 'button';
  toolbar.append(zoom);
  const closeSearch = addReportSearch(toolbar, reader, frame);
  const expand = button('expand', t('展开', 'Expand'));
  expand.setAttribute('aria-pressed', 'false');
  expand.onclick = () => {
    const expanded = reader.classList.toggle('is-expanded');
    expand.setAttribute('aria-pressed', String(expanded));
    const label = expanded ? t('收起', 'Collapse') : t('展开', 'Expand');
    expand.textContent = expand.title = label;
    expand.setAttribute('aria-label', label);
    expand.focus({ preventScroll: true });
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (!closeSearch() && reader.classList.contains('is-expanded')) expand.click();
  };
  reader.addEventListener('keydown', escape);
  const key = 'aidt.report.chapter.' + workshopId;
  let fullSize = false;
  let sections: HTMLElement[] = [];
  let targetY: number | undefined;
  const scrollTo = (section: HTMLElement, fraction = 0) => {
    const win = frame.contentWindow;
    if (!win) return;
    const bounds = section.getBoundingClientRect();
    win.scrollTo(0, bounds.top + win.scrollY + fraction * bounds.height);
    targetY = win.scrollY;
  };
  const fit = () => {
    const doc = frame.contentDocument;
    if (!doc?.documentElement) return;
    const scale = fullSize ? 1 : Math.min(1, Math.max(0.35, (frame.clientWidth - 18) / 820));
    const anchor = sections[chapter.selectedIndex];
    const rect = anchor?.getBoundingClientRect();
    const changed = doc.documentElement.style.zoom !== String(scale);
    doc.documentElement.style.zoom = String(scale);
    if (changed && rect?.height) scrollTo(anchor, Math.max(0, -rect.top / rect.height));
    zoom.textContent = fullSize ? t('适合宽度', 'Fit width') : t('原大 100%', 'Actual size 100%');
  };
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    sections = previewChapters(doc, chapter, workshopId);
    if (!sections.length) return;
    doc.addEventListener('keydown', escape);
    const showChapter = (index: number, jump: boolean) => {
      if (!sections[index]) return;
      doc.querySelector('.reading-now')?.classList.remove('reading-now');
      chapter.selectedIndex = index;
      sections[index].classList.add('reading-now');
      previous.disabled = index === 0;
      next.disabled = index === sections.length - 1;
      if (jump) scrollTo(sections[index]);
      try { sessionStorage.setItem(key, chapter.value); } catch { /* Storage is optional in embedded views. */ }
    };
    chapter.onchange = () => showChapter(chapter.selectedIndex, true);
    previous.onclick = () => showChapter(chapter.selectedIndex - 1, true);
    next.onclick = () => showChapter(chapter.selectedIndex + 1, true);
    doc.addEventListener('scroll', () => {
      if (doc.defaultView?.scrollY === targetY) return;
      targetY = undefined;
      let index = 0;
      for (let i = 1; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top > 12) break;
        index = i;
      }
      if (chapter.selectedIndex !== index) showChapter(index, false);
    }, { passive: true });
    zoom.onclick = () => { fullSize = !fullSize; fit(); };
    toolbar.hidden = false;
    fit();
    try {
      const saved = sessionStorage.getItem(key);
      if (saved && /^\d+$/.test(saved) && sections[Number(saved)]) chapter.selectedIndex = Number(saved);
    } catch { /* Start at the cover without storage. */ }
    showChapter(chapter.selectedIndex, true);
  });
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      if (!frame.isConnected) observer.disconnect();
      else fit();
    });
    observer.observe(frame);
  }
  toolbar.hidden = true;
  reader.append(frame);
  body.append(reader);
}
