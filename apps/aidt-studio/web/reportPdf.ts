import { t } from './i18n';

type Span = { top: number; bottom: number };

// Hard breaks come from the template. Prefer moving whole cards, photos and
// paragraphs; for a paragraph taller than a page we can still keep lines intact.
export function reportPages(height: number, capacity: number, breaks: number[], keep: Span[]): Span[] {
  if (!Number.isFinite(capacity) || capacity < 1) throw new RangeError('Invalid PDF page size');
  const pages: Span[] = [];
  const protectedSpans = keep.filter(s => s.bottom - s.top <= capacity);
  for (let top = 0; top < height;) {
    let bottom = Math.min(height, top + capacity);
    const forced = breaks.find(start => start > top && start <= bottom);
    if (forced !== undefined) bottom = forced;
    else if (bottom < height) {
      for (;;) {
        const crossing = protectedSpans.find(s => s.top > top && s.top < bottom && s.bottom > bottom);
        if (!crossing) break;
        bottom = crossing.top;
      }
    }
    pages.push({ top, bottom });
    top = bottom;
  }
  return pages;
}

function measurePages(root: HTMLElement, capacity: number) {
  const bounds = root.getBoundingClientRect();
  const span = (rect: DOMRect): Span => ({
    top: Math.floor(rect.top - bounds.top), bottom: Math.ceil(rect.bottom - bounds.top),
  });
  const breaks = Array.from(root.querySelectorAll('.rep-cover + section, .break-before'), el =>
    span(el.getBoundingClientRect()).top);
  const keep: Span[] = [];
  for (const el of root.querySelectorAll(
    '.rep-card, .rep-spotlight, .rep-vote-item, .rep-fg, .rep-footer, figure, img, p, li, tr, blockquote'
  )) {
    keep.push(span(el.getBoundingClientRect()));
  }
  for (const el of root.querySelectorAll('.rep-sec-head, .rep-sb-head, h1, h2, h3, h4, h5, h6')) {
    const heading = span(el.getBoundingClientRect());
    keep.push({ ...heading, bottom: heading.bottom + 50 });
  }
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) keep.push(span(rect));
  }
  return reportPages(Math.ceil(bounds.height), capacity, breaks, keep);
}

/** Render the same scriptless report as the preview at a fixed A4 width.
 * Browser fonts cover CJK and emoji. Rasterize one page at a time to stay
 * below browser canvas limits even for many storyboards or long reports. */
export async function buildReportPdf(html: string): Promise<Blob> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;top:0;left:-10000px;width:820px;height:1120px;border:0;pointer-events:none';
  const loaded = new Promise<void>((resolve, reject) => {
    frame.onload = () => resolve();
    frame.onerror = () => reject(new Error(t('报告载入失败。', 'Could not load the report.')));
  });
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    const root = doc.querySelector<HTMLElement>('.rep-doc');
    if (!root) throw new Error(t('未找到报告内容。', 'Report content is missing.'));
    await doc.fonts.ready;
    for (const img of Array.from(doc.images)) {
      if (!img.getAttribute('src')) { img.remove(); continue; }
      if (!img.complete || !img.naturalWidth) {
        throw new Error(t('报告中的图片加载失败，请检查图片后重试。', 'An image failed to load. Check the report and retry.'));
      }
      // html2canvas stretches object-fit boxes. Give the renderer an explicit
      // rectangle with the source aspect ratio so portraits and mockups stay intact.
      const fit = doc.defaultView!.getComputedStyle(img).objectFit;
      if (fit === 'cover' || fit === 'contain') {
        const scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
        img.style.width = `${img.naturalWidth * scale}px`;
        img.style.height = `${img.naturalHeight * scale}px`;
        img.style.marginInline = 'auto';
      }
    }
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({ title: doc.title });
    const margin = 12;
    const printable = pdf.internal.pageSize.getWidth() - margin * 2;
    const width = root.offsetWidth;
    const mmPerPixel = printable / width;
    const pages = measurePages(root, Math.floor((pdf.internal.pageSize.getHeight() - margin * 2) / mmPerPixel));
    if (!pages.length) throw new Error(t('报告内容为空。', 'The report is empty.'));
    for (const [index, page] of pages.entries()) {
      const height = page.bottom - page.top;
      const canvas = await html2canvas(root, {
        width, height, y: page.top, scale: 2, backgroundColor: '#fff', logging: false,
      });
      if (index > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', margin, margin, printable, height * mmPerPixel);
      pdf.setTextColor('#64615b').setFontSize(9).text(
        `${index + 1} / ${pages.length}`, margin + printable, pdf.internal.pageSize.getHeight() - 6, { align: 'right' }
      );
      canvas.width = canvas.height = 0;
    }
    return pdf.output('blob');
  } finally {
    frame.remove();
  }
}

export async function downloadReportPdf(html: string, filename: string, status?: HTMLElement | null) {
  if (status) status.textContent = t('正在生成 PDF…', 'Generating PDF…');
  try {
    const blob = await buildReportPdf(html);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    try {
      link.click();
      if (status) status.textContent = t(`已开始下载 ${filename}`, `Downloading ${filename}`);
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  } catch (error) {
    if (status) status.textContent = t('PDF 导出失败，请重试。', 'PDF export failed. Please retry.');
    throw error;
  }
}
