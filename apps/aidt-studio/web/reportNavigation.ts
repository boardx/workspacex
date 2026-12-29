import { t } from './i18n';

const chapterKey = (id: string) => 'aidt.report.chapter.' + id;
const narrativeHeading = '.rep-narrative h2';

export function previewChapters(doc: Document, menu: HTMLSelectElement, id?: string) {
  const sections = Array.from(doc.querySelectorAll<HTMLElement>('.rep-doc > section, ' + narrativeHeading));
  menu.replaceChildren();
  const cards = document.createElement('optgroup');
  cards.label = t('工作坊成果卡', 'Workshop cards');
  const narrative = document.createElement('optgroup');
  narrative.label = t('报告正文', 'Report text');
  const appendix = document.createElement('optgroup');
  appendix.label = t('附录', 'Appendix');
  let afterReport = false;
  for (const [index, section] of sections.entries()) {
    const heading = section.matches(narrativeHeading);
    const header = heading ? section : section.querySelector('.rep-sec-head h2');
    const number = header?.querySelector('.rep-sec-num')?.textContent;
    const title = header?.textContent?.trim();
    const label = number && title ? number + ' · ' + title.slice(number.length).trim() : title || t('封面', 'Cover');
    const intro = section.querySelector('.rep-narrative');
    if (intro) {
      afterReport = true;
      if (id) {
        try { sessionStorage.setItem(chapterKey(id) + '.offset', String(index)); } catch { /* Optional. */ }
      }
    }
    const target = intro || heading ? narrative : afterReport ? appendix : cards;
    if (!target.parentElement) menu.append(target);
    target.append(new Option(label, String(index)));
  }
  return sections;
}

export function bindTextNavigation(editor: HTMLTextAreaElement, id: string) {
  const toolbar = document.createElement('div');
  toolbar.className = 'report-preview-tools';
  const select = document.createElement('select');
  select.id = 'rep-text-chapter';
  select.setAttribute('aria-label', t('正文目录', 'Text chapters'));
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = t('查找正文', 'Find in report');
  search.setAttribute('aria-label', search.placeholder);
  const find = document.createElement('button');
  find.type = 'button';
  find.textContent = t('下一处', 'Find next');
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  toolbar.append(select, search, find, status);
  editor.before(toolbar);
  let matches: RegExpMatchArray[] = [];
  const update = () => {
    const last = select.selectedIndex;
    matches = [...editor.value.matchAll(/^##\s+(.+)$/gm)];
    select.replaceChildren(new Option(t('正文开头', 'Start of text'), '0'));
    for (const match of matches) select.add(new Option(match[1], String(match.index)));
    if (last >= 0 && last < select.options.length) select.selectedIndex = last;
  };
  const jump = (start: number, end = start) => {
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(start, end);
    // Measure wrapped lines without modifying the actual edited text or its undo stack.
    const probe = editor.cloneNode(false) as HTMLTextAreaElement;
    probe.style.cssText = `position:absolute;visibility:hidden;height:1px;min-height:0;width:${editor.clientWidth}px;`;
    probe.value = editor.value.slice(0, start);
    editor.after(probe);
    editor.scrollTop = Math.max(0, probe.scrollHeight - 48);
    probe.remove();
  };
  update();
  editor.addEventListener('input', update);
  select.onchange = () => {
    jump(Number(select.value));
    try { sessionStorage.setItem(chapterKey(id), String(Number(sessionStorage.getItem(chapterKey(id) + '.offset')) + select.selectedIndex)); } catch { /* Optional. */ }
  };
  find.onclick = () => {
    const query = search.value;
    if (!query) { search.focus(); return; }
    const start = editor.value.indexOf(query, editor.selectionEnd);
    const hit = start === -1 ? editor.value.indexOf(query) : start;
    status.textContent = hit < 0 ? t('未找到', 'No matches') : '';
    if (hit >= 0) jump(hit, hit + query.length);
  };
  search.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); find.click(); }
  };
  try {
    const index = Number(sessionStorage.getItem(chapterKey(id)));
    const offset = Number(sessionStorage.getItem(chapterKey(id) + '.offset'));
    const section = index - offset;
    if (section > 0 && section < select.options.length) {
      select.selectedIndex = section;
      jump(Number(select.value));
    }
  } catch { /* Optional. */ }
}
