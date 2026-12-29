import { t } from './i18n';
import type { Workshop } from './types';
import { computeReportStats, featuredPrototype } from './reportBuilder';
import { downloadMarkdown, withReportExport } from './reportDownloads';

type Delivery = 'failed' | 'started' | 'saved';
type Receipt = { state: Delivery; version: string; at: number };
const receipts = new Map<string, Receipt>();
const key = (id: string) => 'aidt.report.pdf.' + id;

// Only a change indicator, never report text or a user's download path, goes into session storage.
function revision(source: Workshop) {
  let value = 0;
  for (const ch of source.report.markdown ?? '') value = (Math.imul(value, 31) + ch.codePointAt(0)!) | 0;
  return [source.report.generatedAt, value, source.report.needsReview ?? false].join(':');
}

export function latestDelivery(source: Workshop): Receipt | undefined {
  try {
    const k = key(source.id);
    const r: Receipt | null = receipts.get(k) ?? JSON.parse(sessionStorage.getItem(k) || 'null');
    if (r && r.version === revision(source) && ['failed', 'started', 'saved'].includes(r.state) && Number.isFinite(r.at)) return r;
  } catch { /* Optional storage in an embedded view. */ }
}

function recordDelivery(source: Workshop, state: Delivery) {
  const receipt = { version: revision(source), state, at: Date.now() };
  receipts.set(key(source.id), receipt);
  try { sessionStorage.setItem(key(source.id), JSON.stringify(receipt)); } catch { /* In-memory fallback. */ }
}

export function deliveryText(source: Workshop) {
  const r = latestDelivery(source);
  if (!r) return '';
  const label = r.state === 'failed' ? t('PDF 未保存', 'PDF not saved')
    : r.state === 'saved' ? t('PDF 已保存', 'PDF saved') : t('已发起 PDF 下载', 'PDF download started');
  return label + ' · ' + new Date(r.at).toLocaleString();
}

export function reportSummary(source: Workshop) {
  const { savedCards, imageCount, photoCount, prototypeCount } = computeReportStats(source);
  return t(
    `已收录 ${savedCards} 张成果卡、${imageCount} 张图。原型 ${prototypeCount} 份，白板照片 ${photoCount} 张。缺少的材料可返回相应步骤补充。`,
    `${savedCards} cards and ${imageCount} images. Prototypes: ${prototypeCount}. Board photos: ${photoCount}. Return to a step to add missing materials.`
  );
}

export function mountDelivery(body: HTMLElement, source: Workshop) {
  const status = document.createElement('div');
  status.id = 'report-delivery';
  const receipt = latestDelivery(source);
  status.hidden = !receipt;
  status.dataset.state = receipt?.state ?? '';
  status.setAttribute('role', receipt?.state === 'failed' ? 'alert' : 'status');
  status.textContent = deliveryText(source);
  if (receipt?.state === 'failed') {
    const text = document.createElement('span');
    text.textContent = source.report.markdown
      ? t('报告已保留。可重试或先下载 Markdown。', 'Your report is intact. Retry or download Markdown.')
      : t('成果卡已保留，请重试。', 'Your cards are intact. Retry the export.');
    status.prepend('⚠ ');
    status.append(text);
    for (const [target, label] of [['#rep-pdf', t('重试 PDF', 'Retry PDF')], ['#rep-md', t('下载 Markdown', 'Download Markdown')]]) {
      const action = body.querySelector<HTMLButtonElement>(target);
      if (!action) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => action.click();
      status.append(button);
    }
  }
  const anchor = body.querySelector('#rep-pdf-status');
  const previous = body.querySelector('#report-delivery');
  if (previous) previous.replaceWith(status);
  else anchor?.after(status);
}

export async function exportPdf(
  source: Workshop, app: HTMLElement, run: (notice: HTMLElement) => Promise<void>, nativeSave: boolean
) {
  const body = app.querySelector<HTMLElement>('#report-body');
  const notice = document.createElement('span');
  await withReportExport(source.id, app, async () => {
    const line = body?.querySelector<HTMLElement>('#report-delivery');
    if (line) {
      line.hidden = false;
      line.dataset.state = 'pending';
      line.textContent = t('正在导出 PDF…', 'Exporting PDF…');
    }
    try {
      await run(notice);
      recordDelivery(source, nativeSave ? 'saved' : 'started');
    } catch (error) {
      recordDelivery(source, 'failed');
      console.warn('[AIDT] PDF export failed', error);
    } finally {
      if (body?.isConnected) mountDelivery(body, source);
    }
  });
}

export function canPackagePrototype(source: Workshop) {
  return Boolean(source.report.markdown && /^data:image\/(?:png|jpeg|webp);base64,/i.test(featuredPrototype(source.steps[4]).heroProtoImg));
}

export async function exportMarkdown(res: Response, source: Workshop, bundle: boolean) {
  return downloadMarkdown(res, source.title, bundle ? featuredPrototype(source.steps[4]) : undefined);
}
