import { t } from './i18n';

/** Select matches in the preview only, leaving the printable document unchanged. */
export function addReportSearch(toolbar: HTMLElement, reader: HTMLElement, frame: HTMLIFrameElement) {
  const find = document.createElement('button');
  find.type = 'button';
  find.id = 'rep-find';
  find.textContent = t('查找', 'Find');
  find.setAttribute('aria-expanded', 'false');
  toolbar.append(find);
  const form = document.createElement('form');
  form.className = 'report-search';
  form.hidden = true;
  const input = document.createElement('input');
  input.id = 'rep-search';
  input.type = 'search';
  input.placeholder = t('查找报告内容', 'Find in report');
  input.setAttribute('aria-label', input.placeholder);
  const status = document.createElement('small');
  status.id = 'rep-search-status';
  status.setAttribute('role', 'status');
  let hits: Range[] = [];
  let index = -1;
  const reset = () => {
    hits = [];
    index = -1;
    status.textContent = '';
    frame.contentDocument?.getSelection()?.removeAllRanges();
  };
  const search = (direction: number) => {
    const doc = frame.contentDocument;
    const root = doc?.querySelector('.rep-doc');
    const query = input.value.trim().toLowerCase();
    if (!query || !doc || !root) return;
    if (!hits.length) {
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.nodeValue || '').toLowerCase();
        for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
          if (at + query.length > (node.nodeValue?.length || 0)) break;
          const range = doc.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + query.length);
          hits.push(range);
        }
      }
    }
    if (!hits.length) {
      status.textContent = t('没有匹配项', 'No results');
      return;
    }
    index = index < 0 && direction < 0 ? hits.length - 1 : (index + direction + hits.length) % hits.length;
    const range = hits[index];
    const selection = doc.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    doc.defaultView?.scrollBy(0, range.getBoundingClientRect().top - frame.clientHeight / 3);
    status.textContent = `${index + 1} / ${hits.length}`;
  };
  const toggle = () => {
    form.hidden = !form.hidden;
    find.setAttribute('aria-expanded', String(!form.hidden));
    if (form.hidden) { reset(); find.focus(); }
    else { input.focus(); input.select(); }
  };
  find.onclick = toggle;
  input.oninput = reset;
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      search(event.shiftKey ? -1 : 1);
    }
  };
  form.onsubmit = event => { event.preventDefault(); search(1); };
  form.append(input, status);
  for (const [label, direction] of [[t('上一个', 'Previous'), -1], [t('下一个', 'Next'), 1]] as const) {
    const button = document.createElement('button');
    button.textContent = label;
    button.type = 'button';
    button.onclick = () => search(direction);
    form.append(button);
  }
  reader.append(form);
  return () => {
    if (form.hidden) return false;
    toggle();
    return true;
  };
}
